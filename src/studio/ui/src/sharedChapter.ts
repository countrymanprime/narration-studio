// The project's one last chapter, shared by every page that works in a chapter (the Booth, Editing, Proof, Master & QC and Pickups, which writes the chapter it is scoped to): each reads it when
// opened with no chapter asked for and writes it when the narrator chooses a chapter, a link names one or a step moves to one, never for the chapter it merely opened on (#4099). The app has no
// app-wide chapter store. A per-viewer convenience in browser storage under the key Proof first used, never a host field. Storage can be missing, full or blocked: every access is guarded, and a
// chapter written while storage refuses is held in memory for this visit.
import { folderKey, readProjectStorage, writeProjectStorage } from './projectFolder';

const PROJECT_KEY = 'proof.lastChapter';

/** What the module needs of the app's store to know which project a write is for. */
export type ProjectGate = {
  /** True between the host attaching a project and the app hearing which (the store's own unconfirmed state). */
  awaitingProject(): boolean;
  /** The project the store holds values for; undefined before it was told one. */
  project(): string | undefined;
  /** The ids of the chapters the store holds for its project; undefined while the list is not read. */
  chapterIds?(): readonly string[] | undefined;
  subscribe(listener: () => void): () => void;
};

let gate: ProjectGate | null = null;
// This visit's value per project, for a write the storage refused (full or blocked): it is newer than whatever storage still holds, so it is read first.
const refused = new Map<string, string>();
// The chapter a write asked for while the project was unconfirmed, the latest per project: applied when the store confirms that project and holds a book that has the chapter, dropped when it
// confirms another project or the project gets any later write or choice.
const pending = new Map<string, { chapterId: string; choice: boolean }>();
// How many times each project's last chapter was changed by a narrator's choice, a link or a step this session (opening a page is not one).
const changes = new Map<string, number>();

/** The chapter any chapter page last worked in for this project, or '' when none is kept or storage cannot be read. */
export const loadSharedChapter = (projectFolder: string): string =>
  refused.get(folderKey(projectFolder)) ?? readProjectStorage(PROJECT_KEY, projectFolder) ?? '';

/** How many times a narrator's choice, a link or a step on a page changed this project's last chapter this session, the kept chapter chosen again included. */
export const sharedChapterWrites = (projectFolder: string): number => changes.get(folderKey(projectFolder)) ?? 0;

function apply(project: string, chapterId: string, choice: boolean): void {
  if (loadSharedChapter(project) !== chapterId) {
    if (!writeProjectStorage(PROJECT_KEY, project, chapterId)) refused.set(folderKey(project), chapterId);
    else refused.delete(folderKey(project));
  }
  // A narrator's choice, a link or a step counts even for the chapter already kept (it ends Proof's All chapters); merely opening on it does not.
  if (choice) changes.set(folderKey(project), sharedChapterWrites(project) + 1);
}

/** Applies the writes that waited for the project: those for the project the store confirmed, once its book is known to have the chapter. Drops those for another project. */
function flush(): void {
  if (!gate || gate.awaitingProject()) return;
  const on = gate.project();
  for (const [project, { chapterId, choice }] of [...pending]) {
    if (on !== undefined && folderKey(on) !== project) {
      pending.delete(project);
      continue;
    }
    const ids = gate.chapterIds?.();
    if (ids === undefined && gate.chapterIds) continue; // the book is not read yet: the pick waits for it
    pending.delete(project);
    if (ids === undefined || ids.includes(chapterId)) apply(project, chapterId, choice);
  }
}

/**
 * Tells the module which store knows the confirmed project; the provider every page sits under does it. Between the host attaching a project and the app hearing which, a page still shows
 * the old folder with the new project's chapters: its write waits, here in the one place every page writes through, and is applied only if the store then confirms the same project (#4099).
 * Returns its own unbind, which does nothing once another binder took over.
 */
export function bindProjectGate(next: ProjectGate): () => void {
  gate = next;
  const stop = next.subscribe(flush);
  return () => {
    stop();
    if (gate === next) gate = null;
  };
}

/** Drops the write that waited for this project: the narrator chose something later (Proof's All chapters counts), so the earlier pick must not land over it. */
export function discardPendingSharedChapter(projectFolder: string): void {
  pending.delete(folderKey(projectFolder));
}

/**
 * Makes `chapterId` the project's last chapter, for every chapter page to open on. `choice` says it is the narrator's choice, a link or a step (it then counts for Proof's All chapters even
 * when the chapter is the one kept); a page that opened on the chapter passes false and, when it is the one kept, does nothing at all. While the project is unconfirmed the write waits (the
 * latest per project); for a project the store has confirmed to be another one it is dropped.
 */
export function saveSharedChapter(projectFolder: string, chapterId: string, choice = false): void {
  const project = folderKey(projectFolder);
  if (!project) return;
  if (gate?.awaitingProject()) {
    pending.set(project, { chapterId, choice });
    return;
  }
  const on = gate?.project();
  if (on !== undefined && folderKey(on) !== project) return;
  pending.delete(project);
  apply(project, chapterId, choice);
}

/** Forgets what this module holds, the store it was bound to included: for tests. */
export function forgetSharedChapter(): void {
  refused.clear();
  pending.clear();
  changes.clear();
  gate = null;
}
