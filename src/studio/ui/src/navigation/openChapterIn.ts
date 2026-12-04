import { saveSharedChapter } from '../sharedChapter';
import { pageOfPath, readAddress, type AddressPage } from './address';

const CHAPTER_PAGES: readonly string[] = ['/editing', '/booth', '/proof', '/master'];

/** `/editing/<id>`'s id as the router hands it to a page: decoded, or undefined when the escape is malformed (the router would not match it either). */
function routeParam(pathname: string): string | undefined | null {
  const second = pathname.split('/')[2];
  if (second === undefined || second === '') return undefined;
  try {
    return decodeURIComponent(second);
  } catch {
    return null;
  }
}

/**
 * The chapter a destination names on a page that opens on one: `/editing/<id>`, `/booth?chapter=<id>`, `/proof?chapter=<id>`, `/master#file=<id>`. Read with the same
 * `readAddress` the pages use, so a bad address (too long, control characters, a malformed escape) names nothing. `/proof/<id>` is not one: that is Proof's chapter view
 * (the engine panel's "Open in Proof", `ProofChapterPage`), which does not read the project's last chapter, so a link to it keeps nothing.
 */
function chapterNamedBy(destination: string): string | undefined {
  let url: URL;
  try {
    url = new URL(destination, 'http://app.invalid');
  } catch {
    return undefined;
  }
  const path = pageOfPath(url.pathname);
  if (!CHAPTER_PAGES.includes(path)) return undefined;
  const page = path.slice(1) as AddressPage;
  const param = page === 'editing' ? routeParam(url.pathname) : undefined;
  if (param === null) return undefined;
  const read = readAddress(page, { search: url.search, hash: url.hash, ...(param !== undefined ? { param } : {}) });
  if (read.kind !== 'address') return undefined;
  const { address } = read;
  switch (address.page) {
    case 'editing':
    case 'proof':
      return address.chapter || undefined;
    case 'booth':
      return address.target ? ('chapter' in address.target ? address.target.chapter : `credits-${address.target.credits}`) : undefined;
    case 'master':
      return address.file || undefined;
    default:
      return undefined;
  }
}

/**
 * The click that opens a link into a chapter page makes that page's chapter the project's last (#4099): the narrator chose it. Called where the app carries out a move the narrator
 * made by a click (a link, a menu row, a command), never where an address is merely read or recovered (Back, Forward, a reload, a typed or external deep link), so those write
 * nothing. `chapterIds` are the book's: a file path in `#file=` or a stale id is not a chapter and keeps nothing.
 */
export function openChapterIn(projectFolder: string, destination: string, chapterIds: readonly string[] | undefined): void {
  const chapter = chapterNamedBy(destination);
  if (chapter && projectFolder && chapterIds?.includes(chapter)) saveSharedChapter(projectFolder, chapter, true);
}
