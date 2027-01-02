import type { DawGap } from '../../../../api/contracts/daw';
import type { Finding } from '../../../../api/contracts/findings';
import type { WorkspaceAlignmentResult } from '../../../../api/contracts/workspace';
import { DEAD_AIR_LIMIT } from '../../cleanup/cleanupOps';
import { cleanupRows, proposals, type CleanupRow, type TrimmedCheck } from '../../cleanup/cleanupRows';
import type { LinePassage } from '../types';
import type { TrimStepId } from './prepSteps';

/** What each trim leaves of a stretch, in seconds: a long pause keeps Clean up's gap length, a breath goes whole. */
export const TRIM_PARAMS: Record<TrimStepId, { limit: number }> = { 'trim-silence': { limit: DEAD_AIR_LIMIT }, 'trim-breaths': { limit: 0 } };

const KIND: Record<TrimStepId, 'gaps' | 'breaths'> = { 'trim-silence': 'gaps', 'trim-breaths': 'breaths' };

/** Rounding between the word times and a finding's times. */
const EDGE = 0.01;

/** Whether the chapter's editing check listed any pause (or breath) at all. */
export const listedIn = (candidates: readonly Finding[], step: TrimStepId): boolean => cleanupRows(candidates, KIND[step]).length > 0;

/**
 * The stretch of project time each item plays of the line's words, by item GUID. A token holds seconds of the item's source file, which the host
 * places as `position + (source - sourceStart) / playRate` (passagetakes.ResolveRange), as here.
 */
function lineSpans(ws: WorkspaceAlignmentResult, passage: LinePassage): Map<string, { from: number; to: number }> {
  const spans = new Map<string, { from: number; to: number }>();
  for (const token of ws.tokens) {
    if (token.i < passage.firstToken || token.i > passage.lastToken || token.start === undefined || token.end === undefined) continue;
    const item = ws.items.find((i) => i.index === token.item);
    if (!item?.live || item.position === undefined) continue;
    const at = (source: number) => item.position! + (source - (item.sourceStart ?? 0)) / (item.playRate || 1);
    const span = spans.get(item.itemGuid);
    spans.set(item.itemGuid, { from: Math.min(span?.from ?? Infinity, at(token.start)), to: Math.max(span?.to ?? -Infinity, at(token.end)) });
  }
  return spans;
}

/** The chapter's long pauses, or breaths, that its cuts do not already hold. */
export function chapterStretches(candidates: readonly Finding[], step: TrimStepId, trimmed?: TrimmedCheck): CleanupRow[] {
  const rows = step === 'trim-silence' ? proposals(candidates, KIND[step], TRIM_PARAMS[step], trimmed) : cleanupRows(candidates, KIND[step]);
  return rows.filter((r) => !r.done && !trimmed?.(r) && r.itemGuid !== undefined);
}

/** Those of `rows` whose audio, where it is now (`places`, one per row), lies in `line`, where the line's words play now. */
export function stretchesNow(rows: readonly CleanupRow[], places: readonly (DawGap | null)[], line: { from: number; to: number }): CleanupRow[] {
  return rows.filter((_row, i) => {
    const place = places[i];
    return place !== undefined && place !== null && place.start >= line.from - EDGE && place.end <= line.to + EDGE;
  });
}

/**
 * The long pauses, or the breaths, that lie inside the line and that the chapter's cuts do not already hold, by the saved project's
 * places: what is used where the DAW gives no word times to judge by.
 */
export function trimStretches(
  candidates: readonly Finding[],
  step: TrimStepId,
  ws: WorkspaceAlignmentResult,
  passage: LinePassage,
  trimmed?: TrimmedCheck,
): CleanupRow[] {
  const spans = lineSpans(ws, passage);
  return chapterStretches(candidates, step, trimmed).filter((r) => {
    const span = spans.get(r.itemGuid!);
    return span !== undefined && r.sec >= span.from - EDGE && r.end <= span.to + EDGE;
  });
}
