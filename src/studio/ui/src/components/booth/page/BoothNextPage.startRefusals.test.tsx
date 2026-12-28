// @vitest-environment jsdom
// What refuses a start (#4175, #4209): a chapter that is opening, a microphone that is still being read, a Booth that was left. Each refusal is held by a test that fails when
// that refusal alone is taken out, and each one is shared by every way a start is asked: the key, the Record button, a cold read and the mode switch.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import { createOverlayService } from '../../../overlay/overlayService';
import type { NarrationApi } from '../../../types';
import { forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { START_GUARD_MS } from '../record/pressLimits';
import { CHAPTER_OPENING_SENTENCE, DROPPED_BY_CHAPTER, WAITING_FOR_MICROPHONE } from '../toastSentences';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

const never = () => new Promise<never>(() => {});

// The Booth is at `/booth`, as in the app: the page notes the path it was drawn at, and a path that differs is a Booth that was left.
beforeEach(() => {
  forgetAppTake();
  window.history.replaceState(null, '', '/booth?chapter=c1');
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

/** The Booth on chapter 1. With `holdChapterTwo` the second chapter's text never arrives, so the page keeps drawing chapter 1 while the address asks for 2 (a big chapter being read). */
function renderPage({ holdChapterTwo = false, api: over = {} }: { holdChapterTwo?: boolean; api?: Partial<NarrationApi> } = {}) {
  const api = pageApi({ passageMapRecordRun: async () => {}, teleprompterStop: async () => {}, ...over } as Partial<NarrationApi>);
  if (holdChapterTwo) {
    const real = api.manuscriptParagraphs.bind(api);
    api.manuscriptParagraphs = (chapterId: string) => (chapterId === 'c2' ? never() : real(chapterId));
  }
  const daw = dawFor('reaper');
  const recordStart = vi.spyOn(daw, 'recordStart');
  const overlay = createOverlayService();
  render(
    <BoothHost api={api} daw={daw} journal={newJournal()} overlay={overlay}>
      <BoothNextPage hasManuscript navigate={vi.fn()} />
    </BoothHost>,
  );
  const said = (sentence: string) => overlay.getSnapshot().toasts.some((toast) => toast.text === sentence);
  return { recordStart, overlay, said };
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const ready = async () => {
  await screen.findByText('Nobody', { exact: false });
  await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
};
const key = async (init: KeyboardEventInit = { key: ' ', code: 'Space' }) => {
  skipStartGuard();
  await act(async () => void fireEvent.keyDown(document.body, init));
  await settle();
};
const takeKey = () => key();
const switchKey = () => key({ key: ' ', code: 'Space', ctrlKey: true, altKey: true });
const main = () => document.getElementById('brec') as HTMLButtonElement;
const clickMain = async () => {
  skipStartGuard();
  await act(async () => void fireEvent.click(main()));
  await settle();
};
const chooseCold = async () => {
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
  const group = await screen.findByRole('radiogroup', { name: 'Main button' });
  await act(async () => void fireEvent.click(within(group).getByRole('radio', { name: 'Cold read' })));
  await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' }));
  await waitFor(() => expect(screen.queryByRole('radiogroup', { name: 'Main button' })).toBeNull());
};
/** The address the browser holds asks for another chapter (the page has not drawn it): a link, Next chapter or the chapter list has moved it. */
const addressAsks = async (chapter: string) => {
  window.history.replaceState(null, '', `/booth?chapter=${chapter}`);
  await settle();
};
const askForChapterTwo = () => addressAsks('c2');

describe('a chapter that is opening refuses a start, whichever way it is asked', () => {
  it('the take key says the chapter is opening and starts nothing; the next press, once the address agrees, records', async () => {
    const page = renderPage({ holdChapterTwo: true });
    await ready();
    await askForChapterTwo();
    await takeKey();
    expect(page.recordStart).not.toHaveBeenCalled();
    expect(page.said(CHAPTER_OPENING_SENTENCE)).toBe(true);
    await addressAsks('c1');
    await takeKey();
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
  });

  it('the address is read at the press, ahead of any render: a key pressed before the page has seen the new address is refused', async () => {
    const page = renderPage();
    await ready();
    // No wait for a render between the address moving and the key.
    window.history.replaceState(null, '', '/booth?chapter=c2');
    await takeKey();
    expect(page.recordStart).not.toHaveBeenCalled();
    expect(page.said(CHAPTER_OPENING_SENTENCE)).toBe(true);
  });

  it('the Record button is refused the same way, and says so', async () => {
    const page = renderPage({ holdChapterTwo: true });
    await ready();
    await askForChapterTwo();
    await clickMain();
    expect(page.recordStart).not.toHaveBeenCalled();
    expect(page.said(CHAPTER_OPENING_SENTENCE)).toBe(true);
  });

  it('a cold read from the main button is refused too, and starts no listening', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const page = renderPage({ holdChapterTwo: true, api: { teleprompterStart } as unknown as Partial<NarrationApi> });
    await ready();
    await chooseCold();
    expect(main().textContent).toMatch(/Cold read/);
    await askForChapterTwo();
    await clickMain();
    expect(teleprompterStart).not.toHaveBeenCalled();
    expect(page.said(CHAPTER_OPENING_SENTENCE)).toBe(true);
  });

  it('Ctrl+Alt+Space starts no cold read and leaves the mode on Record', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const page = renderPage({ holdChapterTwo: true, api: { teleprompterStart } as unknown as Partial<NarrationApi> });
    await ready();
    await askForChapterTwo();
    await switchKey();
    expect(teleprompterStart).not.toHaveBeenCalled();
    expect(page.said(CHAPTER_OPENING_SENTENCE)).toBe(true);
    expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy();
  });

  it('a take that runs is always stopped, a chapter opening or not', async () => {
    const page = renderPage({ holdChapterTwo: true });
    await ready();
    await takeKey();
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
    await screen.findByRole('button', { name: /^Stop$/ });
    await askForChapterTwo();
    skipStartGuard();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 1100))));
    await takeKey();
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Stop$/ })).toBeNull());
    expect(page.said(CHAPTER_OPENING_SENTENCE)).toBe(false);
  });
});

describe('a Booth that was left starts nothing', () => {
  it('a take key once the address is on another page (Production, the palette, the rail, a project switch) starts nothing and says nothing; back on the Booth it records', async () => {
    const page = renderPage();
    await ready();
    window.history.replaceState(null, '', '/');
    await takeKey();
    await clickMain();
    expect(page.recordStart).not.toHaveBeenCalled();
    expect(page.overlay.getSnapshot().toasts).toEqual([]);
    window.history.replaceState(null, '', '/booth?chapter=c1');
    await takeKey();
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
  });

  it('a cold read and the mode switch start nothing either', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    renderPage({ api: { teleprompterStart } as unknown as Partial<NarrationApi> });
    await ready();
    window.history.replaceState(null, '', '/production');
    await switchKey();
    expect(teleprompterStart).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy();
  });
});

describe('a press made while the microphone is still being read is kept (#5019)', () => {
  const silent = { api: { teleprompterDevices: () => never() } as unknown as Partial<NarrationApi> };

  it('a take key starts the take once the read has had its 3 s, from that one press', async () => {
    const page = renderPage(silent);
    await ready();
    await takeKey();
    expect(page.recordStart).not.toHaveBeenCalled();
    await waitFor(() => expect(page.said(WAITING_FOR_MICROPHONE)).toBe(true), { timeout: 3000 });
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1), { timeout: 6000 });
    expect(page.said(WAITING_FOR_MICROPHONE)).toBe(false);
  }, 15_000);

  it('the Record button is kept the same way, and a second press calls it off for good', async () => {
    const page = renderPage(silent);
    await ready();
    await clickMain();
    await new Promise((done) => setTimeout(done, START_GUARD_MS + 100));
    await clickMain();
    await new Promise((done) => setTimeout(done, 2500));
    expect(page.recordStart).not.toHaveBeenCalled();
    expect(page.said(WAITING_FOR_MICROPHONE)).toBe(false);
  }, 15_000);
});

// #5027: a chapter change or leaving in the first moments after Record dropped the press with no message.
describe('a press the narrator moves away from before the take starts is answered (#5027)', () => {
  const silent = { api: { teleprompterDevices: () => never() } as unknown as Partial<NarrationApi> };

  it('a chapter change: says no take started, and none starts in either chapter', async () => {
    const page = renderPage(silent);
    await ready();
    await takeKey();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Next chapter' })));
    await waitFor(() => expect(page.said(DROPPED_BY_CHAPTER)).toBe(true));
    await new Promise((done) => setTimeout(done, 3500));
    expect(page.recordStart).not.toHaveBeenCalled();
  }, 15_000);
});
