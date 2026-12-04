import { afterEach, describe, expect, it } from 'vitest';
import { forgetSharedChapter, loadSharedChapter } from '../sharedChapter';
import { openChapterIn } from './openChapterIn';

const ids = ['chapter-1', 'chapter-2', 'a b'];

describe('openChapterIn', () => {
  afterEach(() => forgetSharedChapter());

  it.each([
    ['/editing/chapter-2', 'chapter-2'],
    ['/editing/a%20b', 'a b'],
    ['/booth?chapter=chapter-1', 'chapter-1'],
    ['/proof?chapter=chapter-2', 'chapter-2'],
    ['/master#file=chapter-2', 'chapter-2'],
    ['/editing/chapter-2?finding=f1&t=3', 'chapter-2'],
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
