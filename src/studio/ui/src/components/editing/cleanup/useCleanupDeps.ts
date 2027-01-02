import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { DawCapabilities, DawResult } from '../../../api/contracts/daw';
import type { EditCut } from '../../../api/contracts/editCuts';
import { usePort } from '../../../ports/usePort';
import { origRange } from '../model/cuts';
import type { CleanupDeps, RangeTrim } from './cleanupApply';
import type { CleanupRow } from './cleanupRows';
import { useDawCapabilities } from '../../../hooks/useDawCapabilities';

/** The fade at a trimmed gap's seam, in milliseconds: one of the cut fades the chapter's cuts take. */
export const TRIM_FADE_MS = 6;

const available = (caps: DawCapabilities, key: string): boolean => caps.capabilities[key]?.available === true;

const r3 = (n: number): number => Math.round(n * 1000) / 1000;

/** The chapter's cuts as the page holds them, and where a record sends the cuts after it. */
export interface CleanupCuts {
  cuts: readonly EditCut[];
  onCuts: (cuts: EditCut[]) => void;
}

/**
 * The DAW calls Clean up needs, built from the `daw` and `editCuts` ports and lent by the page. `trim` shortens a gap through the
 * DAW (a cut of no words, the later audio moved up) and `record` keeps it in the chapter's cuts as a wordless cut, in the recording's
 * time before any cut, then hands the page the cuts; a trim the DAW did not change is not recorded. `reduce` is lent only where the DAW reports `range_gain` and `repair` only where
 * it reports `click_repair`; the tab turns an operation's Apply off with the capability's sentence otherwise. Undefined until the DAW
 * has answered, and when it cannot.
 */
export function useCleanupDeps({ cuts, onCuts }: CleanupCuts): CleanupDeps | undefined {
  const daw = usePort('daw');
  const log = usePort('editCuts');
  const { caps } = useDawCapabilities();
  // The cuts as of the last read or record: an apply records several trims before the page re-renders.
  const latest = useRef({ cuts, onCuts });
  useEffect(() => {
    latest.current = { cuts, onCuts };
  }, [cuts, onCuts]);
  const reducible = caps ? available(caps, 'range_gain') : false;
  const repairable = caps ? available(caps, 'click_repair') : false;
  const canUndo = caps ? available(caps, 'undo_last') : false;
  const dawName = caps?.daw ?? '';
  // A trim is recorded with the guid `<chapter>/<item>@<start>` (below): a gap is trimmed when a cut of its item starts inside it.
  // Read from the cuts themselves, so the lists that ask follow every undo, whatever made it (#4585).
  const trimmed = useCallback(
    ({ itemGuid, sec, end }: Pick<CleanupRow, 'itemGuid' | 'sec' | 'end'>): boolean =>
      itemGuid !== undefined &&
      cuts.some((cut) => {
        const at = cut.guid.lastIndexOf('@');
        if (cut.pid !== '' || at < 0 || !cut.guid.slice(0, at).endsWith(`/${itemGuid}`)) return false;
        const start = Number(cut.guid.slice(at + 1));
        return Number.isFinite(start) && start >= sec && start <= end;
      }),
    [cuts],
  );
  return useMemo(() => {
    if (!caps) return undefined;
    const cutOf = ({ chapterId, itemGuid, start, end, listed }: RangeTrim, undoSteps: number) => {
      const a = r3(origRange(latest.current.cuts, start, end).a);
      const b = r3(a + (end - start));
      return {
        pid: '',
        keys: [],
        text: `A gap of ${Math.round((end - start) * 100) / 100} s`,
        a,
        b,
        off0: a,
        off1: b,
        mode: 'close' as const,
        fadeMs: TRIM_FADE_MS,
        daw: dawName,
        guid: `${chapterId}/${listed?.itemGuid ?? itemGuid}@${listed?.start ?? start}`,
        undoSteps,
      };
    };
    const trim = ({ chapterId, itemGuid, start, end }: RangeTrim): Promise<DawResult> =>
      daw.trimRange({ chapterId, itemId: itemGuid, start, end, fadeMs: TRIM_FADE_MS });
    // The record's rules are asked before the DAW, so a trim is never made and then refused (#4564).
    const checkTrim = async (range: RangeTrim): Promise<DawResult | null> => {
      try {
        await log.editingCutCheck(range.chapterId, cutOf(range, 0));
        return null;
      } catch (e) {
        const refused = `This gap was not trimmed: ${e instanceof Error ? e.message : String(e)}.`;
        return { ok: false, changed: false, message: refused, undoSteps: 0, refused };
      }
    };
    const show = (next: Parameters<CleanupCuts['onCuts']>[0]) => {
      latest.current = { ...latest.current, cuts: next };
      latest.current.onCuts(next);
    };
    const record = async (range: RangeTrim, result: DawResult): Promise<readonly string[]> => {
      if (!result.changed) return [];
      const change = await log.editingCutRecord(range.chapterId, cutOf(range, result.undoSteps));
      show(change.cuts);
      return change.changed;
    };
    const takeBack: NonNullable<CleanupDeps['takeBack']> = {
      undoLast: (kind, steps) => daw.undoLast(kind, steps),
      canUndo,
      forget: async (chapterId, id) => show((await log.editingCutRemove(chapterId, id)).cuts),
    };
    return {
      trim,
      locate: (chapterId: string, gaps) => daw.locateGaps(chapterId, gaps),
      checkTrim,
      record,
      takeBack,
      trimmed,
      ...(reducible ? { reduce: (request) => daw.reduceRangeGain(request) } : {}),
      ...(repairable ? { repair: (request) => daw.repairClick(request) } : {}),
    } satisfies CleanupDeps;
  }, [daw, log, caps !== null, dawName, reducible, repairable, canUndo, trimmed]); // eslint-disable-line react-hooks/exhaustive-deps
}
