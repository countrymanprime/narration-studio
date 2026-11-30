// The project's one last chapter, shared by every page that works in a chapter (the Booth, Editing, Proof, Master & QC and, when scoped to a chapter, Pickups): each reads it when opened with
// no chapter asked for and writes it when its chapter changes (#4099). The app has no app-wide chapter store. A per-viewer convenience in browser storage under the key Proof first used, never a host field. Storage can be missing, full or blocked, so every
// access is guarded and a failed write only means the choice lasts for this visit.
import { readProjectStorage, writeProjectStorage } from '../../../projectFolder';

const PROJECT_KEY = 'proof.lastChapter';

/** The chapter any chapter page last worked in for this project, or '' when none is kept or storage cannot be read. */
export const loadSharedChapter = (projectFolder: string): string => readProjectStorage(PROJECT_KEY, projectFolder) ?? '';

/** Makes `chapterId` the project's last chapter, for every chapter page to open on. */
export function saveSharedChapter(projectFolder: string, chapterId: string): void {
  writeProjectStorage(PROJECT_KEY, projectFolder, chapterId);
}
