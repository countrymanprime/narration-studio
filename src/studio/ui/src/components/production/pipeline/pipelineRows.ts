import { aboutHours } from '../productionFormat';
import type { ShownLayout } from '../../engine/voiceLayout';
import { SPLIT_ADVICE, minutesOverLimit, overLimitHeadline, type FileLengthLimit } from '../../master/fileLength';
import { audibleSeconds, hasAudio, recordedAtOf, recordedPercent, throughPercent } from '../../../recordedThrough';
import type { ChapterStatus, RecordedThrough, RecordedUnavailable } from '../../../api/contracts/manuscript';
import type { ProductionChapter } from '../composeOverview';
import { chapterParts } from '../../../chapterName';
import { headingName } from '../../../chapterHeading';
import { stageDone } from '../../../chapterStatus';
import { spokenMarked } from '../../../clock';
import { hm } from '../../schedule/dates';
import { WPH } from '../../schedule/estimates';
import { chapterCheckStatusText, type ChapterCheckStatus } from '../chapterCheckStatus';
import { plural } from '../../../plural';
import { linkStateLabel, NOT_SAVED_YET, uncheckedSentence, uncheckedSpoken, type Unchecked } from '../../chapterTracks/chapterLink';
import { destinationFor } from '../../engine/destination';

/** The page a cell goes to (the mock's `cellAct`): Prep goes to the Script, Record to the Booth, Edit to Editing, Master and QC to Master. */
export type GoTarget = 'script' | 'booth' | 'editing' | 'proof' | 'pickups' | 'master';
export type PipelineColumn = 'prep' | 'record' | 'edit' | 'proof' | 'pickups' | 'master' | 'qc';
/** `done` is a tick, `progress` a percent or an in-progress mark, `open` something that needs the narrator, `none` a dash. */
export type CellKind = 'done' | 'progress' | 'open' | 'none';

export type PipelineCell = {
  column: PipelineColumn;
  target: GoTarget;
  kind: CellKind;
  /** What the cell draws: a tick, a percent, a count, PASS or a dash. A mark that is a shape as well as a colour. */
  text: string;
  /** The state in words, the end of the accessible name ("<chapter>: <stage> <state>"). */
  state: string;
  /** The tooltip: the figure behind the cell, and for Record the recording check's freshness. */
  tip: string;
  /** False for a cell with nowhere to go yet (Pickups before the chapter is fully recorded): the mock draws it as plain text. */
  go: boolean;
};

/** What the row's Rec. column says: the measured length of the chapter's linked track, or why there is none (never a 0 standing in for "unknown"). */
export type RecordedFigure = {
  /** `measured` for a length the host read, `none` for a state word. */
  kind: 'measured' | 'none';
  /** Hours and minutes ("1h 12m"), "<0h 01m" for under a minute, or a short state ("None yet", "No track"). */
  text: string;
  /** The accessible name: "<chapter>: 1 hour 12 minutes recorded of about 1 hour 20 minutes estimated" (spelled out for a screen reader), or the state in words. */
  label: string;
  tip: string;
};

export type PipelineRow = {
  id: string;
  name: string;
  /** The name's two parts, drawn by `TitleSubtitle`; `name` stays the plain text for accessible names. */
  parts: { title: string; subtitle?: string };
  /** What is recorded on the chapter's linked track in the saved project: a measurement, not a stage. */
  recorded: RecordedFigure;
  /** The estimated finished length of the chapter from its words at the planning rate, or a dash. */
  estimate: string;
  /** Set when the estimate is over the delivery profile's longest file: the sentence the Est. cell's tip says (#3788). */
  tooLong?: string;
  /** The column of the stage the chapter is in: the readiness chip sits on it. */
  current: PipelineColumn;
  cells: Record<PipelineColumn, PipelineCell>;
};

export const COLUMN_LABEL: Record<PipelineColumn, string> = {
  prep: 'Prep',
  record: 'Record',
  edit: 'Edit',
  proof: 'Proof',
  pickups: 'Pickups',
  master: 'Master',
  qc: 'QC',
};

/** The sources a chapter-level cell can read. A source that is absent, or has no entry for a chapter, leaves its cell "Not measured yet". */
export type PipelineSources = {
  /** `chapterCheckStatus` per chapter: the recording check's freshness, read without a click. */
  checks?: Readonly<Record<string, ChapterCheckStatus>>;
  /** Chapters linked to a track the DAW has and the saved file does not: their length is not measured yet, and the track is not missing (#3416). */
  notSaved?: ReadonlySet<string>;
  /** Chapters whose link would read missing while the DAW's list was not read (#3416). */
  unchecked?: ReadonlyMap<string, Unchecked>;
  /** Notes cleared and notes in all per chapter (SN-Q2's counters). A chapter with no entry, or none in all, has no notes. */
  proof?: Readonly<Record<string, { cleared: number; total: number }>>;
  /** Prep per chapter, from the prep completeness summary. */
  prep?: Readonly<Record<string, 'prepped' | 'progress' | 'none'>>;
  /** Open pickups per chapter. Only the pickup source the swap names can fill it; the project-wide count cannot. */
  pickups?: Readonly<Record<string, number>>;
  /** The delivery review per chapter: whether it is mastered and the QC verdict ("PASS" or the failing verdict). */
  master?: Readonly<Record<string, { mastered: boolean; qc: string | null }>>;
  /** The sources that could not be read: their cells say "Not read", not "Not measured yet". `master` is the Master and QC cells'. */
  unread?: Readonly<Partial<Record<'proof' | 'prep' | 'master' | 'pickups', boolean>>>;
  /** The sources not answered yet: their cells say "Reading…". */
  reading?: Readonly<Partial<Record<'proof' | 'prep' | 'master' | 'pickups', boolean>>>;
  /** Words per finished hour of the schedule's basis (`useEffectiveWph`); the standard when absent. */
  wph?: number;
  /** The project's Voice folders layout, for the words that name what a chapter links to (a track, or a folder); flat when absent. */
  layout?: ShownLayout;
  /** The longest file the delivery profile takes; absent while unread or when it sets none. */
  lengthLimit?: FileLengthLimit;
};

export const NOT_MEASURED = 'Not measured yet';
/** The state of a cell whose source is not answered yet: the table draws it as a placeholder, never as the dash of "not started". */
export const READING = 'reading…';
const DASH = '—';
const TICK = '✓';
/** The text of an under-way cell (a stage with no measured percent): the table draws it as a shape, not as this glyph, which many fonts lack. */
export const UNDER_WAY = '◐';

const cell = (column: PipelineColumn, target: GoTarget, kind: CellKind, text: string, state: string, tip: string, go = true): PipelineCell => ({
  column,
  target,
  kind,
  text,
  state,
  tip,
  go,
});

/** A cell whose source is asked for and not answered yet. */
const readingCell = (column: PipelineColumn, target: GoTarget): PipelineCell => cell(column, target, 'none', DASH, READING, 'Reading…');
const notStarted = (column: PipelineColumn, target: GoTarget): PipelineCell => cell(column, target, 'none', DASH, 'not started', 'Not started');
const done = (column: PipelineColumn, target: GoTarget, tip: string): PipelineCell => cell(column, target, 'done', TICK, 'done', tip);
const underWay = (column: PipelineColumn, target: GoTarget, tip: string): PipelineCell => cell(column, target, 'progress', UNDER_WAY, 'in progress', tip);
const unknown = (column: PipelineColumn, target: GoTarget, go = true): PipelineCell => cell(column, target, 'none', DASH, 'not measured yet', NOT_MEASURED, go);
const notRead = (column: PipelineColumn, target: GoTarget): PipelineCell => cell(column, target, 'none', DASH, 'not read', 'Not read');

const clockOf = (seconds: number): string => hm(seconds / 3600);

/** Why a chapter has no recorded length, as the Rec. column's word and its tip (`recordedlengths.go`'s reasons), in the project's layout words. */
const unavailable = (layout: ShownLayout): Record<RecordedUnavailable, { text: string; tip: string }> => {
  const folders = layout === 'folders';
  const { noun } = destinationFor(layout);
  return {
    unlinked: {
      text: linkStateLabel('unlinked', folders),
      tip: `No ${noun} is linked to this chapter, so nothing is measured. Link it from the chapter’s ${noun} panel`,
    },
    no_project: { text: 'No project', tip: 'No saved DAW project could be read, so nothing is measured' },
    multiple_tracks: {
      text: linkStateLabel('several', folders),
      tip: `Linked to more than one ${noun}, so nothing is measured. Keep one in the chapter’s ${noun} panel`,
    },
    track_missing: { text: linkStateLabel('missing', folders), tip: `The linked ${noun} is no longer in the saved project, so nothing is measured` },
  };
};
const NOT_READ = { text: 'Not read', tip: 'The recorded length has not been read' };

type ThroughWords = { label: string; tip: string };

/**
 * How far the chapter is recorded (`recordedThrough`, the value the Booth resumes at, #2251) in words for a tip and an accessible name:
 * "Recorded through ¶ 12 (38%)" or "Recorded to the end", with "about" for the track-length estimate. A host that sends no paragraph
 * number gets the share alone. The cells draw no extra line for it, so the rows keep their height.
 */
function throughWords(chapter: { recordedThrough?: RecordedThrough; recordedSeconds: number | null }): ThroughWords | null {
  const at = recordedAtOf(chapter);
  if (!at) return null;
  const through = at.through;
  const about = through.confident ? '' : 'about ';
  const from = through.confident ? '' : ', from the track’s length';
  if (through.complete) return { label: `recorded ${about}to the end`, tip: `Recorded ${about}to the end${from}` };
  const percent = throughPercent(at);
  const share = `${through.confident ? '' : '~'}${percent}%`;
  if (through.paragraph === undefined) return { label: `recorded through ${about}${percent}%`, tip: `Recorded through ${share}${from}` };
  return {
    label: `recorded through ${about}paragraph ${through.paragraph} (${share})`,
    tip: `Recorded through ${about}¶ ${through.paragraph} (${share}${from})`,
  };
}

function recordedFigure(
  name: string,
  chapter: ProductionChapter,
  estimate: string,
  layout: ShownLayout,
  notSaved: boolean,
  unchecked: Unchecked | undefined,
): RecordedFigure {
  const words = throughWords(chapter);
  const figure = measuredFigure(name, chapter, estimate, layout, notSaved, unchecked);
  return words ? { ...figure, label: `${figure.label}, ${words.label}`, tip: `${figure.tip} · ${words.tip}` } : figure;
}

function measuredFigure(
  name: string,
  chapter: ProductionChapter,
  estimate: string,
  layout: ShownLayout,
  notSaved: boolean,
  unchecked: Unchecked | undefined,
): RecordedFigure {
  if (notSaved) {
    const { noun } = destinationFor(layout);
    return {
      kind: 'none',
      text: NOT_SAVED_YET,
      label: `${name}: ${NOT_SAVED_YET.toLowerCase()}`,
      tip: `The linked ${noun} is in REAPER but not in the saved project. Save the project to keep it`,
    };
  }
  const seconds = audibleSeconds(chapter.recordedSeconds);
  const of = estimate === DASH ? ', no estimate' : ` of ${aboutHours(estimate)} estimated`;
  if (seconds !== null && hasAudio(seconds)) {
    const text = clockOf(seconds);
    return {
      kind: 'measured',
      text,
      label: `${name}: ${spokenMarked(text)} recorded${estimate === DASH ? ', no estimate' : ` of ${spokenMarked(aboutHours(estimate))} estimated`}`,
      tip: `${text} recorded${of} · on the linked ${destinationFor(layout).noun} in the saved project, before editing`,
    };
  }
  const state = unchecked
    ? { text: unchecked.label, tip: uncheckedSentence(unchecked, destinationFor(layout).noun) }
    : seconds === 0
      ? { text: 'None yet', tip: `Linked to its ${destinationFor(layout).noun}, with nothing recorded on it yet` }
      : chapter.recordedUnavailable
        ? unavailable(layout)[chapter.recordedUnavailable]
        : NOT_READ;
  const label = unchecked ? `${name}: ${uncheckedSpoken(unchecked)}` : `${name}: recorded ${state.text.toLowerCase()}`;
  return { kind: 'none', text: state.text, label, tip: state.tip };
}

function recordCell(chapter: ProductionChapter, check: ChapterCheckStatus | undefined, wph: number, layout: ShownLayout): PipelineCell {
  const status = check ? chapterCheckStatusText(headingName(chapter), check, undefined, layout) : undefined;
  const checkLine = status ? `Recording check: ${status.label}${status.detail ? ` · ${status.detail}` : ''}` : '';
  const withCheck = (tip: string): string => (checkLine ? `${tip} · ${checkLine}` : tip);
  const seconds = audibleSeconds(chapter.recordedSeconds);
  const length = seconds !== null ? `${clockOf(seconds)} recorded` : '';
  // The tick is the chapter's stage. With no track linked (a stage set by hand, or kept after the link was removed) nothing measures it.
  const noTrack = chapter.recordedUnavailable === 'unlinked' && seconds === null;
  if (stageDone(chapter.status, 'rec')) {
    // The stage can be done while the recording stops short: say both (#3735). Only for a reach that was measured (a check or followed takes):
    // the estimate from the track's length would tell a quick reader's finished chapter it is not complete.
    const reach = chapter.recordedThrough;
    const short = reach?.confident && !reach.complete ? throughWords(chapter) : null;
    if (short) {
      const tip = withCheck(['The chapter’s stage is Recorded', short.tip, length].filter(Boolean).join(' · '));
      return cell('record', 'booth', 'done', TICK, `stage done, ${short.label}`, tip);
    }
    return done(
      'record',
      'booth',
      withCheck(
        length
          ? `Recorded · ${length}`
          : noTrack
            ? `Recorded · the chapter’s stage; no ${destinationFor(layout).noun} is linked, so no length is measured`
            : 'Recorded',
      ),
    );
  }
  const through = chapter.recordedThrough;
  const words = throughWords(chapter);
  if (through && words) {
    // One percent for every page: `recordedPercent` is what the Record cell, its tip, the Rec. name, Next up, the Booth chip (its short and text) and chapter lists, the
    // Editing and Proof chapter lists and the Companion print (a host 0 reads 1 with audio on the track; the Booth resumes at the same place).
    const stageNote = chapter.status === 'recording' ? '' : ' · The chapter’s stage is still Not started';
    const percent = recordedPercent(chapter, wph) ?? 0;
    return cell('record', 'booth', 'progress', `${percent}%`, `${percent}% recorded`, withCheck(`${words.tip}${length ? ` · ${length}` : ''}${stageNote}`));
  }
  // Audio on the linked track means recording is under way, even while the chapter's stage still says not started.
  const audio = hasAudio(chapter.recordedSeconds);
  if (chapter.status === 'recording' || audio) {
    const stageNote = chapter.status === 'recording' ? '' : ' · The chapter’s stage is still Not started';
    const finished = (chapter.wordCount / wph) * 3600;
    // A percent only from a measured length against the chapter's finished length; never one made up.
    if (seconds !== null && finished > 0) {
      const percent = recordedPercent(chapter, wph) ?? 1;
      return cell(
        'record',
        'booth',
        'progress',
        `${percent}%`,
        `${percent}% recorded`,
        withCheck(`${percent}% recorded · ${length} of ${aboutHours(clockOf(finished))}${stageNote}`),
      );
    }
    return underWay('record', 'booth', withCheck(`Recording in progress${stageNote}`));
  }
  return { ...notStarted('record', 'booth'), tip: withCheck('Not started') };
}

function editCell(chapter: ProductionChapter): PipelineCell {
  if (stageDone(chapter.status, 'edit')) return done('edit', 'editing', 'Edited');
  if (chapter.status === 'editing') return underWay('edit', 'editing', 'Editing in progress');
  return notStarted('edit', 'editing');
}

function proofCell(chapter: ProductionChapter, notes: { cleared: number; total: number } | undefined, unread?: boolean, reading?: boolean): PipelineCell {
  const total = notes?.total ?? 0;
  const counted = notes && total > 0 ? `${notes.cleared} of ${plural(total, 'note')} cleared` : '';
  if (unread) {
    // The tick is the chapter's stage, which is known; only the notes are not.
    if (stageDone(chapter.status, 'proof')) return cell('proof', 'proof', 'done', TICK, 'done, notes not read', 'Proofed · Notes: Not read');
    return notRead('proof', 'proof');
  }
  if (stageDone(chapter.status, 'proof')) return done('proof', 'proof', counted || 'Proofed');
  if (reading) return readingCell('proof', 'proof');
  if (notes && total > 0) {
    const percent = Math.floor((notes.cleared / total) * 100);
    // Every note cleared is progress toward Proofed, not Proofed: only the narrator's mark (the stage) makes the stage done, as the stage bar and the Schedule count it.
    return cell(
      'proof',
      'proof',
      'progress',
      `${percent}%`,
      `${percent}%, ${counted}${notes.cleared >= total ? ', the chapter’s stage is not Finalized yet' : ''}`,
      notes.cleared >= total ? `${counted} · the chapter’s stage is not Finalized yet` : counted,
    );
  }
  return notStarted('proof', 'proof');
}

function prepCell(prep: 'prepped' | 'progress' | 'none' | undefined, unread?: boolean, reading?: boolean): PipelineCell {
  if (unread) return notRead('prep', 'script');
  if (reading) return readingCell('prep', 'script');
  if (prep === 'prepped') return done('prep', 'script', 'Prepped');
  if (prep === 'progress') return underWay('prep', 'script', 'Prep in progress');
  if (prep === 'none') return cell('prep', 'script', 'none', DASH, 'not started', 'Prep not started');
  return unknown('prep', 'script');
}

function pickupsCell(chapter: ProductionChapter, open: number | undefined, unread?: boolean, reading?: boolean): PipelineCell {
  // Pickups wait for a chapter recorded to the end: until then nothing is left to pick up.
  if (!stageDone(chapter.status, 'rec')) return cell('pickups', 'pickups', 'none', DASH, 'waiting for the recording', 'Waits for the full recording', false);
  if (unread) return notRead('pickups', 'pickups');
  if (reading) return readingCell('pickups', 'pickups');
  if (open === undefined) return cell('pickups', 'pickups', 'none', DASH, 'not measured yet', 'Pickups are counted for the whole project');
  if (open === 0) return cell('pickups', 'pickups', 'done', '0', '0 open', 'No open pickups');
  return cell('pickups', 'pickups', 'open', String(open), `${open} open`, `${open} open pickups`);
}

function masterCell(review: { mastered: boolean; qc: string | null } | undefined, unread?: boolean, reading?: boolean): PipelineCell {
  if (unread) return notRead('master', 'master');
  if (reading) return readingCell('master', 'master');
  if (!review) return unknown('master', 'master');
  return review.mastered ? done('master', 'master', 'Mastered') : cell('master', 'master', 'none', DASH, 'not mastered', 'Not mastered');
}

function qcCell(review: { mastered: boolean; qc: string | null } | undefined, unread?: boolean, reading?: boolean): PipelineCell {
  if (unread) return notRead('qc', 'master');
  if (reading) return readingCell('qc', 'master');
  if (!review) return unknown('qc', 'master');
  if (review.qc === 'PASS') return cell('qc', 'master', 'done', 'PASS', 'PASS', 'Passes the delivery check');
  if (review.qc) return cell('qc', 'master', 'open', review.qc, `fails: ${review.qc}`, `Fails the delivery check: ${review.qc}`);
  return cell('qc', 'master', 'none', DASH, 'not checked', 'Not checked');
}

/** The column of the stage a chapter is in; a proofed chapter with open pickups is at the Pickups column. */
export function currentColumn(status: ChapterStatus, openPickups = 0): PipelineColumn {
  if (status === 'not_started') return 'prep';
  if (status === 'recording') return 'record';
  if (status === 'editing') return 'edit';
  if (status === 'proofing') return openPickups > 0 ? 'pickups' : 'proof';
  return 'qc';
}

/** One row per chapter of the overview, each cell drawn from the field that measures it and a dash where nothing does. */
export function buildPipelineRows(chapters: readonly ProductionChapter[], sources: PipelineSources = {}): PipelineRow[] {
  const wph = sources.wph ?? WPH;
  const layout = sources.layout ?? 'flat';
  return chapters.map((chapter) => {
    const open = sources.pickups?.[chapter.id];
    const review = sources.master?.[chapter.id];
    const cells: Record<PipelineColumn, PipelineCell> = {
      prep: prepCell(sources.prep?.[chapter.id], sources.unread?.prep, sources.reading?.prep),
      record: recordCell(chapter, sources.checks?.[chapter.id], wph, layout),
      edit: editCell(chapter),
      proof: proofCell(chapter, sources.proof?.[chapter.id], sources.unread?.proof, sources.reading?.proof),
      pickups: pickupsCell(chapter, open, sources.unread?.pickups, sources.reading?.pickups),
      master: masterCell(review, sources.unread?.master, sources.reading?.master),
      qc: qcCell(review, sources.unread?.master, sources.reading?.master),
    };
    const name = headingName(chapter);
    const estimate = chapter.wordCount > 0 ? hm(chapter.wordCount / wph) : DASH;
    const over = minutesOverLimit(chapter, wph, sources.lengthLimit);
    return {
      id: chapter.id,
      name,
      parts: chapterParts(chapter),
      recorded: recordedFigure(name, chapter, estimate, layout, !!sources.notSaved?.has(chapter.id), sources.unchecked?.get(chapter.id)),
      estimate,
      ...(over !== undefined && sources.lengthLimit
        ? { tooLong: `About ${over} min, o${overLimitHeadline(sources.lengthLimit).slice(1, -1)}. ${SPLIT_ADVICE}` }
        : {}),
      current: currentColumn(chapter.status, open),
      cells,
    };
  });
}

/** The longest name a tip shows: a name of 10,000 characters made a tip taller than the window. */
export const NAME_TIP_LIMIT = 240;
export const nameTip = (name: string): string => (name.length > NAME_TIP_LIMIT ? `${name.slice(0, NAME_TIP_LIMIT - 1).trimEnd()}…` : name);

/** The accessible name of a cell: "<chapter>: <stage> <state>". */
// A cell's state starts with the text it draws (a count, a percent, PASS), so its name holds that text: axe fails a name that
// leaves out what the button draws.
export const cellName = (rowName: string, c: PipelineCell): string => `${rowName}: ${COLUMN_LABEL[c.column]} ${c.state}`;
