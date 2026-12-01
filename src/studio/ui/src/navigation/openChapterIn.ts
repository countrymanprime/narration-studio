import { saveSharedChapter } from '../sharedChapter';

/** The chapter a destination address names on a chapter page, or undefined: `/editing/<id>`, `/booth?chapter=<id>`, `/proof?chapter=<id>`, `/master#file=<id>`. */
function chapterNamedBy(destination: string): string | undefined {
  let url: URL;
  try {
    url = new URL(destination, 'http://app.invalid');
  } catch {
    return undefined;
  }
  const [page, second] = url.pathname.split('/').filter(Boolean);
  const named =
    page === 'editing'
      ? second && decodeURIComponent(second)
      : page === 'booth' || page === 'proof'
        ? url.searchParams.get('chapter')
        : page === 'master'
          ? new URLSearchParams(url.hash.replace(/^#/, '')).get('file')
          : undefined;
  return named || undefined;
}

/**
 * The click that opens a link into a chapter page makes that page's chapter the project's last (#4099): the narrator chose it. Called where the app carries out a move the narrator
 * made (a link, a menu row, a command), never where an address is merely read, so Back, Forward, a reload and a typed or external deep link write nothing. `chapterIds` are the book's:
 * a file path in `#file=` or a stale id is not a chapter and keeps nothing.
 */
export function openChapterIn(projectFolder: string, destination: string, chapterIds: readonly string[] | undefined): void {
  const chapter = chapterNamedBy(destination);
  if (chapter && projectFolder && chapterIds?.includes(chapter)) saveSharedChapter(projectFolder, chapter, true);
}
