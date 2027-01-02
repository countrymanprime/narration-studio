// @vitest-environment jsdom
// #4355: the take key while a record start is out on a slow DAW link. It calls the start off and says so, pressed again takes it back, never sends a
// second start, and a long wait is said once.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../../../api/uiLog', () => ({ logUi: vi.fn() }));

import type { DawRecordStart } from '../../../ports/daw';
import { createOverlayService } from '../../../overlay/overlayService';
import type { NarrationApi } from '../../../types';
import { forgetListeningClaims } from '../listening/listeningClaims';
import { CALLED_OFF_STOPPED, forgetAppTake } from '../record/useRecordControl';
import { LEAVE_WAIT_MS } from '../leave/useBoothLeaveGuard';
import { START_CALLED_OFF, START_CALLED_OFF_SENT, startedCalledOffSentence, startWaitingSentence } from '../toastSentences';
import type { DawTransport } from '../../../api/contracts/daw';
import type { TeleprompterEvent, TeleprompterState } from '../../../types';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, latePress, newJournal, pageApi } from './testPage';

beforeEach(() => {
  forgetAppTake();
  forgetListeningClaims();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
  window.localStorage.clear();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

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

async function mount() {
  let answer: (result: DawRecordStart) => void = () => {};
  const recordStart = vi.fn(() => new Promise<DawRecordStart>((resolve) => (answer = resolve)));
  const recordStop = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 1 }));
  const teleprompterStop = vi.fn(async () => {});
  const overlay = createOverlayService();
  const seek = vi.fn(async () => {});
  // A project check that is slow to answer, so a start is not yet with the DAW.
  const check = { ms: 0 };
  const transports = new Set<(transport: DawTransport) => void>();
  const events = new Set<(event: TeleprompterEvent) => void>();
  // The one listening session: a start publishes it with the chapter's script, a stop ends it.
  let state: TeleprompterState = { phase: 'idle', message: '', engine: null, chapter: null, paused: false, coldRead: false, script: null, position: null };
  const states = new Set<(state: TeleprompterState) => void>();
  const publish = (phase: TeleprompterState['phase']) => {
    state = { ...state, phase, chapter: 'c1', engine: 'whisper' };
    states.forEach((on) => on(state));
  };
  teleprompterStop.mockImplementation(async () => publish('stopped'));
  // As the host answers: a DAW that records says so to the lane read too.
  const dawHolds = { on: false, unread: false };
  const api = pageApi({
    readAloudReaperState: async (id: string) => {
      if (dawHolds.unread) return new Promise<never>(() => {});
      const lane = await pageApi().readAloudReaperState(id);
      return dawHolds.on ? { ...lane, status: 'recording_elsewhere', playing: true, recording: true } : lane;
    },
    teleprompterState: async () => state,
    subscribeTeleprompterState: (on: (next: TeleprompterState) => void) => (states.add(on), () => void states.delete(on)),
    subscribeTeleprompterEvent: (on: (event: TeleprompterEvent) => void) => (events.add(on), () => void events.delete(on)),
    teleprompterStart: vi.fn(async () => {
      publish('running');
      events.forEach((on) => on(SCRIPT));
      return { status: 'started' as const };
    }),
    teleprompterStop,
    teleprompterSeek: seek,
    bootstrap: async () => {
      if (check.ms) await new Promise((done) => setTimeout(done, check.ms));
      return { ...(await pageApi().bootstrap()), dawFileLinked: true, dawReachable: true, dawProjectMatches: true };
    },
  } as Partial<NarrationApi>);
  const daw = {
    ...dawFor('reaper'),
    recordStart,
    recordStop,
    subscribeTransport: (on: (transport: DawTransport) => void) => (transports.add(on), () => void transports.delete(on)),
  };
  const journal = newJournal();
  const show = () =>
    render(
      <BoothHost api={api} daw={daw} journal={journal} overlay={overlay}>
        <BoothNextPage hasManuscript navigate={vi.fn()} />
      </BoothHost>,
    );
  const view = show();
  await screen.findByRole('button', { name: /^Record$/ });
  await pass(1000);
  const takeKey = async () => {
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await pass(50);
  };
  return {
    daw,
    dawHolds,
    recordStart,
    recordStop,
    takeKey,
    overlay,
    view,
    show,
    teleprompterStop,
    seek,
    records: async () => {
      await act(async () => transports.forEach((on) => on({ playing: true, recording: true, position: 3 })));
      await pass(50);
    },
    hear: async (event: TeleprompterEvent) => {
      await act(async () => events.forEach((on) => on(event)));
      await pass(50);
    },
    check,
    press: async (key: string, code: string) => {
      await act(async () => void fireEvent.keyDown(document.body, { key, code }));
      await pass(50);
    },
    click: async () => {
      await act(async () => void fireEvent.click(document.getElementById('brec')!));
      await pass(50);
    },
    toasts: () => overlay.getSnapshot().toasts.map((toast) => toast.text),
    answer: async (result: DawRecordStart) => {
      await act(async () => answer(result));
      await pass(200);
    },
  };
}

const OK = { ok: true, changed: true, message: '', undoSteps: 0, position: 3 } as DawRecordStart;

describe('a start that is slow to answer', () => {
  it('shows Record busy at once, says it is waiting after a few seconds, and clears that when the take starts', async () => {
    const page = await mount();
    await page.takeKey();
    expect(document.getElementById('brec')?.getAttribute('aria-busy')).toBe('true');
    expect(page.toasts()).not.toContain(startWaitingSentence('REAPER'));
    await pass(3100);
    expect(page.toasts()).toContain(startWaitingSentence('REAPER'));
    await page.answer(OK);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.toasts()).not.toContain(startWaitingSentence('REAPER'));
    expect(page.recordStart).toHaveBeenCalledTimes(1);
  });

  it('a double tap changes nothing', async () => {
    const page = await mount();
    await page.takeKey();
    await page.takeKey();
    expect(page.toasts()).not.toContain(START_CALLED_OFF_SENT('REAPER'));
    await page.answer(OK);
    expect(page.recordStop).not.toHaveBeenCalled();
  });

  it('the take key calls it off and says so; the take the DAW then starts is stopped and said to be kept', async () => {
    const page = await mount();
    await page.takeKey();
    await pass(1500);
    await page.takeKey();
    expect(page.toasts()).toContain(START_CALLED_OFF_SENT('REAPER'));
    await page.answer(OK);
    expect(page.recordStart).toHaveBeenCalledTimes(1);
    expect(page.recordStop).toHaveBeenCalledTimes(1);
    expect(page.toasts()).toContain(CALLED_OFF_STOPPED('REAPER'));
    expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy();
  });

  it('pressed again, the start stands: still one start, and nothing is stopped', async () => {
    const page = await mount();
    await page.takeKey();
    await pass(1500);
    await page.takeKey();
    await pass(1500);
    await page.takeKey();
    expect(page.toasts()).toContain(startWaitingSentence('REAPER'));
    await page.answer(OK);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.recordStart).toHaveBeenCalledTimes(1);
    expect(page.recordStop).not.toHaveBeenCalled();
  });
});

describe('leaving, clicking and pressing again while a start is out', () => {
  const STARTING = 'Record, starting. Press to call it off';

  it('a click on the busy Record button calls the start off and takes it back, a double click aside', async () => {
    const page = await mount();
    await page.takeKey();
    const button = screen.getByRole('button', { name: STARTING });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBeNull();
    await page.click();
    expect(page.toasts()).not.toContain(START_CALLED_OFF_SENT('REAPER'));
    await pass(1500);
    await page.click();
    expect(page.toasts()).toContain(START_CALLED_OFF_SENT('REAPER'));
    await pass(1500);
    await page.click();
    expect(page.toasts()).toContain(startWaitingSentence('REAPER'));
    await pass(1500);
    await page.click();
    await page.answer(OK);
    expect(page.recordStart).toHaveBeenCalledTimes(1);
    expect(page.recordStop).toHaveBeenCalledTimes(1);
  });

  it('the waiting message outlasts any toast: it is there until the answer', async () => {
    const page = await mount();
    await page.takeKey();
    await pass(75_000);
    expect(page.toasts()).toContain(startWaitingSentence('REAPER'));
    await page.answer(OK);
    expect(page.toasts()).not.toContain(startWaitingSentence('REAPER'));
  });

  it('a press right after calling off a start the DAW did not have yet starts a take', async () => {
    const page = await mount();
    page.check.ms = 6000;
    await page.takeKey();
    await pass(1500);
    await page.takeKey();
    expect(page.toasts()).toContain(START_CALLED_OFF);
    expect(page.recordStart).not.toHaveBeenCalled();
    page.check.ms = 0;
    await pass(1500);
    await page.takeKey();
    await pass(200);
    expect(page.recordStart).toHaveBeenCalledTimes(1);
    await page.answer(OK);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    // The press that gave way answers later and changes nothing.
    await pass(10_000);
    expect(page.recordStart).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy();
  });

  it.each([
    ['the Booth stays up', false],
    ['the Booth is gone', true],
  ])('Stop and leave during a start past the wait calls it off with no failure, and it is stopped when it starts (%s)', async (_name, gone) => {
    const page = await mount();
    await page.takeKey();
    await pass(2000);
    await page.press('Escape', 'Escape');
    await pass(500);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Stop and leave/ })));
    await pass(LEAVE_WAIT_MS + 1000);
    expect(document.body.textContent).not.toContain('Could not stop the take');
    expect(page.overlay.getSnapshot().dialogs).toEqual([]);
    expect(page.toasts()).toContain(START_CALLED_OFF_SENT('REAPER'));
    if (gone) page.view.unmount();
    await page.answer(OK);
    expect(page.recordStop).toHaveBeenCalledTimes(1);
  });
});

const brec = () => document.getElementById('brec')!;
const leaveDuringStart = async (page: Awaited<ReturnType<typeof mount>>) => {
  await page.takeKey();
  // Past the moment the Booth says it is waiting.
  await pass(3500);
  await page.press('Escape', 'Escape');
  await pass(500);
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Stop and leave/ })));
  await pass(100);
};

describe('what a slow start says', () => {
  it('says it is waiting from the moment a second press calls it off, and nothing for a start answered at the usual speed', async () => {
    const page = await mount();
    await page.takeKey();
    await pass(800);
    expect(page.toasts()).toEqual([]);
    await pass(300);
    expect(page.toasts()).toContain('Waiting for REAPER to start the take. Press again to call it off.');
    await page.answer(OK);
    cleanup();
    const quick = await mount();
    const said: string[] = [];
    quick.overlay.subscribe(() => said.push(...quick.toasts()));
    await quick.takeKey();
    await quick.answer(OK);
    await pass(2000);
    expect(said.filter((text) => text.startsWith('Waiting'))).toEqual([]);
  });

  it('a double tap that calls off a start the DAW did not have yet starts nothing', async () => {
    const page = await mount();
    page.check.ms = 6000;
    await page.takeKey();
    await pass(1500);
    await page.takeKey();
    await pass(100);
    await page.takeKey();
    expect(page.toasts()).toContain(START_CALLED_OFF);
    await pass(10_000);
    expect(page.recordStart).not.toHaveBeenCalled();
  });

  it('says the DAW started the called-off take once it records, holds that to the outcome, and a press does nothing then', async () => {
    const page = await mount();
    await page.takeKey();
    await pass(1500);
    await page.takeKey();
    expect(brec().getAttribute('aria-label')).toBe('Record, called off. Press to start the take after all');
    await pass(75_000);
    expect(page.toasts()).toEqual([START_CALLED_OFF_SENT('REAPER')]);
    await page.records();
    expect(page.toasts()).toEqual([startedCalledOffSentence('REAPER')]);
    expect(brec().getAttribute('aria-busy')).toBe('true');
    expect(brec().getAttribute('aria-label')).toBe('Record, called off. Stopping the take');
    await pass(1500);
    await page.takeKey();
    expect(page.toasts()).toEqual([startedCalledOffSentence('REAPER')]);
    await page.answer(OK);
    expect(page.recordStop).toHaveBeenCalledTimes(1);
    expect(page.toasts()).toEqual([CALLED_OFF_STOPPED('REAPER')]);
  });

  it('Stop and leave takes the waiting message away, so "Stopping the take…" is not behind it', async () => {
    const page = await mount();
    await leaveDuringStart(page);
    expect(page.toasts()).toEqual(['Stopping the take…']);
  });

  it('after Stop and leave the message stays to the answer, listening has ended, and a Booth opened again keeps Record busy', async () => {
    const page = await mount();
    await leaveDuringStart(page);
    await pass(LEAVE_WAIT_MS + 1000);
    // No take was made, so nothing heard from here may move the reading.
    expect(page.teleprompterStop).toHaveBeenCalled();
    page.view.unmount();
    await pass(20_000);
    expect(page.toasts()).toEqual([START_CALLED_OFF_SENT('REAPER')]);
    page.show();
    await screen.findByRole('button', { name: 'Record, called off' });
    expect(brec().getAttribute('aria-busy')).toBe('true');
    await pass(1500);
    await page.takeKey();
    expect(page.recordStart).toHaveBeenCalledTimes(1);
    await page.records();
    expect(page.toasts()).toEqual([startedCalledOffSentence('REAPER')]);
    await page.answer(OK);
    expect(page.recordStop).toHaveBeenCalledTimes(1);
    expect(page.toasts()).toContain(CALLED_OFF_STOPPED('REAPER'));
    expect(page.toasts()).not.toContain(startedCalledOffSentence('REAPER'));
    await waitFor(() => expect(brec().getAttribute('aria-busy')).toBeNull());
  });

  it('suspected lines heard before the take exists are dropped; one heard during it stays', async () => {
    const page = await mount();
    await page.takeKey();
    await pass(500);
    await page.hear({ type: 'flag', id: 1, kind: 'skipped', start: 3, end: 6, heard: '' });
    await page.answer(OK);
    expect(document.querySelectorAll('[data-flag]').length).toBe(0);
    await page.hear({ type: 'flag', id: 2, kind: 'skipped', start: 8, end: 9, heard: '' });
    expect(document.querySelectorAll('[data-flag]').length).toBe(1);
  });

  it('words heard while the project check is out do not move the reading (#4425)', async () => {
    const page = await mount();
    page.check.ms = 5000;
    const place = () => document.querySelector('[data-reading-cursor], [aria-current]')?.textContent;
    const before = place();
    await page.takeKey();
    await page.hear({ type: 'position', read: 8, committed: 8, status: 'listening', jump: null, skipped: null });
    expect(page.recordStart).not.toHaveBeenCalled();
    expect(place()).toBe(before);
    await pass(5000);
    await page.answer(OK);
    expect(page.seek).toHaveBeenCalledTimes(1);
  });

  it('the reading is held after the take starts until the listening is back at the held word, or the wait runs out (#4425)', async () => {
    const page = await mount();
    const place = () => document.querySelector('[data-reading-cursor], [aria-current]')?.textContent;
    const before = place();
    await page.takeKey();
    await page.hear({ type: 'position', read: 8, committed: 8, status: 'listening', jump: null, skipped: null });
    await page.answer(OK);
    expect(page.seek).toHaveBeenCalledTimes(1);
    expect(place()).toBe(before);
    await pass(2500);
    expect(place()).not.toBe(before);
  });

  it('a move made while the listening is still seeking back is sought too, and is not undone (#4425)', async () => {
    const page = await mount();
    const place = () => document.querySelector('[data-reading-cursor], [aria-current]')?.textContent;
    await page.takeKey();
    await page.hear({ type: 'position', read: 8, committed: 8, status: 'listening', jump: null, skipped: null });
    await page.answer(OK);
    await page.press('ArrowRight', 'ArrowRight');
    expect(page.seek).toHaveBeenCalledTimes(2);
    const moved = place();
    const word = (page.seek.mock.calls.at(-1) as unknown as [number])[0];
    await page.hear({ type: 'position', read: word, committed: word, status: 'listening', jump: 'restart', skipped: null });
    await pass(2500);
    expect(place()).toBe(moved);
  });

  it('Stop is busy from the press to the answer, and pressing it again starts nothing', async () => {
    const page = await mount();
    await page.takeKey();
    await page.answer(OK);
    let stopped = () => {};
    page.recordStop.mockImplementationOnce(() => new Promise((done) => (stopped = () => done({ ok: true, changed: true, message: '', undoSteps: 1 }))));
    await pass(2000);
    await page.takeKey();
    expect(brec().getAttribute('aria-busy')).toBe('true');
    expect(brec().getAttribute('aria-label')).toBe('Stop, waiting for the take to stop');
    await pass(1500);
    await page.takeKey();
    await page.click();
    await act(async () => stopped());
    await pass(200);
    expect(page.recordStop).toHaveBeenCalledTimes(1);
    expect(page.recordStart).toHaveBeenCalledTimes(1);
  });
});

describe('the screen shows recording without the message', () => {
  const rec = () => screen.queryByText(/^REC\b/)?.textContent ?? null;

  it('a called-off take the DAW starts shows REC · stopping until it is stopped, its message dismissed or not', async () => {
    const page = await mount();
    await page.takeKey();
    await pass(1500);
    await page.takeKey();
    expect(rec()).toBeNull();
    await page.records();
    await act(async () => void page.overlay.getSnapshot().toasts.forEach((toast) => page.overlay.dismissToast(toast.id)));
    expect(page.toasts()).toEqual([]);
    expect(rec()).toBe('REC · stopping');
    // Record and the take clock are as they were.
    expect(brec().getAttribute('aria-busy')).toBe('true');
    await page.answer(OK);
    expect(rec()).toBeNull();
  });

  it('a start not yet answered shows REC once the DAW records, and Stop shows REC · stopping while it waits', async () => {
    const page = await mount();
    await page.takeKey();
    expect(rec()).toBeNull();
    await page.records();
    expect(rec()).toBe('REC');
    await page.answer(OK);
    let stopped = () => {};
    page.recordStop.mockImplementationOnce(() => new Promise((done) => (stopped = () => done({ ok: true, changed: true, message: '', undoSteps: 1 }))));
    await pass(2000);
    await page.takeKey();
    expect(rec()).toBe('REC · stopping');
    await act(async () => stopped());
    await pass(200);
    expect(rec()).toBeNull();
  });

  it('a press kept while REAPER has not said what it records says that it waits, and how to call it off (design review of #5021)', async () => {
    const page = await mount();
    page.daw.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: 'recording', playPosition: 3 });
    page.dawHolds.unread = true;
    await page.records();
    await page.takeKey();
    await pass(1200);
    expect(page.toasts()).toContainEqual(expect.stringMatching(/^Waiting for REAPER to start the take\. Press again/));
  });

  it('a take the narrator starts in REAPER shows REC · REAPER from the moment REAPER records', async () => {
    const page = await mount();
    page.daw.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: 'recording', playPosition: 3 });
    page.dawHolds.on = true;
    await page.records();
    expect(rec()).toBe('REC · REAPER');
  });

  it("the app's own stop of a called-off take starts no press guard: the next press, at once, starts a take and says what was kept", async () => {
    const page = await mount();
    await page.takeKey();
    await pass(1500);
    await page.takeKey();
    await pass(1500);
    await page.records();
    await page.answer(OK);
    expect(page.toasts()).toEqual(['REAPER had started the take you called off, so the Booth stopped it. The short recording is kept in REAPER.']);
    expect(page.recordStop).toHaveBeenCalledTimes(1);
    await page.takeKey();
    await pass(200);
    expect(page.recordStart).toHaveBeenCalledTimes(2);
  });

  it('a double press that falls either side of the app stopping a called-off take starts nothing; a later press does', async () => {
    const page = await mount();
    await page.takeKey();
    await pass(1500);
    await page.takeKey();
    await pass(1500);
    await page.records();
    await page.takeKey(); // ignored: the take is being stopped
    await page.answer(OK);
    await pass(200);
    await page.takeKey();
    await pass(200);
    expect(page.recordStart).toHaveBeenCalledTimes(1);
    await pass(1000);
    await page.takeKey();
    await pass(200);
    expect(page.recordStart).toHaveBeenCalledTimes(2);
  });

  it('R ignored while a called-off take is stopped guards the next press too, as Space does', async () => {
    const page = await mount();
    await page.takeKey();
    await pass(1500);
    await page.takeKey();
    await pass(1500);
    await page.records();
    await page.press('r', 'KeyR'); // ignored: the take is being stopped
    await page.answer(OK);
    await page.press('r', 'KeyR');
    await pass(200);
    expect(page.recordStart).toHaveBeenCalledTimes(1);
    await pass(1000);
    await page.press('r', 'KeyR');
    await pass(200);
    expect(page.recordStart).toHaveBeenCalledTimes(2);
  });

  it('shows the call-off notice again on a Booth opened before the answer, though it was closed', async () => {
    const page = await mount();
    await leaveDuringStart(page);
    await pass(LEAVE_WAIT_MS + 1000);
    page.view.unmount();
    for (const toast of page.overlay.getSnapshot().toasts) act(() => page.overlay.dismissToast(toast.id));
    expect(page.toasts()).toEqual([]);
    page.show();
    await pass(100);
    expect(page.toasts()).toEqual([START_CALLED_OFF_SENT('REAPER')]);
  });

  it.each(['Record', 'Cold read'])('%s mode: R pressed again during a slow start calls it off after 1 s, and a third R takes that back', async (mode) => {
    const page = await mount();
    if (mode === 'Cold read') {
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
      const group = await screen.findByRole('radiogroup', { name: 'Main button' });
      await act(async () => void fireEvent.click(within(group).getByRole('radio', { name: 'Cold read' })));
      await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' }));
      await pass(1500);
    }
    const r = () => page.press('r', 'KeyR');
    await r();
    await pass(200);
    await r(); // inside the guard: a double tap
    expect(page.toasts()).not.toContain(START_CALLED_OFF_SENT('REAPER'));
    await pass(1500);
    await r();
    expect(page.toasts()).toContain(START_CALLED_OFF_SENT('REAPER'));
    await pass(1500);
    await r();
    expect(page.toasts()).toEqual([startWaitingSentence('REAPER')]);
    await page.answer(OK);
    expect(page.recordStart).toHaveBeenCalledTimes(1);
    expect(page.recordStop).not.toHaveBeenCalled();
  });
});

// #5196: a busy page handles the second press of a double press seconds late. What counts is when it was made.
describe('a second press handled late by a busy page', () => {
  it.each([
    ['Space', () => latePress(1400, document.body, 'Space')],
    ['R', () => latePress(1400, document.body, 'KeyR')],
    ['a click', () => latePress(1400, brec())],
  ])('does not call off the start it doubled (%s); a press made after the guard does', async (_name, doubled) => {
    const page = await mount();
    await page.takeKey();
    await pass(1500);
    await doubled();
    await pass(50);
    expect(page.toasts()).not.toContain(START_CALLED_OFF_SENT('REAPER'));
    await latePress(100, brec());
    await pass(50);
    expect(page.toasts()).toContain(START_CALLED_OFF_SENT('REAPER'));
  });

  it('after calling off a start the DAW did not have yet, starts nothing', async () => {
    const page = await mount();
    page.check.ms = 6000;
    await page.takeKey();
    await pass(1500);
    await page.takeKey();
    expect(page.toasts()).toContain(START_CALLED_OFF);
    page.check.ms = 0;
    await pass(1500);
    await latePress(1400, document.body, 'Space');
    await pass(10_000);
    expect(page.recordStart).not.toHaveBeenCalled();
  });

  it('with the mode on Cold read, does not call off the R take it doubled', async () => {
    const page = await mount();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
    const group = await screen.findByRole('radiogroup', { name: 'Main button' });
    await act(async () => void fireEvent.click(within(group).getByRole('radio', { name: 'Cold read' })));
    await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' }));
    await pass(1500);
    await page.press('r', 'KeyR');
    await pass(1500);
    await latePress(1400, brec());
    await pass(50);
    expect(page.toasts()).not.toContain(START_CALLED_OFF_SENT('REAPER'));
  });
});
