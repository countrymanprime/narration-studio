// The lines flagged in the app's take before the Booth was left with it still recording (#4560), held until whatever ends that take puts them on
// Pickups: a later stop, or the app hearing the DAW ended it. A reload forgets them; they stay on Proof.
import { useEffect, useRef } from 'react';
import { useIsRecording } from '../../../daw/useIsRecording';
import { isSameProject } from '../../../projectFolder';
import { useAppTakeClaimed } from '../record/useRecordControl';
import type { SuspectedFlag } from './suspectedLinesModel';

let held: { project: string; flags: readonly SuspectedFlag[] } | null = null;

export function holdLeftLines(project: string, flags: readonly SuspectedFlag[]): void {
  if (flags.length === 0) return;
  held = { project, flags: held && isSameProject(held.project, project) ? [...held.flags, ...flags] : flags };
}

/** Hands the held lines over, once. With another project open there is nothing to add: they stay on Proof of their own project. */
export function takeLeftLines(openProject: string): readonly SuspectedFlag[] {
  const was = held;
  held = null;
  return was && isSameProject(was.project, openProject) ? was.flags : [];
}

/** For tests that share the module. */
export const forgetLeftLines = (): void => {
  held = null;
};

/** How long after the take is over its lines wait for the end the DAW reports by itself. */
const TAKE_END_WORD_MS = 1500;

/**
 * Runs `run` on the held lines once the app's take is over and this page is not about to say so itself (`busy`). The claim also goes while the DAW still
 * records (on another track, or another project): the take is over only when the DAW does not record.
 */
export function useLeftLinesAfterTake(project: string, busy: boolean, run: (left: readonly SuspectedFlag[]) => void): void {
  const claimed = useAppTakeClaimed();
  const dawRecords = useIsRecording();
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (claimed || busy || dawRecords) return;
    // A turn for the DAW's own word of the take's end, whose message carries these lines with the take (#4637).
    const timer = window.setTimeout(() => {
      const left = takeLeftLines(project);
      if (left.length > 0) latest.current(left);
    }, TAKE_END_WORD_MS);
    return () => window.clearTimeout(timer);
  }, [claimed, busy, dawRecords, project]);
}
