// @vitest-environment jsdom
// A take pressed while the chapter's text is still being read waits for it (#4543): no placeholder is drawn as script, and nothing is recorded early.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import { createOverlayService } from '../../../overlay/overlayService';
import type { ManuscriptParagraph, NarrationApi } from '../../../types';
import { forgetAppTake } from '../record/useRecordControl';
import { START_CALLED_OFF, TEXT_NOT_READ, WAITING_FOR_TEXT } from '../toastSentences';
import { START_BUSY_MOVE } from '../roll/useRoll';
import { BoothNextPage } from './BoothNextPage';
import { loadChapterPlace } from './lastPlace';
import { seedLastPlace } from './testLastPlace';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

beforeEach(() => {
  vi.useFakeTimers();
  forgetAppTake();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  window.localStorage.clear();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** `recorded` says the chapter is recorded part way, into its second paragraph. */
async function mount(search?: string, recorded = false) {
  let answer: (read: boolean) => void = () => {};
  const base = pageApi();
  const manuscriptParagraphs = (chapterId: string) =>
    new Promise<ManuscriptParagraph[]>((resolve, reject) => {
      answer = (read) => (read ? void base.manuscriptParagraphs(chapterId).then(resolve) : reject(new Error('The file is locked.')));
    });
  const daw = dawFor('reaper');
  const recordStart = vi.spyOn(daw, 'recordStart');
  const overlay = createOverlayService();
  const manuscriptChapters = async () => {
    const list = await base.manuscriptChapters();
    if (!recorded) return list;
    const recordedThrough = { paragraphId: 'p2', word: 3, percent: 45, complete: false, source: 'booth', confident: true } as const;
    return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, recordedThrough })) };
  };
  const lookups = vi.fn(async () => ({ outcome: 'never_recorded' as const }));
  render(
    <BoothHost
      api={pageApi({ manuscriptParagraphs, manuscriptChapters, boothPunchTarget: lookups } as Partial<NarrationApi>)}
      daw={daw}
      journal={newJournal()}
      overlay={overlay}
      search={search}
    >
      <BoothNextPage hasManuscript navigate={vi.fn()} projectFolder="/proj" />
    </BoothHost>,
  );
  await pass(1000);
  const space = async () => {
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await pass(50);
  };
  const answerText = async (read: boolean) => {
    await act(async () => answer(read));
    await pass(200);
  };
  const toasts = () => overlay.getSnapshot().toasts.map((toast) => toast.text);
  return { lookups, recordStart, space, answerText, toasts };
}

describe('a take pressed while the chapter’s text is being read', () => {
  it('draws the loading look and no placeholder, then starts one take when the text is there', async () => {
    const page = await mount();
    expect(screen.queryByText('Chapter text appears here.')).toBeNull();
    expect(screen.queryByText(/of audio left/)).toBeNull();
    await page.space();
    await pass(1100);
    expect(page.recordStart).not.toHaveBeenCalled();
    expect(page.toasts()).toContain(WAITING_FOR_TEXT);
    await page.answerText(true);
    expect(page.recordStart).toHaveBeenCalledTimes(1);
    expect(page.toasts()).not.toContain(WAITING_FOR_TEXT);
  });

  it.each([
    ['nothing chosen', '?chapter=c1', '', false],
    ['a line in the address', '?chapter=c1&para=p3&at=0', '', false],
    ['a place kept from the last visit', '?chapter=c1', 'p3', false],
    ['a chapter recorded part way', '?chapter=c1', '', true],
  ] as const)('%s: a press during the wait does what a press after the text does', async (_name, search, kept, recorded) => {
    const run = async (during: boolean) => {
      if (kept) seedLastPlace('/proj', { chapterId: 'c1', paragraphId: kept, word: 2 });
      const page = await mount(search, recorded);
      if (during) await page.space();
      await page.answerText(true);
      if (!during) await page.space();
      await pass(500);
      expect(page.toasts()).not.toContain(START_BUSY_MOVE);
      const made = { lookups: page.lookups.mock.calls, starts: page.recordStart.mock.calls, place: loadChapterPlace('/proj', 'c1') };
      cleanup();
      window.localStorage.clear();
      forgetAppTake();
      return made;
    };
    const after = await run(false);
    expect(await run(true)).toEqual(after);
  });

  it('a call-off takes the waiting message with it, and a read that then fails says nothing', async () => {
    const page = await mount();
    await page.space();
    await pass(1100);
    await page.space();
    await pass(1100);
    expect(page.toasts()).not.toContain(WAITING_FOR_TEXT);
    // Said at once, whether or not the text ever comes.
    expect(page.toasts()).toContain(START_CALLED_OFF);
    await page.answerText(false);
    expect(page.toasts()).not.toContain(TEXT_NOT_READ);
  });

  it('a second press calls it off', async () => {
    const page = await mount();
    await page.space();
    await pass(1100);
    await page.space();
    await page.answerText(true);
    expect(page.recordStart).not.toHaveBeenCalled();
  });

  it('text that cannot be read starts no take and says so', async () => {
    const page = await mount();
    await page.space();
    await page.answerText(false);
    expect(page.recordStart).not.toHaveBeenCalled();
    expect(page.toasts()).toContain(TEXT_NOT_READ);
    expect(screen.getByRole('heading', { name: 'The chapter’s text could not be read' })).toBeTruthy();
    expect(screen.queryByText(/text cannot follow your voice/i)).toBeNull();
  });
});
