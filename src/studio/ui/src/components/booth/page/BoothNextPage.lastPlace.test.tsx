// @vitest-environment jsdom
// Resume: the Booth opened with no chapter named opens the chapter the narrator last left in this project, at the place they left.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import { createOverlayService } from '../../../overlay/overlayService';
import { forgetAppTake } from '../record/useRecordControl';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';
import { chosenStartOf, keepChosenStart, loadLastPlace, noteTake } from './lastPlace';
import type { NarrationApi } from '../../../types';
import { seedLastPlace } from './testLastPlace';

const KEY = 'narration.proof.lastChapter./proj';
const keep = (place: { chapterId: string; paragraphId: string; word: number }) => seedLastPlace('/proj', place);

beforeEach(() => forgetAppTake());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

let address = '';
let navigateTo: (to: string) => void = () => undefined;
function Address() {
  const location = useLocation();
  address = location.search;
  navigateTo = useNavigate();
  return null;
}

function renderPage({ search = '', projectFolder = '/proj', api = {} }: { search?: string; projectFolder?: string; api?: Partial<NarrationApi> } = {}) {
  // BoothHost defaults to ?chapter=c1; an empty search is the Booth opened with no chapter named.
  return render(
    <BoothHost api={pageApi(api as never)} daw={dawFor('reaper')} journal={newJournal()} overlay={createOverlayService()} search={search}>
      <BoothNextPage hasManuscript navigate={vi.fn()} projectFolder={projectFolder} />
      <Address />
    </BoothHost>,
  );
}
const reading = () => document.querySelector('[data-current]')?.textContent;
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

const placed = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 300))));

describe('the Booth returns to where the narrator left it', () => {
  it('opens-on-the-chapter-and-the-word-they-left', async () => {
    keep({ chapterId: 'c1', paragraphId: 'p3', word: 3 });
    renderPage();
    await waitFor(() => expect(reading()).toBe('walked'));
    await waitFor(() => expect(address).toContain('chapter=c1'));
  });

  it('a-chapter-the-host-is-sure-has-nothing-recorded-opens-at-its-top', async () => {
    keep({ chapterId: 'c1', paragraphId: 'p3', word: 3 });
    const manuscriptChapters = async () => {
      const list = await pageApi().manuscriptChapters();
      return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, nothingRecorded: true as const })) };
    };
    renderPage({ api: { manuscriptChapters } });
    await waitFor(() => expect(reading()).toBe('Chapter'));
  });

  it('a-chapter-a-take-was-made-in-this-run-keeps-the-place-though-the-list-still-says-nothing-is-recorded', async () => {
    keep({ chapterId: 'c1', paragraphId: 'p3', word: 3 });
    noteTake('/proj', 'c1');
    const manuscriptChapters = async () => {
      const list = await pageApi().manuscriptChapters();
      return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, nothingRecorded: true as const })) };
    };
    renderPage({ api: { manuscriptChapters } });
    await waitFor(() => expect(reading()).toBe('walked'));
  });

  // #3858: a start word picked by hand is remembered while the app runs, also in a chapter with nothing recorded, until a take uses it.
  it('a-start-the-narrator-chose-is-still-chosen-after-leaving-and-a-take-uses-it-up', async () => {
    const manuscriptChapters = async () => {
      const list = await pageApi().manuscriptChapters();
      return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, nothingRecorded: true as const })) };
    };
    const open = () => renderPage({ search: '?chapter=c1', api: { manuscriptChapters } });
    open();
    await waitFor(() => expect(reading()).toBe('Chapter'));
    act(() => void screen.getByText('away.').click());
    await waitFor(() => expect(reading()).toBe('away.'));
    cleanup();

    open();
    await waitFor(() => expect(reading()).toBe('away.'));
    cleanup();

    noteTake('/proj', 'c1');
    window.localStorage.clear();
    open();
    await waitFor(() => expect(reading()).toBe('Chapter'));
    // The first word shows before the chapter is placed: wait for the placing, then read the word.
    await placed();
    expect(reading()).toBe('Chapter');
  });

  // #3858: only a chapter with nothing recorded remembers a chosen start; where something is recorded it resumes where the recording ends.
  it('keeps-no-chosen-start-after-a-take-or-in-a-chapter-with-something-recorded', async () => {
    noteTake('/proj', 'c1');
    renderPage({ search: '?chapter=c1' });
    await waitFor(() => expect(reading()).toBe('Chapter'));
    act(() => void screen.getByText('away.').click());
    await waitFor(() => expect(reading()).toBe('away.'));
    expect(chosenStartOf('/proj', 'c1')).toBeNull();
    cleanup();
    window.sessionStorage.clear();
    window.localStorage.clear();

    const manuscriptChapters = async () => {
      const list = await pageApi().manuscriptChapters();
      const recordedThrough = { paragraphId: 'p2', word: 0, percent: 30, complete: false, source: 'booth' as const, confident: true };
      return { ...list, chapters: list.chapters.map((chapter) => (chapter.id === 'c1' ? { ...chapter, recordedThrough } : chapter)) };
    };
    renderPage({ search: '?chapter=c1', api: { manuscriptChapters } });
    await waitFor(() => expect(reading()).not.toBe('Chapter'));
    await screen.findByText('away.');
    act(() => void screen.getByText('away.').click());
    await waitFor(() => expect(reading()).toBe('away.'));
    expect(chosenStartOf('/proj', 'c1')).toBeNull();
  });

  // Audio that reaches no further than the title has no end to resume at, yet Record at a remembered word would still go over it.
  it('uses-no-chosen-start-where-the-track-holds-audio', async () => {
    keepChosenStart('/proj', 'c1', { paragraphId: 'p3', word: 3, paragraph: 'She turned and walked away. The roses watched her go.' });
    const manuscriptChapters = async () => {
      const list = await pageApi().manuscriptChapters();
      return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, recordedSeconds: 4 })) };
    };
    renderPage({ search: '?chapter=c1', api: { manuscriptChapters } });
    await waitFor(() => expect(reading()).toBe('Chapter'));
    await placed();
    expect(reading()).toBe('Chapter');
  });

  it('uses-the-chosen-start-where-the-track-holds-none', async () => {
    keepChosenStart('/proj', 'c1', { paragraphId: 'p3', word: 3, paragraph: 'She turned and walked away. The roses watched her go.' });
    renderPage({ search: '?chapter=c1' });
    await waitFor(() => expect(reading()).toBe('walked'));
  });

  it('opens-on-another-chapter-than-the-first', async () => {
    keep({ chapterId: 'c2', paragraphId: 'q1', word: 2 });
    renderPage();
    await waitFor(() => expect(document.body.textContent).toContain('A new day began in the court.'));
    await waitFor(() => expect(reading()).toBe('day'));
    expect(address).toContain('chapter=c2');
  });

  it('keeps-the-place-as-the-reading-moves-and-does-not-overwrite-it-before-it-is-back', async () => {
    keep({ chapterId: 'c1', paragraphId: 'p3', word: 3 });
    renderPage();
    await waitFor(() => expect(reading()).toBe('walked'));
    expect(loadLastPlace('/proj')).toEqual({ chapterId: 'c1', paragraphId: 'p3', word: 3 });
    act(() => void screen.getByText('away.').click());
    await settle();
    await waitFor(() => expect(loadLastPlace('/proj')).toMatchObject({ chapterId: 'c1', paragraphId: 'p3', word: 4 }));
  });

  it('a-chapter-named-in-the-address-wins-and-the-address-alone-writes-nothing', async () => {
    keep({ chapterId: 'c2', paragraphId: 'q1', word: 2 });
    renderPage({ search: '?chapter=c1' });
    await waitFor(() => expect(document.body.textContent).toContain('Off with her head'));
    expect(address).toContain('chapter=c1');
    await settle();
    expect(window.localStorage.getItem(KEY)).toBe('c2'); // only the narrator's own pick, or the app carrying out their link, makes a chapter the last one
  });

  it('a-reload-keeps-the-chapter-in-the-address-and-the-place-in-it', async () => {
    keep({ chapterId: 'c1', paragraphId: 'p3', word: 3 });
    renderPage({ search: '?chapter=c1' });
    await waitFor(() => expect(reading()).toBe('walked'));
  });

  it('a-link-with-a-line-in-it-is-not-moved-to-the-kept-place', async () => {
    keep({ chapterId: 'c1', paragraphId: 'p3', word: 3 });
    renderPage({ search: '?chapter=c1&para=p2&at=0' });
    await waitFor(() => expect(document.body.textContent).toContain('Off with her head'));
    await settle();
    expect(reading()).not.toBe('walked');
  });

  it('a-chapter-that-is-gone-opens-the-first-as-before', async () => {
    keep({ chapterId: 'deleted', paragraphId: 'x', word: 1 });
    renderPage();
    await waitFor(() => expect(document.body.textContent).toContain('The Garden was quiet'));
  });

  it('a-paragraph-that-is-gone-opens-the-chapter-at-its-start', async () => {
    keep({ chapterId: 'c2', paragraphId: 'gone', word: 5 });
    renderPage();
    await waitFor(() => expect(document.body.textContent).toContain('A new day began in the court.'));
    // The start of a chapter is its title, the first line read (#2251 item 7).
    await waitFor(() => expect(reading()).toBe('Chapter'));
  });

  it('another-project-keeps-its-own-place', async () => {
    keep({ chapterId: 'c2', paragraphId: 'q1', word: 2 });
    renderPage({ projectFolder: '/other' });
    await waitFor(() => expect(document.body.textContent).toContain('The Garden was quiet'));
    expect(address).not.toContain('chapter=c2');
  });

  it('with-no-project-nothing-is-read-or-kept', async () => {
    keep({ chapterId: 'c2', paragraphId: 'q1', word: 2 });
    renderPage({ projectFolder: '' });
    await waitFor(() => expect(document.body.textContent).toContain('The Garden was quiet'));
    expect(window.localStorage.getItem('narration.proof.lastChapter.')).toBeNull();
  });

  it('blocked-storage-opens-the-Booth-as-it-did', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    renderPage();
    await waitFor(() => expect(document.body.textContent).toContain('The Garden was quiet'));
    vi.restoreAllMocks();
  });
});

describe('the DAW goes back to the chapter the narrator left after a restart (#3428, A12)', () => {
  const goTo = () => vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
  const dawOn = (chapterId: string) => vi.fn(async () => ({ ok: true, message: '', chapterId, selected: 1, cursor: 5 }));
  it.each([['c1'], ['c2']])('after a restart the DAW is moved to the kept chapter %s once, when the DAW is on another', async (chapterId) => {
    keep({ chapterId, paragraphId: chapterId === 'c1' ? 'p3' : 'q1', word: 2 });
    const dawGoToChapter = goTo();
    const dawPlace = dawOn(chapterId === 'c1' ? 'c2' : 'c1');
    renderPage({ api: { dawGoToChapter, dawPlace } });
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledWith(chapterId, expect.any(String), expect.any(Number)));
    await settle();
    expect(dawGoToChapter).toHaveBeenCalledTimes(1);
  });

  it.each([['c1'], ['c2']])('the DAW already on the kept chapter %s is read and not moved', async (chapterId) => {
    keep({ chapterId, paragraphId: chapterId === 'c1' ? 'p3' : 'q1', word: 2 });
    const dawGoToChapter = goTo();
    const dawPlace = dawOn(chapterId);
    renderPage({ api: { dawGoToChapter, dawPlace } });
    await waitFor(() => expect(dawPlace).toHaveBeenCalled());
    await settle();
    await settle();
    expect(dawGoToChapter).not.toHaveBeenCalled();
  });

  it('a DAW with nothing selected is moved to the kept chapter', async () => {
    keep({ chapterId: 'c2', paragraphId: 'q1', word: 2 });
    const dawGoToChapter = goTo();
    renderPage({ api: { dawGoToChapter, dawPlace: dawOn('') } });
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledWith('c2', expect.any(String), expect.any(Number)));
  });

  it('a kept chapter that is gone is nothing remembered: the Booth follows the DAW and moves it nowhere', async () => {
    keep({ chapterId: 'deleted', paragraphId: 'x', word: 1 });
    const dawGoToChapter = goTo();
    renderPage({ api: { dawGoToChapter, dawPlace: dawOn('c2') } });
    await waitFor(() => expect(address).toContain('chapter=c2'));
    await settle();
    expect(dawGoToChapter).not.toHaveBeenCalled();
    // The chapter it fell back to is nobody's choice: the kept (gone) value is not overwritten by it.
    expect(window.localStorage.getItem(KEY)).toBe('deleted');
  });

  it('garbage in the kept place is nothing remembered too', async () => {
    window.localStorage.setItem(KEY, '');
    const dawGoToChapter = goTo();
    renderPage({ api: { dawGoToChapter, dawPlace: dawOn('c2') } });
    await waitFor(() => expect(address).toContain('chapter=c2'));
    await settle();
    expect(dawGoToChapter).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(KEY)).toBe('');
  });

  it('opening with nothing kept writes no last chapter, so it does not move the other pages or end Proof\u2019s All chapters (#4099)', async () => {
    renderPage({ search: '', api: { dawPlace: dawOn('c2') } });
    await waitFor(() => expect(address).toContain('chapter=c2'));
    await waitFor(() => expect(reading()).toBeTruthy());
    await settle();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it('an address that names a chapter writes nothing, however it got there: a reload, a Back, a typed or a pushed one', async () => {
    renderPage({ search: '?chapter=c2' });
    await waitFor(() => expect(reading()).toBeTruthy());
    await settle();
    expect(window.localStorage.getItem(KEY)).toBeNull();
    act(() => navigateTo('/booth?chapter=c1'));
    await waitFor(() => expect(address).toContain('chapter=c1'));
    await settle();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it('opening with nothing kept, then picking another chapter, keeps the picked chapter and not the one it opened on', async () => {
    renderPage({ api: { dawPlace: dawOn('c1') } });
    await waitFor(() => expect(address).toContain('chapter=c1'));
    await settle();
    expect(window.localStorage.getItem(KEY)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Next chapter' }));
    await waitFor(() => expect(address).toContain('chapter=c2'));
    await waitFor(() => expect(window.localStorage.getItem(KEY)).toBe('c2'));
  });
});

describe('nothing remembered and the DAW has no chapter (#4087)', () => {
  const goTo = () => vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
  it.each([
    ['no track selected', async () => ({ ok: true, message: '', chapterId: '', selected: 0, cursor: 0 })],
    ['no DAW linked', async () => ({ ok: false, message: 'No DAW is linked.', chapterId: '', selected: 0, cursor: 0 })],
  ])('%s: the Booth opens on chapter 1 and does not move the DAW to it', async (_name, answer) => {
    const dawGoToChapter = goTo();
    renderPage({ api: { dawGoToChapter, dawPlace: vi.fn(answer) } });
    await waitFor(() => expect(document.body.textContent).toContain('The Garden was quiet'));
    await settle();
    await settle();
    expect(dawGoToChapter).not.toHaveBeenCalled();
  });

  it('a remembered chapter wins over the DAW: the DAW is taken to it, never followed', async () => {
    keep({ chapterId: 'c1', paragraphId: 'p3', word: 2 });
    const dawGoToChapter = goTo();
    renderPage({ api: { dawGoToChapter, dawPlace: vi.fn(async () => ({ ok: true, message: '', chapterId: 'c2', selected: 1, cursor: 0 })) } });
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledWith('c1', expect.any(String), expect.any(Number)));
    expect(address).toContain('chapter=c1');
  });
});

describe('the last-read chapter and a running session in the one order (#4087)', () => {
  const goTo = () => vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
  const noChapter = async () => ({ ok: true, message: '', chapterId: '', selected: 0, cursor: 0 });

  it('a last-read chapter other than chapter 1 opens, and the DAW is not sent to it', async () => {
    const dawGoToChapter = goTo();
    renderPage({
      api: { dawGoToChapter, dawPlace: noChapter, readerState: async () => ({ ...(await pageApi().readerState()), activeChapter: 'Chapter Two' }) },
    });
    await waitFor(() => expect(document.body.textContent).toContain('A new day began in the court.'));
    await settle();
    await settle();
    expect(dawGoToChapter).not.toHaveBeenCalled();
  });

  const RUNNING_ON_TWO = async () => ({ phase: 'running', message: '', engine: null, chapter: 'c2', script: null, position: null }) as never;
  const lastReadOne = async () => ({ ...(await pageApi().readerState()), activeChapter: 'Chapter One' });
  const dawOnOne = async () => ({ ok: true, message: '', chapterId: 'c1', selected: 1, cursor: 0 });

  // A Booth that drops the running session (it would open the kept chapter, the DAW's or the last read), or checks the last read before it, opens chapter 1 here.
  it('a running reading session wins over the kept place, the DAW and the last read, and the DAW is not asked', async () => {
    keep({ chapterId: 'c1', paragraphId: 'p3', word: 2 });
    const dawPlace = vi.fn(dawOnOne);
    renderPage({ api: { dawPlace, teleprompterState: RUNNING_ON_TWO, readerState: lastReadOne } });
    await waitFor(() => expect(document.body.textContent).toContain('A new day began in the court.'));
    await settle();
    expect(dawPlace).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('The Garden was quiet');
  });

  it('a running reading session wins over the DAW and the last read when nothing is kept', async () => {
    const dawPlace = vi.fn(dawOnOne);
    renderPage({ api: { dawPlace, teleprompterState: RUNNING_ON_TWO, readerState: lastReadOne } });
    await waitFor(() => expect(document.body.textContent).toContain('A new day began in the court.'));
    await settle();
    expect(dawPlace).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('The Garden was quiet');
  });

  it('a last-read read that never answers holds the Booth for the DAW cap (3.5 s) and no longer, then opens the first chapter with text', async () => {
    // The clock is the test's alone (no auto-advance), so the bound is read off it exactly: a cap of 7 s would fail the second expect.
    vi.useFakeTimers();
    try {
      renderPage({ api: { dawPlace: noChapter, readerState: () => new Promise<never>(() => {}) } });
      await act(async () => void (await vi.advanceTimersByTimeAsync(3400)));
      expect(document.body.textContent).not.toContain('The Garden was quiet');
      await act(async () => void (await vi.advanceTimersByTimeAsync(300)));
      expect(document.body.textContent).toContain('The Garden was quiet');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a session read that never answers holds the Booth for the DAW cap (3.5 s) and no longer, then opens a chapter', async () => {
    vi.useFakeTimers();
    try {
      renderPage({ api: { dawPlace: noChapter, teleprompterState: () => new Promise<never>(() => {}) } });
      await act(async () => void (await vi.advanceTimersByTimeAsync(3400)));
      expect(document.body.textContent).not.toContain('The Garden was quiet');
      await act(async () => void (await vi.advanceTimersByTimeAsync(300)));
      expect(document.body.textContent).toContain('The Garden was quiet');
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaving the Booth clears the caps of reads that never answer, and the DAW is not asked afterwards', async () => {
    vi.useFakeTimers();
    try {
      const dawPlace = vi.fn(noChapter);
      const never = () => new Promise<never>(() => {});
      const page = renderPage({ api: { dawPlace, readerState: never, teleprompterState: never } });
      await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
      page.unmount();
      expect(vi.getTimerCount()).toBe(0);
      await act(async () => void (await vi.advanceTimersByTimeAsync(4000)));
      expect(dawPlace).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
