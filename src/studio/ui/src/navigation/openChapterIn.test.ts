import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetSharedChapter, loadSharedChapter } from '../sharedChapter';
import { carryOutPathMove, openChapterIn } from './openChapterIn';

const ids = ['chapter-1', 'chapter-2', 'a b', 'credits-opening'];

describe('openChapterIn', () => {
  afterEach(() => forgetSharedChapter());

  it.each([
    ['/editing/chapter-2', 'chapter-2'],
    ['/editing/a%20b', 'a b'],
    ['/booth?chapter=chapter-1', 'chapter-1'],
    ['/proof?chapter=chapter-2', 'chapter-2'],
    ['/master#file=chapter-2', 'chapter-2'],
    ['/editing/chapter-2?finding=f1&t=3', 'chapter-2'],
    ['/editing/chapter-2/', 'chapter-2'],
    ['/booth?credits=opening', 'credits-opening'],
    ['/booth?chapter=chapter-1&para=p3&at=4', 'chapter-1'],
  ])('makes the chapter %s names the last one', (destination, chapter) => {
    openChapterIn('/p', destination, ids);
    expect(loadSharedChapter('/p')).toBe(chapter);
  });

  it.each([
    '/editing/%E0', // a malformed escape names nothing, and does not throw
    '/booth?chapter=%E0',
    `/proof?chapter=${'x'.repeat(600)}`, // far longer than any chapter id
    '/proof/chapter-1', // Proof's chapter view (the engine panel's Open in Proof) never reads the project's last chapter
    '/proof',
    '/editing/chapter-2/extra', // not a route: extra segments name nothing
    '/booth/chapter-2?chapter=chapter-1',
    '/Editing/chapter-2', // routes are exact-case
    '/proof?chapter=chapter-1&chapter=chapter-2', // two chapters: only `readAddress` calls that bad; a hand parse would take the first
    '/booth',
    '/editing',
    '/master#file=C%3A%5Cx.wav',
    '/proof?chapter=gone',
    '/pickups?chapter=chapter-1',
    '/settings#category=audio',
  ])('writes nothing for %s', (destination) => {
    openChapterIn('/p', destination, ids);
    expect(loadSharedChapter('/p')).toBe('');
  });

  it('writes nothing with no project or while the book is unknown', () => {
    openChapterIn('', '/proof?chapter=chapter-1', ids);
    openChapterIn('/p', '/proof?chapter=chapter-1', undefined);
    expect(loadSharedChapter('/p')).toBe('');
    expect(loadSharedChapter('')).toBe('');
  });
});

describe('carryOutPathMove', () => {
  it('writes the link’s chapter before it moves, then runs after', () => {
    const order: string[] = [];
    const navigate = vi.fn(() => void order.push(`navigate:${loadSharedChapter('/p')}`));
    carryOutPathMove({ path: '/editing/chapter-2', write: true, after: () => order.push('after') }, { projectFolder: '/p', chapterIds: ids, navigate });
    expect(order).toEqual(['navigate:chapter-2', 'after']);
  });

  it('writes nothing when the move is not a click’s, and still moves and runs after', () => {
    const navigate = vi.fn();
    const after = vi.fn();
    carryOutPathMove({ path: '/editing/chapter-2', state: { a: 1 }, write: false, after }, { projectFolder: '/p', chapterIds: ids, navigate });
    expect(loadSharedChapter('/p')).toBe('');
    expect(navigate).toHaveBeenCalledWith('/editing/chapter-2', { state: { a: 1 } });
    expect(after).toHaveBeenCalledTimes(1);
  });
});
