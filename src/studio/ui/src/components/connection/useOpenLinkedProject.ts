import { useEffect, useRef, useState } from 'react';
import type { DawResult } from '../../api/contracts/daw';
import { apiErrorMessage } from '../../api/errorMessage';
import { useDawCapabilities } from '../../hooks/useDawCapabilities';
import { usePort } from '../../ports/usePort';

export const OPEN_BOOK_LABEL = "Open this book's project";
/** How long a press waits before the wait is put down to a question on the DAW's own screen. */
const OPEN_ASKING_MS = 10_000;

export type OpenLinkedProject = {
  /** The DAW can do it; where it cannot, no button is drawn for it. */
  available: boolean;
  busy: boolean;
  /** The press has waited long enough that the DAW is likely asking something on its own screen. */
  asking: boolean;
  /** Why the last press opened nothing, and the next step it has of its own. */
  failed: { reason: string; next?: 'find-file' | 'retry' } | null;
  /** Opens it once; answers the result when it opened, and null when it did not (`failed` says why) or a press is still out. */
  open: () => Promise<DawResult | null>;
};

/** "Open this book's project" (#5053), one copy for the Booth's dialog and the audio engine panel: the DAW brings the linked project in front. */
export function useOpenLinkedProject(): OpenLinkedProject {
  const daw = usePort('daw');
  const { caps } = useDawCapabilities();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<OpenLinkedProject['failed']>(null);
  const out = useRef(false);
  useEffect(() => {
    if (!busy) return setAsking(false);
    const timer = window.setTimeout(() => setAsking(true), OPEN_ASKING_MS);
    return () => window.clearTimeout(timer);
  }, [busy]);
  const open = async (): Promise<DawResult | null> => {
    if (out.current) return null;
    out.current = true;
    setBusy(true);
    setFailed(null);
    try {
      const result = await daw.openProject();
      if (result.ok) return result;
      const next = result.code === 'file_missing' ? 'find-file' : result.code === 'no_answer' ? 'retry' : undefined;
      setFailed({ reason: result.refused ?? result.message, ...(next ? { next } : {}) });
    } catch (error) {
      setFailed({ reason: `The project could not be opened: ${apiErrorMessage(error)}`, next: 'retry' });
    } finally {
      out.current = false;
      setBusy(false);
    }
    return null;
  };
  return { available: caps?.capabilities.open_project?.available === true, busy, asking, failed, open };
}
