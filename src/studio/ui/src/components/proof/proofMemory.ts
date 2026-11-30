import { folderKey } from '../../projectFolder';
import { discardPendingSharedChapter, sharedChapterWrites } from '../../sharedChapter';

/**
 * What Proof keeps while the narrator is on another page: the note selected in each scope (a chapter, or All chapters) and the decision note typed
 * for a finding and not yet saved. Back from Booth, Script or Editing opens the page again, and without this it would start on the first note with an
 * empty box. It lives for the session only; the page's own state stays the truth while it is open.
 *
 * It also keeps, per project, whether the narrator chose All chapters. Proof otherwise opens on the chapter it last showed (`sharedChapter.ts`, which holds a chapter
 * and cannot say "All"), so a narrator who stepped back to All chapters is not put back on a chapter (#4099).
 */
const selected = new Map<string, string>();
const drafts = new Map<string, string>();
/** Per project: how many times a choice, a link or a step had made a chapter the last one when All chapters was chosen. Any later one on another page ends the choice, even for the chapter already kept; merely opening a page is none (see `chosenAll`). */
const allChosen = new Map<string, number>();
let moved = false;
const shownAll = new Set<string>();

const scopeKey = (projectFolder: string, scope: string): string => `${folderKey(projectFolder)}\u0000${scope}`;

export const recallSelection = (projectFolder: string, scope: string): string | null => selected.get(scopeKey(projectFolder, scope)) ?? null;
export const rememberSelection = (projectFolder: string, scope: string, id: string): void => void selected.set(scopeKey(projectFolder, scope), id);

/**
 * Whether the app has gone to a second address in this session. The first address of a session is the page the app was opened on (a restart or a reload), which opens on
 * what was kept; after that a Back or Forward onto an entry shows that entry as it was left, never one rewritten to the kept chapter (#4099).
 */
export const appHasMoved = (): boolean => moved;
export const noteAppMoved = (): void => void (moved = true);

/**
 * Notes that the history entry `entryKey` of this project drew All chapters (after the chapters were read). A Back onto a bare entry shows All only when it did: an entry left before
 * the chapters were read, or written under another project, never showed it, and opens on the kept chapter (#4099).
 */
/** The most entries kept: a session that walks further through history forgets the oldest entry first and shows it by the normal restore. */
const SHOWN_ALL_KEPT = 500;
export function recordShownAll(projectFolder: string, entryKey: string): void {
  const key = `${folderKey(projectFolder)}\u0000${entryKey}`;
  shownAll.delete(key);
  shownAll.add(key); // a Set keeps insertion order: the first is the oldest
  if (shownAll.size > SHOWN_ALL_KEPT) shownAll.delete(shownAll.values().next().value as string);
}
export const showedAll = (projectFolder: string, entryKey: string): boolean => shownAll.has(`${folderKey(projectFolder)}\u0000${entryKey}`);

/** Whether the narrator's last choice of scope in this project, this session, was All chapters. */
export function chosenAll(projectFolder: string): boolean {
  const key = folderKey(projectFolder);
  const at = allChosen.get(key);
  if (at === undefined) return false;
  // The choice holds until another page of the project has a choice, a link or a step make a chapter the last one, the one already kept included: then Proof opens on it. Opening a page is none.
  if (at === sharedChapterWrites(projectFolder)) return true;
  allChosen.delete(key);
  return false;
}
/** Notes the scope the narrator chose: All chapters, or a chapter. */
export function chooseAll(projectFolder: string, all: boolean): void {
  if (all) {
    // Choosing All is a later choice than a pick still waiting for the project: that pick must not land over it.
    discardPendingSharedChapter(projectFolder);
    allChosen.set(folderKey(projectFolder), sharedChapterWrites(projectFolder));
  } else allChosen.delete(folderKey(projectFolder));
}

/** The typed, unsaved note for a finding, or undefined when none is kept. */
export const recallDraft = (id: string): string | undefined => drafts.get(id);
/** Keeps what was typed; text equal to the saved note, or nothing, is no draft. */
export function rememberDraft(id: string, text: string, saved: string): void {
  if (text === saved) drafts.delete(id);
  else drafts.set(id, text);
}
export const forgetDraft = (id: string): void => void drafts.delete(id);

/** Forgets everything: for tests. */
export function forgetProofMemory(): void {
  selected.clear();
  drafts.clear();
  allChosen.clear();
  moved = false;
  shownAll.clear();
}
