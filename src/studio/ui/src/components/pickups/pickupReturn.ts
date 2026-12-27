import { folderKey } from '../../projectFolder';

/**
 * Where the narrator left Pickups for the Booth, kept for the way back: the browser's Back button returns to the same history
 * entry, and that entry is the only one that gets the page put back as it was, so a later visit through the sidebar starts clean.
 * A single line is kept as the line (selected and focused again), a whole session as the button that opened it; both keep the chapter
 * the stepper was on.
 */
export type PickupLeft = { scope: string } & ({ kind: 'line'; id: string } | { kind: 'session' });

let left: (PickupLeft & { entry: number; project: string }) | null = null;

/** The router writes the position in the session's history into `history.state` on every push, replace and pop. */
const entry = (): number => (window.history.state as { idx?: number } | null)?.idx ?? 0;

/** Called as a single line is opened in the Booth from this page, with the chapter the stepper was on. */
export function rememberPickupLeft(id: string, scope: string, project = ''): void {
  left = { entry: entry(), project: folderKey(project), kind: 'line', id, scope };
  askedAt = null;
}

/** Called as the whole pickup session is opened in the Booth from this page. */
export function rememberSessionLeft(scope: string, project = ''): void {
  left = { entry: entry(), project: folderKey(project), kind: 'session', scope };
  askedAt = null;
}

/**
 * What the narrator left, when this visit is the return to the entry they left from, in the project they left it in: a Back onto that entry after a project change is
 * another project's page, and neither scopes it nor is kept for it (#4099).
 */
export function pickupToReturnTo(project = ''): PickupLeft | null {
  return left !== null && left.entry === entry() && left.project === folderKey(project) ? left : null;
}

/** The entry a Back to Pickups was last asked from: a second exit before that Back has landed must not go back again. */
let askedAt: number | null = null;

/**
 * Leaves for Pickups by going Back, when the page showing is the one opened straight from it: the list is then put as it was left, which a new visit to
 * Pickups would not do (#4386). False when it is not that page, and the caller goes there as to any other.
 */
export function backToPickups(back: () => void, project = ''): boolean {
  if (left === null || entry() !== left.entry + 1 || left.project !== folderKey(project)) return false;
  if (askedAt !== entry()) {
    askedAt = entry();
    // Once it lands, the entry can be reached again by Forward and left again the same way.
    window.addEventListener('popstate', () => (askedAt = null), { once: true });
    back();
  }
  return true;
}
