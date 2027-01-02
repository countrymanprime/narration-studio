// @vitest-environment jsdom
// #3409: a listening session the host would not stop keeps the microphone open. The Booth sends the stop once more, and says it once if that is refused
// too, with no button: the app sends it again by itself (#5046).
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import type { TeleprompterEvent } from '../../../api/contracts/teleprompter';
import { createOverlayService } from '../../../overlay/overlayService';
import type { NarrationApi, TeleprompterState } from '../../../types';
import { forgetListeningClaims } from '../listening/listeningClaims';
import { forgetAppTake, STOP_GUARD_MS } from '../record/useRecordControl';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

// The stop is retried after 1.5 s and the way out waits longer: the tests step a fake clock past those limits and wait for none of them.
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  forgetAppTake();
  forgetListeningClaims();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  window.localStorage.clear();
});

/** `waitFor` on the fake clock: steps the time until the assertion holds, and fails with the assertion's own message once `ms` have passed. */
async function onTheClock(assertion: () => void, ms: number) {
  for (let passed = 0; passed < ms; passed += 50) {
    try {
      return assertion();
    } catch {
      await act(() => vi.advanceTimersByTimeAsync(50));
    }
  }
  assertion();
}

const IDLE: TeleprompterState = { phase: 'idle', message: '', engine: null, chapter: null, paused: false, coldRead: false, script: null, position: null };
const SCRIPT: TeleprompterEvent = {
  type: 'script',
  chapter: { id: 'c1', title: 'Chapter One' },
  tokens: 36,
  spans: [
    { kind: 'title', id: 'c1', index: null, start: 0, count: 2 },
    { kind: 'paragraph', id: 'p1', index: 0, start: 2, count: 11 },
    { kind: 'paragraph', id: 'p2', index: 1, start: 13, count: 13 },
    { kind: 'paragraph', id: 'p3', index: 2, start: 26, count: 10 },
  ],
};

/** A stop the host takes after this long (a test sets it once the refusals are over). */
const stopDelay = { ms: 0, refuse: false };
/** How the host answers a read of its state: at once, never, or only when the test lets it (with the state as it was when asked). */
const stateRead: { mode: 'now' | 'hang' | 'late'; release: () => void } = { mode: 'now', release: () => {} };
afterEach(() => {
  stateRead.mode = 'now';
  stateRead.release = () => {};
});
afterEach(() => Object.assign(stopDelay, { ms: 0, refuse: false }));

/** A host whose stop is refused for the first `refusals` calls, as a host busy with its sidecar's exit is. */
function mountBooth(refusals: number, shared?: ReturnType<typeof createOverlayService>) {
  let state: TeleprompterState = IDLE;
  const states = new Set<(next: TeleprompterState) => void>();
  const events = new Set<(event: TeleprompterEvent) => void>();
  const publish = (next: Partial<TeleprompterState>) => {
    state = { ...state, ...next };
    states.forEach((listener) => listener(state));
  };
  let refused = 0;
  const teleprompterStart = vi.fn(async (options: { coldRead?: boolean }) => {
    publish({ phase: 'starting', chapter: 'c1', engine: 'whisper', coldRead: Boolean(options.coldRead) });
    publish({ phase: 'running' });
    events.forEach((listener) => listener(SCRIPT));
    return { status: 'started' as const };
  });
  const teleprompterStop = vi.fn(async () => {
    if (refused < refusals) {
      refused += 1;
      throw new Error('the host is busy');
    }
    if (stopDelay.ms) await new Promise((resolve) => setTimeout(resolve, stopDelay.ms));
    if (stopDelay.refuse) throw new Error('the host is busy');
    publish({ phase: 'stopped' });
  });
  const overlay = shared ?? createOverlayService();
  const daw = dawFor('reaper');
  const transport = new Set<(next: { recording: boolean }) => void>();
  // What the DAW holds: a take the test pushes is one every read of the project then agrees with.
  let held = false;
  const projectState = daw.projectState.bind(daw);
  daw.projectState = (async () => ({ ...(await projectState()), ...(held ? { playState: 'recording' as const } : {}) })) as typeof daw.projectState;
  daw.subscribeTransport = ((listener: (next: { recording: boolean }) => void) => {
    transport.add(listener);
    return () => transport.delete(listener);
  }) as unknown as typeof daw.subscribeTransport;
  const host: Partial<NarrationApi> = {
    // As the host answers: a DAW that records says so to the lane read too.
    readAloudReaperState: async (id) => {
      const lane = await pageApi().readAloudReaperState(id);
      return held ? { ...lane, status: 'recording_elsewhere', playing: true, recording: true } : lane;
    },
    teleprompterStart,
    teleprompterStop,
    teleprompterSaveFlags: async () => [],
    teleprompterState: () => {
      if (stateRead.mode === 'hang') return new Promise<TeleprompterState>(() => {});
      if (stateRead.mode === 'late') {
        const asked = state;
        return new Promise<TeleprompterState>((resolve) => (stateRead.release = () => resolve(asked)));
      }
      return Promise.resolve(state);
    },
    subscribeTeleprompterState: (listener: (next: TeleprompterState) => void) => {
      states.add(listener);
      return () => states.delete(listener);
    },
    subscribeTeleprompterEvent: (listener: (event: TeleprompterEvent) => void) => {
      events.add(listener);
      return () => events.delete(listener);
    },
  };
  const api = pageApi({ passageMapRecordRun: async () => [], ...host });
  const view = render(
    <BoothHost api={api} daw={daw} journal={newJournal()} overlay={overlay}>
      <BoothNextPage hasManuscript navigate={vi.fn()} />
    </BoothHost>,
  );
  return {
    view,
    overlay,
    daw,
    phase: () => state.phase,
    listenerCount: () => states.size,
    teleprompterStop,
    refuseNext: (count: number) => (refused = refusals - count),
    publish,
    teleprompterStart,
    pushTransport: (next: { recording: boolean }) => {
      held = next.recording;
      transport.forEach((listener) => listener(next));
    },
  };
}

const main = () => document.getElementById('brec') as HTMLButtonElement;
const ready = async () => {
  await screen.findByText('Nobody', { exact: false });
  await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
};
const chooseCold = async () => {
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
  const group = await screen.findByRole('radiogroup', { name: 'Main button' });
  await act(async () => void fireEvent.click(within(group).getByRole('radio', { name: 'Cold read' })));
  await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' }));
  await waitFor(() => expect(screen.queryByRole('radiogroup', { name: 'Main button' })).toBeNull());
};
/** Starts a cold read and presses its Stop. */
async function coldReadThenStop() {
  await ready();
  await chooseCold();
  await act(async () => void fireEvent.click(main()));
  await waitFor(() => expect(main().textContent).toBe('Stop'));
  await act(async () => void fireEvent.click(main()));
}
const SENTENCE = /Listening did not stop, so the microphone may still be open/;
const toasts = (page: ReturnType<typeof mountBooth>) => page.overlay.getSnapshot().toasts.filter((toast) => SENTENCE.test(toast.text));
/** Left with the session still open: no sentence follows the narrator (the header's mark shows it, `RunningMark`). */
const leftOpen = (page: ReturnType<typeof mountBooth>) => {
  expect(page.phase()).toBe('running');
  expect(toasts(page)).toHaveLength(0);
};

describe('a listening stop the host refuses', () => {
  it('is sent once more and nothing is said when the second is taken', async () => {
    const page = mountBooth(1);
    await coldReadThenStop();
    await onTheClock(() => expect(page.teleprompterStop).toHaveBeenCalledTimes(2), 4000);
    expect(toasts(page)).toHaveLength(0);
  });

  it('is said once, with no button, when the second is refused too, and the app stops it by itself', async () => {
    const page = mountBooth(2);
    await coldReadThenStop();
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 4000);
    expect(page.teleprompterStop).toHaveBeenCalledTimes(2);
    const [toast] = toasts(page);
    expect(toast.tone).toBe('error');
    expect(toast.text).not.toMatch(/host is busy/);
    expect(toast.action).toBeUndefined();
    const topicTexts = () =>
      page.overlay
        .getSnapshot()
        .toasts.filter((item) => item.topic === 'booth-listening-stop-failed')
        .map((item) => item.text);
    // Never nothing in between, so the app's own try does not read as a flicker or a false success.
    const seen: string[][] = [];
    page.overlay.subscribe(() => seen.push(topicTexts()));
    await act(() => vi.advanceTimersByTimeAsync(2500));
    expect(page.teleprompterStop).toHaveBeenCalledTimes(3);
    expect(topicTexts()).toEqual(['Listening stopped.']);
    expect(seen.filter((texts) => texts.length === 0)).toEqual([]);
  });

  it('goes on trying, and says it only once', async () => {
    const page = mountBooth(99);
    const raised = vi.spyOn(page.overlay, 'toast');
    await coldReadThenStop();
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 4000);
    for (let i = 0; i < 70; i += 1) await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(page.teleprompterStop.mock.calls.length).toBeGreaterThanOrEqual(6);
    expect(raised.mock.calls.filter(([text]) => SENTENCE.test(text))).toHaveLength(1);
  }, 25_000);

  it('takes the sentence down when the Booth that said it is left, and it tries nothing more after the way out', async () => {
    const page = mountBooth(2);
    await coldReadThenStop();
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 4000);
    page.view.unmount();
    expect(toasts(page)).toHaveLength(0);
    // The way out sends its own stop(s).
    await act(() => vi.advanceTimersByTimeAsync(2500));
    const calls = page.teleprompterStop.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(70_000));
    expect(page.teleprompterStop).toHaveBeenCalledTimes(calls);
  });

  it('tries the stop once more on the way out, and says nothing on the next page, when the Booth is left with the sentence up', async () => {
    const page = mountBooth(9);
    await coldReadThenStop();
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 4000);
    expect(toasts(page)[0].durationMs).toBe(60_000);
    const calls = page.teleprompterStop.mock.calls.length;
    page.view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(3500));
    expect(page.teleprompterStop.mock.calls.length).toBeGreaterThanOrEqual(calls + 2);
    leftOpen(page);
    expect(page.listenerCount()).toBe(0);
  });

  it('retries the stop of "Stop and leave" (Escape on a cold read) after the page is gone, and ends the session when it is taken', async () => {
    for (const [refusals, open] of [
      [9, true],
      [0, false],
    ] as const) {
      cleanup();
      window.sessionStorage.clear(); // a Booth opened on a fresh run: Record, not the Cold read the last one chose
      forgetListeningClaims();
      const page = mountBooth(refusals);
      await ready();
      await chooseCold();
      await act(async () => void fireEvent.click(main()));
      await waitFor(() => expect(main().textContent).toBe('Stop'));
      await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
      await waitFor(() => expect(page.teleprompterStop).toHaveBeenCalled());
      page.view.unmount();
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(toasts(page)).toHaveLength(0);
      expect(page.phase() === 'running').toBe(open);
      if (open) expect(page.teleprompterStop.mock.calls.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('retries the listening stop of a take left with "Stop and leave", and says nothing on the next page when every stop is refused', async () => {
    for (const [refusals, open] of [
      [9, true],
      [0, false],
    ] as const) {
      cleanup();
      window.sessionStorage.clear(); // a Booth opened on a fresh run: Record, not the Cold read the last one chose
      forgetListeningClaims();
      forgetAppTake();
      const page = mountBooth(refusals);
      await ready();
      await act(async () => void fireEvent.click(main()));
      await waitFor(() => expect(main().textContent).toBe('Stop'));
      await act(() => vi.advanceTimersByTimeAsync(1500));
      await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
      const question = await waitFor(() => {
        const dialog = page.overlay.getSnapshot().dialogs[0];
        expect(dialog).toBeTruthy();
        return dialog;
      });
      await act(async () => {
        if (question.kind === 'confirm') question.answer(true);
      });
      await onTheClock(() => expect(page.teleprompterStop).toHaveBeenCalled(), 5000);
      page.view.unmount();
      await act(() => vi.advanceTimersByTimeAsync(3500));
      expect(toasts(page)).toHaveLength(0);
      expect(page.phase() === 'running').toBe(open);
      // The leave's own stop is retried after the page is gone.
      if (open) expect(page.teleprompterStop.mock.calls.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('says nothing on the next page when the narrator, after a refused "Stop and leave" and "Keep recording", ends the take and then leaves', async () => {
    const page = mountBooth(99);
    const real = page.daw.recordStop.bind(page.daw);
    let refuse = true;
    page.daw.recordStop = (async (...args: Parameters<typeof real>) => {
      if (refuse) {
        refuse = false;
        return { ok: false, changed: false, message: 'REAPER is busy', undoSteps: 0, refused: 'REAPER is busy' };
      }
      return real(...args);
    }) as typeof page.daw.recordStop;
    await ready();
    await act(async () => void fireEvent.click(main()));
    await waitFor(() => expect(main().textContent).toBe('Stop'));
    await act(() => vi.advanceTimersByTimeAsync(1500));
    const answer = async (yes: boolean) => {
      const dialog = await waitFor(() => {
        const entry = page.overlay.getSnapshot().dialogs[0];
        expect(entry).toBeTruthy();
        return entry;
      });
      await act(async () => {
        if (dialog.kind === 'confirm') dialog.answer(yes);
      });
    };
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    await answer(true);
    // The DAW refused: "Could not stop the take"; the narrator keeps recording.
    await waitFor(() =>
      expect(page.overlay.getSnapshot().dialogs[0]?.kind === 'confirm' && page.overlay.getSnapshot().dialogs[0].spec.title).toBe('Could not stop the take'),
    );
    await answer(false);
    // The narrator ends the take themselves; the listening stop is refused twice and the sentence shows.
    await act(async () => void fireEvent.click(main()));
    await onTheClock(() => expect(toasts(page).length).toBeGreaterThan(0), 6000);
    page.view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(3500));
    leftOpen(page);
  });

  it('sends no stop at all when the host ended the session and another started in the same moment the Booth was left with the sentence up', async () => {
    const page = mountBooth(99);
    await coldReadThenStop();
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 4000);
    const calls = page.teleprompterStop.mock.calls.length;
    act(() => {
      page.publish({ phase: 'stopped' });
      page.publish({ phase: 'running' });
      page.view.unmount();
    });
    await act(() => vi.advanceTimersByTimeAsync(3500));
    expect(page.teleprompterStop).toHaveBeenCalledTimes(calls);
  });

  it('a state read that never answers at the leave still sends the stop', async () => {
    const page = mountBooth(99);
    await coldReadThenStop();
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 4000);
    const calls = page.teleprompterStop.mock.calls.length;
    stateRead.mode = 'hang';
    page.view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    // Both stops of the way out were sent although neither look at the host was ever answered.
    expect(page.teleprompterStop.mock.calls.length).toBeGreaterThanOrEqual(calls + 2);
  }, 25_000);

  it("the session ends and a new one starts while the leave's state read is out: no stop is sent", async () => {
    const page = mountBooth(99);
    await coldReadThenStop();
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 4000);
    stateRead.mode = 'late';
    page.view.unmount();
    // What the page's own release sent at the moment it went (the session was still the old one then) is not counted.
    const calls = page.teleprompterStop.mock.calls.length;
    // While the read is out the old session ends and another starts; the read then answers with the host as it was (the old session, running).
    await act(async () => {
      page.publish({ phase: 'stopped' });
      page.publish({ phase: 'starting' });
      page.publish({ phase: 'running' });
    });
    await act(async () => {
      stateRead.release();
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(page.teleprompterStop).toHaveBeenCalledTimes(calls);
  }, 15_000);

  it('takes the sentence down when the next press starts listening, and tries to stop nothing then', async () => {
    const page = mountBooth(2);
    await coldReadThenStop();
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 4000);
    await act(async () => void fireEvent.click(main()));
    await waitFor(() => expect(toasts(page)).toHaveLength(0));
    const calls = page.teleprompterStop.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(page.teleprompterStop).toHaveBeenCalledTimes(calls);
  });

  // Since #3633 a Record pressed within STOP_GUARD_MS of a stop is the echo of that Stop and is ignored, so this press comes just after the guard's window.
  it('does not stop the session a take joined just after the stop guard, after the refused stop (no claim held, no start made)', async () => {
    const page = mountBooth(1);
    await ready();
    await act(async () => void fireEvent.click(main()));
    await waitFor(() => expect(main().textContent).toBe('Stop'));
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await act(async () => void fireEvent.click(main()));
    await waitFor(() => expect(page.teleprompterStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(main().textContent).toMatch(/Record|Stop/));
    await act(() => vi.advanceTimersByTimeAsync(STOP_GUARD_MS + 50));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Record$/ })));
    const starts = page.teleprompterStart.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(2500));
    // The press joined the running session (no new start) and the automatic retry was not sent under it.
    expect(page.teleprompterStart).toHaveBeenCalledTimes(starts);
    expect(page.teleprompterStop).toHaveBeenCalledTimes(1);
    expect(toasts(page)).toHaveLength(0);
  });

  it('a sentence of an earlier Booth goes when that Booth is left, and that Booth tries nothing on a later session', async () => {
    const page = mountBooth(2);
    await coldReadThenStop();
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 4000);
    page.view.unmount();
    await act(async () => void page.publish({ phase: 'stopped' }));
    expect(toasts(page)).toHaveLength(0);
    const calls = page.teleprompterStop.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(70_000));
    expect(page.teleprompterStop).toHaveBeenCalledTimes(calls);
  });

  it("a take the DAW begins elsewhere is not the Booth's: Record says so, and the sentence stays for the session that is still open", async () => {
    const page = mountBooth(2);
    await ready();
    await act(async () => void fireEvent.click(main()));
    await waitFor(() => expect(main().textContent).toBe('Stop'));
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await act(async () => void fireEvent.click(main()));
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 5000);
    await act(async () => page.pushTransport({ recording: true }));
    // The page did not adopt it (no Stop button): the take is REAPER's own, the Booth follows nothing, and the open microphone is still the Booth's to close.
    await waitFor(() => expect(document.body.textContent).toMatch(/already recording/i));
    expect(main().textContent).toBe('Record');
    expect(toasts(page)).toHaveLength(1);
  });

  it('says nothing when the Booth is left while the stop is refused (the release is unknown, not failed)', async () => {
    const page = mountBooth(2);
    await coldReadThenStop();
    await waitFor(() => expect(page.teleprompterStop).toHaveBeenCalledTimes(1));
    page.view.unmount();
    // Leaving may send a stop of its own; whatever it sends is not sent again, and its refusal is not said.
    await act(() => vi.advanceTimersByTimeAsync(100));
    const afterLeaving = page.teleprompterStop.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(2200));
    expect(page.teleprompterStop).toHaveBeenCalledTimes(afterLeaving);
    expect(toasts(page)).toHaveLength(0);
  });
});

/** Records a take and stops it, so its listening is the session the host would not stop. */
async function takeThenStop() {
  await ready();
  await act(async () => void fireEvent.click(main()));
  await waitFor(() => expect(main().textContent).toBe('Stop'));
  await act(() => vi.advanceTimersByTimeAsync(STOP_GUARD_MS));
  await act(async () => void fireEvent.click(main()));
}

describe('a take pressed while the app’s own stop is out (#5046)', () => {
  it.each([
    ['taken after 500 ms', 500, false, 2],
    ['taken after 3 s', 3000, false, 2],
    ['refused after 3 s', 3000, true, 1],
  ])('%s leaves the take with its listening', async (_name, ms, refuse, starts) => {
    const page = mountBooth(2);
    await takeThenStop();
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 6000);
    Object.assign(stopDelay, { ms, refuse });
    // The app's own try, 2 s after the sentence: out when Record is pressed.
    await onTheClock(() => expect(page.teleprompterStop).toHaveBeenCalledTimes(3), 4000);
    await act(async () => void fireEvent.click(main()));
    await onTheClock(() => expect(main().textContent).toBe('Stop'), 12_000);
    // Long enough for the late stop and its one retry to have answered.
    await act(() => vi.advanceTimersByTimeAsync(12_000));
    expect(page.phase()).toBe('running');
    expect(page.teleprompterStart).toHaveBeenCalledTimes(starts);
  });

  it('does not say "Listening stopped." over a take that joined a session it could not stop', async () => {
    const page = mountBooth(2);
    await takeThenStop();
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 6000);
    await onTheClock(() => expect(page.phase()).toBe('stopped'), 6000);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    page.refuseNext(2);
    await takeThenStop();
    await onTheClock(() => expect(page.phase()).toBe('running'), 100);
    await act(() => vi.advanceTimersByTimeAsync(1600));
    await onTheClock(() => expect(toasts(page)).toHaveLength(1), 100);
    page.overlay.dismissTopic('booth-listening-stop-failed');
    const said: string[] = [];
    page.overlay.subscribe(() => said.push(...page.overlay.getSnapshot().toasts.map((toast) => toast.text)));
    await act(() => vi.advanceTimersByTimeAsync(STOP_GUARD_MS));
    await act(async () => void fireEvent.click(main()));
    await waitFor(() => expect(main().textContent).toBe('Stop'));
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(page.phase()).toBe('running');
    expect(said).not.toContain('Listening stopped.');
  });
});
