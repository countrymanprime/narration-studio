// The project's one last chapter, shared by every page that works in a chapter (the Booth, Editing, Proof, Master & QC and Pickups, which writes the chapter it is scoped to): each reads it when
// opened with no chapter asked for and writes it when the narrator chooses a chapter, a link names one or a step moves to one, never for the chapter it merely opened on (#4099). The app has no
// app-wide chapter store. A per-viewer convenience in browser storage under the key Proof first used, never a host field. Storage can be missing, full or blocked: every access is guarded, and a
// chapter written while storage refuses is held in memory for this visit.
import { folderKey, readProjectStorage, writeProjectStorage } from './projectFolder';

const PROJECT_KEY = 'proof.lastChapter';

/** What the module needs of the app's store to know which project a write is for. */
export type ProjectGate = {
  /** True between the host attaching a project and the app hearing which, and while a stamped answer from an unheard project waits for it (the store's own unconfirmed state). */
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
// confirms another project, or replaced by a later pick for the same project.
// `observed`: Proof's All chapters read the count while the pick waited, so what happens to the pick must not change what it read.
const pending = new Map<string, { chapterId: string; observed: boolean }>();
// How many times each project's last chapter was changed by a narrator's pick, a step or a link click this session, a write that landed (a pick still waiting is added by `sharedChapterWrites`).
const changes = new Map<string, number>();

/**
 * The chapter any chapter page last worked in for this project, or '' when none is kept or storage cannot be read. A pick still waiting for the project to be confirmed is read first, so the
 * next page opens on it; so is this visit's value a full storage refused.
 */
export const loadSharedChapter = (projectFolder: string): string =>
  pending.get(folderKey(projectFolder))?.chapterId ?? refused.get(folderKey(projectFolder)) ?? readProjectStorage(PROJECT_KEY, projectFolder) ?? '';

/**
 * How many times a narrator's pick, a step or a link click changed this project's last chapter this session, the kept chapter chosen again included. A write only counts once it is
 * accepted: one that waits for the project is counted as one while it waits (so a reader sees the pick), and a waiting one that is dropped (another project, a chapter the book lacks) leaves no
 * trace, except for a reader that observed it (`observeSharedChapterWrites`), who keeps what it read. So a plain reader (`chosenAll`) can see the count rise while a pick waits and fall back if it is dropped.
 */
export function sharedChapterWrites(projectFolder: string): number {
  const project = folderKey(projectFolder);
  return (changes.get(project) ?? 0) + (pending.has(project) ? 1 : 0);
}

/** The count, taken by a reader that will compare against it later (Proof when the narrator chooses All chapters): a pick still waiting is then kept in that count if it is dropped. */
export function observeSharedChapterWrites(projectFolder: string): number {
  const waiting = pending.get(folderKey(projectFolder));
  if (waiting) waiting.observed = true;
  return sharedChapterWrites(projectFolder);
}
const bump = (project: string): void => void changes.set(project, (changes.get(project) ?? 0) + 1);

function apply(project: string, chapterId: string): void {
  if (storedOrRefused(project) === chapterId) return;
  if (!writeProjectStorage(PROJECT_KEY, project, chapterId)) refused.set(folderKey(project), chapterId);
  else refused.delete(folderKey(project));
}
const storedOrRefused = (project: string): string => refused.get(folderKey(project)) ?? readProjectStorage(PROJECT_KEY, project) ?? '';

/** Applies the writes that waited for the project: those for the project the store confirmed, once its book is known to have the chapter. Drops those for another project. */
function flush(): void {
  if (!gate || gate.awaitingProject()) return;
  const on = gate.project();
  for (const [project, { chapterId, observed }] of [...pending]) {
    if (on !== undefined && folderKey(on) !== project) {
      pending.delete(project);
      if (observed) bump(project);
      continue;
    }
    const ids = gate.chapterIds?.();
    if (ids === undefined && gate.chapterIds) continue; // the book is not read yet: the pick waits for it
    pending.delete(project);
    if (ids === undefined || ids.includes(chapterId)) {
      apply(project, chapterId);
      bump(project);
    } else if (observed) bump(project);
  }
}

/**
 * Tells the module which store knows the confirmed project; the provider every page sits under does it. Between the host attaching a project and the app hearing which, a page still shows
 * the old folder with the new project's chapters: its write waits, here in the one place every page writes through, and is applied only if the store then confirms the same project (#4099).
 * Returns its own unbind, which does nothing once another binder took over. The latest binder wins whatever the order of unbinding (a provider mounted inside another, or one remounted
 * before the old one's cleanup ran, keeps the gate); with none bound, a write is applied at once, as for a page rendered outside the app.
 */
export function bindProjectGate(next: ProjectGate): () => void {
  gate = next;
  const stop = next.subscribe(flush);
  return () => {
    stop();
    if (gate === next) gate = null;
  };
}

/**
 * Makes `chapterId` the project's last chapter, for every chapter page to open on. Call it only for the narrator's own action (a pick, a step, the click on a link), never for what a page
 * opened on: it counts for Proof's All chapters even when the chapter is the one kept. While the project is unconfirmed the write waits (the latest per project); for a project the store
 * has confirmed to be another one, or a chapter its book does not have, it is dropped.
 */
export function saveSharedChapter(projectFolder: string, chapterId: string): void {
  const project = folderKey(projectFolder);
  if (!project) return;
  if (gate?.awaitingProject()) {
    pending.set(project, { chapterId, observed: pending.get(project)?.observed ?? false });
    return;
  }
  const on = gate?.project();
  if (on !== undefined && folderKey(on) !== project) return;
  // The same rule as a queued pick: a chapter the held book does not have is not made the last one (a book not read yet cannot say, and the page picked it from its own list).
  const ids = gate?.chapterIds?.();
  if (ids !== undefined && !ids.includes(chapterId)) return;
  pending.delete(project); // a pick that waited is replaced by this one: the one it counted for readers is this bump
  apply(project, chapterId);
  bump(project);
}

/** Forgets what this module holds, the store it was bound to included: for tests. */
export function forgetSharedChapter(): void {
  refused.clear();
  pending.clear();
  changes.clear();
  gate = null;
}
