// @vitest-environment jsdom
// A take pressed while the chapter's text is still being read waits for it (#4543): no placeholder is drawn as script, and nothing is recorded early.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import { createOverlayService } from '../../../overlay/overlayService';
import type { ManuscriptParagraph, NarrationApi } from '../../../types';
import { forgetAppTake } from '../record/useRecordControl';
import { TEXT_NOT_READ, WAITING_FOR_TEXT } from '../toastSentences';
import { BoothNextPage } from './BoothNextPage';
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

async function mount() {
  let answer: (read: boolean) => void = () => {};
  const base = pageApi();
  const manuscriptParagraphs = (chapterId: string) =>
    new Promise<ManuscriptParagraph[]>((resolve, reject) => {
      answer = (read) => (read ? void base.manuscriptParagraphs(chapterId).then(resolve) : reject(new Error('The file is locked.')));
    });
  const daw = dawFor('reaper');
  const recordStart = vi.spyOn(daw, 'recordStart');
  const overlay = createOverlayService();
  render(
    <BoothHost api={pageApi({ manuscriptParagraphs } as Partial<NarrationApi>)} daw={daw} journal={newJournal()} overlay={overlay}>
      <BoothNextPage hasManuscript navigate={vi.fn()} />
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
  return { recordStart, space, answerText, toasts };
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
  });
});
