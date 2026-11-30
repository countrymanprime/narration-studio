// The Production page's figures as pure functions of the plan, the overview and what the host measured.
// Each returns a value or the reason there is none; a component prints it and computes nothing.
import type { ChapterStatus } from '../../../api/contracts/manuscript';
import type { ProductionChapter } from '../composeOverview';
import type { Measured } from '../../../api/schemas/base';
import { isNarrationChapter } from '../../../chapterKinds';
import { chapterRecordedShare } from '../../../recordedThrough';
import { fmtD, hm } from '../../schedule/dates';
import { timesLabel } from '../../../timesLabel';
import { RATIO } from '../../schedule/estimates';
import { statusTone } from '../../../kinds/statusTone';
import { deadlineTone, TONE_STATUS, type Calc, type Tone } from '../../schedule/progress';
import type { ChapterSyncChapter } from '../../../api/contracts/chapterSync';
import { plural } from '../../../plural';

/** The page a figure goes to. The components import no router; the page maps this to a route. */
export type OverviewTarget = 'script' | 'booth' | 'editing' | 'pickups' | 'master' | 'schedule';

/** The text for a figure with no source. */
export const NOT_MEASURED = 'Not measured yet';

/** The tone as a word and a shape beside its colour, so the due date is never told by colour alone. */
const TONE_MARK: Record<Tone, { glyph: string; word: string } | null> = {
  neutral: null,
  success: { glyph: '✓', word: 'finished' },
  warn: { glyph: '!', word: 'tight' },
  danger: { glyph: '✕', word: 'behind' },
};

export type KpiTile = {
  key: string;
  target: OverviewTarget;
  label: string;
  value: string;
  unit?: string;
  /** The line under the value; none where there is nothing to add (a measured count carries no caption). */
  hint?: string;
  /** The tooltip: the ratio behind an estimate, or what the figure counts. */
  tip: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
};

/** What the delivery review found per chapter; absent where the host has no chapter-level source. */
export type DeliveryCounts = { pass: number; fail: number; total: number };

/**
 * The book's pass and fail count from the chapters' QC verdicts: `PASS` passes, any other verdict fails, a chapter with no verdict is unchecked.
 * Not measured while no narrated chapter has a review.
 */
export function deliveryCounts(
  narrationIds: readonly string[],
  master: Readonly<Record<string, { mastered: boolean; qc: string | null }>> | undefined,
): Measured<DeliveryCounts> {
  const verdicts = narrationIds.flatMap((id) => (master?.[id] ? [master[id].qc] : []));
  if (!verdicts.length) return { ok: false, reason: 'No chapter has a delivery check yet.' };
  const pass = verdicts.filter((qc) => qc === 'PASS').length;
  const fail = verdicts.filter((qc) => qc !== null && qc !== 'PASS').length;
  return { ok: true, value: { pass, fail, total: narrationIds.length } };
}

export type KpiInputs = {
  /** The estimates over the narrated chapters (`calc`). */
  k: Calc;
  /** The book as the stage bar counts it: its finished length and how much of it is recorded. Every hour on the strip is out of this one book. */
  book: BookFigures;
  due: Date | null;
  openPickups: number;
  /** Minutes in the booth to redo the pickups. */
  pickupMinutes: Measured<number>;
  delivery: Measured<DeliveryCounts>;
};

// The tile tones the due date can take, each the tone of its registry status (schedule/progress.ts `TONE_STATUS`).
const tileTone = (tone: Tone): KpiTile['tone'] => statusTone(TONE_STATUS[tone]) as KpiTile['tone'];
const TONE_TILE: Record<Tone, KpiTile['tone']> = {
  neutral: tileTone('neutral'),
  success: tileTone('success'),
  warn: tileTone('warn'),
  danger: tileTone('danger'),
};
const days = (n: number): string => `${plural(Math.abs(n), 'day')}`;

/** The six KPI tiles of the mock's Production page. */
export function kpiTiles({ k, book, due, openPickups, pickupMinutes, delivery }: KpiInputs): KpiTile[] {
  const finished = book.finishedHours;
  const tone = deadlineTone(k);
  const mark = TONE_MARK[tone];
  const verdictWord = k.finished ? 'finished' : k.verdict === 'ok' ? 'on track' : k.verdict === 'tight' ? 'tight' : 'behind';
  const dueTile: KpiTile =
    due && k.daysLeft !== null
      ? {
          key: 'due',
          target: 'schedule',
          label: 'Due',
          value: fmtD(due),
          hint: `${days(k.daysLeft)}${k.daysLeft < 0 ? ' past' : ''} · ${mark ? `${mark.glyph} ` : ''}${verdictWord}`,
          tip: 'The delivery date, and what the pace says about reaching it',
          tone: TONE_TILE[tone],
        }
      : // A short value, as every other tile has: a phrase in the 30 px value font wraps to two lines in a tile of the six-wide row.
        { key: 'due', target: 'schedule', label: 'Due', value: 'Not set', hint: 'Set it on the Schedule', tip: 'No delivery date is set yet', tone: 'neutral' };
  return [
    {
      key: 'recorded',
      target: 'script',
      // The stage bar's own count: finished hours recorded (each chapter by how far it is recorded, whole once recording is marked done), out of the book's finished length.
      label: 'Recorded audio',
      value: hm(book.recordedHours),
      unit: `/ ${hm(finished)}`,
      hint: 'by share recorded',
      tip: 'The finished hours recorded, as Where the book stands counts them (a chapter counts for how far it is recorded, whole once recording is marked done), out of the book’s finished length estimated from its words',
      tone: 'neutral',
    },
    {
      key: 'recording',
      target: 'booth',
      label: 'Recording',
      value: hm(k.recLeft),
      unit: 'left',
      hint: `est. ${timesLabel(RATIO.rec)} not recorded`,
      tip: `Hours of work, estimated ${timesLabel(RATIO.rec)} the book’s finished audio not yet recorded`,
      tone: 'neutral',
    },
    {
      key: 'editing',
      target: 'editing',
      label: 'Editing + proof',
      value: hm(k.editLeft + k.proofLeft),
      unit: 'left',
      hint: `est. ${timesLabel(RATIO.edit)} edit + ${timesLabel(RATIO.proof)} proof`,
      tip: `Hours of work, estimated ${timesLabel(RATIO.edit)} the finished audio not yet edited plus ${timesLabel(RATIO.proof)} the finished audio not yet proofed`,
      tone: 'neutral',
    },
    {
      key: 'pickups',
      target: 'pickups',
      label: 'Open pickups',
      value: String(openPickups),
      // Booth time once a pickup session has been timed; a measured count has no "not measured yet" under it.
      ...(pickupMinutes.ok ? { hint: `about ${pickupMinutes.value} min` } : {}),
      tip: 'Time in the booth',
      tone: 'neutral',
    },
    delivery.ok
      ? {
          key: 'delivery',
          target: 'master',
          label: 'Delivery check',
          value: String(delivery.value.pass),
          unit: `/ ${delivery.value.total}`,
          hint: `${delivery.value.fail} fail · ${delivery.value.total - delivery.value.pass - delivery.value.fail} unchecked`,
          tip: 'Chapters that pass ACX, fail, or have not been checked',
          tone: 'neutral',
        }
      : { key: 'delivery', target: 'master', label: 'Delivery check', value: '—', hint: NOT_MEASURED, tip: delivery.reason, tone: 'neutral' },
    dueTile,
  ];
}

export type StageSegment = {
  key: 'delivered' | 'proofed' | 'edited' | 'recorded' | 'unrecorded';
  label: string;
  words: number;
  hours: number;
  percent: number;
};

/** The stages a status has finished, as a share of the chapter: a stage is done from the status after it. */
const DONE_SHARE: Record<ChapterStatus, { edit: number; proof: number }> = {
  not_started: { edit: 0, proof: 0 },
  recording: { edit: 0, proof: 0 },
  editing: { edit: 0, proof: 0 },
  proofing: { edit: 1, proof: 0 },
  finalized: { edit: 1, proof: 1 },
};

/** The narrated book at each stage, in words: the running totals the stage bar and the figures strip both read (#2634). */
export type BookFigures = {
  /** The book's finished length in hours: its narrated words at `wph`. The one book length every figure of the page is out of. */
  finishedHours: number;
  /** Finished hours recorded, each chapter by how far it is recorded and whole once recording is marked done: the stage bar's segments below "Not recorded yet". */
  recordedHours: number;
  words: { total: number; delivered: number; proofed: number; edited: number; recorded: number };
  wph: number;
};

/**
 * Each narrated chapter's words weighted by how far that chapter is: Delivered where the chapter is marked finalized and the delivery review has mastered it with its checks passing
 * (a master that fails is not delivered, as Delivery says; a passing master alone marks no phase done), Proofed, Edited and Recorded from its status, and a chapter still `recording`
 * counts for the share of its finished audio measured so far. A later stage never counts for less than an earlier one, so the running totals
 * only shrink stage by stage.
 */
export function bookFigures(
  chapters: readonly ProductionChapter[],
  wph: number,
  master?: Readonly<Record<string, { mastered: boolean; qc: string | null }>>,
): BookFigures {
  const words = { total: 0, delivered: 0, proofed: 0, edited: 0, recorded: 0 };
  for (const c of chapters) {
    if (!isNarrationChapter(c)) continue;
    const done = DONE_SHARE[c.status];
    const review = master?.[c.id];
    // Delivered is the delivery review's own stage, and only for a chapter the narrator has marked proofed: a pass on the master does not mark a phase done.
    const delivered = review?.mastered && review.qc === 'PASS' ? done.proof : 0;
    const proofed = Math.max(delivered, done.proof);
    const edited = Math.max(proofed, done.edit);
    // Recording is done from Editing on, which `chapterRecordedShare` already counts whole, so the later stages never exceed it.
    const recorded = chapterRecordedShare(c, wph);
    words.total += c.wordCount;
    words.delivered += c.wordCount * delivered;
    words.proofed += c.wordCount * proofed;
    words.edited += c.wordCount * edited;
    words.recorded += c.wordCount * recorded;
  }
  return { finishedHours: words.total / wph, recordedHours: words.recorded / wph, words, wph };
}

/** The stage bar's segments (the mock's five): the gaps between `bookFigures`' running totals, which sum to 100 over the narrated words, or the bar is empty. */
export function stageSegments(
  chapters: readonly ProductionChapter[],
  wph: number,
  master?: Readonly<Record<string, { mastered: boolean; qc: string | null }>>,
): StageSegment[] {
  const { words: w } = bookFigures(chapters, wph, master);
  const parts: Array<[StageSegment['key'], string, number]> = [
    ['delivered', 'Delivered', w.delivered],
    ['proofed', 'Proofed', w.proofed - w.delivered],
    ['edited', 'Edited', w.edited - w.proofed],
    ['recorded', 'Recorded', w.recorded - w.edited],
    ['unrecorded', 'Not recorded yet', w.total - w.recorded],
  ];
  return parts.map(([key, label, words]) => ({ key, label, words, hours: words / wph, percent: w.total > 0 ? (words / w.total) * 100 : 0 }));
}

export type CheckCounts = {
  current: string[];
  stale: string[];
  never: string[];
};

/** The narration chapters' recording-check freshness without a click: the ids in each state. A sync row for a chapter that is not narrated is not counted. */
export function checkCounts(sync: readonly ChapterSyncChapter[], narrationIds: ReadonlySet<string>): CheckCounts {
  const rows = sync.filter((c) => narrationIds.has(c.chapterId));
  const ids = (freshness: ChapterSyncChapter['freshness']): string[] => rows.filter((c) => c.freshness === freshness).map((c) => c.chapterId);
  return { current: ids('current'), stale: ids('stale'), never: ids('never') };
}
