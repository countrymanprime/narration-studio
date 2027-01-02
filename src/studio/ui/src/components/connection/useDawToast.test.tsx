// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DawCapabilities } from '../../api/contracts/daw';
import { DAW_SETUPS } from '../../fixtures/daw';
import type { DawSession, DawSessionState } from '../../daw/dawSession';
import { DawSessionContext } from '../../daw/useDawSession';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import { createOverlayService } from '../../overlay/overlayService';
import { useDawAwayTracker } from './useDawAwayTracker';
import { noteAnswered, useDawToast, useHoldDawDialog } from './useDawToast';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const CONNECTING = 'Connecting to REAPER…';
const OFF = 'REAPER is not connected.';

function Probe({ off, final, dialog = false, details = true }: { off: string | null; final: boolean; dialog?: boolean; details?: boolean }) {
  useDawToast(off, final, details ? () => undefined : null, dialog);
  return null;
}

function setup() {
  vi.useFakeTimers();
  const service = createOverlayService();
  const texts = () => service.getSnapshot().toasts.map((toast) => toast.text);
  const view = (props: { off: string | null; final: boolean; dialog?: boolean; details?: boolean } | null) => (
    <OverlayProvider service={service}>{props ? <Probe {...props} /> : null}</OverlayProvider>
  );
  const wait = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  return { service, texts, view, wait };
}

describe('the DAW toast (#4060)', () => {
  it('does not step "not connected" back to "Connecting…" when the grace starts again (a project switch is not a DAW event)', async () => {
    const { texts, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: CONNECTING, final: false }));
    await wait(1_200);
    expect(texts()).toEqual([CONNECTING]);
    page.rerender(view({ off: OFF, final: true }));
    await wait(1_200);
    expect(texts()).toEqual([OFF]);
    page.rerender(view({ off: CONNECTING, final: false }));
    await wait(3_000);
    expect(texts()).toEqual([OFF]);
  });

  it('says nothing once the last page that says the state is gone, even for a word that was waiting out the settle time', async () => {
    const { texts, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: OFF, final: true }));
    await wait(400);
    page.rerender(view(null));
    await wait(3_000);
    expect(texts()).toEqual([]);
  });

  it('an answer drops the word and the "connected" waiting to be said; the next drop is said once it holds', async () => {
    const { service, texts, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: OFF, final: true }));
    await wait(3_000);
    act(() => {
      noteAnswered(service, 'REAPER');
    });
    page.rerender(view({ off: null, final: false }));
    await wait(100);
    page.rerender(view({ off: OFF, final: true }));
    await wait(500);
    expect(texts()).toEqual([]);
    await wait(700);
    expect(texts()).toEqual([OFF]);
  });

  it('removes "connected" the instant the DAW drops again, and the new word still settles for a second', async () => {
    const { service, texts, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: OFF, final: true }));
    await wait(1_200);
    expect(texts()).toEqual([OFF]);
    act(() => {
      noteAnswered(service, 'REAPER');
    });
    page.rerender(view({ off: null, final: false }));
    await wait(1_200);
    expect(texts()).toEqual(['REAPER is connected.']);
    page.rerender(view({ off: OFF, final: true }));
    await wait(10);
    expect(texts()).toEqual([]);
    await wait(1_200);
    expect(texts()).toEqual([OFF]);
  });

  it('a word waiting out its settle time is dropped when the state goes back to the word already said within the second', async () => {
    const { texts, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: CONNECTING, final: false }));
    await wait(1_200);
    expect(texts()).toEqual([CONNECTING]);
    page.rerender(view({ off: OFF, final: true }));
    await wait(300);
    page.rerender(view({ off: CONNECTING, final: false }));
    await wait(2_000);
    expect(texts()).toEqual([CONNECTING]);
  });

  // The narrator closes the dialog that opened by itself before the final word has held its settle time: closing says the toast with its button, and the word that was still
  // settling must not say the identical toast again a moment later, which would swap the button for a new one under a press in progress (#4292).
  it('the word that settles after the dialog was closed does not replace the toast the close already said with its button', async () => {
    const { service, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: OFF, final: true, dialog: true }));
    await wait(300);
    page.rerender(view({ off: OFF, final: true, dialog: false }));
    await wait(10);
    const said = service.getSnapshot().toasts.filter((toast) => toast.topic === 'daw-connection');
    expect(said.map((toast) => [toast.text, toast.action?.label])).toEqual([[OFF, 'Show details']]);
    await wait(1_200);
    const after = service.getSnapshot().toasts.filter((toast) => toast.topic === 'daw-connection');
    expect(after.map((toast) => toast.id)).toEqual(said.map((toast) => toast.id));
  });

  it('the word that settles says the toast again when the one on screen has a button that is no longer on offer (the page lost its dialog)', async () => {
    const { service, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: OFF, final: true, dialog: true }));
    await wait(300);
    page.rerender(view({ off: OFF, final: true, dialog: false }));
    await wait(10);
    expect(service.getSnapshot().toasts.map((toast) => toast.action?.label)).toEqual(['Show details']);
    page.rerender(view({ off: OFF, final: true, dialog: false, details: false }));
    await wait(1_200);
    expect(service.getSnapshot().toasts.map((toast) => [toast.text, toast.action?.label])).toEqual([[OFF, undefined]]);
  });

  it('the word that settles says the toast when the one the close said was dismissed meanwhile', async () => {
    const { service, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: OFF, final: true, dialog: true }));
    await wait(300);
    page.rerender(view({ off: OFF, final: true, dialog: false }));
    await wait(10);
    act(() => service.dismissTopic('daw-connection'));
    expect(service.getSnapshot().toasts).toEqual([]);
    await wait(1_200);
    expect(service.getSnapshot().toasts.map((toast) => [toast.text, toast.action?.label])).toEqual([[OFF, 'Show details']]);
  });

  it('a page reached while the same toast is up and under 12 s old does not say it again (the same toast stays)', async () => {
    const { service, view, wait } = setup();
    const page = render(view({ off: OFF, final: true }));
    await wait(10);
    const id = service.getSnapshot().toasts[0]!.id;
    page.rerender(view(null));
    page.rerender(view({ off: OFF, final: true }));
    await wait(10);
    expect(service.getSnapshot().toasts[0]!.id).toBe(id);
  });

  it('a page reached more than 12 s after the sentence was said says it again, though a toast on the topic still stands', async () => {
    const { service, view, wait } = setup();
    const page = render(view({ off: OFF, final: true }));
    await wait(10);
    const id = service.getSnapshot().toasts[0]!.id;
    page.rerender(view(null));
    await wait(13_000);
    // A toast on the topic still stands (raised again from outside, without touching what was said and when).
    service.toast(OFF, { topic: 'daw-connection', action: { label: 'Show details', onAction: () => undefined }, durationMs: 60_000 });
    const kept = service.getSnapshot().toasts[0]!.id;
    expect(kept).not.toBe(id);
    page.rerender(view({ off: OFF, final: true }));
    await wait(10);
    expect(service.getSnapshot().toasts[0]!.id).not.toBe(kept);
  });

  it('says no "connected" when the loss was told but the page that said it left long before the DAW answered', async () => {
    const { service, texts, view, wait } = setup();
    const page = render(view({ off: OFF, final: true }));
    await wait(10);
    page.rerender(view(null));
    await wait(3_000);
    act(() => {
      noteAnswered(service, 'REAPER');
    });
    await wait(2_000);
    expect(texts()).toEqual([]);
  });
});

describe('the app tracker (#4060)', () => {
  function Tracker() {
    useDawAwayTracker();
    return null;
  }
  const stateWith = (caps: DawCapabilities | null): DawSessionState =>
    ({ caps, capsCheckedAt: null, capsHeardAt: null, capsReadFailed: false, capsError: '', choice: undefined, offSince: null }) as unknown as DawSessionState;

  it("a 'connected' still waiting out its settle is dropped when the DAW drops again with no page mounted", async () => {
    const { service, texts, view, wait } = setup();
    const page = render(view({ off: OFF, final: true }));
    await wait(10);
    expect(texts()).toEqual([OFF]);
    // The DAW answers; the narrator leaves for a page that says nothing about the DAW within the second, so "connected" is still waiting.
    act(() => {
      noteAnswered(service, 'REAPER');
    });
    page.rerender(view(null));
    await wait(100);
    // The DAW drops again: only the app's tracker is mounted.
    const dropped = stateWith(structuredClone(DAW_SETUPS['reaper-off']));
    const session = {
      getState: () => dropped,
      subscribe: () => () => undefined,
      checkConnection: async () => undefined,
      takeCapabilities: () => undefined,
    } as unknown as DawSession;
    render(
      <DawSessionContext.Provider value={session}>
        <OverlayProvider service={service}>
          <Tracker />
        </OverlayProvider>
      </DawSessionContext.Provider>,
    );
    await wait(2_000);
    expect(service.getSnapshot().toasts.filter((toast) => toast.topic === 'daw-connection')).toEqual([]);
  });

  it('does not take a DAW that has not been heard from (no read yet, or the session stopped) for one that answered', async () => {
    const { service, texts, wait } = setup();
    let state = stateWith(structuredClone(DAW_SETUPS['reaper-off']));
    const listeners = new Set<() => void>();
    const session = {
      getState: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      checkConnection: async () => undefined,
      takeCapabilities: () => undefined,
    } as unknown as DawSession;
    const tree = (
      <DawSessionContext.Provider value={session}>
        <OverlayProvider service={service}>
          <Tracker />
          <Probe off={OFF} final />
        </OverlayProvider>
      </DawSessionContext.Provider>
    );
    render(tree);
    await wait(10);
    expect(texts()).toEqual([OFF]);
    state = stateWith(null);
    await act(async () => {
      for (const listener of listeners) listener();
    });
    await wait(2_000);
    expect(texts()).toEqual([OFF]);
  });
});

describe('a press refused because the DAW is off (#5046, #5053)', () => {
  const REFUSED = 'REAPER is not connected to this app.';
  const off = { tone: 'error' as const, code: 'daw_off' };

  function Page({ open, dialog = false, reading = false }: { open: () => void; dialog?: boolean; reading?: boolean }) {
    useHoldDawDialog(reading);
    useDawToast(OFF, true, open, dialog);
    return null;
  }

  function page(props: { dialog?: boolean; reading?: boolean } = {}) {
    const service = createOverlayService();
    const open = vi.fn();
    const view = render(
      <OverlayProvider service={service}>
        <Page open={open} {...props} />
      </OverlayProvider>,
    );
    const errors = () => service.getSnapshot().toasts.filter((toast) => toast.tone === 'error');
    return { service, open, view, errors };
  }

  it('opens the dialog in place of the message', () => {
    const { service, open, errors } = page();
    act(() => service.toast(REFUSED, off));
    expect(open).toHaveBeenCalledTimes(1);
    expect(errors()).toEqual([]);
  });

  it.each([
    ['a failure that carries no code', { tone: 'error' as const }],
    ['another refusal', { tone: 'error' as const, code: 'recording' }],
  ])('only says %s', (_name, options) => {
    const { service, open, errors } = page();
    act(() => service.toast(REFUSED, options));
    expect(open).not.toHaveBeenCalled();
    expect(errors().map((toast) => [toast.text, toast.action])).toEqual([[REFUSED, undefined]]);
  });

  it.each([
    ['typing', () => document.body.appendChild(document.createElement('textarea'))],
    [
      'another question',
      () => {
        const question = document.body.appendChild(document.createElement('div'));
        question.setAttribute('role', 'alertdialog');
        question.tabIndex = -1;
        return question;
      },
    ],
  ])('only says it, with no button, over %s', (_name, make) => {
    const { service, open, errors } = page();
    const over = make();
    over.focus();
    act(() => service.toast(REFUSED, off));
    expect(open).not.toHaveBeenCalled();
    expect(errors().map((toast) => toast.action)).toEqual([undefined]);
    over.remove();
  });

  it('only says it while the text is being read (a take or a cold read)', () => {
    const { service, open, errors } = page({ reading: true });
    act(() => service.toast(REFUSED, off));
    expect(open).not.toHaveBeenCalled();
    expect(errors()).toHaveLength(1);
  });

  it('says nothing beside a dialog that is already up', () => {
    const { service, open, errors } = page({ dialog: true });
    act(() => service.toast(REFUSED, off));
    expect(open).not.toHaveBeenCalled();
    expect(errors()).toEqual([]);
  });

  it('is only said once no page has the dialog', () => {
    const { service, open, view, errors } = page();
    view.unmount();
    act(() => service.toast(REFUSED, off));
    expect(open).not.toHaveBeenCalled();
    expect(errors()).toHaveLength(1);
  });
});

describe('a press while a word about the state is still waiting to be said', () => {
  it('opens the dialog, and the waiting word does not then stand beside it (one press, one dialog)', async () => {
    const { service, texts, view, wait } = setup();
    const page = render(view({ off: null, final: false }));
    page.rerender(view({ off: CONNECTING, final: false }));
    await wait(1_200);
    page.rerender(view({ off: OFF, final: true }));
    await wait(400);
    act(() => service.toast('REAPER is not connected to this app.', { tone: 'error', code: 'daw_off' }));
    page.rerender(view({ off: OFF, final: true, dialog: true }));
    await wait(3_000);
    expect(texts()).toEqual([]);
  });
});
