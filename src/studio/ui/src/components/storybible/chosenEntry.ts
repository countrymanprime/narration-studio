import type { FilterChoice } from './FilterMenu';

// What the Story Bible showed in each history entry of the session, so Back and Forward put it back: the entry that was open, and the search and filter that
// narrowed the list, without which the list's scroll place (`PageScroll`) would be another list's (#4980). Kept in memory, as `proof/proofMemory.ts` keeps
// Proof's; a reload starts afresh.
export type ShownBible = { entry: string | undefined; query: string; filter: FilterChoice };

const shown = new Map<string, ShownBible>();

/** The position and the router's key together: an entry the router did not make has the key of the first one loaded. */
export const historyEntryKey = (routerKey: string): string => `${(window.history.state as { idx?: number } | null)?.idx ?? 0}:${routerKey}`;

export const recordShownBible = (entryKey: string, what: ShownBible): void => {
  shown.set(entryKey, what);
};

export const shownBible = (entryKey: string): ShownBible | undefined => shown.get(entryKey);

/** Forgets everything: for tests. */
export const forgetShownBibles = (): void => shown.clear();
