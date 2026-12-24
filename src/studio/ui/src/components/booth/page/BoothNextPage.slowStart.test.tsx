// @vitest-environment jsdom
// #4355: the take key while a record start is out on a slow DAW link. It calls the start off and says so, pressed again takes it back, never sends a
// second start, and a long wait is said once.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../../../api/uiLog', () => ({ logUi: vi.fn() }));

import type { DawRecordStart } from '../../../ports/daw';
import { createOverlayService } from '../../../overlay/overlayService';
import type { NarrationApi } from '../../../types';
import { forgetListeningClaims } from '../listening/listeningClaims';
import { CALLED_OFF_STOPPED, forgetAppTake } from '../record/useRecordControl';
import { LEAVE_WAIT_MS } from '../leave/useBoothLeaveGuard';
import { START_CALLED_OFF, START_CALLED_OFF_SENT, startWaitingSentence } from '../toastSentences';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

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

async function mount() {
  let answer: (result: DawRecordStart) => void = () => {};
  const recordStart = vi.fn(() => new Promise<DawRecordStart>((resolve) => (answer = resolve)));
  const recordStop = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 1 }));
  const teleprompterStop = vi.fn(async () => {});
  const overlay = createOverlayService();
  // A project check that is slow to answer, so a start is not yet with the DAW.
  const check = { ms: 0 };
  const api = pageApi({
    teleprompterStart: vi.fn(async () => ({ status: 'started' as const })),
    teleprompterStop,
    bootstrap: async () => {
      if (check.ms) await new Promise((done) => setTimeout(done, check.ms));
      return { ...(await pageApi().bootstrap()), dawFileLinked: true, dawReachable: true, dawProjectMatches: true };
    },
  } as Partial<NarrationApi>);
  const view = render(
    <BoothHost api={api} daw={{ ...dawFor('reaper'), recordStart, recordStop }} journal={newJournal()} overlay={overlay}>
      <BoothNextPage hasManuscript navigate={vi.fn()} />
    </BoothHost>,
  );
  await screen.findByRole('button', { name: /^Record$/ });
  await pass(1000);
  const takeKey = async () => {
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await pass(50);
  };
  return {
    recordStart,
    recordStop,
    takeKey,
    overlay,
    view,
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
