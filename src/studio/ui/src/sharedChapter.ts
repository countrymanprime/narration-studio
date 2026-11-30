// The project's one last chapter, shared by every page that works in a chapter (the Booth, Editing, Proof, Master & QC and, when scoped to a chapter, Pickups): each reads it when opened with
// no chapter asked for and writes it when its chapter changes (#4099). The app has no app-wide chapter store. A per-viewer convenience in browser storage under the key Proof first used, never a host field. Storage can be missing, full or blocked, so every
// access is guarded and a failed write only means the choice lasts for this visit.
import { readProjectStorage, writeProjectStorage } from './projectFolder';

const PROJECT_KEY = 'proof.lastChapter';

/** The chapter any chapter page last worked in for this project, or '' when none is kept or storage cannot be read. */
export const loadSharedChapter = (projectFolder: string): string => readProjectStorage(PROJECT_KEY, projectFolder) ?? '';

// While the host has attached a project and the app has not heard which (the gap between `system:attached` and the bootstrap answer), a page still shows the old folder with the new
// project's chapters: whatever it would write is for no project it can name. Nothing is written then, here in the one place every page writes through, so no caller can forget (#4099).
let held = false;
let writes = 0;

/** Holds every write of the project's last chapter (true: a project was attached and the app has not confirmed it) or lets them through again (false). */
export function holdSharedChapter(hold: boolean): void {
  held = hold;
}

/** How many times the last chapter was written this session, by any page: a value of this changes when a page makes a chapter the last one, even the same chapter again. */
export const sharedChapterWrites = (): number => writes;

/** Makes `chapterId` the project's last chapter, for every chapter page to open on. Not written while the project is unconfirmed (see above). */
export function saveSharedChapter(projectFolder: string, chapterId: string): void {
  if (held) return;
  writeProjectStorage(PROJECT_KEY, projectFolder, chapterId);
  writes += 1;
}
