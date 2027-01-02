import type { Finding } from '../../api/contracts/findings';
import { folderKey } from '../../projectFolder';
import { observeSharedChapterWrites, sharedChapterWrites } from '../../sharedChapter';

/**
 * What Proof keeps while the narrator is on another page: the note selected in each scope (a chapter, or All chapters). Back from Booth, Script or Editing
 * opens the page again, and without this it would start on the first note. It lives for the session only; the page's own state stays the truth while it is
 * open. A decision note typed and not saved is kept with the app's other kept text (`studio/drafts/unsavedDrafts.tsx`, #4810).
 *
 * An Undo of a decision made before the page was left is shown by the page open when it is pressed (`onUndone`).
 *
 * It also keeps, per project, whether the narrator chose All chapters. Proof otherwise opens on the chapter it last showed (`sharedChapter.ts`, which holds a chapter
 * and cannot say "All"), so a narrator who stepped back to All chapters is not put back on a chapter (#4099).
 */
const selected = new Map<string, string>();
/** Per project: how many times a choice, a link or a step had made a chapter the last one when All chapters was chosen. Any later one on another page ends the choice, even for the chapter already kept; merely opening a page is none (see `chosenAll`). */
const allChosen = new Map<string, number>();
const shownAll = new Set<string>();

const scopeKey = (projectFolder: string, scope: string): string => `${folderKey(projectFolder)}\u0000${scope}`;

export const recallSelection = (projectFolder: string, scope: string): string | null => selected.get(scopeKey(projectFolder, scope)) ?? null;
export const rememberSelection = (projectFolder: string, scope: string, id: string): void => void selected.set(scopeKey(projectFolder, scope), id);

/** The most entries kept: a session that walks further through history forgets the oldest entry first and shows it by the normal restore. */
const SHOWN_ALL_KEPT = 500;

/**
 * Notes that the history entry `entryKey` of this project drew All chapters (after the chapters were read). A Back onto a bare entry shows All only when it did: an entry left before
 * the chapters were read, or written under another project, never showed it, and opens on the kept chapter (#4099).
 */
export function recordShownAll(projectFolder: string, entryKey: string): void {
  const key = `${folderKey(projectFolder)}\u0000${entryKey}`;
  shownAll.delete(key);
  shownAll.add(key); // a Set keeps insertion order: the first is the oldest
  if (shownAll.size > SHOWN_ALL_KEPT) shownAll.delete(shownAll.values().next().value as string);
}
export const showedAll = (projectFolder: string, entryKey: string): boolean => shownAll.has(`${folderKey(projectFolder)}\u0000${entryKey}`);

/**
 * Whether the narrator's last choice of scope in this project, this session, was All chapters. While another page's pick waits for the project this can read false, and read true again if
 * that pick is dropped without anyone having observed it (`sharedChapterWrites`): a dropped pick leaves no trace.
 */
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
  // All is a view, not a chapter: a pick still waiting for the project stays and lands.
  if (all) allChosen.set(folderKey(projectFolder), observeSharedChapterWrites(projectFolder));
  else allChosen.delete(folderKey(projectFolder));
}

type Undone = (before: Finding, back: Finding) => void;
let openPage: Undone | undefined;
/** The Proof page that is open shows the Undo of a decision, whichever page made it (#4949). */
export function onUndone(show: Undone): () => void {
  openPage = show;
  return () => {
    if (openPage === show) openPage = undefined;
  };
}
export const showUndone: Undone = (before, back) => openPage?.(before, back);

/** Forgets everything: for tests. */
export function forgetProofMemory(): void {
  selected.clear();
  allChosen.clear();
  shownAll.clear();
}
