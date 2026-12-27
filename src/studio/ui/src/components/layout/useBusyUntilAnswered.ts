import { useCallback, useMemo, useRef, useState } from 'react';

/**
 * A Retry that stays on the page, busy, until its own read is answered: draw it while `failed || busy` with `pending={busy}`. A caller may clear its
 * failure while it reads again, and a Retry drawn only for the failure would go then and drop the keyboard to the page (#4849, #3850).
 * `run` while the read is out joins it, and answers false: nothing new was asked.
 */
export function useBusyUntilAnswered(read: () => Promise<unknown>): { busy: boolean; run: () => boolean } {
  const [busy, setBusy] = useState(false);
  const out = useRef(false);
  const latest = useRef(read);
  latest.current = read;
  const run = useCallback(() => {
    if (out.current) return false;
    out.current = true;
    setBusy(true);
    void Promise.resolve(latest.current()).finally(() => {
      out.current = false;
      setBusy(false);
    });
    return true;
  }, []);
  return useMemo(() => ({ busy, run }), [busy, run]);
}
