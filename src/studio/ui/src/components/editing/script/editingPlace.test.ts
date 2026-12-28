// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { loadChapterPlace, saveChapterPlace } from '../../booth/page/lastPlace';
import { loadEditingCursor, saveEditingCursor } from './editingPlace';

afterEach(() => window.localStorage.clear());

describe("Editing's kept cursor (#4090)", () => {
  it('keeps one word per chapter of a project, apart from where the Booth resumes', () => {
    saveChapterPlace('/p', { chapterId: 'c1', paragraphId: 'p9', word: 4 });
    saveEditingCursor('/p', 'c1', 'p1:3');
    saveEditingCursor('/p', 'c2', 'p2:0');
    expect(loadEditingCursor('/p', 'c1')).toBe('p1:3');
    expect(loadEditingCursor('/p', 'c2')).toBe('p2:0');
    expect(loadEditingCursor('/q', 'c1')).toBeNull();
    expect(loadChapterPlace('/p', 'c1')).toEqual({ paragraphId: 'p9', word: 4 });
  });

  it('keeps the last heard word when the cursor is on an added one, and nothing without a project', () => {
    saveEditingCursor('/p', 'c1', 'p1:3');
    saveEditingCursor('/p', 'c1', 'p1:x2');
    saveEditingCursor('', 'c1', 'p1:7');
    expect(loadEditingCursor('/p', 'c1')).toBe('p1:3');
    expect(loadEditingCursor('', 'c1')).toBeNull();
  });
});
