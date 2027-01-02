import { useRef, useState } from 'react';
import { describeApiError } from '../../../api/errorMessage';
import { useChapterSync } from '../../../hooks/useChapterSync';
import { usePort } from '../../../ports/usePort';
import { OnOffSwitch } from '../row/OnOffSwitch';
import { useSettingsHost } from '../row/SettingsHost';

/**
 * The body of "Sync chapters to tracks": Chapter sync's consent, the same `chapterSyncSetEnabled` the Engine panel's Turn on and Turn off and
 * the question the app asks make. The state is the host's own (`chaptersync:state`), so each place shows the others' change at once. Before the
 * narrator has chosen it is off, which is what happens then; the app still asks.
 */
export function SyncEnabledBody() {
  const api = usePort('chapterSync');
  const { notify } = useSettingsHost();
  const state = useChapterSync(api);
  // Quick presses are not lost: the last one is sent once the one in flight has answered.
  const wanted = useRef<boolean | null>(null);
  const sending = useRef(false);
  // What the narrator picked while it is being sent, so the switch shows it at once and a second press is a change from it.
  const [picked, setPicked] = useState<boolean | null>(null);
  const choose = async (next: boolean) => {
    wanted.current = next;
    setPicked(next);
    if (sending.current) return;
    sending.current = true;
    try {
      while (wanted.current !== null) {
        const now: boolean = wanted.current;
        wanted.current = null;
        try {
          await api.chapterSyncSetEnabled(now);
        } catch (error) {
          notify(describeApiError(error), 'error');
          wanted.current = null;
        }
      }
    } finally {
      sending.current = false;
      setPicked(null);
    }
  };
  return <OnOffSwitch name="Sync chapters to tracks" checked={picked ?? state?.consent === 'on'} disabled={!state} onChange={(next) => void choose(next)} />;
}
