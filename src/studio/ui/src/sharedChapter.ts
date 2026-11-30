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
  subscribe(listener: () => void): () => void;
};

let gate: ProjectGate | null = null;
// This visit's value per project, for a write the storage refused (full or blocked): `loadSharedChapter` still answers it.
const refused = new Map<string, string>();
// The chapter a write asked for while the project was unconfirmed, the latest per project: applied when the store confirms that project, dropped when it confirms another.
const pending = new Map<string, string>();
// How many times each project's last chapter was changed by a page this session.
const writes = new Map<string, number>();

/** The chapter any chapter page last worked in for this project, or '' when none is kept or storage cannot be read. */
export const loadSharedChapter = (projectFolder: string): string =>
  readProjectStorage(PROJECT_KEY, projectFolder) ?? refused.get(folderKey(projectFolder)) ?? '';

/** How many times this project's last chapter was changed this session: it moves when any page makes a chapter the last one, and not for a write of the value already kept. */
export const sharedChapterWrites = (projectFolder: string): number => writes.get(folderKey(projectFolder)) ?? 0;

function apply(project: string, chapterId: string): void {
  if (loadSharedChapter(project) === chapterId) return; // what is kept already: nothing changes, and nothing else hears of it
  if (!writeProjectStorage(PROJECT_KEY, project, chapterId)) refused.set(folderKey(project), chapterId);
  else refused.delete(folderKey(project));
  writes.set(folderKey(project), sharedChapterWrites(project) + 1);
}

/** Applies the writes that waited for the project, and drops those that were for another one. */
function flush(): void {
  if (!gate || gate.awaitingProject()) return;
  const on = gate.project();
  for (const [project, chapterId] of [...pending]) {
    pending.delete(project);
    if (on === undefined || folderKey(on) === project) apply(project, chapterId);
  }
}

/**
 * Tells the module which store knows the confirmed project; the provider every page sits under does it. Between the host attaching a project and the app hearing which, a page still shows
 * the old folder with the new project's chapters: its write waits, here in the one place every page writes through, and is applied only if the store then confirms the same project (#4099).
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
 * Makes `chapterId` the project's last chapter, for every chapter page to open on. A write of the chapter already kept does nothing. While the project is unconfirmed it waits (the latest
 * per project); for a project the store has confirmed to be another one it is dropped.
 */
export function saveSharedChapter(projectFolder: string, chapterId: string): void {
  const project = folderKey(projectFolder);
  if (!project) return;
  if (gate?.awaitingProject()) {
    pending.set(project, chapterId);
    return;
  }
  const on = gate?.project();
  if (on !== undefined && folderKey(on) !== project) return;
  pending.delete(project);
  apply(project, chapterId);
}

/** Forgets what this module holds: for tests. */
export function forgetSharedChapter(): void {
  refused.clear();
  pending.clear();
  writes.clear();
}
