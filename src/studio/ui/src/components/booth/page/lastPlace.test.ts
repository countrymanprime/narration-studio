// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAPTER_PLACES_KEPT, chapterChoice, keptChapterIn, loadChapterPlace, loadLastPlace, saveLastPlace } from './lastPlace';

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('the Booth remembers where the narrator left it, per project', () => {
  it('returns what was saved, for that project only', () => {
    saveLastPlace('/books/a', { chapterId: 'c2', paragraphId: 'p9', word: 4 }, true);
    expect(loadLastPlace('/books/a')).toEqual({ chapterId: 'c2', paragraphId: 'p9', word: 4 });
    expect(loadLastPlace('/books/b')).toBeNull();
  });

  it('keeps projects with spaces, Unicode and a trailing dot apart', () => {
    saveLastPlace('/books/my book', { chapterId: 'c1', paragraphId: 'p1', word: 0 }, true);
    saveLastPlace('/books/日本.', { chapterId: 'c3', paragraphId: 'p2', word: 1 }, true);
    expect(loadLastPlace('/books/my book')?.chapterId).toBe('c1');
    expect(loadLastPlace('/books/日本.')?.chapterId).toBe('c3');
    expect(loadLastPlace('/books/日本')).toBeNull();
  });

  it('takes the chapter from the project\u2019s one last chapter, and the place from what the Booth kept for it', () => {
    window.localStorage.setItem('narration.proof.lastChapter./p', 'c1');
    expect(loadLastPlace('/p')).toEqual({ chapterId: 'c1', paragraphId: '', word: 0 });
    saveLastPlace('/p', { chapterId: 'c1', paragraphId: 'p1', word: 3 }, true);
    expect(loadLastPlace('/p')).toEqual({ chapterId: 'c1', paragraphId: 'p1', word: 3 });
    // Another page moved the project to another chapter: the Booth opens there, at its own place in that chapter (none here).
    window.localStorage.setItem('narration.proof.lastChapter./p', 'c2');
    expect(loadLastPlace('/p')).toEqual({ chapterId: 'c2', paragraphId: '', word: 0 });
  });

  it('keeps a place in no key of its own: the old last-place key is never read', () => {
    window.localStorage.setItem('narration.booth.lastPlace./p', '{"chapterId":"c1","paragraphId":"p1","word":3}');
    expect(loadLastPlace('/p')).toBeNull();
    expect(loadChapterPlace('/p', 'c1')).toBeNull();
  });

  it('survives storage that throws, on read and on write', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(loadLastPlace('/p')).toBeNull();
    expect(() => saveLastPlace('/p', { chapterId: 'c1', paragraphId: 'p1', word: 0 }, true)).not.toThrow();
  });
});

describe('the Booth remembers the place in every chapter, not only the last one', () => {
  it('keeps each chapter its own place when the narrator moves between chapters', () => {
    saveLastPlace('/books/a', { chapterId: 'c1', paragraphId: 'p4', word: 7 }, true);
    saveLastPlace('/books/a', { chapterId: 'c2', paragraphId: 'p20', word: 1 }, true);
    expect(loadChapterPlace('/books/a', 'c1')).toEqual({ paragraphId: 'p4', word: 7 });
    expect(loadChapterPlace('/books/a', 'c2')).toEqual({ paragraphId: 'p20', word: 1 });
    expect(loadChapterPlace('/books/a', 'c3')).toBeNull();
    expect(loadChapterPlace('/books/b', 'c1')).toBeNull();
    // The last chapter left is still the one the Booth opens on with no chapter asked for.
    expect(loadLastPlace('/books/a')?.chapterId).toBe('c2');
  });

  it.each([
    ['not JSON', '{'],
    ['an array', '[1,2]'],
    ['a place with no paragraph', '{"c1":{"word":2}}'],
    ['a place that is a string', '{"c1":"p1"}'],
  ])('reads %s as nothing kept', (_, raw) => {
    window.localStorage.setItem('narration.booth.chapterPlaces./p', raw);
    expect(loadChapterPlace('/p', 'c1')).toBeNull();
  });

  it('keeps the most recent chapters when a project has more than it can hold', () => {
    for (let i = 0; i < CHAPTER_PLACES_KEPT + 5; i += 1) saveLastPlace('/big', { chapterId: `c${i}`, paragraphId: 'p', word: i }, true);
    expect(loadChapterPlace('/big', 'c0')).toBeNull();
    expect(loadChapterPlace('/big', `c${CHAPTER_PLACES_KEPT + 4}`)).toEqual({ paragraphId: 'p', word: CHAPTER_PLACES_KEPT + 4 });
  });

  it('opens as it would without storage when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => saveLastPlace('/p', { chapterId: 'c1', paragraphId: 'p1', word: 0 }, true)).not.toThrow();
    expect(loadChapterPlace('/p', 'c1')).toBeNull();
  });
});

describe('the one rule for the remembered chapter (#4087)', () => {
  const place = { chapterId: 'c2', paragraphId: 'p1', word: 3 };
  it('is the kept place when its chapter is in the list', () => {
    expect(keptChapterIn(place, ['c1', 'c2'])).toBe(place);
  });
  it.each([
    ['nothing kept', null, ['c1', 'c2']],
    ['the chapter is gone', place, ['c1', 'c3']],
    ['the list is not read yet', place, undefined],
    ['the list is empty', place, []],
  ])('is null when %s', (_name, kept, ids) => {
    expect(keptChapterIn(kept, ids)).toBeNull();
  });
});

describe('which chapter on screen is kept (#4099)', () => {
  const base = { askedByLink: false, kept: undefined as string | undefined, narratorChose: null as string | null, shown: 'c1' };
  it('keeps and counts a link’s chapter and the narrator’s pick by its id', () => {
    expect(chapterChoice({ ...base, askedByLink: true })).toEqual({ keep: true, choice: true });
    expect(chapterChoice({ ...base, narratorChose: 'c1' })).toEqual({ keep: true, choice: true });
  });
  it('keeps the kept chapter it opened on without counting it a choice', () => {
    expect(chapterChoice({ ...base, kept: 'c1' })).toEqual({ keep: true, choice: false });
  });
  it('never keeps a fallback, nor a chapter other than the one the narrator picked, even while a pick is on its way', () => {
    expect(chapterChoice({ ...base })).toEqual({ keep: false, choice: false });
    expect(chapterChoice({ ...base, narratorChose: 'c2' })).toEqual({ keep: false, choice: false }); // the pick is c2; c1 is what is shown meanwhile
  });
});
