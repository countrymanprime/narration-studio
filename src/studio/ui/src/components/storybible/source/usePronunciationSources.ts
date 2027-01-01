import { useCallback, useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import { useReadAgain } from '../../layout/useReadAgain';
import { usePort } from '../../../ports/usePort';
import type { PronunciationSource } from '../../../api/contracts/pronunciationSources';

export type PronunciationSources = {
  /** In the order the host offers them; empty until the list arrives. */
  sources: readonly PronunciationSource[];
  /** The source a name with nothing yet takes first; empty until the list arrives. */
  defaultId: string;
  /** Why the list could not be read, in the host's words. */
  error?: string;
  /** Reads the list again, and settles once it has answered. The app does this by itself after a failed read (#5046). */
  retry: () => Promise<void>;
};

/** The sources of the pronunciation port, read when the component mounts and again on `retry`. */
export function usePronunciationSources(): PronunciationSources {
  const port = usePort('pronunciationSources');
  const [state, setState] = useState<Omit<PronunciationSources, 'retry'>>({ sources: [], defaultId: '' });
  const [attempt, setAttempt] = useState(0);
  const waiting = useRef<(() => void)[]>([]);
  const retry = useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiting.current.push(resolve);
        setAttempt((n) => n + 1);
      }),
    [],
  );
  useEffect(() => {
    let live = true;
    const answer = (next: Omit<PronunciationSources, 'retry'>) => {
      if (!live) return;
      setState(next);
      for (const done of waiting.current.splice(0)) done();
    };
    port.pronunciationSources().then(
      (list) => answer({ sources: list.sources, defaultId: list.default }),
      (reason: unknown) => answer({ sources: [], defaultId: '', error: apiErrorMessage(reason) }),
    );
    return () => {
      live = false;
    };
  }, [port, attempt]);
  useReadAgain(Boolean(state.error), retry, { name: 'the pronunciation sources', why: state.error });
  return { ...state, retry };
}
