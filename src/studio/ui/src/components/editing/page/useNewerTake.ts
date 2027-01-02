import { useCallback, useEffect, useRef, useState } from 'react';
import { overlay } from '../../../overlay/overlayService';
import { usePort } from '../../../ports/usePort';

const TOPIC = 'newer-take';

/**
 * Whether the DAW holds audio for this chapter that the saved project, which the page reads, does not: a take recorded since the last save
 * (#3307). Asked when the chapter opens, after every edit of the DAW project, when the window comes back and by `recheck` (after a save or
 * Read again, which change no edit count). A read that fails claims nothing.
 */
export function useNewerTake(
  chapterId: string,
  dawName: string | null,
): { newer: boolean; recheck: () => void; sayIfStillNewer: () => void; unsay: () => void } {
  const daw = usePort('daw');
  const sync = usePort('dawTransportSync');
  const [held, setHeld] = useState<{ chapterId: string; newer: boolean }>({ chapterId, newer: false });
  const [asked, setAsked] = useState(0);
  const recheck = useCallback(() => setAsked((n) => n + 1), []);
  useEffect(() => sync.subscribeDawProjectEdited(recheck), [sync, recheck]);
  useEffect(() => {
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, [recheck]);
  useEffect(() => {
    let live = true;
    daw.newerTake(chapterId).then(
      ({ newer }) => {
        if (live) setHeld({ chapterId, newer });
      },
      () => {
        if (live) setHeld({ chapterId, newer: false });
      },
    );
    return () => {
      live = false;
    };
  }, [daw, chapterId, asked]);
  const newer = held.chapterId === chapterId && held.newer;
  // The message of a press, and which press may still speak: one overtaken (a save, another chapter) says nothing.
  const press = useRef(0);
  const unsay = useCallback(() => {
    press.current += 1;
    overlay.dismissTopic(TOPIC);
  }, []);
  // It goes with what it says: the take arriving, or the chapter being left.
  useEffect(() => unsay, [unsay, chapterId, newer]);
  // For a press that must be answered (Read again with the take still unsaved changes nothing on the page): a report, with no button.
  const sayIfStillNewer = useCallback(() => {
    press.current += 1;
    const mine = press.current;
    void daw.newerTake(chapterId).then(
      (answer) => {
        if (answer.newer && mine === press.current) overlay.toast(`Read again: the newest take is still not saved in ${dawName}.`, { topic: TOPIC });
      },
      () => {},
    );
  }, [daw, chapterId, dawName]);
  return { newer, recheck, sayIfStillNewer, unsay };
}
