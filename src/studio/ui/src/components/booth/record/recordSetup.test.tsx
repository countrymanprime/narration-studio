// @vitest-environment jsdom
import { overlay } from '../../../overlay/overlayService';
import { act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { attachRefusalClaimed } from '../../connection/attachRefusal';
import { ApiProvider } from '../../../api/ApiContext';
import type { DawCapabilities, DawTransport } from '../../../api/contracts/daw';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { PortOverrides } from '../../../ports/usePort';
import type { DawClient } from '../../../ports/daw';
import type { NarrationApi } from '../../../types';
import { dawClientFor } from './fixtures';
import { resetOpenOnce } from '../../connection/useOpenOnce';
import { ReaperOffDialog } from '../../connection/ReaperOffDialog';
import { useProjectDawChoiceState } from '../../settings/data/useProjectDaw';
import { NoticeChip, NoticeSlot, RecordSetup } from './RecordSetup';
import { recordSetupFor, type RecordSetupFacts } from './recordSetupModel';
import { TAKE_TOPIC, useRecordControl, forgetAppTake } from './useRecordControl';
import { stoppedInDaw } from '../toastSentences';
import { brand } from '../../../brand.gen';

// A take one test leaves running is not the next test's.
beforeEach(() => {
  forgetAppTake();
  resetOpenOnce();
  overlay.dismissTopic('daw-connection');
});
const dawToast = () => overlay.getSnapshot().toasts.find((toast) => toast.topic === 'daw-connection');

afterEach(cleanup);

const LAUNCHER = `C:\\Users\\n\\AppData\\Local\\${brand.identity.dataFolder}\\runtime\\abc\\reaper\\${brand.identity.reaperLauncher}`;
const LINKED = { dawFileLinked: true, launcherPath: LAUNCHER };

/** REAPER's setup with record refused for `reason`, everything else as the connected setup. */
function recordRefused(reason: 'unsupported' | 'standalone' | 'not_running', daw: DawCapabilities['daw'] = 'REAPER'): DawCapabilities {
  const base = DAW_SETUPS.reaper;
  return {
    ...base,
    daw,
    reachable: reason !== 'not_running' && reason !== 'standalone',
    capabilities: { ...base.capabilities, record: { level: 'experimental', available: false, reason, message: `refused: ${reason}` } },
  };
}

describe('recordSetupFor the project the DAW has open', () => {
  it('offers the open-project notice when Record could start but the DAW has another project open', () => {
    expect(recordSetupFor(DAW_SETUPS.reaper, { ...LINKED, openProject: 'different' })).toEqual({ kind: 'other-project', dawName: 'REAPER' });
  });

  it('offers it for no other reading of the open project: the same one, or one that cannot be told', () => {
    expect(recordSetupFor(DAW_SETUPS.reaper, { ...LINKED, openProject: 'same' })).toBeNull();
    expect(recordSetupFor(DAW_SETUPS.reaper, { ...LINKED, openProject: 'unknown' })).toBeNull();
    expect(recordSetupFor(DAW_SETUPS.reaper, LINKED)).toBeNull();
  });

  it('puts what stops Record altogether first: a DAW that is not answering is not a wrong-project problem', () => {
    expect(recordSetupFor(recordRefused('not_running'), { ...LINKED, openProject: 'different' })).toMatchObject({ kind: 'connect' });
  });
});

describe('recordSetupFor', () => {
  it('offers nothing while Record is available', () => {
    expect(recordSetupFor(DAW_SETUPS.reaper, LINKED)).toBeNull();
  });

  it('offers nothing to turn on: a DAW that cannot record says so in its own sentence, with no setting to switch', () => {
    expect(recordSetupFor(recordRefused('unsupported'), LINKED)).toBeNull();
  });

  it('offers the REAPER connection steps when no bridge is connected, also on a launch with no DAW', () => {
    expect(recordSetupFor(recordRefused('standalone'), LINKED)).toMatchObject({
      kind: 'connect',
      notAnswering: false,
      linked: true,
      launcherPath: LAUNCHER,
      guide: { dawName: 'REAPER' },
    });
    expect(recordSetupFor(recordRefused('standalone', 'none'), { dawFileLinked: false, launcherPath: '' })).toMatchObject({ kind: 'connect', linked: false });
    expect(recordSetupFor(recordRefused('not_running'), LINKED)).toMatchObject({ kind: 'connect', notAnswering: true });
  });

  it('offers no REAPER steps to another DAW, nor for a refusal the narrator cannot fix here', () => {
    expect(recordSetupFor(recordRefused('standalone', 'Audacity'), LINKED)).toBeNull();
    const unsupported = {
      ...DAW_SETUPS.reaper,
      capabilities: { ...DAW_SETUPS.reaper.capabilities, record: { level: 'unsupported' as const, available: false, reason: 'unsupported' as const } },
    };
    expect(recordSetupFor(unsupported, LINKED)).toBeNull();
  });
});

function mount(capabilities: DawCapabilities, facts: RecordSetupFacts = LINKED, overrides: Partial<NarrationApi> = {}) {
  const api = createMockApi(overrides);
  const say = vi.fn();
  const onSettings = vi.fn();
  const onChanged = vi.fn();
  const ui = (
    <ApiProvider api={api}>
      <RecordSetup capabilities={capabilities} facts={facts} say={say} onSettings={onSettings} onChanged={onChanged} graceMs={0} />
    </ApiProvider>
  );
  const view = render(ui);
  return { say, onSettings, onChanged, rerender: () => view.rerender(ui) };
}

describe('RecordSetup while a linked project connects on its own', () => {
  it('waits before it opens the dialog, and lets the narrator open it at once', async () => {
    render(
      <ApiProvider api={createMockApi()}>
        <RecordSetup capabilities={recordRefused('standalone')} facts={LINKED} say={vi.fn()} onSettings={vi.fn()} onChanged={vi.fn()} onCheckAgain={vi.fn()} />
      </ApiProvider>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    // The state is a toast (#4060), not a chip above the footer; its Show details opens the dialog at once.
    const toast = await waitFor(() => dawToast()!);
    expect(toast.text).toBe('Connecting to REAPER…');
    act(() => toast.action!.onAction());
    expect(within(await screen.findByRole('dialog')).getByText('REAPER is not connected')).toBeTruthy();
    expect(document.querySelector('#brec-setup')).toBeNull();
  });

  it('opens the dialog at once for a project that is not linked, with Open in REAPER off and a way to link', async () => {
    const onSettings = vi.fn();
    render(
      <ApiProvider api={createMockApi()}>
        <RecordSetup
          capabilities={recordRefused('standalone')}
          facts={{ dawFileLinked: false, launcherPath: LAUNCHER }}
          say={vi.fn()}
          onSettings={onSettings}
          onChanged={vi.fn()}
        />
      </ApiProvider>,
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Open in REAPER and connect' }).getAttribute('aria-disabled')).toBe('true');
    expect(within(dialog).getByRole('button', { name: 'Link project file…' })).toBeTruthy();
  });
});

describe('RecordSetup when the app turns the launch away', () => {
  /** A mock api whose attach event the test sends by hand, as the host does when REAPER hands its project to a busy app. */
  function mountWithAttach() {
    // Every subscriber hears the event, as the host's does: the dialog and the one holder of the project's choice both listen for an attach.
    type Attach = { attached: boolean; reason?: string };
    const listeners = new Set<(state: Attach) => void>();
    const send = (state: Attach) => listeners.forEach((listener) => listener(state));
    const api = createMockApi({
      subscribeProjectAttach: (listener: (state: Attach) => void) => (listeners.add(listener), () => void listeners.delete(listener)),
    } as Partial<NarrationApi>);
    render(
      <ApiProvider api={api}>
        <RecordSetup
          capabilities={recordRefused('standalone')}
          facts={LINKED}
          say={vi.fn()}
          onSettings={vi.fn()}
          onChanged={vi.fn()}
          onCheckAgain={vi.fn()}
          graceMs={0}
        />
      </ApiProvider>,
    );
    return (state: { attached: boolean; reason?: string }) => act(() => send(state));
  }

  it('says the project was turned away and what to do, until it is taken or the narrator checks again', async () => {
    const attach = mountWithAttach();
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('alert')).toBeNull();
    attach({ attached: false, reason: 'The app is busy, so the current project was left unchanged.' });
    // It opens again for this: the headline says what happened, not "not answering" (REAPER did start): walkthrough M15.
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('REAPER started, but its project was turned away.');
    const alert = within(dialog).getByRole('alert');
    expect(alert.textContent).toContain('The app is busy');
    // The dialog says it, so App's toast of the same reason stays out of the way of the script (R4BO2-4).
    expect(attachRefusalClaimed()).toBe(true);
    expect(alert.textContent).toContain('Finish or cancel what is running, then press Open in REAPER and connect again.');
    attach({ attached: true });
    expect(screen.queryByRole('alert')).toBeNull();
    attach({ attached: false, reason: 'busy again' });
    expect(screen.getByRole('alert')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a refusal with no reason says nothing it cannot back', async () => {
    const attach = mountWithAttach();
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
    attach({ attached: false });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('RecordSetup', () => {
  it('connect-says-what-the-app-does-with-the-bridge-and-asks-for-nothing-in-reaper', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { say } = mount(recordRefused('standalone'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('REAPER is not connected')).toBeTruthy();
    const steps = within(dialog)
      .getAllByRole('listitem')
      .map((item) => item.textContent ?? '');
    expect(steps).toHaveLength(2);
    expect(steps[0]).toContain('puts its bridge in REAPER’s Scripts folder by itself');
    expect(steps[0]).toContain(LAUNCHER);
    expect(steps[1]).toContain('connects on its own');
    expect(steps.join(' ')).not.toMatch(/Load ReaScript|action list|built-in/i);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Copy path' }));
    expect(writeText).toHaveBeenCalledWith(LAUNCHER);
    await waitFor(() => expect(say).toHaveBeenCalledWith('Launcher file path copied.'));
  });

  it('connect-cannot-open-reaper-while-no-project-is-linked-and-links-the-file-from-the-dialog', async () => {
    mount(recordRefused('standalone', 'none'), { dawFileLinked: false, launcherPath: LAUNCHER });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(2);
    expect(within(dialog).getByRole('button', { name: 'Link project file…' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Open in REAPER and connect' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('open-and-connect-turns-on-the-launcher-start-then-launches-reaper', async () => {
    const order: string[] = [];
    const saveSettings = vi.fn(async (...args: unknown[]) => {
      order.push(`save ${JSON.stringify(args)}`);
      return createMockApi().bootstrap();
    });
    const launchDaw = vi.fn(async () => {
      order.push('launch');
      return { launched: true, path: 'C:\\Program Files\\REAPER (x64)\\reaper.exe', source: 'registry' };
    });
    const { say } = mount(recordRefused('not_running'), LINKED, { saveSettings, launchDaw } as Partial<NarrationApi>);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('REAPER is not connected')).toBeTruthy();
    expect(dialog.textContent).toContain('REAPER is not running or not connected. Start it here; the app connects by itself.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open in REAPER and connect' }));
    await waitFor(() => expect(order).toContain('launch'));
    expect(order).toEqual([`save ${JSON.stringify(['DAW', 'global', { auto_start_launcher: 'true' }])}`, 'launch']);
    // The Booth says nothing of its own: the DAW's one toast (useDawToast) says the state.
    expect(say).not.toHaveBeenCalled();
  });

  it('open-and-connect-says-why-reaper-did-not-start, in the dialog', async () => {
    const launchDaw = vi.fn(async () => {
      throw new Error('REAPER was not found');
    });
    mount(recordRefused('standalone'), LINKED, { launchDaw } as Partial<NarrationApi>);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open in REAPER and connect' }));
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/^REAPER could not be started: .*not found/);
  });

  it('opens by itself once: closing it keeps it closed on a new render, and Show details reopens it', async () => {
    const view = mount(recordRefused('not_running'));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
    act(() => view.rerender());
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(dawToast()?.action?.label).toBe('Show details'));
    expect(dawToast()!.text).toBe('REAPER is not connected.');
    act(() => dawToast()!.action!.onAction());
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('draws nothing while Record is available', () => {
    mount(DAW_SETUPS.reaper);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('useRecordControl follows the DAW live', () => {
  /** The DAW client of the connected setup whose capability and transport events the test sends by hand. */
  function liveClient(initial: DawCapabilities) {
    let onCapabilities: (next: DawCapabilities) => void = () => {};
    let onTransport: (next: DawTransport) => void = () => {};
    const client: DawClient = {
      ...dawClientFor('reaper'),
      capabilities: async () => initial,
      subscribeCapabilities: (listener) => ((onCapabilities = listener), () => {}),
      subscribeTransport: (listener) => ((onTransport = listener), () => {}),
    };
    return { client, capabilities: (next: DawCapabilities) => onCapabilities(next), transport: (next: DawTransport) => onTransport(next) };
  }

  function hook(initial: DawCapabilities) {
    const live = liveClient(initial);
    const notify = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{ daw: live.client }}>{children}</PortOverrides>
      </ApiProvider>
    );
    const view = renderHook(() => useRecordControl({ chapterId: 'c1', notify }), { wrapper });
    return { ...live, notify, ...view };
  }

  it('the-daw-answering-while-the-booth-is-open-enables-record', async () => {
    const { result, capabilities } = hook(recordRefused('not_running'));
    await waitFor(() => expect(result.current.disabled).toBe(true));
    act(() => capabilities(DAW_SETUPS.reaper));
    await waitFor(() => expect(result.current.disabled).toBe(false));
  });

  it('a-take-stopped-in-the-daw-ends-here-only-after-the-daw-was-heard-recording', async () => {
    const { result, transport, notify } = hook(DAW_SETUPS.reaper);
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    expect(result.current.recording).toBe(true);
    // The stopped state from before the take, heard first, is not its end.
    act(() => transport({ playing: false, recording: false }));
    expect(result.current.recording).toBe(true);
    act(() => transport({ playing: true, recording: true, position: 3 }));
    act(() => transport({ playing: false, recording: false }));
    await waitFor(() => expect(result.current.recording).toBe(false));
    expect(notify).toHaveBeenCalledWith(stoppedInDaw('REAPER'), TAKE_TOPIC);
  });
});

describe('RecordSetup says what it waits for and when it last looked', () => {
  function mountChecked(capabilities: DawCapabilities, extra: Partial<React.ComponentProps<typeof RecordSetup>> = {}) {
    const onCheckAgain = vi.fn();
    render(
      <ApiProvider api={createMockApi()}>
        <RecordSetup
          capabilities={capabilities}
          facts={LINKED}
          say={vi.fn()}
          onSettings={vi.fn()}
          onChanged={vi.fn()}
          checkedAt={Date.now() - 7000}
          onCheckAgain={onCheckAgain}
          graceMs={0}
          {...extra}
        />
      </ApiProvider>,
    );
    return { onCheckAgain };
  }

  it('connect-names-what-it-waits-for-and-the-last-check-and-offers-check-again', async () => {
    const { onCheckAgain } = mountChecked(recordRefused('standalone'));
    expect(screen.getByText(/Waiting for REAPER to connect/)).toBeTruthy();
    expect(screen.getByText(/Last checked \d+ s ago/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
  });

  it('the-ticking-last-checked-time-is-not-in-a-live-region-a-screen-reader-would-repeat-every-second', () => {
    mountChecked(recordRefused('standalone'));
    const ticking = screen.getByText(/Last checked \d+ s ago/);
    expect(ticking.closest('[aria-live],[role="status"],[role="alert"]')).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/Waiting for REAPER to connect/);
    expect(screen.getByRole('status').textContent).not.toMatch(/\d+ s ago/);
  });

  it('not-answering-says-the-heartbeat-went-quiet', () => {
    mountChecked(recordRefused('not_running'));
    expect(screen.getByText(/Waiting for REAPER to answer/)).toBeTruthy();
  });

  it('says-so-when-it-has-not-checked-yet', () => {
    mountChecked(recordRefused('standalone'), { checkedAt: null });
    expect(screen.getByText(/Not checked yet/)).toBeTruthy();
  });

  it('a-quiet-read-says-it-cannot-tell-instead-of-the-last-answer', () => {
    mountChecked(recordRefused('standalone'), { readFailed: true });
    expect(screen.getByText(/Can.t tell whether REAPER is connected/)).toBeTruthy();
  });

  it('does-not-claim-the-project-is-unlinked-when-the-link-state-could-not-be-read', () => {
    mountChecked(recordRefused('standalone'), { facts: { dawFileLinked: false, launcherPath: '' }, factsFailed: true });
    expect(screen.queryByRole('button', { name: 'Link project file…' })).toBeNull();
    expect(screen.getByText(/Could not read whether a project file is linked/)).toBeTruthy();
  });

  it('every button in a notice dialog is one height: none is drawn small (XBO-6)', async () => {
    mountChecked(recordRefused('standalone'));
    for (const button of within(screen.getByRole('dialog'))
      .getAllByRole('button')
      .filter((b) => !b.getAttribute('aria-label')))
      expect(button.className, button.textContent ?? '').not.toMatch(/button-height-sm/);
  });
});

describe('RecordSetup when the DAW has a different project open', () => {
  const different = { ...LINKED, openProject: 'different' as const };
  const linkResult = { selected: true, linked: true, path: 'D:/Audio/Open.rpp', insideProject: false };

  /** A DAW that cannot open a project from the app: the dialog sends the narrator to it, with Check again. */
  const noOpen = {
    subscribeDawCapabilities: () => () => {},
    dawCapabilities: async () => ({
      ...DAW_SETUPS.reaper,
      capabilities: { ...DAW_SETUPS.reaper.capabilities, open_project: { level: 'not_yet_available' as const, available: false, message: 'Not yet.' } },
    }),
  };

  it("says what is wrong in the narrator's words and offers to link the open one, to open Settings and to check again", () => {
    mount(DAW_SETUPS.reaper, different, noOpen);
    // A take would land in the wrong project: the dialog opens by itself once.
    expect(screen.getByRole('dialog', { name: 'REAPER has a different project open' }).textContent).toContain('would not land in the project linked here');
    expect(screen.getByRole('button', { name: 'REAPER has another project open. Show details', hidden: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Link the open project' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'DAW settings' })).toBeTruthy();
  });

  it('says the DAW is recording a take now when it is, and only then', () => {
    mount(DAW_SETUPS.reaper, different, noOpen);
    expect(screen.getByRole('dialog', { name: 'REAPER has a different project open' }).textContent).not.toContain('is recording a take now');
    cleanup();
    mount(DAW_SETUPS.reaper, { ...different, dawRecording: true }, noOpen);
    expect(screen.getByRole('dialog', { name: 'REAPER has a different project open' }).textContent).toContain(
      'REAPER is recording a take now. A take would not land',
    );
  });

  it('shows what it waits for and when it last looked, with Check again', async () => {
    const onCheckAgain = vi.fn();
    render(
      <ApiProvider api={createMockApi(noOpen)}>
        <RecordSetup
          capabilities={DAW_SETUPS.reaper}
          facts={different}
          say={vi.fn()}
          onSettings={vi.fn()}
          onChanged={vi.fn()}
          checkedAt={Date.now() - 7000}
          onCheckAgain={onCheckAgain}
        />
      </ApiProvider>,
    );
    expect(screen.getByText('Waiting for REAPER to open the linked project.')).toBeTruthy();
    expect(screen.getByText('Last checked 7 s ago.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
  });

  it("re-reads the project's choice on Check again, and drops the held sentence when that read fails, as the Booth's chip does", async () => {
    const base = createMockApi();
    let failing = false;
    const api = createMockApi({
      dawChoice: async () => {
        if (failing) throw new Error('no answer');
        return { ...(await base.dawChoice()), daw: 'REAPER' as const, hasProject: true, state: 'not_running' as const };
      },
    });
    const element = (checkedAt: number) => (
      <ApiProvider api={api}>
        <RecordSetup
          capabilities={recordRefused('standalone')}
          facts={LINKED}
          say={vi.fn()}
          onSettings={vi.fn()}
          onChanged={vi.fn()}
          checkedAt={checkedAt}
          onCheckAgain={vi.fn()}
          graceMs={0}
        />
      </ApiProvider>
    );
    const { rerender } = render(element(1000));
    expect(await screen.findByText(/connected before and has stopped answering/)).toBeTruthy();
    failing = true;
    rerender(element(2000));
    await waitFor(() => expect(screen.queryByText(/connected before and has stopped answering/)).toBeNull());
  });

  it("keeps the not-linked gate from the held choice after a failed re-read: 'Link project file…' stays and Start stays off (P5)", async () => {
    const base = createMockApi();
    let failing = false;
    const api = createMockApi({
      dawChoice: async () => {
        if (failing) throw new Error('no answer');
        return { ...(await base.dawChoice()), daw: 'REAPER' as const, hasProject: true, state: 'not_linked' as const, linkedFile: null };
      },
    });
    const element = (checkedAt: number) => (
      <ApiProvider api={api}>
        <ReaperOffDialog
          daw="REAPER"
          sentence="REAPER is not running."
          stillWorks="Reading still works."
          checkedAt={checkedAt}
          onCheckAgain={vi.fn()}
          onClose={vi.fn()}
        />
      </ApiProvider>
    );
    const { rerender } = render(element(1000));
    expect(await screen.findByRole('button', { name: 'Link project file…' })).toBeTruthy();
    failing = true;
    rerender(element(2000));
    // The sentence from the held choice may go; the gate does not.
    await waitFor(() => expect(screen.queryByText(/No REAPER project file is linked/)).toBeNull());
    expect(screen.getByRole('button', { name: 'Link project file…' })).toBeTruthy();
    // Start is off (a button that is there is disabled), as it was before the re-read failed.
    const starts = screen.queryAllByRole('button', { name: /^Start REAPER/ });
    expect(starts.length).toBeGreaterThan(0);
    for (const start of starts) expect(start.hasAttribute('disabled') || start.getAttribute('aria-disabled') === 'true').toBe(true);
    // A button that does nothing says why, though the sentence that said it is gone.
    for (const start of starts) {
      await userEvent.hover(start);
      expect((await screen.findByRole('tooltip')).textContent).toContain('No REAPER project file is linked to this project yet');
      await userEvent.unhover(start);
    }
  });

  it("the dialog's own successful link clears the held not-linked gate, though the next reads fail: Start is offered (P7)", async () => {
    const base = createMockApi();
    let failing = false;
    const api = createMockApi({
      dawChoice: async () => {
        if (failing) throw new Error('no answer');
        return { ...(await base.dawChoice()), daw: 'REAPER' as const, hasProject: true, state: 'not_linked' as const, linkedFile: null };
      },
      linkDawFile: async () => ({ selected: true, linked: true, message: '' }),
    });
    const element = (checkedAt: number) => (
      <ApiProvider api={api}>
        <ReaperOffDialog
          daw="REAPER"
          sentence="REAPER is not running."
          stillWorks="Reading still works."
          checkedAt={checkedAt}
          onCheckAgain={vi.fn()}
          onClose={vi.fn()}
        />
      </ApiProvider>
    );
    const { rerender } = render(element(1000));
    const link = await screen.findByRole('button', { name: 'Link project file…' });
    failing = true;
    await userEvent.click(link);
    rerender(element(2000));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Link project file…' })).toBeNull());
    const start = await screen.findByRole('button', { name: /^Start REAPER/ });
    expect(start.hasAttribute('disabled') || start.getAttribute('aria-disabled') === 'true').toBe(false);
  });

  describe('a link made in the dialog moves the one holder of the choice (P7b, P7c)', () => {
    // The app shell's reader, which is always there: the holder lives as long as something listens.
    function Shell() {
      useProjectDawChoiceState();
      return null;
    }
    const setup = () => {
      const base = createMockApi();
      const read = { failing: false, state: 'not_linked' as 'not_linked' | 'linked' };
      const api = createMockApi({
        dawChoice: async () => {
          if (read.failing) throw new Error('no answer');
          return {
            ...(await base.dawChoice()),
            daw: 'REAPER' as const,
            hasProject: true,
            state: read.state,
            linkedFile: read.state === 'linked' ? 'Alice.rpp' : null,
          };
        },
        linkDawFile: async () => ({ selected: true, linked: true, message: '' }),
      });
      const dialog = (checkedAt: number) => (
        <ReaperOffDialog
          daw="REAPER"
          sentence="REAPER is not running."
          stillWorks="Reading still works."
          checkedAt={checkedAt}
          onCheckAgain={vi.fn()}
          onClose={vi.fn()}
        />
      );
      const tree = (checkedAt: number, shown = true) => (
        <ApiProvider api={api}>
          <Shell />
          {shown ? dialog(checkedAt) : null}
        </ApiProvider>
      );
      return { read, tree };
    };

    it('a dialog opened after the link, even from another page, has no Link button and Start is on', async () => {
      const { read, tree } = setup();
      const view = render(tree(1000));
      const link = await screen.findByRole('button', { name: 'Link project file…' });
      // Every read after the link fails, so only what the link itself told the holder can show.
      read.failing = true;
      await userEvent.click(link);
      view.rerender(tree(2000, false));
      view.rerender(tree(3000));
      expect(screen.queryByRole('button', { name: 'Link project file…' })).toBeNull();
      const start = await screen.findByRole('button', { name: /^Start REAPER/ });
      expect(start.hasAttribute('disabled') || start.getAttribute('aria-disabled') === 'true').toBe(false);
    });

    it('later reads that succeed and say not linked put Link back and Start off', async () => {
      const { read, tree } = setup();
      const view = render(tree(1000));
      await userEvent.click(await screen.findByRole('button', { name: 'Link project file…' }));
      // The host says, on reads that succeed, that nothing is linked: the link did not hold, whatever the link told the holder a moment before.
      view.rerender(tree(2000));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Link project file…' })).toBeTruthy());
      const start = screen.queryAllByRole('button', { name: /^Start REAPER/ });
      for (const button of start) expect(button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true').toBe(true);
      expect(read.state).toBe('not_linked');
    });
  });

  it('says it cannot tell, not the last answer, when the last read failed', () => {
    render(
      <ApiProvider api={createMockApi()}>
        <RecordSetup
          capabilities={DAW_SETUPS.reaper}
          facts={different}
          say={vi.fn()}
          onSettings={vi.fn()}
          onChanged={vi.fn()}
          readFailed
          onCheckAgain={vi.fn()}
        />
      </ApiProvider>,
    );
    expect(screen.getByText("Can't tell whether REAPER has the linked project open.")).toBeTruthy();
  });

  it('link-the-open-project opens the project picker once, however fast it is pressed, and reads the link facts again when it links', async () => {
    let finish: (value: typeof linkResult) => void = () => {};
    const linkDawFile = vi.fn(() => new Promise<typeof linkResult>((resolve) => (finish = resolve)));
    const { say, onChanged } = mount(DAW_SETUPS.reaper, different, { linkDawFile } as Partial<NarrationApi>);
    const button = screen.getByRole('button', { name: 'Link the open project' });
    await userEvent.dblClick(button);
    await userEvent.click(button);
    expect(linkDawFile).toHaveBeenCalledTimes(1);
    await act(async () => finish(linkResult));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(say).toHaveBeenCalledWith('REAPER project linked.');
  });

  it("says the host's note when it links a file outside the project folder", async () => {
    const linkDawFile = vi.fn(async () => ({ ...linkResult, note: 'Open.rpp is in D:/Audio.' }));
    const { say } = mount(DAW_SETUPS.reaper, different, { linkDawFile } as Partial<NarrationApi>);
    await userEvent.click(screen.getByRole('button', { name: 'Link the open project' }));
    await waitFor(() => expect(say).toHaveBeenCalledWith('REAPER project linked. Open.rpp is in D:/Audio.'));
  });

  it('a picker the narrator closes changes and says nothing; a file that cannot be linked says why', async () => {
    const linkDawFile = vi.fn(async () => ({ selected: false, linked: false }));
    const { say, onChanged } = mount(DAW_SETUPS.reaper, different, { linkDawFile } as Partial<NarrationApi>);
    await userEvent.click(screen.getByRole('button', { name: 'Link the open project' }));
    await waitFor(() => expect(linkDawFile).toHaveBeenCalled());
    expect(say).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    cleanup();
    // A new mount is a new Booth visit only to the test: the dialog it already opened by itself stays closed, so the chip reopens it.
    resetOpenOnce();
    const refused = vi.fn(async () => ({ selected: true, linked: false, message: 'That is not a REAPER project file.' }));
    const second = mount(DAW_SETUPS.reaper, different, { linkDawFile: refused } as Partial<NarrationApi>);
    await userEvent.click(screen.getByRole('button', { name: 'Link the open project' }));
    await waitFor(() => expect(second.say).toHaveBeenCalledWith('That is not a REAPER project file.', 'error'));
  });

  it('a host that throws says so, and the button is pressable again', async () => {
    const linkDawFile = vi.fn().mockRejectedValueOnce(new Error('the dialog failed')).mockResolvedValue(linkResult);
    const { say, onChanged } = mount(DAW_SETUPS.reaper, different, { linkDawFile } as Partial<NarrationApi>);
    await userEvent.click(screen.getByRole('button', { name: 'Link the open project' }));
    await waitFor(() => expect(say).toHaveBeenCalledWith(expect.stringContaining('the dialog failed'), 'error'));
    await userEvent.click(screen.getByRole('button', { name: 'Link the open project' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('is not drawn once the open project is the linked one', () => {
    mount(DAW_SETUPS.reaper, { ...LINKED, openProject: 'same' });
    expect(screen.queryByRole('heading')).toBeNull();
  });
});

describe('a notice chip in the top bar', () => {
  it('is drawn in the slot the bar gives it, and hands the keyboard to the page if it goes while focused', async () => {
    const main = document.createElement('main');
    main.id = 'main-content';
    main.tabIndex = -1;
    const bar = document.createElement('div');
    main.append(bar);
    document.body.append(main);
    const view = render(
      <NoticeSlot.Provider value={bar}>
        <NoticeChip id="brec-link" label="Not linked to a track" onOpen={() => {}} />
      </NoticeSlot.Provider>,
    );
    const chip = within(bar).getByRole('button', { name: 'Not linked to a track. Show details' });
    chip.focus();
    view.unmount();
    await waitFor(() => expect(document.activeElement).toBe(main));
    main.remove();
  });
});

describe("RecordSetup's Open this book's project (#5053)", () => {
  const different = { ...LINKED, openProject: 'different' as const };
  const ok = { ok: true, changed: false, message: 'Opened Alice.rpp in REAPER.', undoSteps: 0 };
  const refusedOpen = (reason: string, code?: 'file_missing' | 'no_answer') => ({
    ok: false,
    changed: false,
    message: reason,
    refused: reason,
    undoSteps: 0,
    ...(code ? { code } : {}),
  });
  const dialog = () => screen.getByRole('dialog', { name: 'REAPER has a different project open' });
  const open = () => screen.findByRole('button', { name: "Open this book's project" });

  it('offers it beside Link the open project, and drops Check again', async () => {
    mount(DAW_SETUPS.reaper, different);
    await open();
    expect(screen.getByRole('button', { name: 'Link the open project' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
    expect(dialog().textContent).toContain('leaves your other project open in its own tab');
  });

  it('says it opened, closes and reads the project again', async () => {
    const dawOpenProject = vi.fn(async () => ok);
    const { say, onChanged } = mount(DAW_SETUPS.reaper, different, { dawOpenProject });
    await userEvent.click(await open());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(dawOpenProject).toHaveBeenCalledTimes(1);
    expect(say).toHaveBeenCalledWith('Opened Alice.rpp in REAPER.');
    expect(onChanged).toHaveBeenCalled();
  });

  it('keeps the dialog with the reason in its text when nothing opened', async () => {
    mount(DAW_SETUPS.reaper, different, {
      dawOpenProject: async () => refusedOpen('REAPER is playing the other project. Stop it, then press again.'),
    });
    await userEvent.click(await open());
    expect((await within(dialog()).findByRole('alert')).textContent).toBe('REAPER is playing the other project. Stop it, then press again.');
  });

  it('turns into Find the file… when the linked file is gone, and into Retry when REAPER did not answer', async () => {
    mount(DAW_SETUPS.reaper, different, { dawOpenProject: async () => refusedOpen('Alice.rpp is not where it was: D:/Books/Alice.', 'file_missing') });
    await userEvent.click(await open());
    expect(await screen.findByRole('button', { name: 'Find the file…' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Open this book's project" })).toBeNull();
    cleanup();
    resetOpenOnce();
    mount(DAW_SETUPS.reaper, different, { dawOpenProject: async () => refusedOpen('REAPER did not answer, so nothing was opened.', 'no_answer') });
    await userEvent.click(await open());
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('is off with its reason while REAPER records in the other project', async () => {
    const dawOpenProject = vi.fn(async () => ok);
    mount(DAW_SETUPS.reaper, { ...different, dawRecording: true }, { dawOpenProject });
    const button = await open();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(button);
    expect(dawOpenProject).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain('REAPER is recording in the other project. Stop that take first.');
  });
});

// A REAPER asking a question of its own, or loading a big project, stops answering: the Booth then reads it as not running.
describe("RecordSetup while REAPER is silent during Open this book's project (#5053)", () => {
  const different = { ...LINKED, openProject: 'different' as const };
  const silent = { ...LINKED, openProject: 'unknown' as const };

  it('keeps the dialog, says so after ten seconds, and shows the refusal when it comes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let answer!: (reason: string) => void;
      const api = createMockApi({
        dawOpenProject: () =>
          new Promise((resolve) => {
            answer = (reason) => resolve({ ok: false, changed: false, message: reason, refused: reason, undoSteps: 0, code: 'unconfirmed' });
          }),
      });
      const ui = (capabilities: DawCapabilities, facts: RecordSetupFacts) => (
        <ApiProvider api={api}>
          <RecordSetup capabilities={capabilities} facts={facts} say={vi.fn()} onSettings={vi.fn()} onChanged={vi.fn()} graceMs={0} />
        </ApiProvider>
      );
      const view = render(ui(DAW_SETUPS.reaper, different));
      await userEvent.click(await screen.findByRole('button', { name: "Open this book's project" }));
      view.rerender(ui(recordRefused('not_running'), silent));
      await act(async () => vi.advanceTimersByTime(11_000));
      const dialog = screen.getByRole('dialog', { name: 'REAPER has a different project open' });
      expect(dialog.textContent).toContain('REAPER has not opened it yet.');
      await act(async () => answer('REAPER has not said the project is open yet.'));
      expect(within(dialog).getByRole('alert').textContent).toBe('REAPER has not said the project is open yet.');
      // Taken and not confirmed: it is not offered again.
      expect(within(dialog).getByRole('button', { name: "Open this book's project" }).getAttribute('aria-disabled')).toBe('true');
      // The project is heard open: the dialog goes by itself.
      view.rerender(ui(DAW_SETUPS.reaper, { ...LINKED, openProject: 'same' }));
      await act(async () => {});
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts focus on Find the file… when the linked file is gone', async () => {
    const reason = 'Alice.rpp is not where it was: D:/Books/Alice.';
    mount(DAW_SETUPS.reaper, different, {
      dawOpenProject: async () => ({ ok: false, changed: false, message: reason, refused: reason, undoSteps: 0, code: 'file_missing' }),
    });
    await userEvent.click(await screen.findByRole('button', { name: "Open this book's project" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Find the file…' })));
  });
});

describe("RecordSetup's Open this book's project keeps the keyboard on the main button (#5053)", () => {
  const different = { ...LINKED, openProject: 'different' as const };
  const refusal = (reason: string, code?: 'no_answer' | 'file_missing' | 'unconfirmed') => ({
    ok: false,
    changed: false,
    message: reason,
    refused: reason,
    undoSteps: 0,
    ...(code ? { code } : {}),
  });

  it.each([
    ['did not answer', async () => refusal('REAPER did not answer.', 'no_answer'), 'Retry'],
    ['is playing', async () => refusal('REAPER is playing.'), "Open this book's project"],
    ['a broken connection', async () => Promise.reject(new Error('gone')), 'Retry'],
    ['has not confirmed', async () => refusal('Not yet.', 'unconfirmed'), "Open this book's project"],
    ['the file is gone', async () => refusal('Gone.', 'file_missing'), 'Find the file…'],
  ] as const)('after "%s"', async (_name, dawOpenProject, label) => {
    mount(DAW_SETUPS.reaper, different, { dawOpenProject });
    const button = await screen.findByRole('button', { name: "Open this book's project" });
    button.focus();
    await userEvent.keyboard('{Enter}');
    await screen.findByRole('alert');
    await act(() => new Promise((done) => setTimeout(done, 200)));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: label }));
    // The same element as the one pressed: a new one would drop the keyboard a moment later.
    expect(screen.getByRole('button', { name: label })).toBe(button);
  });
});

describe("RecordSetup's Open this book's project: the ways on from an answer (#5053)", () => {
  const different = { ...LINKED, openProject: 'different' as const };
  const refusal = (reason: string, code?: 'file_missing') => ({
    ok: false,
    changed: false,
    message: reason,
    refused: reason,
    undoSteps: 0,
    ...(code ? { code } : {}),
  });
  const missing = async () => refusal('Gone.', 'file_missing');
  const linked = { selected: true, linked: true, path: 'D:/Books/Alice.rpp', insideProject: false };
  const open = () => screen.findByRole('button', { name: "Open this book's project" });
  const view = (overrides: Partial<NarrationApi>, more: Partial<Parameters<typeof RecordSetup>[0]> = {}) => {
    const api = createMockApi(overrides);
    const onChanged = vi.fn();
    render(
      <ApiProvider api={api}>
        <button type="button" id="brec">
          Record
        </button>
        <RecordSetup capabilities={DAW_SETUPS.reaper} facts={different} say={vi.fn()} onSettings={vi.fn()} onChanged={onChanged} {...more} />
      </ApiProvider>,
    );
    return { onChanged };
  };

  it('Find the file… opens the picker, and the dialog opened again offers to open the project found', async () => {
    const linkDawFile = vi.fn(async () => linked);
    view({ dawOpenProject: missing, linkDawFile });
    await userEvent.click(await open());
    await userEvent.click(await screen.findByRole('button', { name: 'Find the file…' }));
    expect(linkDawFile).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'REAPER has another project open. Show details' }));
    expect(await open()).toBeTruthy();
    expect(screen.queryByText('Gone.')).toBeNull();
  });

  it('Check again forgets a missing file, so it can be opened once it is back', async () => {
    const onCheckAgain = vi.fn();
    view({ dawOpenProject: missing }, { onCheckAgain });
    await userEvent.click(await open());
    await userEvent.click(await screen.findByRole('button', { name: 'Check again' }));
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
    expect(await open()).toBeTruthy();
    expect(screen.queryByText('Gone.')).toBeNull();
  });

  it('a call that throws says why, with Retry', async () => {
    view({ dawOpenProject: async () => Promise.reject(new Error('the host went away')) });
    await userEvent.click(await open());
    expect((await screen.findByRole('alert')).textContent).toBe('The project could not be opened: the host went away.');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('once open, reads again and gives the keyboard to Record', async () => {
    const onCheckAgain = vi.fn();
    const { onChanged } = view({}, { onCheckAgain });
    await userEvent.click(await open());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Record' })));
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('offers Check again in the dialog when a read failed', async () => {
    const onCheckAgain = vi.fn();
    view({}, { onCheckAgain, readFailed: true });
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
  });
});

describe("RecordSetup's Open this book's project: closing the dialog (#5053)", () => {
  it('forgets the last answer, so the dialog opened again offers to open the project', async () => {
    mount(
      DAW_SETUPS.reaper,
      { ...LINKED, openProject: 'different' },
      {
        dawOpenProject: async () => ({ ok: false, changed: false, message: 'Gone.', refused: 'Gone.', undoSteps: 0, code: 'file_missing' }),
      },
    );
    await userEvent.click(await screen.findByRole('button', { name: "Open this book's project" }));
    await screen.findByRole('button', { name: 'Find the file…' });
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'REAPER has another project open. Show details' }));
    expect(await screen.findByRole('button', { name: "Open this book's project" })).toBeTruthy();
    expect(screen.queryByText('Gone.')).toBeNull();
  });
});
