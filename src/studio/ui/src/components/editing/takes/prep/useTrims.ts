import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Finding } from '../../../../api/contracts/findings';
import type { WorkspaceAlignmentResult } from '../../../../api/contracts/workspace';
import { apiErrorMessage } from '../../../../api/errorMessage';
import { useReadAgain } from '../../../layout/useReadAgain';
import { usePort } from '../../../../ports/usePort';
import type { CleanupDeps } from '../../cleanup/cleanupApply';
import type { CleanupRow } from '../../cleanup/cleanupRows';
import type { WordClock } from '../../follow/wordClock';
import type { LinePassage } from '../types';
import type { TrimStepId } from './prepSteps';
import { chapterStretches, listedIn, stretchesNow, trimStretches } from './trimStretches';

/** What the two trims need of the page. */
export interface Trims {
  /** Why the trim is off for the whole chapter, or undefined. */
  hold: (step: TrimStepId) => string | undefined;
  /** The stretches to cut in this line, read again so a check run since the page opened counts. */
  stretches: (passage: LinePassage, step: TrimStepId) => Promise<CleanupRow[]>;
  /** Clean up's DAW calls; there whenever `hold` answers undefined. */
  deps: CleanupDeps | undefined;
}

/** The DAW was asked where the line plays now and did not say, so nothing may be cut by older places. */
export class LineUnplaced extends Error {}

const WHAT: Record<TrimStepId, string> = { 'trim-silence': 'pauses', 'trim-breaths': 'breaths' };

/** The Editing page's pauses and breaths: the chapter's editing candidates, which Clean up reads too, placed in each line by its words. */
export function useTrims(
  chapterId: string,
  ws: WorkspaceAlignmentResult | null,
  deps: CleanupDeps | undefined,
  readClock: () => Promise<WordClock | null> | undefined,
  /** Why the chapter's lines cannot be placed in the DAW (no audio linked, words to be checked again), which trying again never mends. */
  unplaced?: string,
): Trims {
  const editing = usePort('editing');
  const [read, setRead] = useState<{ chapterId: string; found?: Finding[]; failed?: string }>({ chapterId });
  // The chapter the page is on, so a late answer for another one is dropped.
  const current = useRef(chapterId);
  current.current = chapterId;
  const readCheck = useCallback(
    () =>
      editing.editingCandidates(chapterId).then(
        (found) => void (current.current === chapterId && setRead({ chapterId, found })),
        (e: unknown) => void (current.current === chapterId && setRead({ chapterId, failed: apiErrorMessage(e) })),
      ),
    [editing, chapterId],
  );
  useEffect(() => void readCheck(), [readCheck]);
  const { found, failed } = read.chapterId === chapterId ? read : { found: undefined, failed: undefined };
  useReadAgain(failed !== undefined, readCheck, { name: 'the chapter’s last check', why: failed });

  const hold = useCallback(
    (step: TrimStepId) => {
      if (failed) return 'The chapter’s last check could not be read.';
      if (!found || !ws) return 'Reading the chapter’s last check.';
      if (unplaced) return unplaced;
      if (!listedIn(found, step)) return `No ${WHAT[step]} are listed for this chapter. Run Editing check on it from Production.`;
      return deps ? undefined : 'Checking what the DAW can do.';
    },
    [found, failed, ws, deps, unplaced],
  );
  const stretches = useCallback(
    async (passage: LinePassage, step: TrimStepId) => {
      const now = await editing.editingCandidates(chapterId);
      // After an earlier trim the audio is elsewhere, so the line and its stretches are both read from the DAW now (#5176).
      const reading = deps?.locate && readClock();
      if (reading) {
        const clock = await reading;
        if (!clock) throw new LineUnplaced();
        const line = clock.spanOf(passage.firstToken, passage.lastToken);
        const rows = chapterStretches(now, step, deps.trimmed);
        if (!line || rows.length === 0) return [];
        const found = await deps.locate!(
          chapterId,
          rows.map((r) => ({ itemId: r.itemGuid!, start: r.sec, end: r.end })),
        );
        // A cut that landed between the two reads (another line's trim still under way, an edit in the DAW) leaves the line's place
        // and the stretches' places of different projects, which can name the next line's pause.
        const after = await readClock();
        if (found.unread || after?.version !== clock.version) throw new LineUnplaced();
        return stretchesNow(rows, found.places, line);
      }
      return ws ? trimStretches(now, step, ws, passage, deps?.trimmed) : [];
    },
    [editing, chapterId, ws, deps, readClock],
  );
  return useMemo(() => ({ hold, stretches, deps }), [hold, stretches, deps]);
}
