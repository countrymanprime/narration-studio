import { z } from 'zod';
import type {
  CoverageEngine,
  CoverageEngines,
  CoverageEvaluatorReason,
  CoverageGapReview,
  CoverageGapReviews,
  CoverageItem,
  CoverageRefusalReason,
  CoverageGap,
  CoverageRegion,
  CoverageReport,
  CoverageResult,
  CoverageStartResult,
  CoverageActivity,
  CoverageState,
  CoverageWorkerLimit,
  CoverageWorkerPlan,
} from '../contracts/coverage';
import { listFromNull, optionalFromNull } from './base';
import { modelAssetRequiredSchema, whisperInstallStateSchema } from './whisper';

// The recording coverage payloads (docs/utilities/recording-coverage.md). The reason lists are pinned
// against the host by tests/fixtures/contracts/coverage-reasons.json, which a Go test writes from coverage.RefusalReasons.

export const COVERAGE_REFUSAL_REASONS = [
  'no_project',
  'no_project_file',
  'project_unreadable',
  'no_manuscript',
  'chapter_not_found',
  'not_narration',
  'unmapped',
  'multiple_tracks',
  'mapped_track_missing',
  'no_items',
  'unsupported_item',
  'source_missing',
  'item_unreadable',
  'busy',
  'sidecar_missing',
  'invalid_params',
  'manuscript_changed',
  'result_missing',
  'credits_not_set_up',
  'credits_changed',
] as const satisfies readonly CoverageRefusalReason[];

export const COVERAGE_EVALUATOR_REASONS = [
  'item_added',
  'item_removed',
  'item_trimmed',
  'item_moved',
  'item_muted',
  'take_switched',
  'source_changed',
  'analyzer_changed',
  'params_changed',
  'mapping_changed',
  'mapped_track_missing',
  'project_unreadable',
] as const satisfies readonly CoverageEvaluatorReason[];

const refusalReasonSchema = z.enum(COVERAGE_REFUSAL_REASONS);
const reasonSchema = z.union([refusalReasonSchema, z.enum(COVERAGE_EVALUATOR_REASONS)]);

const coveragePassSchema = z.enum(['first_pass', 'pipeline', 'recheck_windows', 'recheck_whole', 'realign']);

const passActivityShape = {
  model: z.string(),
  workers: z.number().int().min(1),
  busy: z.number().int().min(0),
  total: z.number().int().min(0),
  done: z.number().int().min(0),
  final: z.boolean(),
};
const coverageActivitySchema = z.strictObject({
  requested: z.number().int().min(0),
  items: z.strictObject({ total: z.number().int().min(0), done: z.number().int().min(0) }),
  firstPass: z.strictObject(passActivityShape),
  recheck: z.strictObject({ ...passActivityShape, reasons: z.array(z.enum(['low_confidence', 'missing_words', 'widespread'])) }).optional(),
}) satisfies z.ZodType<CoverageActivity>;

export const coverageStateSchema = z.object({
  runId: z.string().optional(),
  chapterId: z.string().optional(),
  phase: z.enum(['idle', 'running', 'complete', 'cancelled', 'failed']),
  percent: z.number().min(0).max(100),
  stage: z.string().optional(),
  message: z.string(),
  recordId: z.string().optional(),
  startedAt: z.string().optional(),
  completedAt: z.string().optional(),
  background: z.boolean().optional(),
  pass: coveragePassSchema.optional(),
  firstPassModel: z.string().optional(),
  recheckModel: z.string().optional(),
  recheckWindows: z.number().optional(),
  forTake: z.boolean().optional(),
  resume: z.boolean().optional(),
  activity: coverageActivitySchema.optional(),
}) satisfies z.ZodType<CoverageState>;

const coverageEngineSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  family: z.literal('whisper'),
  installState: whisperInstallStateSchema,
}) satisfies z.ZodType<CoverageEngine>;

/** The engines a recording check can run; the golden is tests/fixtures/contracts/coverage-engines.json. */
export const coverageEnginesSchema = z.strictObject({
  engines: listFromNull(coverageEngineSchema),
  default: z.string(),
  defaults: z.strictObject({
    recheck: z.boolean(),
    recheckModel: z.string(),
    recheckBelow: z.number(),
    workers: z.number(),
    chunkSeconds: z.number(),
    overlapSeconds: z.number(),
    chapters: z.number(),
  }),
}) satisfies z.ZodType<CoverageEngines>;

/** How many transcriptions a check would run at once; the golden is tests/fixtures/contracts/coverage-worker-plan.json. */
export const coverageWorkerPlanSchema = z.strictObject({
  requested: z.number(),
  workers: z.number(),
  threadsEach: z.number(),
  cpus: z.number(),
  computerCpus: z.number(),
  freeMemoryMB: z.number(),
  model: z.string(),
  modelLabel: z.string(),
  modelMemoryMB: z.number(),
  limit: z.enum(['processors', 'memory', 'requested', 'model']) satisfies z.ZodType<CoverageWorkerLimit>,
  chapters: z.number(),
}) satisfies z.ZodType<CoverageWorkerPlan>;

/** The reviews of a chapter's current check by gap id; the golden is tests/fixtures/contracts/coverage-gap-review-reviews.json.
 * The answer of an accept is a Finding (findingSchema; its golden is coverage-gap-review-accepted.json). */
export const coverageGapReviewsSchema = z.record(
  z.string(),
  z.enum(['accepted', 'ignored']) satisfies z.ZodType<CoverageGapReview>,
) satisfies z.ZodType<CoverageGapReviews>;

export const coverageStartResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('started'), state: coverageStateSchema }),
  z.object({ status: z.literal('refused'), reason: refusalReasonSchema, message: z.string() }),
  modelAssetRequiredSchema,
  z.object({
    status: z.literal('recheck_asset_required'),
    model: modelAssetRequiredSchema.shape.model,
    installState: modelAssetRequiredSchema.shape.installState,
    downloadSize: z.number(),
    diskSize: z.number(),
    installPath: z.string(),
  }),
]) satisfies z.ZodType<CoverageStartResult>;

const itemSchema = z.object({
  index: z.number(),
  itemGuid: z.string(),
  status: z.enum(['analyzed', 'muted']),
  words: optionalFromNull(z.enum(['transcribed', 'reused'])),
  playedSeconds: z.number(),
  wordCount: z.number(),
  model: optionalFromNull(z.string()),
  language: optionalFromNull(z.string()),
}) satisfies z.ZodType<CoverageItem>;

const regionPositionSchema = z.object({ itemIndex: z.number(), itemGuid: z.string(), sourceTime: z.number() });

const regionSchema = z.object({
  kind: z.enum(['head', 'tail', 'skip', 'short_read', 'different_text']),
  paragraphIds: listFromNull(z.string()),
  tokenCount: z.number(),
  firstWord: z.string(),
  lastWord: z.string(),
  position: optionalFromNull(regionPositionSchema),
  // The region's bounds: null at a chapter edge, and absent from a result stored before them.
  before: optionalFromNull(regionPositionSchema),
  after: optionalFromNull(regionPositionSchema),
}) satisfies z.ZodType<CoverageRegion>;

const gapSchema = z.object({
  id: z.string(),
  kind: z.enum(['missing', 'extra', 'misread', 'other']),
  paragraphIds: listFromNull(z.string()),
  tokenCount: z.number(),
  firstWord: z.string(),
  lastWord: z.string(),
  text: z.string().optional(),
  repeatOf: z.string().optional(),
  afterLastAudio: z.boolean().optional(),
  position: optionalFromNull(regionPositionSchema),
  before: optionalFromNull(regionPositionSchema),
  after: optionalFromNull(regionPositionSchema),
  // A number or null, and always with the reason: a score without one is not accepted.
  confidence: z.number().min(0).max(1).nullable(),
  confReason: z.string().min(1),
}) satisfies z.ZodType<CoverageGap>;

const recheckSchema = z.object({ model: z.string(), wholeChapter: z.boolean(), windows: z.number(), seconds: z.number() });

const reportSchema = z.object({
  model: z.string(),
  language: z.string().optional(),
  alignment: z.object({ maxMisreadRun: z.number(), minAnchorRun: z.number() }),
  bodyTokens: z.number(),
  presentTokens: z.number(),
  missingTokens: z.number(),
  extraTokens: z.number(),
  longestMissingRun: z.number(),
  playedSeconds: z.number(),
  items: listFromNull(itemSchema),
  paragraphs: listFromNull(z.object({ id: z.string(), tokens: z.number(), present: z.number(), longestMissingRun: z.number() })),
  regions: listFromNull(regionSchema),
  // Absent from a result stored before the taxonomy: no gaps, nothing unfinished.
  gaps: listFromNull(gapSchema),
  unfinished: z.object({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative() }).default({ start: 0, end: 0 }),
  recheck: optionalFromNull(recheckSchema),
}) satisfies z.ZodType<CoverageReport>;

/** The file `analysis/coverage/summaries/<recordId>.json` (`ResultSummary`, `src/studio/desktop/internal/coverage/summary.go`): the part
 * of a stored recording-check result the host reads for every chapter. Only the host reads it; the schema is here so its golden has one. */
export const coverageResultSummaryFileSchema = z.strictObject({
  schemaVersion: z.literal(1),
  resultVersion: z.literal(1),
  recordId: z.string().min(1),
  documentId: z.string(),
  chapterId: z.string(),
  manuscriptHash: z.string(),
  summary: z.strictObject({
    schemaVersion: z.number().int(),
    chapterId: z.string(),
    bodyTokens: z.number().int(),
    presentTokens: z.number().int(),
    missingTokens: z.number().int(),
    extraTokens: z.number().int(),
    longestMissingRun: z.number().int(),
    alignment: z.strictObject({ maxMisreadRun: z.number(), minAnchorRun: z.number() }),
    items: z.strictObject({ analyzed: z.number(), muted: z.number(), playedSeconds: z.number(), transcribed: z.number(), reused: z.number() }),
    analysis: z.strictObject({ model: z.string(), language: z.string().nullable(), equivalencesHash: z.string().nullable() }),
  }),
  paragraphs: z.array(z.strictObject({ id: z.string(), tokens: z.number(), present: z.number(), longestMissingRun: z.number() })),
  gaps: z.array(gapSchema),
  unfinished: z.strictObject({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative() }),
});

export const coverageResultSchema = z.object({
  chapterId: z.string(),
  state: z.enum(['current', 'stale', 'never']),
  reasons: listFromNull(reasonSchema),
  basis: z.object({ label: z.string(), modifiedAt: z.string(), stale: z.boolean() }).optional(),
  record: z.object({ id: z.string(), outcome: z.enum(['complete', 'partial', 'failed']), startedAt: z.string(), completedAt: z.string() }).optional(),
  result: reportSchema.optional(),
  recordedFraction: z.number().min(0).max(1).optional(),
  judgement: z
    .object({
      state: z.enum(['met', 'not_met']),
      reason: z.string(),
      thresholds: z.object({ minParagraphPresent: z.number().min(0).max(1), maxMissingRun: z.number().int().nonnegative() }),
    })
    .optional(),
}) satisfies z.ZodType<CoverageResult>;
