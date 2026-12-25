import { saveColdMode } from '../components/booth/page/coldMode';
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
  // Exactly the route the page has: `/editing/<id>` takes one segment after the page, the others none (`/booth/x` and `/editing/a/b` are not routes: they name nothing), and a trailing slash is fine.
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length > (path === '/editing' ? 2 : 1)) return undefined;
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
    case 'script':
    case 'story-bible':
    case 'settings':
      return undefined;
    default: {
      // A new kind of address must be put above or left out on purpose.
      const unhandled: never = address;
      return unhandled;
    }
  }
}

/**
 * The click that opens a link into a chapter page makes that page's chapter the project's last (#4099): the narrator chose it. Called where the app carries out a move the narrator
 * made by a click (a link, a menu row, a command), never where an address is merely read or recovered (Back, Forward, a reload, a typed or external deep link), so those write
 * nothing. `chapterIds` are the book's: a file path in `#file=` or a stale id is not a chapter and keeps nothing.
 */
export function openChapterIn(projectFolder: string, destination: string, chapterIds: readonly string[] | undefined): void {
  const chapter = chapterNamedBy(destination);
  if (chapter && projectFolder && chapterIds?.includes(chapter)) saveSharedChapter(projectFolder, chapter);
}

/**
 * A click on another page that opens the Booth at a chapter or a line (Record in Booth, Open in Booth) is coming to record: the main button says
 * Record again, so nobody reads a passage into a cold read by mistake. The nav item names no chapter, and Back is no click: both keep the choice.
 */
function arriveToRecord(projectFolder: string, destination: string, from: string): void {
  const [path, search = ''] = destination.split('?');
  if (path !== '/booth' || from === '/booth') return;
  const read = readAddress('booth', { search: `?${search}`, hash: '' });
  if (read.kind === 'address' && read.address.page === 'booth' && (read.address.target || read.address.pickups)) saveColdMode(projectFolder, false);
}

/** A move to a path the app carries out. `write` is true only when the narrator's click opened it (a link, a menu row): a Back the app recovers itself, or a return to where the narrator came from, is not a choice. */
export type PathMove = { path: string; state?: unknown; after?: () => void; write: boolean };

/**
 * The one place a path move is carried out, whether at once or after an Unsaved changes question: the link's chapter is written first (when `write`), then the router moves, then `after` runs.
 * `chapterIds` are the book's, as for `openChapterIn`.
 */
export function carryOutPathMove(
  move: PathMove,
  to: {
    projectFolder: string;
    chapterIds: readonly string[] | undefined;
    /** The page the move leaves. */
    from: string;
    navigate: (path: string, options?: { state: unknown }) => void;
  },
): void {
  if (move.write) {
    openChapterIn(to.projectFolder, move.path, to.chapterIds);
    arriveToRecord(to.projectFolder, move.path, to.from);
  }
  to.navigate(move.path, move.state === undefined ? undefined : { state: move.state });
  move.after?.();
}
