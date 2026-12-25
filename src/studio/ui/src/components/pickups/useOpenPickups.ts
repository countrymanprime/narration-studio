import { useEffect, useMemo, useState } from 'react';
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
export function usePickupList(): PickupItem[] | undefined {
  const pickups = usePort('pickups');
  const journal = useJournalOrOwn();
  const [list, setList] = useState<PickupItem[]>();
  useEffect(() => {
    let live = true;
    const order = answerOrder();
    const read = () => {
      const answer = order();
      return pickups.pickupsList().then(
        (next) => live && answer.show() && setList(next.pickups),
        () => live && answer.show() && setList(undefined),
      );
    };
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
export function useOpenPickups(): PickupItem[] | undefined {
  const all = usePickupList();
  return useMemo(() => (all ? openPickups(all) : undefined), [all]);
}
