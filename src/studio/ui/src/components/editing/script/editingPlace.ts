// The word the Editing page's cursor was on in each chapter of a project, so coming back from another page, or from the next chapter, opens where
// the narrator was (#4090, item 4). The Booth's own store of places (`booth/page/lastPlace.ts`) under a key of Editing's: its cursor never moves
// where the Booth resumes.
import { loadChapterPlace, saveChapterPlace } from '../../booth/page/lastPlace';

const KEY = 'editing.chapterPlaces';
/** A heard word's key (`doc.ts`): its paragraph and its number in it. A word added by hand has no number that lasts, so none is kept. */
const WORD_KEY = /^(.+):(\d+)$/;

export function loadEditingCursor(projectFolder: string, chapterId: string): string | null {
  const kept = projectFolder ? loadChapterPlace(projectFolder, chapterId, KEY) : null;
  return kept ? `${kept.paragraphId}:${kept.word}` : null;
}

export function saveEditingCursor(projectFolder: string, chapterId: string, key: string): void {
  const match = WORD_KEY.exec(key);
  if (projectFolder && match) saveChapterPlace(projectFolder, { chapterId, paragraphId: match[1]!, word: Number(match[2]) }, KEY);
}
