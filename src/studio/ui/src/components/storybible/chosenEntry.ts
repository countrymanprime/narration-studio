// Which entry was open in each history entry of the session, so Back and Forward put the Story Bible on it again, and its scroll place (`PageScroll`) then
// has the same entry to apply to (#4980). Kept in memory, as `proof/proofMemory.ts` keeps Proof's; a reload starts afresh.
const chosen = new Map<string, string>();

/** The position and the router's key together: an entry the router did not make has the key of the first one loaded. */
export const historyEntryKey = (routerKey: string): string => `${(window.history.state as { idx?: number } | null)?.idx ?? 0}:${routerKey}`;

export const recordChosenEntry = (entryKey: string, id: string): void => {
  chosen.set(entryKey, id);
};

export const chosenEntry = (entryKey: string): string | undefined => chosen.get(entryKey);

/** Forgets everything: for tests. */
export const forgetChosenEntries = (): void => chosen.clear();
