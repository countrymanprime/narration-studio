import { useCallback, useEffect, useState } from 'react';
import { usePort } from '../../../ports/usePort';

/**
 * Whether the DAW holds audio for this chapter that the saved project, which the page reads, does not: a take recorded since the last save
 * (#3307). Asked when the chapter opens, after every edit of the DAW project, when the window comes back and by `recheck` (after a save or
 * Read again, which change no edit count). A read that fails claims nothing.
 */
export function useNewerTake(chapterId: string): { newer: boolean; recheck: () => void; stillNewer: () => Promise<boolean> } {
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
  // For a press that must be answered (Read again): asks now and answers what it heard.
  const stillNewer = useCallback(
    () =>
      daw.newerTake(chapterId).then(
        ({ newer }) => newer,
        () => false,
      ),
    [daw, chapterId],
  );
  return { newer: held.chapterId === chapterId && held.newer, recheck, stillNewer };
}
