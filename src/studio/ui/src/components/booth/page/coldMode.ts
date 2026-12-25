// Which job the Booth's main button does, per project: kept for this run of the app, so a chapter change or coming back to the Booth does not
// turn a Cold read press into a real recording (#4210, #4251). Not kept across a restart: a new day opens on Record. Storage can be blocked.
import { projectStorageKey } from '../../../projectFolder';

const keyFor = (projectFolder: string): string => projectStorageKey('booth.coldMode', projectFolder);

export function loadColdMode(projectFolder: string): boolean {
  try {
    return window.sessionStorage.getItem(keyFor(projectFolder)) === 'on';
  } catch {
    return false;
  }
}

export function saveColdMode(projectFolder: string, cold: boolean): void {
  try {
    window.sessionStorage.setItem(keyFor(projectFolder), cold ? 'on' : 'off');
  } catch {
    // Blocked storage: the choice lasts as long as the chapter.
  }
}
