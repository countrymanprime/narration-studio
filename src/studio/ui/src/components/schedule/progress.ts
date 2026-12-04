import type { ChapterStatus, ManuscriptContentKind, RecordedThrough } from '../../api/contracts/manuscript';
import type { ProductionMilestone } from '../../api/contracts/production';
import type { StatusId } from '../../kinds/statusTone';
import { stageDone as statusDone, type DoneStage } from '../../chapterStatus';
import { isNarrationChapter, isNumberedChapter } from '../../chapterKinds';
import { chapterRecordedShare, recordedWords } from '../../recordedThrough';
import { creditsKindOfId } from '../credits/creditsEntries';
import type { CreditsKind } from '../credits/useCreditsRows';
import { addDays, daysShort, diffDays, fmtDY, isIsoDate, parseIso } from './dates';
import { PACE, PICKUP_HOURS, RATIO, WARN_DAYS, WPH } from './estimates';
import { CHECKPOINT_MEASURE, chaptersOf, measOf, minutesOf, type MeasureId } from './measures';

/**
 * A chapter as the estimates see it: its words, the stage it is in, and how far it is recorded (`recordedThrough` and the measured length, as Production reads them).
 * Only real progress goes in; a stage in progress is not yet done, but a chapter part-way through recording has that part of its recording done.
 */
export type ScheduleChapter = {
  words: number;
  status: ChapterStatus;
  kind: ManuscriptContentKind | '';
  credits?: CreditsKind;
  recordedSeconds?: number | null;
  recordedThrough?: RecordedThrough;
};

/** The chapters that are narrated: a reference chapter is not recorded, so it is no work. */
export function scheduleChapters(
  chapters: readonly {
    id?: string;
    status: ChapterStatus;
    wordCount: number;
    contentKind?: ManuscriptContentKind | '';
    recordedSeconds?: number | null;
    recordedThrough?: RecordedThrough;
  }[],
): ScheduleChapter[] {
  return chapters.filter(isNarrationChapter).map((c) => {
    const credits = c.id === undefined ? undefined : creditsKindOfId(c.id);
    return {
      words: c.wordCount,
      status: c.status,
      kind: c.contentKind ?? '',
      ...(credits ? { credits } : {}),
      ...(c.recordedSeconds !== undefined ? { recordedSeconds: c.recordedSeconds } : {}),
      ...(c.recordedThrough ? { recordedThrough: c.recordedThrough } : {}),
    };
  });
}

/** A chapter that carries a number in the book: narration that is not the opening or closing credits. */
const isNumbered = (c: ScheduleChapter): boolean => isNumberedChapter({ contentKind: c.kind, isCredits: c.credits !== undefined });

/** How many chapters the book numbers: what "First N chapters" counts from. */
export const numberedCount = (chapters: readonly ScheduleChapter[]): number => chapters.filter(isNumbered).length;

/** A stage is done only when the narrator has marked it: from the status after it. */
const stageDone = (c: ScheduleChapter, stage: DoneStage): boolean => statusDone(c.status, stage);
const STAGES = ['rec', 'edit', 'proof'] as const;

/** The share of a chapter's words recorded, 0 to 1: what Production's "Not recorded yet" counts of it (`chapterRecordedShare`, one rule for both pages). */
const recordedShareOf = (c: ScheduleChapter, wph: number): number =>
  chapterRecordedShare({ status: c.status, recordedThrough: c.recordedThrough, recordedSeconds: c.recordedSeconds ?? null, wordCount: c.words }, wph);
const recordingLeft = (c: ScheduleChapter, wph: number): number => 1 - recordedShareOf(c, wph);

/** The finished hours recorded so far, each chapter's words times its recorded share over `wph` (the same share `bookFigures` sums, so the two are one figure): the figure the chart's "recorded now" point and Production's "Recorded audio" are both drawn from. */
export const recordedHoursOf = (chapters: readonly ScheduleChapter[], wph: number = WPH): number =>
  recordedWords(
    chapters.map((c) => ({ wordCount: c.words, status: c.status, recordedSeconds: c.recordedSeconds ?? null, recordedThrough: c.recordedThrough })),
    wph,
  ) / wph;

/** The share of a chapter's words still to do in a stage, 0 to 1: the measured recording left for recording, else whole until the narrator marks the stage done. */
const stageLeft = (c: ScheduleChapter, stage: DoneStage, wph: number): number => (stage === 'rec' ? recordingLeft(c, wph) : stageDone(c, stage) ? 0 : 1);

/** The work-hours left in a chapter to reach the end of `through`: each stage up to it, because a later stage cannot finish before the earlier one it depends on. */
function workLeft(c: ScheduleChapter, through: DoneStage, wph: number): number {
  let hours = 0;
  for (const stage of STAGES) {
    hours += stageLeft(c, stage, wph) * (c.words / wph) * RATIO[stage];
    if (stage === through) break;
  }
  return hours;
}

export type Verdict = 'ok' | 'tight' | 'behind';
export type Tone = 'neutral' | 'warn' | 'danger' | 'success';
/** The registry status each schedule tone says (kinds/statusTone.ts), so a due date and a verdict draw in the tone every page uses for that meaning. */
export const TONE_STATUS: Record<Tone, StatusId> = { neutral: 'not_started', success: 'done', warn: 'at_risk', danger: 'behind' };

export type Calc = {
  /** Words of every narrated chapter. */
  words: number;
  /** Work-hours left, in total and per stage, and for the open pickups. */
  recLeft: number;
  editLeft: number;
  proofLeft: number;
  pickH: number;
  remain: number;
  /** Days of work left at the daily pace, and the day it finishes if the work starts today. */
  days: number;
  finish: Date;
  /** Whole days to the due date, negative once passed; null until a due date is set. */
  daysLeft: number | null;
  /** Days of slack: the days left less the days of work. */
  slack: number | null;
  /** ok at 3 days of slack or more, tight from 0 to under 3, behind below 0; null until a due date is set. */
  verdict: Verdict | null;
  /** The daily pace (work-hours per calendar day) the due date needs. */
  reqPace: number;
  /** Every chapter is finalized (and there is one) and no pickup is open. */
  finished: boolean;
};

/** The farthest day an estimate reaches (a hundred years): an absurd word count would otherwise name a date a Date cannot hold, and the page would print "Invalid Date". */
const MAX_ESTIMATE_DAYS = 36_500;

/** The day a number of work-hours is done if the work starts today, at the daily pace: the one estimate behind the finish, "All recorded" and every milestone. */
const estimateDate = (hours: number, today: Date): Date => addDays(today, Math.min(MAX_ESTIMATE_DAYS, Math.ceil(hours / PACE)));

/** The words per finished hour the estimates divide by: a rate of 0, a negative or not a number would divide the book by nothing, so the standard stands in. One place for every estimate. */
const effectiveRate = (rate: number): number => (rate > 0 && Number.isFinite(rate) ? rate : WPH);
/** The open pickups as a count: a negative or not a number is none. */
const openCount = (openPickups: number): number => (Number.isFinite(openPickups) && openPickups > 0 ? openPickups : 0);

/** The work left and what it means for the due date, from the fixed inputs (src/studio/ui/src/components/schedule/progress.ts). `wph` is the words per finished hour of the chosen schedule basis; it defaults to the standard. */
export function calc(chapters: readonly ScheduleChapter[], today: Date, due: Date | null, pickups = 0, rate: number = WPH): Calc {
  const wph = effectiveRate(rate);
  const openPickups = openCount(pickups);
  const words = chapters.reduce((a, c) => a + c.words, 0);
  // A chapter with no words has nothing to record, edit or proof: no measure counts it, and neither does Finished.
  const finishable = chapters.filter((c) => c.words > 0);
  const left = (stage: DoneStage): number => (chapters.reduce((a, c) => a + c.words * stageLeft(c, stage, wph), 0) / wph) * RATIO[stage];
  const recLeft = left('rec');
  const editLeft = left('edit');
  const proofLeft = left('proof');
  const pickH = openPickups * PICKUP_HOURS;
  // The one whole-book figure: the Whole book milestone, the finish and the verdict all read it.
  const remain = remainFor(chapters, 'all', wph, openPickups);
  const days = remain / PACE;
  const daysLeft = due ? diffDays(due, today) : null;
  const slack = daysLeft === null ? null : daysLeft - days;
  const verdict = slack === null ? null : slack >= 3 ? 'ok' : slack >= 0 ? 'tight' : 'behind';
  return {
    words,
    recLeft,
    editLeft,
    proofLeft,
    pickH,
    remain,
    days,
    finish: estimateDate(remain, today),
    daysLeft,
    slack,
    verdict,
    reqPace: daysLeft !== null && daysLeft > 0 ? remain / daysLeft : Infinity,
    // Every chapter finalized and no open pickup left to redo: work left keeps a book from reading Finished.
    finished: finishable.length > 0 && finishable.every((c) => stageDone(c, 'proof')) && openPickups <= 0,
  };
}

/**
 * How the due date reads (src/studio/ui/src/components/schedule/progress.ts). The days left set it: neutral beyond a week, a warning within a week while
 * unfinished, danger once past, success when finished. The projection can only make it worse, and only when there is work left.
 */
export function deadlineTone(k: Calc): Tone {
  if (k.finished) return 'success';
  if (k.daysLeft === null) return 'neutral';
  let tone: Tone = k.daysLeft < 0 ? 'danger' : k.daysLeft <= WARN_DAYS ? 'warn' : 'neutral';
  if (k.remain > 0) {
    if (k.verdict === 'behind') tone = 'danger';
    else if (k.verdict === 'tight' && tone === 'neutral') tone = 'warn';
  }
  return tone;
}

type Scoped = { c: ScheduleChapter; share: number };
/** The chapters a measure reaches (each with the share of it that counts) and the last stage it reaches; undefined for a custom or unknown measure. */
function scopeOf(chapters: readonly ScheduleChapter[], stored: string, wph: number): { items: Scoped[]; last: DoneStage } | undefined {
  const measure = measOf(stored);
  if (measure === 'minN' || stored === CHECKPOINT_MEASURE) {
    // The first N finished minutes of the book, in reading order: each chapter in the window counts for the share of it that falls inside.
    let words = (minutesOf(stored) / 60) * wph;
    const items: Scoped[] = [];
    for (const c of chapters) {
      if (words <= 0) break;
      if (!c.words) continue;
      items.push({ c, share: Math.min(1, words / c.words) });
      words -= c.words;
    }
    return { items, last: 'proof' };
  }
  if (measure === 'chN') {
    // The opening credits, then the first N numbered chapters. Front Matter is not the opening, and the closing credits are not numbered.
    const n = chaptersOf(stored);
    let numbered = 0;
    const items: Scoped[] = [];
    for (const c of chapters) {
      if (!c.words) continue;
      if (c.credits === 'opening') items.push({ c, share: 1 });
      else if (isNumbered(c)) {
        numbered += 1;
        if (numbered <= n) items.push({ c, share: 1 });
      }
    }
    return { items, last: 'proof' };
  }
  // Every measure that is neither custom nor a window of the book names the last stage it reaches: a new measure id fails to compile until it is placed here.
  const through: Record<Exclude<MeasureId, 'custom' | 'chN' | 'minN' | 'checkpoint'>, DoneStage> = {
    rec: 'rec',
    edit: 'edit',
    proof: 'proof',
    editproof: 'proof',
    all: 'proof',
  };
  const isStaged = (value: string): value is keyof typeof through => Object.hasOwn(through, value);
  return isStaged(measure) ? { items: chapters.filter((c) => c.words > 0).map((c) => ({ c, share: 1 })), last: through[measure] } : undefined;
}

/**
 * Work-hours left to reach a milestone's measure. Each measure counts the work of every stage up to its own, so a later milestone is never estimated before an earlier
 * one it depends on (recorded, then edited, then proofed): "All edited" includes the recording still to do. The whole book also counts the open pickups, so it is the one
 * whole-book figure `calc` and the verdict use. Only the whole book waits on the pickups: they are redone after the stages.
 */
export function remainFor(chapters: readonly ScheduleChapter[], stored: string, rate: number = WPH, pickups = 0): number {
  const wph = effectiveRate(rate);
  const openPickups = openCount(pickups);
  const scope = scopeOf(chapters, stored, wph);
  const work = scope ? scope.items.reduce((a, { c, share }) => a + share * workLeft(c, scope.last, wph), 0) : 0;
  return measOf(stored) === 'all' ? work + openPickups * PICKUP_HOURS : work;
}

export type MilestoneStatus = {
  kind: 'done' | 'none' | 'late' | 'risk' | 'ok';
  /** The full sentence, the cell's name and its tooltip. */
  sentence: string;
  /** What the cell shows: a check for done, a dash for no estimate, "est. 3 d after due", "Past due", or "est." and the estimated date. */
  short: string;
};

/** The tooltip of a tick the app worked out from the chapter marks; the done toggle on the row is the narrator's own mark. */
const DONE_WORKED_OUT = 'Done: worked out from the chapter marks (the done toggle is your own mark)';

/** Whether the pace reaches a milestone's measure by its date. A done milestone is done; a custom one is not estimated, and reads Past due once its date has passed.
 * The estimate lands on the date or a day before it: at risk; later: the estimate is that many days after the date (not the days since the date, which the page header counts).
 * A "first N minutes" window counts a chapter only partly inside it for that share of the chapter's whole work left, so a chapter whose recorded part is the part inside the window still counts a share of its remaining recording: an approximation that errs late, pinned in progress.test.ts. */
export function milestoneStatus(
  m: Pick<ProductionMilestone, 'dueDate' | 'measure' | 'done'>,
  chapters: readonly ScheduleChapter[],
  today: Date,
  rate: number = WPH,
  pickups = 0,
): MilestoneStatus {
  const wph = effectiveRate(rate);
  if (m.done) return { kind: 'done', sentence: 'Done', short: '✓' };
  if (measOf(m.measure) === 'custom') {
    // A custom milestone has no estimate, but a date that has passed with the box unticked is a miss the narrator should see, not a dash.
    const over = isIsoDate(m.dueDate) ? diffDays(today, parseIso(m.dueDate)) : 0;
    if (over > 0) return { kind: 'late', sentence: `Past due by ${daysShort(over)}: not marked done`, short: 'Past due' };
    return { kind: 'none', sentence: 'Not estimated', short: '—' };
  }
  if (!isIsoDate(m.dueDate)) return { kind: 'none', sentence: `Not estimated: ${m.dueDate || 'no date'} is not a real date`, short: '—' };
  const scope = scopeOf(chapters, m.measure ?? '', wph);
  // A measure the page does not know has nothing to estimate.
  if (!scope) return { kind: 'none', sentence: 'Not estimated', short: '—' };
  // A window of the book with no chapters in it (ch0, min0, chapters with no words) has nothing to estimate.
  if (scope.items.length === 0) return { kind: 'none', sentence: 'Not estimated: no chapter is in this measure', short: '—' };
  const remain = remainFor(chapters, m.measure ?? '', wph, pickups);
  if (remain <= 0) {
    // Done when the narrator has marked every stage the measure covers (recording from Editing, editing from Proofing, proofing from Finalized): the whole book is every chapter Finalized,
    // the meaning the Finished pill has. Nothing left but a stage not marked (a chapter the host says is recorded, still at Recording) is not done, and not late until its date has passed.
    if (scope.items.every(({ c }) => stageDone(c, scope.last))) return { kind: 'done', sentence: DONE_WORKED_OUT, short: '✓' };
    const over = diffDays(today, parseIso(m.dueDate));
    if (over > 0) return { kind: 'late', sentence: `Past due by ${daysShort(over)}: nothing left to do, not marked done yet`, short: 'Past due' };
    return { kind: 'ok', sentence: 'On track (nothing left to do; not marked done yet)', short: 'nothing left' };
  }
  const projected = estimateDate(remain, today);
  const est = fmtDY(projected, today);
  const late = diffDays(projected, parseIso(m.dueDate));
  if (late > 0) return { kind: 'late', sentence: `Estimated ${est}, ${daysShort(late)} after the due date`, short: `est. ${daysShort(late)} after due` };
  if (late >= -1) return { kind: 'risk', sentence: `At risk (est. ${est})`, short: `est. ${est}` };
  return { kind: 'ok', sentence: `On track (est. ${est})`, short: `est. ${est}` };
}
