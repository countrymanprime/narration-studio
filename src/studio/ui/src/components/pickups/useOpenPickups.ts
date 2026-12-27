import { useEffect, useMemo, useRef, useState } from 'react';
import type { PickupItem } from '../../api/contracts/pickups';
import { usePort } from '../../ports/usePort';
import { answerOrder } from '../../studio/answerOrder';
import { useJournalOrOwn } from '../../studio/StudioProvider';
import { openPickups } from './list/pickupRows';

/**
 * The Pickups page's own list (`pickupsList`), or undefined until it is read or when it cannot be. Every count of pickups outside that page (Production's
 * tile, Next up and pipeline, Schedule's pickup hours, the Booth companion, the recording check) reads it here, so they count the lines the Pickups page lists and never the DAW's
 * marker count. It reads again on every pickups event (a marker the DAW reports changes the list) and every change to the journal (an Undo of a mark).
 */
export function usePickupList(onError?: (error: unknown, retry: () => Promise<void>) => void): PickupItem[] | undefined {
  const pickups = usePort('pickups');
  const journal = useJournalOrOwn();
  const [list, setList] = useState<PickupItem[]>();
  const readNow = useRef<() => Promise<void>>(async () => {});
  // A Retry that is out ends once its read or a newer one has answered: a read that hangs keeps no button busy.
  const started = useRef(0);
  const waiting = useRef<{ read: number; done: () => void }[]>([]);
  const report = useRef(onError);
  useEffect(() => {
    report.current = onError;
  });
  // Said once until a read succeeds again: every pickups event and journal change reads, and each would say it again.
  const said = useRef(false);
  useEffect(() => {
    let live = true;
    const order = answerOrder();
    const read = () => {
      const answer = order();
      const mine = ++started.current;
      const answered = () => {
        waiting.current.filter((retry) => retry.read <= mine).forEach((retry) => retry.done());
        waiting.current = waiting.current.filter((retry) => retry.read > mine);
      };
      return pickups.pickupsList().then(
        (next) => {
          if (!live || !answer.show()) return;
          answered();
          said.current = false;
          setList(next.pickups);
        },
        (error: unknown) => {
          if (!live || !answer.show()) return;
          answered();
          setList(undefined);
          if (said.current || !report.current) return;
          said.current = true;
          report.current(error, () => {
            said.current = false;
            return new Promise<void>((resolve) => {
              void readNow.current();
              waiting.current.push({ read: started.current, done: resolve });
            });
          });
        },
      );
    };
    readNow.current = read;
    void read();
    const unsubscribe = pickups.subscribePickups(() => void read());
    const unjournal = journal.subscribe(() => void read());
    return () => {
      live = false;
      unsubscribe();
      unjournal();
    };
  }, [pickups, journal]);
  return list;
}

/** The open lines of that list (`openPickups`), or undefined while it is unknown. */
export function useOpenPickups(onError?: (error: unknown, retry: () => Promise<void>) => void): PickupItem[] | undefined {
  const all = usePickupList(onError);
  return useMemo(() => (all ? openPickups(all) : undefined), [all]);
}
