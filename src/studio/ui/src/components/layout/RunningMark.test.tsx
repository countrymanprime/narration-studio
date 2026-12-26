// @vitest-environment jsdom
// #4533, #3409: what still runs that no page owns shows as one header mark, and follows the real recording and listening state.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../booth/takeTone', async (original) => ({ ...(await original<typeof import('../booth/takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import { createOverlayService } from '../../overlay/overlayService';
import type { DawTransport } from '../../api/contracts/daw';
import type { TeleprompterEvent, TeleprompterFlagFinding, TeleprompterFlagSave } from '../../api/contracts/teleprompter';
import type { NarrationApi, TeleprompterState } from '../../types';
import { forgetListeningClaims } from '../booth/listening/listeningClaims';
import { BoothNextPage } from '../booth/page/BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from '../booth/page/testPage';
import { PRESS_LIMITS_MS } from '../booth/record/pressLimits';
import { forgetAppTake, skipStartGuard } from '../booth/record/useRecordControl';
import { forgetLeftLines } from '../booth/suspected/leftTakeLines';
import { LISTENING_STILL_OPEN } from '../booth/toastSentences';
import { forgetListeningStops } from '../booth/useTeleprompterSession';
import { forgetRunningStop, RunningMark } from './RunningMark';

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  forgetAppTake();
  forgetListeningClaims();
  forgetListeningStops();
  forgetRunningStop();
  forgetLeftLines();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

const IDLE: TeleprompterState = { phase: 'idle', message: '', engine: null, chapter: null, paused: false, coldRead: false, script: null, position: null };

const BOOK = 'C:\\books\\alice';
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

function mount({ listens = false } = {}) {
  let state: TeleprompterState = IDLE;
  const states = new Set<(next: TeleprompterState) => void>();
  const publish = (phase: TeleprompterState['phase']) => {
    state = { ...state, phase };
    states.forEach((listener) => listener(state));
  };
  const daw = dawFor('reaper');
  const transports = new Set<(next: DawTransport) => void>();
  const listen = (listener: (next: DawTransport) => void) => {
    transports.add(listener);
    return () => void transports.delete(listener);
  };
  let held = false;
  const reaper = (recording: boolean) =>
    act(async () => {
      held = recording;
      transports.forEach((listener) => listener({ playing: recording, recording }));
    });
  const projectState = daw.projectState.bind(daw);
  daw.projectState = async () => ({ ...(await projectState()), ...(held ? { playState: 'recording' as const } : {}) });
  daw.subscribeTransport = listen;
  const endings = new Set<(undoSteps: number) => void>();
  daw.subscribeRecordEnded = (listener) => {
    endings.add(listener);
    return () => void endings.delete(listener);
  };
  // The DAW's own Stop: its transport says it stopped, and the host says the take ended.
  const stoppedInReaper = async (wordAfterMs = 0) => {
    await reaper(false);
    if (wordAfterMs) await act(async () => new Promise((resolve) => setTimeout(resolve, wordAfterMs)));
    await act(async () => endings.forEach((listener) => listener(1)));
  };
  const answers = { stop: false };
  daw.recordStop = vi.fn(async () => {
    if (!answers.stop) return { ok: false, changed: false, message: 'REAPER is busy', refused: 'REAPER is busy', undoSteps: 0 };
    // A stop the DAW takes ends its recording.
    held = false;
    return { ok: true, changed: true, message: '', undoSteps: 1 };
  });
  const slow = { ms: 0 };
  const teleprompterStop = vi.fn(async () => {
    if (slow.ms) await new Promise((resolve) => setTimeout(resolve, slow.ms));
    if (!answers.stop) throw new Error('the host is busy');
    publish('stopped');
  });
  // What the listening hears, for the tests of the take's suspected lines.
  const events = new Set<(event: TeleprompterEvent) => void>();
  const hear = (event: TeleprompterEvent) => act(async () => events.forEach((listener) => listener(event)));
  // The findings of the flagged lines, kept by place as `TeleprompterSaveFlags` keeps them.
  const decisions = new Map<string, string>();
  const finding = (id: string) => ({ id, evidence_version: 'v1', review: { status: decisions.get(id) ?? 'unreviewed' } }) as unknown as TeleprompterFlagFinding;
  const api = pageApi({
    teleprompterSaveFlags: async (chapterId: string, flags: TeleprompterFlagSave[]) =>
      flags.map((flag) => {
        const id = `${chapterId}:${flag.paragraphId}:${flag.kind}:${flag.wordStart}`;
        decisions.set(id, flag.dismissed ? 'dismissed' : (decisions.get(id) ?? 'unreviewed'));
        return finding(id);
      }),
    findingsReview: async ({ id, status }) => {
      decisions.set(id, status);
      return finding(id);
    },
    teleprompterStart: async () => {
      // Opt in: a session that runs also shows the mark's "Microphone on" once the take is over.
      if (listens) {
        publish('starting');
        publish('running');
        events.forEach((listener) => listener(SCRIPT));
      }
      return { status: 'started' as const };
    },
    subscribeTeleprompterEvent: (listener: (event: TeleprompterEvent) => void) => {
      events.add(listener);
      return () => void events.delete(listener);
    },
    teleprompterStop,
    teleprompterState: async () => state,
    subscribeTeleprompterState: (listener: (next: TeleprompterState) => void) => {
      states.add(listener);
      return () => void states.delete(listener);
    },
    subscribeDawTransport: listen,
    passageMapRecordRun: async () => [],
    bootstrap: async () => ({ ...(await pageApi().bootstrap()), projectFolder: BOOK, dawFileLinked: true, dawReachable: true, dawProjectMatches: true }),
    readAloudReaperState: async () => ({
      status: held ? ('recording_here' as const) : ('ready' as const),
      message: '',
      playing: held,
      recording: held,
    }),
  } as Partial<NarrationApi>);
  const overlay = createOverlayService();
  const journal = newJournal();
  const openBooth = vi.fn();
  const shownProject = { folder: BOOK };
  const page = (where: string) => (
    <BoothHost api={api} daw={daw} journal={journal} overlay={overlay}>
      {where === '/booth' && <BoothNextPage hasManuscript navigate={vi.fn()} projectFolder={BOOK} />}
      {where !== '/picker' && (
        <RunningMark pathname={where} projectFolder={shownProject.folder} daw="REAPER" chapterTitle={() => 'Chapter One'} onOpenBooth={openBooth} />
      )}
    </BoothHost>
  );
  const view = render(page('/booth'));
  const goTo = (where: string) => act(async () => view.rerender(page(where)));
  const record = async () => {
    await screen.findByText('Nobody', { exact: false });
    const main = () => document.getElementById('brec') as HTMLButtonElement;
    await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
    await act(async () => void fireEvent.click(main()));
    await waitFor(() => expect(main().textContent).toBe('Stop'));
    await reaper(true);
  };
  return {
    stoppedInReaper,
    api,
    decisions,
    hear,
    goTo,
    shownProject,
    journal,
    record,
    reaper,
    publish,
    answers,
    slow,
    states,
    openBooth,
    overlay,
    daw,
    teleprompterStop,
  };
}

const mark = () => document.querySelector('[data-running-mark]');
const toasts = (page: ReturnType<typeof mount>) => page.overlay.getSnapshot().toasts.map((toast) => toast.text);

describe('the header mark for what still runs', () => {
  it('shows a take left recording on another page, opens the Booth, and goes when REAPER stops', async () => {
    const page = mount();
    await page.record();
    expect(mark()).toBeNull();
    await page.goTo('/script');
    await waitFor(() => expect(screen.getByRole('button', { name: 'REAPER is recording' })).toBeTruthy());
    await waitFor(() => expect(screen.getByRole('status', { name: 'Still running' }).textContent).toBe('REAPER is still recording'));
    fireEvent.click(screen.getByRole('button', { name: 'REAPER is recording' }));
    expect(page.openBooth).toHaveBeenCalled();
    await page.goTo('/companion');
    expect(mark()).toBeNull();
    await page.goTo('/script');
    await page.reaper(false);
    await waitFor(() => expect(mark()).toBeNull());
  });

  it('keeps the mark and says to stop in REAPER when its Stop is refused, and keeps the take when it is taken', async () => {
    const page = mount();
    await page.record();
    await page.goTo('/script');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Stop the recording' })));
    await waitFor(() => expect(toasts(page)).toContain('REAPER did not stop. Stop it in REAPER.'));
    expect(screen.getByRole('button', { name: 'REAPER is recording' })).toBeTruthy();
    page.answers.stop = true;
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Stop the recording' })));
    await waitFor(() => expect(mark()).toBeNull());
    expect(toasts(page)).not.toContain('REAPER did not stop. Stop it in REAPER.');
    const saved = page.overlay.getSnapshot().toasts.find((toast) => toast.text === 'Take saved');
    expect(saved?.action?.label).toBe('Undo');
  });

  it('claims a take that started after the Booth was left and could not be stopped', async () => {
    const page = mount();
    const start = page.daw.recordStart.bind(page.daw);
    let answer = () => {};
    page.daw.recordStart = vi.fn(async (...args: Parameters<typeof start>) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return start(...args);
    });
    await screen.findByText('Nobody', { exact: false });
    await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
    await act(async () => void fireEvent.click(document.getElementById('brec')!));
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalled());
    await page.goTo('/script');
    await act(async () => answer());
    await page.reaper(true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'REAPER is recording' })).toBeTruthy());
  });

  it('takes its error down when what it could not stop ends by itself', async () => {
    const page = mount();
    await page.goTo('/script');
    await act(async () => page.publish('running'));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Turn the microphone off' })));
    await waitFor(() => expect(toasts(page)).toContain(LISTENING_STILL_OPEN));
    await act(async () => page.publish('stopped'));
    await waitFor(() => expect(toasts(page)).not.toContain(LISTENING_STILL_OPEN));
  });

  it.each([
    ['taken', true],
    ['refused twice', false],
  ])("leaves out a session the Booth's own slow stop is still out for, %s", async (_name, taken) => {
    const page = mount();
    await page.record();
    page.answers.stop = true;
    page.slow.ms = 2000;
    await act(async () => page.publish('running'));
    const said: string[] = [];
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    await waitFor(() => expect(page.overlay.getSnapshot().dialogs.length).toBeGreaterThan(0));
    if (!taken) {
      // The take's stop is accepted; every listening stop after it is refused.
      const stopTake = page.daw.recordStop;
      page.daw.recordStop = vi.fn(async () => {
        const answer = await stopTake();
        page.answers.stop = false;
        return answer;
      });
    }
    await act(async () => {
      const [dialog] = page.overlay.getSnapshot().dialogs;
      if (dialog.kind === 'confirm') dialog.answer(true);
    });
    await page.reaper(false);
    await waitFor(() => expect(page.teleprompterStop).toHaveBeenCalled());
    await page.goTo('/script');
    for (let passed = 0; passed < 8000; passed += 250) {
      await act(() => vi.advanceTimersByTimeAsync(250));
      if (mark()) said.push(mark()!.textContent ?? '');
    }
    if (taken) expect(said).toEqual([]);
    else expect(screen.getByRole('button', { name: 'Microphone on' })).toBeTruthy();
  });

  it('says one thing about a take stopped from the mark while the Booth is opened', async () => {
    const page = mount();
    await page.record();
    await page.goTo('/script');
    let answer = () => {};
    page.daw.recordStop = vi.fn(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return { ok: true, changed: true, message: '', undoSteps: 1 };
    });
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Stop the recording' })));
    await page.goTo('/booth');
    await waitFor(() => expect(document.getElementById('brec')!.textContent).toBe('Stop'));
    await act(async () => answer());
    await page.reaper(false);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(toasts(page).filter((text) => /Take saved|stopped recording/.test(text))).toEqual(['Take saved']);
  });

  it('drops the recording error and keeps a focused keyboard on the DAW chip when REAPER stops by itself', async () => {
    const page = mount();
    await page.record();
    await page.goTo('/script');
    const chip = document.body.appendChild(document.createElement('span'));
    chip.setAttribute('data-engine-chip', '');
    const button = chip.appendChild(document.createElement('button'));
    const stop = () => screen.getByRole('button', { name: 'Stop the recording' });
    await act(async () => void fireEvent.click(stop()));
    await waitFor(() => expect(toasts(page)).toContain('REAPER did not stop. Stop it in REAPER.'));
    stop().focus();
    await page.reaper(false);
    await waitFor(() => expect(mark()).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
    expect(toasts(page)).not.toContain('REAPER did not stop. Stop it in REAPER.');
    chip.remove();
  });

  /** The DAW answers the stop only when the test says so. */
  const heldStop = (page: ReturnType<typeof mount>) => {
    let answer = () => {};
    page.daw.recordStop = vi.fn(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return { ok: true, changed: true, message: '', undoSteps: 1 };
    });
    return () => act(async () => answer());
  };
  const stopButton = () => screen.getByRole('button', { name: 'Stop the recording' });

  it('keeps a stop that is out busy across a remount of the header, and sends it once', async () => {
    const page = mount();
    await page.record();
    await page.goTo('/script');
    const answer = heldStop(page);
    await act(async () => void fireEvent.click(stopButton()));
    await page.goTo('/picker');
    await page.goTo('/script');
    await act(async () => void fireEvent.click(stopButton()));
    expect(page.daw.recordStop).toHaveBeenCalledTimes(1);
    await answer();
    await waitFor(() => expect(toasts(page)).toContain('Take saved'));
    expect(await page.journal.entries()).toHaveLength(1);
  });

  it('writes no history entry into another project for the take it stops there', async () => {
    const page = mount();
    await page.record();
    page.shownProject.folder = 'C:\\books\\another';
    await page.goTo('/script');
    page.answers.stop = true;
    await act(async () => void fireEvent.click(stopButton()));
    await waitFor(() => expect(toasts(page)).toContain('Take saved'));
    expect(page.overlay.getSnapshot().toasts.find((toast) => toast.text === 'Take saved')?.action).toBeUndefined();
  });

  it('writes no history entry when the project is switched while the stop is out', async () => {
    const page = mount();
    await page.record();
    await page.goTo('/script');
    const answer = heldStop(page);
    await act(async () => void fireEvent.click(stopButton()));
    await page.goTo('/picker');
    page.shownProject.folder = 'C:\\books\\another';
    await page.goTo('/script');
    await answer();
    await waitFor(() => expect(toasts(page)).toContain('Take saved'));
    expect(await page.journal.entries()).toHaveLength(0);
  });

  it('keeps the take, and takes the error away, when the DAW stops it after the limit', async () => {
    const page = mount();
    await page.record();
    await page.goTo('/script');
    const answer = heldStop(page);
    await act(async () => void fireEvent.click(stopButton()));
    await act(() => vi.advanceTimersByTimeAsync(PRESS_LIMITS_MS.recordStop + 50));
    expect(toasts(page)).toContain('REAPER did not stop. Stop it in REAPER.');
    await answer();
    await waitFor(() => expect(toasts(page)).toContain('Take saved'));
    expect(toasts(page)).not.toContain('REAPER did not stop. Stop it in REAPER.');
  });

  it('says nothing is still open when the session ends though the stop call never answers', async () => {
    const page = mount();
    await page.goTo('/script');
    await act(async () => page.publish('running'));
    page.teleprompterStop.mockImplementationOnce(() => new Promise(() => {}));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Turn the microphone off' })));
    await act(async () => page.publish('stopped'));
    await act(() => vi.advanceTimersByTimeAsync(13_000));
    expect(toasts(page)).toEqual([]);
  });

  it('keeps the mark for a session stuck stopping after its Stop', async () => {
    const page = mount();
    await page.goTo('/script');
    await act(async () => page.publish('running'));
    page.teleprompterStop.mockImplementationOnce(async () => page.publish('stopping'));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Turn the microphone off' })));
    await act(() => vi.advanceTimersByTimeAsync(13_000));
    expect(toasts(page)).toContain(LISTENING_STILL_OPEN);
    expect(screen.getByRole('button', { name: 'Microphone on' })).toBeTruthy();
  });

  it('presses nothing with a held Enter once focus has moved to a header chip', async () => {
    const page = mount();
    await page.record();
    await page.goTo('/script');
    const held = fireEvent.keyDown(screen.getByRole('button', { name: 'REAPER is recording' }), { key: 'Enter', repeat: true });
    expect(held).toBe(false);
  });

  it('does not claim a take started by hand in REAPER', async () => {
    const page = mount();
    await page.goTo('/script');
    await page.reaper(true);
    expect(mark()).toBeNull();
  });

  it('shows a listening session no page owns, and turns the microphone off', async () => {
    const page = mount();
    await page.goTo('/script');
    await act(async () => page.publish('running'));
    expect(screen.getByRole('button', { name: 'Microphone on' })).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Turn the microphone off' })));
    await waitFor(() => expect(toasts(page)).toContain(LISTENING_STILL_OPEN));
    expect(mark()).toBeTruthy();
    page.answers.stop = true;
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Turn the microphone off' })));
    await waitFor(() => expect(mark()).toBeNull());
    expect(page.teleprompterStop).toHaveBeenCalledTimes(2);
    expect(toasts(page)).not.toContain(LISTENING_STILL_OPEN);
  });

  it('names the recording first when the take left behind also listens', async () => {
    const page = mount();
    await page.record();
    await act(async () => page.publish('running'));
    await page.goTo('/script');
    await waitFor(() => expect(screen.getByRole('button', { name: 'REAPER is recording' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Microphone on' })).toBeNull();
  });
});

// #4560: a take left recording after a refused Stop still gets its suspected lines onto Pickups, when something later ends it.
describe('the suspected lines of a take the Booth was left with', () => {
  const NOT_ADDED = 'Take saved, but the suspected lines were not added to Pickups. They are on Proof.';
  const ADDED = 'Take saved · 2 suspected lines added to Pickups';

  /** A take with two flagged lines, its Stop refused, and the Booth left with "Leave anyway"'s effect: the page gone, the take still recording. */
  async function leave() {
    const page = mount({ listens: true });
    await page.record();
    await page.hear({ type: 'flag', id: 1, kind: 'skipped', start: 3, end: 6, heard: '' });
    await page.hear({ type: 'flag', id: 2, kind: 'misread', start: 8, end: 9, heard: 'won' });
    // The voice has read on into the second paragraph: the take read the first.
    await page.hear({ type: 'position', read: 15, committed: 15, status: 'listening', jump: null, skipped: null });
    await waitFor(() => expect(page.decisions.size).toBe(2));
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    await act(async () => void fireEvent.click(await screen.findByRole('button', { name: 'Stop and leave' })));
    await act(async () => void fireEvent.click(await screen.findByRole('button', { name: 'Leave anyway' })));
    await page.goTo('/script');
    await waitFor(() => expect(mark()).toBeTruthy());
    // Nothing on leaving itself: the take is not over.
    expect(statuses(page)).toEqual(['unreviewed', 'unreviewed']);
    page.answers.stop = true;
    return page;
  }
  const statuses = (page: ReturnType<typeof mount>) => [...page.decisions.values()].sort();
  const dismiss = (page: ReturnType<typeof mount>, id: string) => page.api.findingsReview({ id, evidenceVersion: 'v1', status: 'dismissed', note: '' });
  const stopOnMark = () => act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Stop the recording' })));
  const undo = (page: ReturnType<typeof mount>, text: string) =>
    act(
      async () =>
        void page.overlay
          .getSnapshot()
          .toasts.find((toast) => toast.text === text)!
          .action!.onAction(),
    );

  it('go on Pickups when the mark stops it, in one message whose Undo takes them off', async () => {
    const page = await leave();
    await stopOnMark();
    await waitFor(() => expect(toasts(page)).toContain(ADDED), { timeout: 3000 });
    expect(toasts(page)).not.toContain('Take saved');
    expect(statuses(page)).toEqual(['accepted', 'accepted']);
    await undo(page, ADDED);
    await waitFor(() => expect(statuses(page)).toEqual(['unreviewed', 'unreviewed']));
  });

  it('go on Pickups when the Booth is opened again and stops it', async () => {
    const page = await leave();
    await page.goTo('/booth');
    await waitFor(() => expect(document.getElementById('brec')!.textContent).toBe('Stop'), { timeout: 5000 });
    skipStartGuard();
    await act(async () => void fireEvent.click(document.getElementById('brec')!));
    await waitFor(() => expect(toasts(page)).toContain(ADDED), { timeout: 3000 });
    expect(toasts(page)).not.toContain('Take saved');
    expect(statuses(page)).toEqual(['accepted', 'accepted']);
  });

  it('go on Pickups when REAPER stops it and the app hears that', async () => {
    const page = await leave();
    await page.reaper(false);
    await waitFor(() => expect(toasts(page)).toContain(ADDED), { timeout: 3000 });
    expect(statuses(page)).toEqual(['accepted', 'accepted']);
  });

  it('leave a dismissed line dismissed', async () => {
    const page = await leave();
    await dismiss(page, [...page.decisions.keys()][0]);
    await stopOnMark();
    await waitFor(() => expect(toasts(page)).toContain('Take saved · 1 suspected line added to Pickups'));
    expect(statuses(page)).toEqual(['accepted', 'dismissed']);
  });

  it('say only "Take saved" when every line was dismissed', async () => {
    const page = await leave();
    for (const id of [...page.decisions.keys()]) await dismiss(page, id);
    await stopOnMark();
    await waitFor(() => expect(toasts(page)).toContain('Take saved'));
    expect(toasts(page).filter((text) => text.includes('suspected'))).toEqual([]);
  });

  it('say in one message that they could not be added, with the take still undoable', async () => {
    const page = await leave();
    page.api.teleprompterSaveFlags = async () => Promise.reject(new Error('disk full'));
    await stopOnMark();
    await waitFor(() => expect(toasts(page)).toContain(NOT_ADDED));
    expect(toasts(page)).not.toContain('Take saved');
    const said = page.overlay.getSnapshot().toasts.find((toast) => toast.text === NOT_ADDED);
    expect(said?.action?.label).toBe('Undo');
    expect(said?.tone).toBe('error');
  });

  it('wait while REAPER still records, though on a track the Booth does not follow', async () => {
    const page = await leave();
    page.api.readAloudReaperState = async () => ({ status: 'recording_elsewhere' as const, message: '', playing: true, recording: true });
    await page.goTo('/booth');
    await act(async () => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(statuses(page)).toEqual(['unreviewed', 'unreviewed']);
    expect(toasts(page).filter((text) => text.includes('Take saved'))).toEqual([]);
    await page.reaper(false);
    await waitFor(() => expect(toasts(page)).toContain(ADDED), { timeout: 3000 });
  });

  it('are not added to another project', async () => {
    const page = await leave();
    page.shownProject.folder = 'C:\\books\\emma';
    await page.goTo('/script');
    await stopOnMark();
    await waitFor(() => expect(mark()).toBeNull());
    expect(statuses(page)).toEqual(['unreviewed', 'unreviewed']);
  });
});

// #4636: a recording the Booth stops following (another track, another project) is still the app's, and the header goes on saying it.
describe('the mark of a take the DAW records elsewhere', () => {
  const elsewhere = {
    'another track': (page: ReturnType<typeof mount>) => {
      page.api.readAloudReaperState = async () => ({ status: 'recording_elsewhere' as const, message: '', playing: true, recording: true });
    },
    'another project': (page: ReturnType<typeof mount>) => {
      const boot = page.api.bootstrap;
      page.api.bootstrap = async () => ({ ...(await boot()), dawProjectMatches: false });
    },
  };
  async function leftThenElsewhere(where: keyof typeof elsewhere) {
    const page = mount();
    await page.record();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    await act(async () => void fireEvent.click(await screen.findByRole('button', { name: 'Stop and leave' })));
    await act(async () => void fireEvent.click(await screen.findByRole('button', { name: 'Leave anyway' })));
    await page.goTo('/script');
    elsewhere[where](page);
    await page.goTo('/booth');
    await act(async () => new Promise((resolve) => setTimeout(resolve, 500)));
    await page.goTo('/script');
    return page;
  }
  const stopOnMark = () => act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Stop the recording' })));

  it.each(['another track', 'another project'] as const)('stays with %s, and goes when REAPER stops', async (where) => {
    const page = await leftThenElsewhere(where);
    await waitFor(() => expect(mark()).toBeTruthy());
    await page.reaper(false);
    await waitFor(() => expect(mark()).toBeNull());
  });

  it('stays through a moment REAPER goes quiet, which reads as not recording', async () => {
    const page = await leftThenElsewhere('another track');
    await page.goTo('/booth');
    const answering = page.daw.capabilities.bind(page.daw);
    page.daw.capabilities = async () => ({ ...(await answering()), reachable: false });
    await page.reaper(false);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    page.daw.capabilities = answering;
    await page.reaper(true);
    await page.goTo('/script');
    await waitFor(() => expect(mark()).toBeTruthy());
  });

  it('saves the take when REAPER stops it while the mark’s Stop is still out', async () => {
    const page = await leftThenElsewhere('another track');
    page.daw.recordStop = vi.fn(async () => {
      await page.stoppedInReaper();
      return { ok: false, changed: false, message: 'no', refused: 'no', undoSteps: 0, notOurs: true as const };
    });
    await stopOnMark();
    await waitFor(() => expect(toasts(page)).toContain('Take saved'));
    expect(toasts(page).filter((text) => text.includes('did not start'))).toEqual([]);
  });

  it('stops it from the mark and says the take is saved', async () => {
    const page = await leftThenElsewhere('another track');
    page.answers.stop = true;
    await stopOnMark();
    await waitFor(() => expect(toasts(page)).toContain('Take saved'));
    expect(page.daw.recordStop).toHaveBeenCalled();
  });

  it('goes, and says so, when REAPER records something this app did not start', async () => {
    const page = await leftThenElsewhere('another track');
    page.daw.recordStop = vi.fn(async () => ({ ok: false, changed: false, message: 'no', refused: 'no', undoSteps: 0, notOurs: true as const }));
    await stopOnMark();
    await waitFor(() => expect(mark()).toBeNull());
    expect(toasts(page)).toContain('REAPER is recording something this app did not start, so it was not stopped. Stop it in REAPER.');
  });

  it('says REAPER has another project open when that is why it did not stop', async () => {
    const page = await leftThenElsewhere('another project');
    await stopOnMark();
    await waitFor(() => expect(toasts(page)).toContain('REAPER did not stop: it has another project open. Stop it in REAPER.'));
    expect(mark()).toBeTruthy();
  });
});

// #4637: the DAW's own Stop of a take left recording, with no Booth on screen, makes the same entry and message as the mark's Stop.
describe('a take REAPER stops while no Booth is open', () => {
  async function left({ lines = false } = {}) {
    const page = mount({ listens: lines });
    await page.record();
    if (lines) {
      await page.hear({ type: 'flag', id: 1, kind: 'skipped', start: 3, end: 6, heard: '' });
      await page.hear({ type: 'position', read: 15, committed: 15, status: 'listening', jump: null, skipped: null });
      await waitFor(() => expect(page.decisions.size).toBe(1));
    }
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    await act(async () => void fireEvent.click(await screen.findByRole('button', { name: 'Stop and leave' })));
    await act(async () => void fireEvent.click(await screen.findByRole('button', { name: 'Leave anyway' })));
    await page.goTo('/script');
    await waitFor(() => expect(mark()).toBeTruthy());
    return page;
  }
  const undoOf = (page: ReturnType<typeof mount>, text: string) => page.overlay.getSnapshot().toasts.find((toast) => toast.text === text)?.action?.label;

  it('says "Take saved" with Undo, once', async () => {
    const page = await left();
    await page.stoppedInReaper();
    await waitFor(() => expect(undoOf(page, 'Take saved')).toBe('Undo'));
    expect(toasts(page).filter((text) => text.startsWith('Take saved'))).toHaveLength(1);
  });

  it('carries the suspected lines in that one message', async () => {
    const page = await left({ lines: true });
    await page.stoppedInReaper();
    const said = 'Take saved · 1 suspected line added to Pickups';
    await waitFor(() => expect(undoOf(page, said)).toBe('Undo'), { timeout: 4000 });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 2000)));
    expect(toasts(page).filter((text) => text.startsWith('Take saved'))).toEqual([said]);
  });

  it('says one message with the lines when the word of the end comes a moment after the stop', async () => {
    const page = await left({ lines: true });
    await page.stoppedInReaper(500);
    const said = 'Take saved · 1 suspected line added to Pickups';
    await waitFor(() => expect(undoOf(page, said)).toBe('Undo'), { timeout: 4000 });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 2000)));
    expect(toasts(page).filter((text) => text.startsWith('Take saved'))).toEqual([said]);
  });

  it('writes no entry into another project', async () => {
    const page = await left();
    page.shownProject.folder = 'C:\\books\\emma';
    await page.goTo('/script');
    await page.stoppedInReaper();
    await waitFor(() => expect(toasts(page)).toContain('Take saved'));
    expect(undoOf(page, 'Take saved')).toBeUndefined();
  });

  it('makes one entry when a Booth is open to hear it', async () => {
    const page = await left();
    await page.goTo('/booth');
    await waitFor(() => expect(document.getElementById('brec')!.textContent).toBe('Stop'), { timeout: 5000 });
    await page.stoppedInReaper();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(toasts(page).filter((text) => text.startsWith('Take saved')).length).toBeLessThanOrEqual(1);
    expect(page.journal.newest()).toBeDefined();
  });
});
