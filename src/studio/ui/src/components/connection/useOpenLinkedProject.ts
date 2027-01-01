import { useCallback, useEffect, useRef, useState } from 'react';
import type { DawResult } from '../../api/contracts/daw';
import { apiErrorMessage } from '../../api/errorMessage';
import { askFocus, type AskedFocus } from '../../hooks/focusIsLost';
import { useDawCapabilities } from '../../hooks/useDawCapabilities';
import { usePort } from '../../ports/usePort';

export const OPEN_BOOK_LABEL = "Open this book's project";
/** How long a press waits before it says the project is not open yet. */
const OPEN_ASKING_MS = 10_000;

/** What a long wait says: the DAW may be asking something on its own screen, which the app cannot see. */
export const stillOpening = (name: string): string =>
  `${name} has not opened it yet. If it asks something on its own screen, answer it there; this closes by itself when the project is open.`;

export type OpenLinkedProject = {
  /** The DAW can do it; where it cannot, no button is drawn for it. It stays true while a press is out or its answer is shown. */
  available: boolean;
  busy: boolean;
  /**
   * A press is out or opened nothing. The notice that holds the button stays up meanwhile: a DAW asking a question, or loading a big project,
   * stops answering, which would otherwise take the notice, and this answer, away.
   */
  held: boolean;
  /** The press has waited long enough to say so. */
  asking: boolean;
  /** Why the last press opened nothing, and the next step it has of its own: `wait` while the DAW may still open it, so it is not sent again. */
  failed: { reason: string; next?: 'find-file' | 'retry' | 'wait' } | null;
  /** Opens it once; answers the result when it opened, and null when it did not (`failed` says why) or a press is still out. */
  open: () => Promise<DawResult | null>;
  /** Forgets the last answer: the project is open, or the narrator closed the notice. */
  clear: () => void;
};

/** Where a dialog puts a keyboard whose button went busy: its frame or its scrolling body, neither a control the narrator chose. */
const isDialogFrame = (at: Element): boolean => at.getAttribute('tabindex') === '-1' && at.closest('[role="dialog"]') !== null;

const NEXT = { file_missing: 'find-file', no_answer: 'retry', unconfirmed: 'wait' } as const;

/**
 * "Open this book's project" (#5053), one copy for the Booth's dialog and the audio engine panel: the DAW brings the linked project in front.
 * `mainButton` is the notice's main button, whatever it is called now: after a press that opened nothing the keyboard goes back to it,
 * unless the narrator has moved on.
 */
export function useOpenLinkedProject(mainButton: string): OpenLinkedProject {
  const daw = usePort('daw');
  const { caps } = useDawCapabilities();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<OpenLinkedProject['failed']>(null);
  const out = useRef(false);
  const ask = useRef<AskedFocus | null>(null);
  useEffect(() => () => ask.current?.cancel(), []);
  // After the render that shows why: the button may be a new one by then, or have let the keyboard go while it was busy.
  useEffect(() => {
    if (!failed) return undefined;
    const timer = window.setTimeout(() => {
      ask.current?.give(() => document.querySelector<HTMLElement>(mainButton), { also: isDialogFrame });
      ask.current?.cancel();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [failed, mainButton]);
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
    ask.current?.cancel();
    ask.current = askFocus();
    try {
      const result = await daw.openProject();
      if (result.ok) {
        ask.current?.cancel();
        return result;
      }
      const next = result.code && result.code in NEXT ? NEXT[result.code as keyof typeof NEXT] : undefined;
      setFailed({ reason: result.refused ?? result.message, ...(next ? { next } : {}) });
    } catch (error) {
      setFailed({ reason: `The project could not be opened: ${apiErrorMessage(error).replace(/\.$/, '')}.`, next: 'retry' });
    } finally {
      out.current = false;
      setBusy(false);
    }
    return null;
  };
  const clear = useCallback(() => setFailed(null), []);
  const held = busy || failed !== null;
  return { available: held || caps?.capabilities.open_project?.available === true, busy, held, asking, failed, open, clear };
}
