import { useCallback, useEffect, useRef, type DependencyList } from 'react';

/**
 * Reads of one DAW state that is asked again before the last ask has answered, on a slow DAW link (#3647, #4365). `ask` sends one read and
 * tells `answered` its answer (`null` for a failed call) unless a newer ask's was already told, so a slow answer is shown and an older one
 * never replaces a newer. A change of `scope` drops the asks out: what they were asked about is no longer what is shown. A give-up (an
 * `unavailable` answer, or a failed call) with a newer ask out says nothing when the DAW has answered since it was asked. The Booth's Record
 * control and voice control both read through it. `ask` answers a cleanup that marks the read as no longer the newest.
 */
export function useOrderedDawRead<T extends { status: string }>(scope: DependencyList) {
  const asked = useRef(0);
  const shown = useRef(0);
  const generation = useRef(0);
  // How many reads the DAW has answered, to tell a slow read the DAW has answered others since from a DAW that has gone quiet.
  const heard = useRef(0);
  useEffect(
    () => () => {
      generation.current += 1;
    },
    scope, // eslint-disable-line react-hooks/exhaustive-deps
  );
  return useCallback((read: () => Promise<T>, answered: (answer: T | null) => void): (() => void) => {
    let newest = true;
    const mine = ++asked.current;
    const scoped = generation.current;
    const before = heard.current;
    const tell = (answer: T | null, quiet: boolean) => {
      if (scoped !== generation.current || mine <= shown.current || (quiet && !newest && heard.current !== before)) return;
      shown.current = mine;
      answered(answer);
    };
    read().then(
      (answer) => {
        // The host answers a DAW it gave up on as `unavailable`, not as a failed call.
        const quiet = answer.status === 'unavailable';
        if (!quiet) heard.current += 1;
        tell(answer, quiet);
      },
      () => tell(null, true),
    );
    return () => {
      newest = false;
    };
  }, []);
}
