import { headingName } from '../chapterHeading';
import { shortened } from '../visibleText';
import type { ChapterWithOptionalLines } from './contracts/manuscript';
// The browser mock's recording coverage (docs/utilities/recording-coverage.md). It answers the same
// states the host does: a chapter whose fixture carries a recordedFraction has a current check with that share of its
// words present, any other chapter was never checked, a seeded chapter reads stale (and so loses its recordedFraction),
// a started check steps through real-looking progress to a result and one job end, and a seeded refusal answers every
// start with that reason. Nothing runs on its own.
import type {
  CoverageApi,
  CoverageGap,
  CoverageUnfinished,
  CoverageRefusalReason,
  CoverageReport,
  CoverageJudgement,
  CoverageResult,
  CoverageEngines,
  CoverageGapReview,
  CoverageGapReviews,
  CoverageStartOptions,
  CoverageStartResult,
  CoverageActivity,
  CoverageRecheckReason,
  CoverageState,
  CoverageWorkerPlan,
  Finding,
  JobEnded,
  ManuscriptChapter,
} from '../types';
import { WIRE_CHAPTERS } from './mockFixtures';
import { MOCK_ASSET_ROOT } from './mockHost/assets';
import { clamp } from '../clamp';

type AssetRequired = Extract<CoverageStartResult, { status: 'asset_required' }>;

/** The computer the mock plans for: eight processors with 12 GB free. */
const MOCK_MACHINE = { cpus: 8, freeMemoryMB: 12_288 };
/** One copy of each model, in MB: the host's estimates (src/studio/desktop/internal/coverage/workers.go). */
const MOCK_MODEL_MB: Record<string, number> = { tiny: 300, base: 400, small: 700, medium: 1500, 'large-v3-turbo': 1500, 'large-v3': 2600 };

/** The host's plan (coverage.PlanWorkers) on MOCK_MACHINE: Automatic is half the processors and what fits in three quarters of the
 * free memory, less a copy for the short items; a named number is kept up to both. Chapters at once share the machine. */
function mockWorkerPlan(options: CoverageStartOptions | undefined, defaultModel: string, label: (id: string) => string): CoverageWorkerPlan {
  const chapters = Math.max(1, options?.chapters ?? 1);
  const cpus = Math.max(1, Math.floor(MOCK_MACHINE.cpus / chapters));
  const freeMemoryMB = Math.floor(MOCK_MACHINE.freeMemoryMB / chapters);
  const model = options?.model || defaultModel;
  const modelMemoryMB = MOCK_MODEL_MB[model] ?? 2600;
  const requested = Math.max(0, options?.workers ?? 0);
  const byMemory = Math.max(1, Math.floor((freeMemoryMB * 0.75) / modelMemoryMB) - 1);
  const byCpu = requested > 0 ? Math.min(requested, cpus) : Math.max(1, Math.floor(cpus / 2));
  const cpuLimit = requested > 0 && requested <= cpus ? 'requested' : 'processors';
  const workers = Math.min(byCpu, byMemory);
  const limit = byMemory < byCpu ? 'memory' : cpuLimit;
  return {
    requested,
    workers,
    threadsEach: Math.max(1, Math.floor(cpus / workers)),
    cpus,
    computerCpus: MOCK_MACHINE.cpus,
    freeMemoryMB,
    model,
    modelLabel: label(model),
    modelMemoryMB,
    limit,
    chapters,
  };
}

/** The model cascade's own re-check model (the cascade's default), for the
 * recheckAssetRequired seed's "Download model" prompt - its own identity, distinct from mockWhisperIdentity's small
 * (the Transcript Compare / first-pass default), so the two are never confused on screen. */
const mockRecheckModelIdentity = {
  id: 'large-v3-turbo',
  provider: 'faster-whisper',
  displayName: 'Large v3 Turbo',
  version: '1fc70f1e2249e0752d6f6b5f0642a1b3b7ba1d61',
  publisher: 'Systran',
  license: 'MIT',
  licenseUrl: 'https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo',
  modelCardUrl: 'https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo',
  provenanceUrl: 'https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo',
  attribution: 'CTranslate2 conversion of OpenAI Whisper large-v3-turbo, published by Systran.',
};
const mockRecheckModelDownloadSize = 1622601342;

export type CoverageSeed = {
  /** Every start answers this refusal, so each reason's state can be seen without a host. */
  refusal?: CoverageRefusalReason;
  /** Chapters whose check reads stale (an item was trimmed since), so they carry no recordedFraction. */
  stale?: string[];
  /** A started check stops at its last transcribing step and never ends, so the running dialog can be seen without a race. */
  hold?: boolean;
  /** Chapters with a current check that found this share of their words, as if checked in this session (instead of their fixture's). */
  measured?: Record<string, number>;
  /** Chapters whose report gets two interior pickups (a skip and a short read) plus a small tail, instead of the
   * default tail-only split (RS2/RS8): so the summary's headline, "Recorded
   * to" line and Pickups list can all be seen together. */
  pickups?: string[];
  /** Chapters whose check ran the model cascade: the result names
   * both models and one re-checked passage, and every pickup shown was confirmed by the re-check model. */
  cascade?: string[];
  /** The next start (without options.skipRecheck) answers recheck_asset_required instead of running, so the
   * "Download model" / "Check with tiny only" choice can be seen without a host. */
  recheckAssetRequired?: boolean;
  /** Boots with a background check of the first chapter held at 42% (tiny with small as the double-check), as the host's own
   * background loop starts one: the progress at the bottom left can be seen without waiting for the loop. Cancel ends it. */
  backgroundRun?: boolean;
  /** What the held check's larger model has been asked: `recheck` (default) some passages, partly done; `none` nothing in doubt;
   * `all` the whole chapter, so the panel's "everything" and "nothing" states can be seen without a host. Naming one also turns the second look on
   * whatever the dialog asked for; without it the mock follows the dialog's choice. */
  activity?: 'recheck' | 'none' | 'all';
};

/** The engines the mock offers: the approved catalog, plus (when the seed stands for the cascade being on) the larger model the mock gates on, chosen from the start. */
function enginesFor(deps: Deps): CoverageEngines {
  const base = deps.engines();
  if (!deps.seed?.recheckAssetRequired && !deps.seed?.cascade?.length) return base;
  const missing = !!deps.seed?.recheckAssetRequired;
  const larger = {
    id: mockRecheckModelIdentity.id,
    label: mockRecheckModelIdentity.displayName,
    family: 'whisper' as const,
    installState: missing ? ('not_installed' as const) : ('installed' as const),
  };
  return { ...base, engines: [...base.engines, larger], defaults: { ...base.defaults, recheck: true, recheckModel: larger.id } };
}

type Deps = {
  chapters: () => ChapterWithOptionalLines[];
  assetRequired: () => AssetRequired | undefined;
  /** The engines a check can run: the mock's approved Whisper catalog. */
  engines: () => CoverageEngines;
  endJob: (event: JobEnded) => void;
  /** Where an accepted gap's finding is saved: the findings mock the review page reads. */
  saveFinding: (finding: Finding) => void;
  /** A paragraph's text, so the line said twice names its real words (the workspace mock says them again). */
  paragraphText?: (paragraphId: string) => string | undefined;
  seed?: CoverageSeed;
};

/** The sentence the host gives with each refusal (src/studio/desktop/internal/coverage), in short. */
const COVERAGE_REFUSAL_MESSAGES: Record<CoverageRefusalReason, string> = {
  no_project: 'Open a project before checking a recording.',
  no_project_file: 'Choose the saved REAPER project file in the audio engine panel first.',
  project_unreadable: 'The saved REAPER project file could not be read.',
  no_manuscript: 'Import a manuscript before checking a recording.',
  chapter_not_found: 'That chapter is not part of the current manuscript.',
  not_narration: 'Only chapters are checked, not reference sections.',
  unmapped: 'Confirm which REAPER track holds this chapter first.',
  multiple_tracks: 'More than one REAPER track is linked to this chapter; keep one.',
  mapped_track_missing: 'The REAPER track linked to this chapter is no longer in the saved project.',
  no_items: 'The chapter’s track has no audio items in the saved project.',
  unsupported_item: 'An item on the chapter’s track is not an audio file the check can read.',
  source_missing: 'An audio file the chapter’s track plays is missing.',
  item_unreadable: 'An audio file the chapter’s track plays could not be read.',
  busy: 'A recording check is already running.',
  sidecar_missing: 'Configure the Transcript Compare executable before checking a recording.',
  invalid_params: 'The recording check settings are not valid.',
  manuscript_changed: 'The manuscript changed during the recording check; check again.',
  result_missing: 'The stored result of the last check could not be read.',
  credits_not_set_up: 'Credits recording checks are not available.',
  credits_changed: 'The credits text changed during the recording check; check again.',
};

const STEP_MS = 300;
const PROGRESS_STEPS = [
  { stage: 'TRANSCRIBE', percent: 35, message: 'Transcribing item 1 of 2…' },
  { stage: 'TRANSCRIBE', percent: 70, message: 'Transcribing item 2 of 2…' },
  { stage: 'ALIGN', percent: 90, message: 'Aligning the text…' },
];
/** The activity the mock reports at each of PROGRESS_STEPS: eight chunks (two long items) on two of four workers' worth of a small computer,
 * then the larger model's passages. The numbers move the way the host's do: the first pass's total is known, the re-check's grows then settles. */
function mockActivity(step: number, kind: 'recheck' | 'none' | 'all' | undefined, recheck: boolean, whole = false): CoverageActivity {
  // Each recording whole: one transcription per recording, so the two items are the two units and one worker runs them.
  const total = whole ? 2 : 8;
  const done = whole ? ([0, 1, 2, 2][step] ?? 2) : ([0, 3, 8, 8][step] ?? 8);
  const firstPass = { model: 'small', workers: whole ? 1 : 2, busy: done === total ? 0 : whole ? 1 : 2, total, done, final: true };
  const base = { requested: 0, items: { total: 2, done: [0, 1, 2, 2][step] ?? 2 }, firstPass };
  if (!recheck) return base;
  const model = 'large-v3-turbo';
  const idleSecond = { model, workers: 1, busy: 0, total: 0, done: 0, final: false, reasons: [] };
  if (step <= 1) return { ...base, recheck: idleSecond };
  if (kind === 'none') return { ...base, recheck: { ...idleSecond, final: true } };
  const passages = kind === 'all' ? 8 : 7;
  const reasons: CoverageRecheckReason[] = kind === 'all' ? ['widespread'] : ['low_confidence'];
  const finished = step === 2 ? 3 : passages;
  return { ...base, recheck: { model, workers: 1, busy: step === 2 ? 1 : 0, total: passages, done: finished, final: true, reasons } };
}

const MOCK_BASIS = { label: 'saved project, file modified 2026-09-21T10:00:00Z', modifiedAt: '2026-09-21T10:00:00Z', stale: false };
const MOCK_TIME = '2026-09-21T10:00:00Z';
/** A narration pace, for the mock's played seconds only. */
const WORDS_PER_MINUTE = 155;

const idle: CoverageState = { phase: 'idle', percent: 0, message: 'Save the REAPER project, then check a chapter’s recording.' };

const narratable = (chapter: ManuscriptChapter) => chapter.contentKind !== 'opening' && chapter.contentKind !== 'reference';

/** The shipped thresholds, which the mock judges by. */
const MOCK_THRESHOLDS = { minParagraphPresent: 0.8, maxMissingRun: 3 };

// Counts with thousands separators, as the host writes them (`grouped` in desktop/internal/coverage/signal.go, alignment audit R3PR2-7).
const plural = (count: number, noun: string) => (count === 1 ? `1 ${noun}` : `${count.toLocaleString('en-US')} ${noun}s`);

/** A report of a chapter read with `fraction` of its words present; what is missing is its tail. */
function reportFor(chapter: ChapterWithOptionalLines, fraction: number, textOf?: TextOf): CoverageReport {
  const report = baseReportFor(chapter, fraction);
  return { ...report, ...classifyMock(report, textOf) };
}

function baseReportFor(chapter: ChapterWithOptionalLines, fraction: number): Omit<CoverageReport, 'gaps' | 'unfinished'> {
  const bodyTokens = chapter.wordCount;
  const presentTokens = Math.round(bodyTokens * fraction);
  const missingTokens = bodyTokens - presentTokens;
  const paragraphs = (chapter.paragraphIds ?? [{ id: `${chapter.id}-p1`, index: 0 }]).map(({ id }) => id);
  const share = Math.floor(bodyTokens / paragraphs.length);
  const sizes = paragraphs.map((_, index) => (index === paragraphs.length - 1 ? bodyTokens - share * (paragraphs.length - 1) : share));
  // The missing words are the chapter's tail: they come out of the last paragraphs first.
  const missingIn = sizes.map((size, index) => clamp(missingTokens - sizes.slice(index + 1).reduce((sum, next) => sum + next, 0), 0, size));
  const itemGuid = `{${chapter.id}-item-1}`;
  const playedSeconds = Math.round((presentTokens / WORDS_PER_MINUTE) * 60);
  return {
    model: 'small',
    alignment: { maxMisreadRun: 8, minAnchorRun: 3 },
    bodyTokens,
    presentTokens,
    missingTokens,
    extraTokens: 0,
    longestMissingRun: missingTokens,
    playedSeconds,
    items: [{ index: 0, itemGuid, status: 'analyzed', words: 'reused', playedSeconds, wordCount: presentTokens, model: 'small' }],
    paragraphs: paragraphs.map((id, index) => ({ id, tokens: sizes[index], present: sizes[index] - missingIn[index], longestMissingRun: missingIn[index] })),
    regions:
      missingTokens > 0
        ? [
            {
              kind: 'tail',
              paragraphIds: paragraphs.filter((_, index) => missingIn[index] > 0),
              tokenCount: missingTokens,
              firstWord: 'the',
              lastWord: 'end.',
              position: { itemIndex: 0, itemGuid, sourceTime: playedSeconds },
              // A tail is bounded only before, by the end of the last word read.
              before: { itemIndex: 0, itemGuid, sourceTime: playedSeconds },
            },
          ]
        : [],
  };
}

/** A report with two interior pickups (a skip and a short read) plus a small tail, so the summary's headline, "Recorded
 * to" line and Pickups list can all be seen together. Built from the
 * same proportional paragraph split as reportFor, so it stays sane for whichever chapter is seeded. */
function pickupsReportFor(chapter: ChapterWithOptionalLines, textOf?: TextOf): CoverageReport {
  const report = basePickupsReportFor(chapter);
  return { ...report, ...classifyMock(report, textOf) };
}

function basePickupsReportFor(chapter: ChapterWithOptionalLines): Omit<CoverageReport, 'gaps' | 'unfinished'> {
  const bodyTokens = chapter.wordCount;
  const paragraphs = (chapter.paragraphIds ?? [{ id: `${chapter.id}-p1`, index: 0 }]).map(({ id }) => id);
  const share = Math.floor(bodyTokens / paragraphs.length);
  const sizes = paragraphs.map((_, index) => (index === paragraphs.length - 1 ? bodyTokens - share * (paragraphs.length - 1) : share));
  // Proportional to the paragraph count, not a fixed index, so a short chapter still gets three distinct paragraphs
  // (a skip, a short read and a one-paragraph tail) instead of the indices colliding.
  const n = paragraphs.length;
  const tailStart = n - 1;
  const shortIndex = n >= 3 ? Math.floor(n / 2) : Math.max(0, tailStart - 1);
  const skipIndex = n >= 4 ? Math.floor(n / 4) : Math.max(0, shortIndex - 1);
  const missingIn = sizes.map((size, index) => {
    if (index === skipIndex) return size;
    if (index === shortIndex) return Math.ceil(size / 2);
    if (index >= tailStart) return size;
    return 0;
  });
  const presentTokens = sizes.reduce((sum, size, index) => sum + (size - missingIn[index]), 0);
  const missingTokens = bodyTokens - presentTokens;
  const itemGuid = `{${chapter.id}-item-1}`;
  const playedSeconds = Math.round((presentTokens / WORDS_PER_MINUTE) * 60);
  const regions: CoverageReport['regions'] = [];
  if (missingIn[skipIndex] > 0)
    regions.push({
      kind: 'skip',
      paragraphIds: [paragraphs[skipIndex]],
      tokenCount: missingIn[skipIndex],
      firstWord: 'and',
      lastWord: 'door',
      position: { itemIndex: 0, itemGuid, sourceTime: Math.round(playedSeconds * 0.2) },
    });
  if (shortIndex !== skipIndex && missingIn[shortIndex] > 0)
    regions.push({
      kind: 'short_read',
      paragraphIds: [paragraphs[shortIndex]],
      tokenCount: missingIn[shortIndex],
      firstWord: 'never',
      lastWord: 'never',
      position: { itemIndex: 0, itemGuid, sourceTime: Math.round(playedSeconds * 0.6) },
    });
  const tailIds = paragraphs.filter((id, index) => index >= tailStart && missingIn[index] > 0);
  if (tailIds.length > 0)
    regions.push({
      kind: 'tail',
      paragraphIds: tailIds,
      tokenCount: tailIds.reduce((sum, id) => sum + missingIn[paragraphs.indexOf(id)], 0),
      firstWord: 'the',
      lastWord: 'end.',
      position: { itemIndex: 0, itemGuid, sourceTime: playedSeconds },
      before: { itemIndex: 0, itemGuid, sourceTime: playedSeconds },
    });
  return {
    model: 'small',
    alignment: { maxMisreadRun: 8, minAnchorRun: 3 },
    bodyTokens,
    presentTokens,
    missingTokens,
    extraTokens: Math.round(bodyTokens * 0.02),
    longestMissingRun: Math.max(...missingIn),
    playedSeconds,
    items: [{ index: 0, itemGuid, status: 'analyzed', words: 'reused', playedSeconds, wordCount: presentTokens, model: 'small' }],
    paragraphs: paragraphs.map((id, index) => ({ id, tokens: sizes[index], present: sizes[index] - missingIn[index], longestMissingRun: missingIn[index] })),
    regions,
  };
}

/** The host's `coverage.ClassifyGaps` for a mock report: a skip is missing, a short read is misread, an
 * unread start or end is unfinished and never a gap, and confidence is null with its reason. */
type TextOf = (paragraphId: string) => string | undefined;

/** The words the mock's line said twice says again: the last three of the paragraph, or stand-ins without its text. */
export function mockRepeatedWords(text: string | undefined): string[] {
  const words = (text ?? '').split(/\s+/).filter(Boolean);
  return words.length >= 4 ? words.slice(-3) : ['so', 'very', 'tired.'];
}

function classifyMock(report: Omit<CoverageReport, 'gaps' | 'unfinished'>, textOf?: TextOf): { gaps: CoverageGap[]; unfinished: CoverageUnfinished } {
  const read = report.paragraphs.map((paragraph) => paragraph.present > 0);
  const first = read.indexOf(true);
  const last = read.lastIndexOf(true);
  if (first < 0) return { gaps: [], unfinished: { start: report.paragraphs.length, end: 0 } };
  const kinds: Record<string, CoverageGap['kind']> = { skip: 'missing', short_read: 'misread', different_text: 'misread' };
  const gaps = report.regions.flatMap((region): CoverageGap[] => {
    const kind = kinds[region.kind];
    const indexes = region.paragraphIds.map((id) => report.paragraphs.findIndex((paragraph) => paragraph.id === id));
    if (!kind || indexes.some((index) => index < first || index > last)) return [];
    return [{ ...region, id: `${kind}:${region.paragraphIds[0] ?? ''}:${indexes[0] ?? 0}`, kind, confidence: null, confReason: 'no_word_scores' }];
  });
  // One line said twice, at the end of the first read paragraph (issue #2251 item 30): the host's extra gap with repeatOf, which Proof
  // calls "Said twice". Only inside the read part, as the host's extras are.
  const said = report.paragraphs[first];
  if (first < last && said) {
    const sourceTime = Math.round(report.playedSeconds * 0.05);
    const itemGuid = report.items[0]?.itemGuid ?? '';
    const again = mockRepeatedWords(textOf?.(said.id));
    gaps.unshift({
      id: `extra:${said.id}:${said.tokens}`,
      kind: 'extra',
      paragraphIds: [said.id],
      tokenCount: again.length + 1,
      firstWord: 'sorry',
      lastWord: again[again.length - 1],
      text: ['sorry', ...again].join(' '),
      repeatOf: again.join(' '),
      position: { itemIndex: 0, itemGuid, sourceTime },
      before: { itemIndex: 0, itemGuid, sourceTime },
      after: { itemIndex: 0, itemGuid, sourceTime: sourceTime + 2 },
      confidence: null,
      confReason: 'no_word_scores',
    });
  }
  return { gaps, unfinished: { start: first, end: report.paragraphs.length - 1 - last } };
}

/** The host's `coverage.Judge`, so the mock's headline reads as the real one: met when every paragraph passes
 * and no run is too long, otherwise the largest region over the limit, then the longest run, then the thinnest paragraph. */
export function judgeMock(report: CoverageReport, thresholds = MOCK_THRESHOLDS): CoverageJudgement {
  const numbers = new Map(report.paragraphs.map((paragraph, index) => [paragraph.id, index + 1]));
  const describe = (ids: string[]) => {
    const found = ids.map((id) => numbers.get(id));
    if (found.some((number) => number === undefined)) return `paragraph ${ids.join(', ')}`;
    const known = found.filter((number): number is number => number !== undefined);
    if (known.length === 0) return 'the chapter';
    const [first, last] = [Math.min(...known), Math.max(...known)];
    return first === last ? `paragraph ${first}` : `paragraphs ${first} to ${last}`;
  };
  const share = (paragraph: CoverageReport['paragraphs'][number]) => (paragraph.tokens === 0 ? 1 : paragraph.present / paragraph.tokens);
  const passes = (paragraph: CoverageReport['paragraphs'][number]) =>
    share(paragraph) >= thresholds.minParagraphPresent && paragraph.longestMissingRun <= thresholds.maxMissingRun;
  const judged = (state: CoverageJudgement['state'], reason: string): CoverageJudgement => ({ state, reason, thresholds: { ...thresholds } });
  if (report.longestMissingRun <= thresholds.maxMissingRun && report.paragraphs.every(passes)) {
    return judged('met', `Text present: ${report.presentTokens.toLocaleString('en-US')} of ${plural(report.bodyTokens, 'word')}; every paragraph passes.`);
  }
  const region = report.regions
    .filter((candidate) => candidate.tokenCount > thresholds.maxMissingRun)
    .reduce<CoverageReport['regions'][number] | undefined>(
      (worst, candidate) => (!worst || candidate.tokenCount > worst.tokenCount ? candidate : worst),
      undefined,
    );
  if (region) return judged('not_met', `${describe(region.paragraphIds)}: ${plural(region.tokenCount, 'word')} not read.`);
  const longest = report.paragraphs
    .filter((paragraph) => paragraph.longestMissingRun > thresholds.maxMissingRun)
    .reduce<CoverageReport['paragraphs'][number] | undefined>(
      (worst, paragraph) => (!worst || paragraph.longestMissingRun > worst.longestMissingRun ? paragraph : worst),
      undefined,
    );
  if (longest) return judged('not_met', `${describe([longest.id])}: ${plural(longest.longestMissingRun, 'word')} in a row not read.`);
  const thinnest = report.paragraphs
    .filter((paragraph) => share(paragraph) < thresholds.minParagraphPresent)
    .reduce<CoverageReport['paragraphs'][number] | undefined>((worst, paragraph) => (!worst || share(paragraph) < share(worst) ? paragraph : worst), undefined);
  if (thinnest) return judged('not_met', `${describe([thinnest.id])}: ${thinnest.present} of ${plural(thinnest.tokens, 'word')} read.`);
  return judged('not_met', `${plural(report.longestMissingRun, 'word')} in a row not read.`);
}

/** The finding an accepted gap becomes (src/studio/desktop/internal/gapreview): a pickup of the gap's line, accepted, with a null
 * confidence and its reason. */
function gapFinding(chapterId: string, gap: CoverageGap, recordId: string): Finding {
  const expected =
    gap.repeatOf ?? (gap.kind === 'extra' ? '' : gap.lastWord && gap.lastWord !== gap.firstWord ? `${gap.firstWord} … ${gap.lastWord}` : gap.firstWord);
  return {
    schema_version: 1,
    id: `recording-check:${chapterId}:${gap.id}:${recordId}`,
    analyzer: 'recording-check',
    project: {},
    source: gap.position?.itemGuid ? { item_guid: gap.position.itemGuid } : {},
    manuscript: {
      chapter_id: chapterId,
      ...(expected ? { expected } : {}),
      ...(gap.text ? { recorded: gap.text } : {}),
      ...(gap.paragraphIds[0] ? { span: { paragraph_id: gap.paragraphIds[0] } } : {}),
    },
    // A line said twice is a duplicate read, fixed in the edit, as the host files it.
    category: gap.repeatOf ? 'duplicate_read' : 'pickup',
    severity: 'info',
    confidence: gap.confidence,
    confidence_reason: gap.confReason,
    evidence_version: `${gap.kind}:${gap.tokenCount}:${gap.firstWord}:${gap.lastWord}`,
    evidence: {
      kind: gap.kind,
      gap_id: gap.id,
      evidence_key: recordId,
      token_count: gap.tokenCount,
      first_word: gap.firstWord,
      last_word: gap.lastWord,
      ...(gap.repeatOf ? { repeat_of: gap.repeatOf } : {}),
    },
    review: { status: 'accepted', timestamp: MOCK_TIME },
  };
}

export function createCoverageMock(deps: Deps): CoverageApi & {
  /** The chapter as the host sends it: recordedFraction only from a current check. */
  withMeasurement: (chapter: ManuscriptChapter) => ManuscriptChapter;
  peekResult: (chapterId: string) => CoverageResult;
} {
  let state: CoverageState = deps.seed?.backgroundRun
    ? {
        runId: 'mock-background-run',
        chapterId: WIRE_CHAPTERS[0].id,
        phase: 'running',
        percent: 42,
        stage: 'TRANSCRIBE',
        message: 'Transcribing item 2/3… 0:41 / 1:30',
        startedAt: '2026-09-24T10:00:00Z',
        background: true,
        pass: 'pipeline',
        firstPassModel: 'tiny',
        recheckModel: 'small',
      }
    : { ...idle };
  let timers: ReturnType<typeof setTimeout>[] = [];
  const subscribers = new Set<(state: CoverageState) => void>();
  // Fractions measured by a check run in this session; they replace the fixture's.
  const measured = new Map<string, number>(Object.entries(deps.seed?.measured ?? {}));
  const stale = new Set(deps.seed?.stale ?? []);
  const pickupChapters = new Set(deps.seed?.pickups ?? []);
  const cascadeChapters = new Set(deps.seed?.cascade ?? []);
  // One window, large-v3-turbo, of a chapter's own pace - close to what a real cascade re-checks, not a round number.
  const withCascade = (report: CoverageReport): CoverageReport => ({
    ...report,
    recheck: { model: 'large-v3-turbo', wholeChapter: false, windows: 1, seconds: Math.max(25, Math.round(report.missingTokens / (WORDS_PER_MINUTE / 60))) },
  });
  const reportOf = (chapter: ChapterWithOptionalLines, fraction: number) => {
    const report = pickupChapters.has(chapter.id) ? pickupsReportFor(chapter, deps.paragraphText) : reportFor(chapter, fraction, deps.paragraphText);
    return cascadeChapters.has(chapter.id) ? withCascade(report) : report;
  };

  const publish = () => subscribers.forEach((listener) => listener({ ...state }));
  const stop = () => {
    timers.forEach(clearTimeout);
    timers = [];
  };
  const fractionOf = (chapter: ManuscriptChapter): number | undefined =>
    stale.has(chapter.id) ? undefined : (measured.get(chapter.id) ?? chapter.recordedFraction);

  const result = (chapterId: string): CoverageResult => {
    const chapter = deps.chapters().find((item) => item.id === chapterId);
    if (!chapter) return { chapterId, state: 'never', reasons: ['chapter_not_found'] };
    if (!narratable(chapter)) return { chapterId, state: 'never', reasons: ['not_narration'] };
    const fraction = measured.get(chapter.id) ?? chapter.recordedFraction;
    if (fraction === undefined) return { chapterId, state: 'never', reasons: [], basis: { ...MOCK_BASIS } };
    const record = { id: `mock-coverage-${chapter.id}`, outcome: 'complete' as const, startedAt: MOCK_TIME, completedAt: MOCK_TIME };
    const report = reportOf(chapter, fraction);
    const judgement = judgeMock(report);
    if (stale.has(chapter.id)) return { chapterId, state: 'stale', reasons: ['item_trimmed'], basis: { ...MOCK_BASIS }, record, result: report, judgement };
    // The same number the chapter payload carries (withMeasurement): the host sends one number to both.
    return { chapterId, state: 'current', reasons: [], basis: { ...MOCK_BASIS }, record, result: report, recordedFraction: fraction, judgement };
  };

  const refuse = (reason: CoverageRefusalReason): CoverageStartResult => ({ status: 'refused', reason, message: COVERAGE_REFUSAL_MESSAGES[reason] });

  // The narrator's calls on the gaps of each chapter's current check, by chapter and gap id. A new run is a new evidence
  // key in the host, so it starts with none.
  const gapReviews = new Map<string, { decision: CoverageGapReview; finding?: Finding }>();
  const gapKey = (chapterId: string, gapId: string) => `${chapterId}\u0000${gapId}`;
  const dropGapReviews = (chapterId: string) => {
    for (const key of [...gapReviews.keys()]) if (key.startsWith(`${chapterId}\u0000`)) gapReviews.delete(key);
  };
  // The host's refusals: nothing is decided unless the chapter's check is current and holds the gap.
  const reviewable = (chapterId: string, gapId: string): { gap: CoverageGap; recordId: string } => {
    const current = result(chapterId);
    if (current.state !== 'current' || !current.result || !current.record) {
      throw new Error("This chapter's recording check is out of date or was never run, so there is nothing to accept or ignore; check the recording again");
    }
    const gap = (current.result.gaps ?? []).find((item) => item.id === gapId);
    if (!gap) throw new Error("That gap is not in this chapter's latest recording check");
    return { gap, recordId: current.record.id };
  };

  const finish = (chapter: ChapterWithOptionalLines, runId: string, startedAt: number) => {
    dropGapReviews(chapter.id);
    const fraction = measured.get(chapter.id) ?? chapter.recordedFraction ?? 1;
    measured.set(chapter.id, fraction);
    stale.delete(chapter.id);
    const report = reportOf(chapter, fraction);
    // The host's words (`finishedMessage` in internal/coverage/run.go).
    const figures = `${report.presentTokens.toLocaleString('en-US')} of ${plural(report.bodyTokens, 'word')}.`;
    const named = shortened(headingName(chapter).replace(/:$/, ''), 40);
    const message = named ? `Checked ${named} · text present ${figures}` : `Text present: ${figures}`;
    state = {
      ...state,
      phase: 'complete',
      percent: 100,
      stage: 'DONE',
      message,
      recordId: `mock-coverage-${chapter.id}`,
      completedAt: new Date().toISOString(),
    };
    publish();
    deps.endJob({ id: runId, kind: 'recording_coverage', outcome: 'success', message, durationMs: Date.now() - startedAt });
  };

  return {
    /** The chapter's result as `coverageResult` answers it, synchronously: chapter sync's status rows read it. */
    peekResult: result,
    withMeasurement: (chapter) => {
      const fraction = fractionOf(chapter);
      if (fraction !== undefined) return { ...chapter, recordedFraction: fraction };
      const unmeasured = { ...chapter };
      delete unmeasured.recordedFraction;
      return unmeasured;
    },
    coverageEngines: async () => enginesFor(deps),
    coverageWorkerPlan: async (options) => {
      const engines = enginesFor(deps);
      return mockWorkerPlan(options, engines.default, (id) => engines.engines.find((engine) => engine.id === id)?.label ?? id);
    },
    coverageGapAccept: async (chapterId, gapId) => {
      const { gap, recordId } = reviewable(chapterId, gapId);
      const existing = gapReviews.get(gapKey(chapterId, gapId));
      if (existing?.finding) return existing.finding;
      if (existing) throw new Error('That gap was ignored; it stays ignored until the recording is checked again');
      const finding = gapFinding(chapterId, gap, recordId);
      deps.saveFinding(finding);
      gapReviews.set(gapKey(chapterId, gapId), { decision: 'accepted', finding });
      return finding;
    },
    coverageGapIgnore: async (chapterId, gapId) => {
      reviewable(chapterId, gapId);
      const existing = gapReviews.get(gapKey(chapterId, gapId));
      if (existing?.finding) throw new Error('That gap is already a note; decide it there');
      if (!existing) gapReviews.set(gapKey(chapterId, gapId), { decision: 'ignored' });
    },
    coverageGapReviews: async (chapterId) => {
      const reviews: CoverageGapReviews = {};
      if (result(chapterId).state !== 'current') return reviews;
      for (const [key, review] of gapReviews) if (key.startsWith(`${chapterId}\u0000`)) reviews[key.slice(chapterId.length + 1)] = review.decision;
      return reviews;
    },
    coverageStart: async (chapterId, options?: CoverageStartOptions) => {
      if (options?.model && !enginesFor(deps).engines.some((engine) => engine.id === options.model)) {
        throw new Error('the selected Whisper model is not in the approved catalog');
      }
      if (options?.recheckModel && !enginesFor(deps).engines.some((engine) => engine.id === options.recheckModel)) {
        throw new Error('the selected re-check Whisper model is not in the approved catalog');
      }
      if (deps.seed?.refusal) return refuse(deps.seed.refusal);
      const required = deps.assetRequired();
      if (required) return required;
      // A second pass is wanted when the run asks for one, or, naming nothing, when the cascade setting does (the mock's seed stands in for it).
      if (deps.seed?.recheckAssetRequired && !options?.skipRecheck && (options?.recheck ?? !options?.model)) {
        return {
          status: 'recheck_asset_required',
          model: mockRecheckModelIdentity,
          installState: 'not_installed',
          downloadSize: mockRecheckModelDownloadSize,
          diskSize: mockRecheckModelDownloadSize,
          installPath: `${MOCK_ASSET_ROOT}/whisper/faster-whisper/large-v3-turbo`,
        };
      }
      if (state.phase === 'running') return refuse('busy');
      const chapter = deps.chapters().find((item) => item.id === chapterId);
      if (!chapter) return refuse('chapter_not_found');
      if (!narratable(chapter)) return refuse('not_narration');
      stop();
      const startedAt = Date.now();
      const runId = String(startedAt);
      state = {
        runId,
        chapterId,
        phase: 'running',
        percent: 0,
        stage: 'START',
        message: 'Starting the recording check…',
        startedAt: new Date(startedAt).toISOString(),
      };
      publish();
      const steps = deps.seed?.hold ? PROGRESS_STEPS.filter((step) => step.stage === 'TRANSCRIBE') : PROGRESS_STEPS;
      const forced = deps.seed?.activity !== undefined;
      const wantsRecheck = !options?.skipRecheck && (forced || (options?.recheck ?? !options?.model));
      const whole = options?.chunkSeconds === 0;
      state = { ...state, activity: mockActivity(0, deps.seed?.activity, wantsRecheck, whole) };
      publish();
      steps.forEach((step, index) =>
        timers.push(
          setTimeout(
            () => {
              if (state.runId !== runId || state.phase !== 'running') return;
              state = { ...state, ...step, activity: mockActivity(index + 1, deps.seed?.activity, wantsRecheck, whole) };
              publish();
            },
            STEP_MS * (index + 1),
          ),
        ),
      );
      if (!deps.seed?.hold)
        timers.push(
          setTimeout(
            () => {
              if (state.runId === runId && state.phase === 'running') finish(chapter, runId, startedAt);
            },
            STEP_MS * (PROGRESS_STEPS.length + 1),
          ),
        );
      return { status: 'started', state: { ...state } };
    },
    coverageState: async () => ({ ...state }),
    coverageCancel: async () => {
      if (state.phase !== 'running' || !state.runId) return;
      stop();
      const message = 'Cancelled. The items already transcribed are kept for the next check.';
      state = { ...state, phase: 'cancelled', message, completedAt: new Date().toISOString() };
      publish();
      deps.endJob({ id: state.runId ?? '', kind: 'recording_coverage', outcome: 'cancelled', message, durationMs: 0 });
    },
    coverageResult: async (chapterId) => result(chapterId),
    subscribeCoverage: (onUpdate) => {
      subscribers.add(onUpdate);
      onUpdate({ ...state });
      return () => void subscribers.delete(onUpdate);
    },
  };
}
