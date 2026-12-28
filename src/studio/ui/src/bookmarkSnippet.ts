// The words a bookmark sits on, for its title, its ribbon and the name of a change to it (#4777).
import type { Bookmark } from './api/contracts/bookmarks';

/** The words the mark sits on, from the start of its word, cut at `max` characters. Empty for a stale bookmark. */
export function bookmarkSnippet<B extends Pick<Bookmark, 'offset' | 'stale'>>(bookmark: B, lineText: (bookmark: B) => string | undefined, max = 56): string {
  if (bookmark.stale) return '';
  const text = lineText(bookmark) ?? '';
  let from = Math.min(bookmark.offset, text.length);
  while (from > 0 && /\S/.test(text[from - 1]) && /\S/.test(text[from] ?? ' ')) from--;
  const rest = text.slice(from).replace(/\s+/g, ' ').trim();
  if (rest.length <= max) return rest;
  const cut = rest.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), Math.floor(max / 2))).trimEnd() + '…';
}
