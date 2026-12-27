// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { DawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import type { DawSetupId } from '../../../fixtures/daw';
import { BoothFooter } from '../frame/BoothFooter';
import { defaultKeymap } from '../../../input/keymap';
import { ProjectTrackProviders } from '../../chapterTracks/ChapterTrackState';
import { apiWithTracks, dawClientFor, REFUSALS, setupCapabilities, type TrackKind } from './fixtures';
import { resetOpenOnce } from '../../connection/useOpenOnce';
import { ChapterLinkNotice } from './ChapterLinkNotice';
import { RecordControl } from './RecordControl';
import { recordCheck } from './recordCheck';
import { SetupChip } from './SetupChip';
import { useRecordControl, forgetAppTake, skipStartGuard } from './useRecordControl';

// A take one test leaves running is not the next test's.
beforeEach(() => forgetAppTake());

afterEach(cleanup);

function wrapper(client: DawClient, statuses: Record<string, TrackKind> = {}) {
  return ({ children }: { children: ReactNode }) => (
    <ApiProvider api={apiWithTracks(statuses)}>
      <PortOverrides clients={{ daw: client }}>{children}</PortOverrides>
    </ApiProvider>
  );
}

const mic = { engine: 'builtin' as const, dawName: 'DAW', reachable: true, device: 'USB Mic', onDevice: vi.fn() };

function Booth({ chapterId, notify }: { chapterId: string; notify: (s: string) => void }) {
  const control = useRecordControl({ chapterId, notify });
  return (
    <>
      <BoothFooter
        record={<RecordControl control={control} />}
        seconds={0}
        recording={control.recording}
        why={control.reason}
        mic={mic}
        roomTone=""
        keymap={defaultKeymap()}
      />
      <button onClick={() => void control.toggle()}>space</button>
    </>
  );
}

function show(setup: DawSetupId, chapterId = 'c1', statuses: Record<string, TrackKind> = {}, client = dawClientFor(setup)) {
  const notify = vi.fn();
  const view = render(<Booth chapterId={chapterId} notify={notify} />, { wrapper: wrapper(client, statuses) });
  return { notify, client, ...view };
}
const record = () => screen.getByRole('button', { name: /^(record|stop)$/i }) as HTMLButtonElement;
// The text the control is described by, resolved through aria-describedby the way assistive tech does.
const described = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();

describe('Record preconditions on the Record control', () => {
  it('a-dawless-setup-disables-record-and-shows-the-capabilitys-reason', async () => {
    const { notify, client } = show('reaper-off');
    const reason = setupCapabilities('reaper-off').capabilities.record.message!;
    await waitFor(() => expect(record().getAttribute('aria-disabled')).toBe('true'));
    expect(described(record())).toBe(reason);
    expect(record().getAttribute('aria-describedby')).toBe('brec-why');
    const start = vi.spyOn(client, 'recordStart');
    await userEvent.click(screen.getByText('space'));
    expect(notify).toHaveBeenCalledWith(reason);
    expect(start).not.toHaveBeenCalled();
  });

  it('one-chapter-one-track', async () => {
    show('reaper', 'none', { none: 'none' });
    await waitFor(() => expect(record().getAttribute('aria-disabled')).toBe('true'));
    expect(described(record())).toBe(REFUSALS.none);
    cleanup();
    show('reaper', 'many', { many: 'several' });
    await waitFor(() => expect(record().getAttribute('aria-disabled')).toBe('true'));
    expect(described(record())).toBe(REFUSALS.several);
    cleanup();
    show('reaper', 'gone', { gone: 'missing' });
    await waitFor(() => expect(record().getAttribute('aria-disabled')).toBe('true'));
    expect(described(record())).toBe(REFUSALS.missing);
    cleanup();
    show('reaper', 'one', { one: 'one' });
    await waitFor(() => expect(record().getAttribute('aria-disabled')).toBeNull());
    expect(document.getElementById('brec-why')).toBeNull();
  });

  it('a missing track is not called gone on the Record control while REAPER did not answer (#3416)', async () => {
    const api = {
      ...apiWithTracks({ gone: 'missing' }),
      tracksLive: async () => ({
        source: 'saved' as const,
        reason: 'not_running' as const,
        message: '',
        readAt: '2026-11-11T00:00:00Z',
        revision: '',
        project: { path: 'Book.rpp', tracks: [] },
      }),
    };
    render(<Booth chapterId="gone" notify={vi.fn()} />, {
      wrapper: ({ children }) => (
        <ApiProvider api={api}>
          <PortOverrides clients={{ daw: dawClientFor('reaper') }}>
            <ProjectTrackProviders projectFolder="project" enabled notify={() => {}}>
              {children}
            </ProjectTrackProviders>
          </PortOverrides>
        </ApiProvider>
      ),
    });
    await waitFor(() => expect(described(record())).toBe('Can’t tell whether the linked track is still there: REAPER did not answer'));
    expect(record().getAttribute('aria-disabled')).toBe('true');
  });

  it('the-built-in-recorder-needs-no-track', async () => {
    show('builtin', 'none', { none: 'none' });
    await waitFor(() => expect(record().getAttribute('aria-disabled')).toBeNull());
    expect(document.getElementById('brec-why')).toBeNull();
  });

  it('start-and-stop-go-through-the-daw-port', async () => {
    const { client } = show('reaper');
    const start = vi.spyOn(client, 'recordStart');
    const stop = vi.spyOn(client, 'recordStop');
    await waitFor(() => expect(record().getAttribute('aria-disabled')).toBeNull());
    expect(record().textContent).toBe('Record');
    await userEvent.click(record());
    expect(start).toHaveBeenCalledExactlyOnceWith('c1', undefined);
    await waitFor(() => expect(record().textContent).toBe('Stop'));
    skipStartGuard();
    await userEvent.click(record());
    expect(stop).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(record().textContent).toBe('Record'));
  });

  it('a refused start shows the refusal and changes nothing', async () => {
    const client = dawClientFor('reaper', ['other']);
    show('reaper', 'c1', {}, client);
    await waitFor(() => expect(record().getAttribute('aria-disabled')).toBeNull());
    await userEvent.click(record());
    await waitFor(() => expect(described(record())).toBe(REFUSALS.none));
    expect(record().textContent).toBe('Record');
  });
});

describe('recordCheck', () => {
  it('recordCheck-is-one-pure-selector', () => {
    const reaper = setupCapabilities('reaper');
    const state = { tracks: 'linked' as const, message: '' };
    expect(recordCheck(reaper, state)).toBeNull();
    expect(recordCheck(reaper, { tracks: 'unlinked', message: REFUSALS.none })).toEqual({ code: 'no_track', reason: REFUSALS.none });
    expect(recordCheck(reaper, { tracks: 'several', message: REFUSALS.several })).toEqual({ code: 'several_tracks', reason: REFUSALS.several });
    expect(recordCheck(reaper, { tracks: 'missing', message: REFUSALS.missing })).toEqual({ code: 'track_missing', reason: REFUSALS.missing });
    expect(recordCheck(setupCapabilities('audacity'), state)?.code).toBe('capability');
    expect(recordCheck(setupCapabilities('builtin'), { ...state, tracks: 'unlinked' })).toBeNull();
  });

  it('names no DAW in its sources', () => {
    const files = readdirSync(__dirname).filter((f) => /\.tsx?$/.test(f) && !/\.(test|stories)\.tsx?$/.test(f) && f !== 'fixtures.ts');
    expect(files).toContain('recordCheck.ts');
    for (const f of files) expect(readFileSync(join(__dirname, f), 'utf8'), f).not.toMatch(/REAPER|Audacity|built-in/);
  });
});

describe('SetupChip', () => {
  it('the-control-wording-comes-from-the-capability', () => {
    const { rerender } = render(<SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" />);
    expect(screen.getByRole('button').textContent).toBe('REAPER');
    rerender(<SetupChip capabilities={setupCapabilities('audacity')} standaloneName="Recorder" />);
    expect(screen.getByRole('button').textContent).toBe('Audacity');
    rerender(<SetupChip capabilities={setupCapabilities('builtin')} standaloneName="Recorder" />);
    expect(screen.getByRole('button').textContent).toBe('Recorder');
  });

  it('a tool the capability report is not about is not ready, whatever the report says of its own DAW', () => {
    // The report is the first DAW's and answering; the project's tool is another one: the report says nothing about that one, so no state is worded from it.
    const { rerender } = render(<SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" tool="Audacity" />);
    const chip = () => screen.getByRole('button');
    expect(chip().getAttribute('aria-label')).toBe('Recording setup: Audacity');
    expect(chip().getAttribute('style') ?? '').not.toContain('ok-soft');
    // The tool's own facts word its state: not answering, then answering.
    rerender(<SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" tool="Audacity" toolFacts={{ status: 'not_running' }} />);
    expect(chip().getAttribute('aria-label')).toBe('Recording setup: Audacity, not running');
    rerender(<SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" tool="Audacity" toolFacts={{ status: 'linked' }} />);
    expect(chip().getAttribute('aria-label')).toBe('Recording setup: Audacity');
    expect(chip().getAttribute('style') ?? '').toContain('ok-soft');
    // Answering is not linked: the words the header uses, never the green of a linked project.
    rerender(<SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" tool="Audacity" toolFacts={{ status: 'not_linked' }} />);
    expect(chip().getAttribute('aria-label')).toBe('Recording setup: Audacity, not linked');
    expect(chip().getAttribute('style') ?? '').not.toContain('ok-soft');
    rerender(<SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" tool="Audacity" toolFacts={{ status: 'wrong_project' }} />);
    expect(chip().getAttribute('aria-label')).toBe('Recording setup: Audacity, other project');
    expect(chip().getAttribute('style') ?? '').not.toContain('ok-soft');
  });

  it('a linked project of a tool with a link of its own still warns when another project is open or the setup has a problem', () => {
    const { rerender } = render(
      <SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" tool="Audacity" toolFacts={{ status: 'linked' }} otherProject />,
    );
    expect(screen.getByRole('button').getAttribute('style') ?? '').not.toContain('ok-soft');
    rerender(
      <SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" tool="Audacity" toolFacts={{ status: 'linked' }} problem="no_track" />,
    );
    expect(screen.getByRole('button').getAttribute('style') ?? '').not.toContain('ok-soft');
  });

  it('the state that needs one action (not linked) wears a different tone from the one that needs attention (not running)', () => {
    const { rerender } = render(
      <SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" tool="Audacity" toolFacts={{ status: 'not_linked' }} />,
    );
    const notLinked = screen.getByRole('button').getAttribute('style');
    rerender(<SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" tool="Audacity" toolFacts={{ status: 'not_running' }} />);
    expect(screen.getByRole('button').getAttribute('style')).not.toBe(notLinked);
  });

  it('a project of a tool whose own report says it is not running keeps "not running", and its link, not the held choice, words its tooltip', async () => {
    const caps = setupCapabilities('audacity');
    const { rerender } = render(
      <SetupChip capabilities={{ ...caps, reachable: false }} standaloneName="Recorder" tool="Audacity" toolFacts={{ status: 'not_running' }} />,
    );
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: Audacity, not running');
    rerender(
      <SetupChip
        capabilities={caps}
        standaloneName="Recorder"
        tool="Audacity"
        toolFacts={{ status: 'not_linked' }}
        choice={{
          hasProject: true,
          daw: 'Audacity',
          source: 'found',
          chosen: null,
          state: 'connected',
          reachable: true,
          linkedFile: 'Book.aup3',
          foundFiles: [],
          launcherAutoStart: false,
          options: [],
          starting: null,
          bridge: null,
        }}
      />,
    );
    await userEvent.hover(screen.getByRole('button'));
    expect((await screen.findByRole('tooltip')).textContent).toBe('Audacity not linked · Opens the Audio engine panel');
  });

  it('a tool the report is about is worded from the report: green and by its name', () => {
    render(<SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" tool="REAPER" />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: REAPER');
    expect(screen.getByRole('button').getAttribute('style') ?? '').toContain('ok-soft');
  });

  it('the report’s own sentence about its DAW is not worded for a tool it is not about', async () => {
    const caps = setupCapabilities('reaper');
    const unreachable = {
      ...caps,
      reachable: false,
      capabilities: { ...caps.capabilities, record: { ...caps.capabilities.record, message: 'The first DAW says no.' } },
    };
    render(<SetupChip capabilities={unreachable} standaloneName="Recorder" tool="Audacity" toolFacts={{ status: 'not_running' }} />);
    await userEvent.hover(screen.getByRole('button'));
    expect((await screen.findByRole('tooltip')).textContent).toBe('Audacity is not answering · Opens the Audio engine panel');
  });

  it('a linked project of a tool with a link of its own says so in the tooltip, whatever tool the report is about', async () => {
    render(<SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" tool="Audacity" toolFacts={{ status: 'linked' }} />);
    await userEvent.hover(screen.getByRole('button'));
    expect((await screen.findByRole('tooltip')).textContent).toBe('Audacity linked · Opens the Audio engine panel');
  });

  it('the report’s unsaved changes are claimed for a tool the report is about, with its own link or without', () => {
    const unsaved = { savedAt: '2026-09-26T08:40', unsavedChanges: true, playState: 'stopped' as const, playPosition: 0 };
    render(
      <SetupChip capabilities={setupCapabilities('audacity')} standaloneName="Recorder" project={unsaved} tool="Audacity" toolFacts={{ status: 'linked' }} />,
    );
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: Audacity, unsaved changes in the project');
  });

  it('unsaved changes of the report’s project are not claimed for a tool the report is not about', () => {
    const unsaved = { savedAt: '2026-09-26T08:40', unsavedChanges: true, playState: 'stopped' as const, playPosition: 0 };
    render(
      <SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" project={unsaved} tool="Audacity" toolFacts={{ status: 'linked' }} />,
    );
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: Audacity');
  });

  it('unsaved-changes-chip-text', async () => {
    const saved = { savedAt: '2026-09-26T08:40', unsavedChanges: false, playState: 'stopped' as const, playPosition: 0 };
    const { rerender } = render(<SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" project={saved} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: REAPER');
    rerender(<SetupChip capabilities={setupCapabilities('reaper')} standaloneName="Recorder" project={{ ...saved, unsavedChanges: true }} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: REAPER, unsaved changes in the project');
    await userEvent.hover(screen.getByRole('button'));
    expect((await screen.findByRole('tooltip')).textContent).toBe('REAPER linked · unsaved changes in the project · Opens the Audio engine panel');
  });
});

describe('SetupChip with the project DAW choice', () => {
  const base = {
    hasProject: true,
    daw: 'REAPER' as const,
    source: 'found' as const,
    chosen: null,
    reachable: false,
    linkedFile: null,
    foundFiles: ['Book.rpp'],
    launcherAutoStart: false,
    options: [],
    starting: null,
    bridge: null,
  };
  // Class guard (#3382 d): for a project whose tool has a link of its own, the chip is green exactly when that link says linked, whatever the report or the choice say.
  it.each(
    (['not_running', 'not_linked', 'wrong_project', 'linked'] as const).flatMap((status) =>
      (['reaper', 'audacity'] as const).flatMap((report) =>
        (['none', 'connected', 'not_linked', 'not_running'] as const).map((held) => [status, report, held] as const),
      ),
    ),
  )('link status %s, report %s, choice %s: ready only when the link says linked', (status, report, held) => {
    const choice = held === 'none' ? undefined : { ...base, daw: 'Audacity' as const, state: held, reachable: held === 'connected', linkedFile: 'Book.aup3' };
    render(
      <SetupChip capabilities={setupCapabilities(report)} standaloneName="Recorder" tool="Audacity" toolFacts={{ status }} {...(choice ? { choice } : {})} />,
    );
    const green = (screen.getByRole('button').getAttribute('style') ?? '').includes('ok-soft');
    expect(green).toBe(status === 'linked');
  });

  const tooltipOf = async () => {
    await userEvent.hover(screen.getByRole('button'));
    return (await screen.findByRole('tooltip')).textContent;
  };

  it('daw-chip-states: not linked, linked, not running and connected, each worded from the payload', async () => {
    const capabilities = setupCapabilities('reaper');
    const { rerender, unmount } = render(<SetupChip capabilities={capabilities} standaloneName="Recorder" choice={{ ...base, state: 'not_linked' }} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: REAPER, not linked');
    expect(screen.getByRole('button').textContent).toBe('REAPER · not linked');
    expect(await tooltipOf()).toBe('REAPER not linked · link Book.rpp · Opens the Audio engine panel');
    rerender(<SetupChip capabilities={capabilities} standaloneName="Recorder" choice={{ ...base, state: 'linked', linkedFile: 'Book.rpp' }} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: REAPER, not running');
    rerender(<SetupChip capabilities={capabilities} standaloneName="Recorder" choice={{ ...base, state: 'not_running', linkedFile: 'Book.rpp' }} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: REAPER, not running');
    unmount();
    render(
      <SetupChip capabilities={capabilities} standaloneName="Recorder" choice={{ ...base, state: 'connected', reachable: true, linkedFile: 'Book.rpp' }} />,
    );
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: REAPER');
    expect(await tooltipOf()).toBe('REAPER linked: Book.rpp · Opens the Audio engine panel');
  });

  it('connected to another project than the one linked here: the chip warns and says so, as the setup notice does (R4BO2-1)', async () => {
    render(
      <SetupChip
        capabilities={setupCapabilities('reaper')}
        standaloneName="Recorder"
        otherProject
        choice={{ ...base, state: 'connected', reachable: true, linkedFile: 'Book.rpp' }}
      />,
    );
    const chip = screen.getByRole('button');
    expect(chip.getAttribute('aria-label')).toBe('Recording setup: REAPER, other project');
    expect(chip.textContent).toBe('REAPER · other project');
    expect(chip.style.background).toBe('var(--warn-soft)');
    expect(await tooltipOf()).toBe('REAPER linked: Book.rpp · REAPER has a different project open · Opens the Audio engine panel');
  });

  it.each([
    ['no_track', 'no track', 'this chapter has no track to record on'],
    ['several_tracks', 'several tracks', 'this chapter is linked to several tracks'],
    ['track_missing', 'track missing', 'this chapter’s track is not in the project'],
    ['not_connected', 'not connected', 'REAPER is not connected to this app'],
    ['recording_elsewhere', 'recording elsewhere', 'REAPER is already recording a take this app did not start'],
    ['not_armed', 'not armed', 'no track is armed to record on'],
  ] as const)('connected, but %s: the chip warns and says so, as the Booth does', async (problem, words, sentence) => {
    render(
      <SetupChip
        capabilities={setupCapabilities('reaper')}
        standaloneName="Recorder"
        problem={problem}
        choice={{ ...base, state: 'connected', reachable: true, linkedFile: 'Book.rpp' }}
      />,
    );
    const chip = screen.getByRole('button');
    expect(chip.getAttribute('aria-label')).toBe(`Recording setup: REAPER, ${words}`);
    expect(chip.textContent).toBe(`REAPER · ${words}`);
    expect(chip.style.background).toBe('var(--warn-soft)');
    expect(await tooltipOf()).toBe(`REAPER linked: Book.rpp · ${sentence} · Opens the Audio engine panel`);
  });

  it.each([
    ['other_track', 'REAPER is recording on another track, so the Booth is not following it'],
    ['several_tracks', 'REAPER is recording with several tracks armed, so the Booth is not following it'],
    ['no_track_armed', 'REAPER is recording with no track armed, so the Booth is not following it'],
    ['no_project', 'REAPER is recording, and the Booth is not following it'],
    ['unread', 'REAPER is recording a take the Booth could not match to this chapter yet'],
  ] as const)('a take REAPER holds that the Booth does not follow (%s): the tooltip says why', async (notFollowed, sentence) => {
    render(
      <SetupChip
        capabilities={setupCapabilities('reaper')}
        standaloneName="Recorder"
        problem="recording_elsewhere"
        notFollowed={notFollowed}
        choice={{ ...base, state: 'connected', reachable: true, linkedFile: 'Book.rpp' }}
      />,
    );
    // With no project file linked the tooltip does not say "linked" (the chip's detail would contradict the reason).
    const opener = notFollowed === 'no_project' ? 'REAPER not linked' : 'REAPER linked: Book.rpp';
    expect(await tooltipOf()).toBe(`${opener} · ${sentence} · Opens the Audio engine panel`);
  });

  it('the app’s own recorder has no track, connection or arming to warn about', () => {
    render(<SetupChip capabilities={setupCapabilities('builtin')} standaloneName="Recorder" problem="no_track" />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: Recorder');
  });

  it('daw-chip-starting: the app opening REAPER says so, and a bridge problem is the host sentence in the tooltip', async () => {
    const capabilities = setupCapabilities('reaper');
    const starting = { ...base, state: 'starting' as const, linkedFile: 'Book.rpp', starting: { since: '2026-10-23T09:30:00Z' } };
    const { unmount } = render(<SetupChip capabilities={capabilities} standaloneName="Recorder" choice={starting} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Recording setup: REAPER, starting');
    expect(await tooltipOf()).toBe('REAPER linked: Book.rpp · opening REAPER, connecting on its own · Opens the Audio engine panel');
    unmount();
    const problem = 'The app opened REAPER, but REAPER’s bridge has not answered.';
    render(
      <SetupChip
        capabilities={capabilities}
        standaloneName="Recorder"
        choice={{ ...base, state: 'linked', linkedFile: 'Book.rpp', bridge: { installed: true, startsWithReaper: true, problem } }}
      />,
    );
    expect(await tooltipOf()).toContain(`not running · start it in the DAW · ${problem}`);
  });

  it('names the project choice even when the capability report names none, and the page name when it records in the app', () => {
    const { rerender } = render(<SetupChip capabilities={setupCapabilities('builtin')} standaloneName="Recorder" choice={{ ...base, state: 'connected' }} />);
    expect(screen.getByRole('button').textContent).toBe('REAPER');
    rerender(<SetupChip capabilities={setupCapabilities('builtin')} standaloneName="Recorder" choice={{ ...base, daw: 'Built-in', state: 'app' }} />);
    expect(screen.getByRole('button').textContent).toBe('Recorder');
  });
});

describe('useRecordControl', () => {
  it('reads-the-daw-project-state-and-again-after-a-take', async () => {
    const client = dawClientFor('reaper');
    const read = vi.spyOn(client, 'projectState');
    const { result } = renderHook(() => useRecordControl({ chapterId: 'c1', notify: vi.fn() }), { wrapper: wrapper(client) });
    await waitFor(() => expect(result.current.project?.savedAt).toBe('2026-09-26T08:40'));
    const before = read.mock.calls.length;
    await act(() => result.current.toggle());
    skipStartGuard();
    await act(() => result.current.toggle());
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(before));
  });

  it('no-silent-stop-hook: exposes recording and startedByApp and does not stop on unmount', async () => {
    const client = dawClientFor('reaper');
    const stop = vi.spyOn(client, 'recordStop');
    const { result, unmount } = renderHook(() => useRecordControl({ chapterId: 'c1', notify: vi.fn() }), { wrapper: wrapper(client) });
    await waitFor(() => expect(result.current.reason).toBe(''));
    expect(result.current).toMatchObject({ recording: false, startedByApp: true });
    await act(() => result.current.toggle());
    expect(result.current.recording).toBe(true);
    unmount();
    expect(stop).not.toHaveBeenCalled();
  });
});

describe('the main button in Cold read mode', () => {
  it("reads Cold read in the cold tone with a hint that says nothing is recorded (the keys come from the page's keymap), then Stop while it listens, and ignores Record's reasons", async () => {
    const toggle = vi.fn(async () => {});
    const { rerender } = render(
      <RecordControl control={{ recording: false, disabled: true, reason: 'The recorder is not running', toggle }} cold={{ mode: true, on: false }} />,
    );
    const button = screen.getByRole('button', { name: 'Cold read' });
    expect(button.className).toContain('border-[var(--info)]');
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(button.getAttribute('aria-describedby')).toBeNull();
    await userEvent.hover(button);
    expect((await screen.findAllByText(/Start a cold read\. Nothing is recorded/)).length).toBeGreaterThan(0);
    rerender(<RecordControl control={{ recording: false, disabled: true, reason: 'x', toggle }} cold={{ mode: true, on: true }} />);
    expect(screen.getByRole('button', { name: 'Stop' }).className).toContain('border-[var(--info)]');
    rerender(<RecordControl control={{ recording: false, disabled: false, reason: '', toggle }} cold={{ mode: false, on: false }} />);
    expect(screen.getByRole('button', { name: 'Record' }).className).toContain('bg-[var(--accent)]');
  });
});

describe('the Booth notice for a link that could not be checked (#3416)', () => {
  it('stays shut until the narrator presses, then says why and that Record waits', async () => {
    resetOpenOnce();
    const unchecked = { label: 'Can’t tell', why: 'REAPER did not answer', step: 'Open the project in REAPER to check' };
    const notice = (asked: number) => (
      <ChapterLinkNotice
        chapterId="c1"
        chapterName="Chapter 1"
        dawName="REAPER"
        state="missing"
        unchecked={unchecked}
        asked={asked}
        onLinked={() => {}}
        onCheckAgain={() => {}}
      />
    );
    const api = {
      ...apiWithTracks({}),
      tracksLive: async () => ({
        source: 'saved' as const,
        reason: 'not_running' as const,
        message: '',
        readAt: '2026-11-11T00:00:00Z',
        revision: '',
        project: { path: 'Book.rpp', tracks: [] },
      }),
    };
    const view = render(notice(0), {
      wrapper: ({ children }) => (
        <ApiProvider api={api}>
          <PortOverrides clients={{ daw: dawClientFor('reaper') }}>
            <ProjectTrackProviders projectFolder="project" enabled notify={() => {}}>
              {children}
            </ProjectTrackProviders>
          </PortOverrides>
        </ApiProvider>
      ),
    });
    await screen.findByRole('button', { name: 'Can’t tell. Show details' });
    expect(screen.queryByRole('dialog')).toBeNull();
    view.rerender(notice(1));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain(
      'Can’t tell whether the linked track is still there: REAPER did not answer. Record waits. Open the project in REAPER to check, or choose another track.',
    );
  });
});
