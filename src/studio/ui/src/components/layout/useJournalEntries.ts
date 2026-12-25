import { useEffect, useState } from 'react';
import type { Journal } from '../../studio/journal/createJournal';

/** One history row, newest first, as the journal reports it. */
export type JournalRow = Awaited<ReturnType<Journal['entries']>>[number];

/**
 * The journal's rows, read once and again after every change. `entries()` is async (a DAW entry's refusal asks the DAW), so an
 * answer that arrives after an unmount or after a newer read began is dropped. What is known without asking is drawn at once.
 */
export function useJournalEntries(journal: Pick<Journal, 'entries' | 'shown' | 'subscribe'>): JournalRow[] | null {
  const [rows, setRows] = useState<JournalRow[] | null>(null);
  useEffect(() => {
    let latest = 0;
    let live = true;
    const read = () => {
      const mine = ++latest;
      // A row already drawn keeps its sentence until the DAW has answered again.
      setRows((drawn) =>
        journal.shown().map((row) => {
          const was = drawn?.find((r) => r.id === row.id);
          return was && !row.unconfirmed ? { ...row, refusal: row.refusal ?? was.refusal } : row;
        }),
      );
      void journal.entries().then((next) => {
        if (live && mine === latest) setRows(next);
      });
    };
    read();
    const unsubscribe = journal.subscribe(read);
    return () => {
      live = false;
      unsubscribe();
    };
  }, [journal]);
  return rows;
}
