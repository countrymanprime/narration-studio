import { z } from 'zod';
import type {
  ChapterCreateOptions,
  ChapterRegionPlan,
  ChapterRegionsCreated,
  ChapterTrackCandidate,
  ChapterTrackLink,
  ChapterTrackLinks,
  ChapterTrackMapping,
  ChapterTrackCreateResult,
  ChapterTrackSetResult,
  ChapterTrackSummary,
  ChapterTrackMatch,
  RecordedEnd,
  TrackMapping,
  TrackSelectResult,
  ChapterFolders,
} from '../contracts/chapterTrackMap';
import { listFromNull } from './base';

export const trackMappingSchema = z.object({
  trackGuid: z.string(),
  chapterId: z.string(),
  chapterTitle: z.string(),
  confirmedAt: z.string(),
  origin: z.enum(['manual', 'auto']),
  match: z.object({ score: z.number().min(0).max(1), kind: z.enum(['exact', 'contained', 'previous-link']) }).nullable(),
}) satisfies z.ZodType<TrackMapping>;

/** `mappings` is a null slice on the wire when nothing has been confirmed yet. */
export const chapterTrackMappingSchema = z.object({
  documentId: z.string(),
  mappings: listFromNull(trackMappingSchema),
}) satisfies z.ZodType<ChapterTrackMapping>;

export const chapterTrackCandidateSchema = z.object({
  trackGuid: z.string(),
  trackName: z.string(),
  trackIndex: z.number().int(),
  score: z.number().min(0).max(1),
  source: z.enum(['confirmed', 'track-name', 'region-name']),
  region: z.object({ name: z.string(), start: z.number(), end: z.number() }).nullable(),
}) satisfies z.ZodType<ChapterTrackCandidate>;

export const recordedEndSchema = z.object({
  projectTime: z.number(),
  itemGuid: z.string(),
  takeGuid: z.string(),
  sourceFile: z.string(),
  sourceStart: z.number(),
  sourceTime: z.number(),
  sourceAvailable: z.boolean(),
  supported: z.boolean(),
  approximate: z.boolean(),
}) satisfies z.ZodType<RecordedEnd>;

const matchWarningSchema = z.enum(['confirmed-track-missing', 'confirmed-track-renamed', 'confirmed-links-conflict']);

const matchStatusSchema = z.enum(['confirmed', 'matched', 'uncertain', 'ambiguous', 'none']);

export const chapterTrackMatchSchema = z.object({
  chapterId: z.string(),
  chapterTitle: z.string(),
  projectFile: z.string(),
  savedAt: z.string(),
  status: matchStatusSchema,
  track: chapterTrackCandidateSchema.nullable(),
  candidates: z.array(chapterTrackCandidateSchema),
  warnings: z.array(matchWarningSchema),
  tracks: z.array(
    z.object({
      guid: z.string(),
      name: z.string(),
      index: z.number().int(),
      depth: z.number().int().nonnegative(),
      isFolder: z.boolean(),
      hasAudio: z.boolean(),
    }),
  ),
  recordedEnd: recordedEndSchema.nullable(),
}) satisfies z.ZodType<ChapterTrackMatch>;

export const trackSelectResultSchema = z.object({
  outcome: z.enum(['selected', 'refused']),
  reason: z.enum(['track_missing', 'standalone', 'not_running', 'unsupported', 'failed']).optional(),
  message: z.string().optional(),
  trackGuid: z.string().optional(),
}) satisfies z.ZodType<TrackSelectResult>;

export const chapterTrackSetSchema = z.object({
  documentId: z.string(),
  link: trackMappingSchema,
  displaced: trackMappingSchema.nullable(),
  mappings: listFromNull(trackMappingSchema),
}) satisfies z.ZodType<ChapterTrackSetResult>;

const createdTrackSchema = z.object({ guid: z.string().min(1), name: z.string(), index: z.number().int().min(0) });

const chapterCreateVoiceSchema = z.object({ name: z.string(), checked: z.boolean() });

export const chapterCreateOptionsSchema = z.object({
  folders: z.boolean(),
  narrator: z.string().min(1),
  voices: z.array(chapterCreateVoiceSchema),
  extras: chapterCreateVoiceSchema,
  omitted: z.number().int().min(0).optional(),
}) satisfies z.ZodType<ChapterCreateOptions>;

export const chapterTrackCreateSchema = z.discriminatedUnion('outcome', [
  chapterTrackSetSchema.extend({
    outcome: z.literal('created'),
    track: createdTrackSchema,
    voice: createdTrackSchema.optional(),
    children: z.array(createdTrackSchema.extend({ notVoice: z.boolean() })).optional(),
    message: z.string().optional(),
  }),
  z.object({
    outcome: z.literal('refused'),
    reason: z.enum(['standalone', 'not_running', 'recording', 'unsupported', 'failed', 'already_linked', 'name_taken', 'link_failed']),
    message: z.string().min(1),
  }),
]) satisfies z.ZodType<ChapterTrackCreateResult>;

const chapterFolderMoveSchema = z.object({
  trackGuid: z.string().min(1),
  trackName: z.string(),
  chapterId: z.string().min(1).optional(),
  fromGuid: z.string(),
  fromName: z.string(),
  toGuid: z.string(),
  toName: z.string(),
});

/** `ChapterFoldersCheck` / `ChapterFoldersRepair` (src/studio/desktop/chapterfolders.go). */
export const chapterFoldersSchema = z
  .object({
    outcome: z.enum(['clean', 'nested', 'repaired', 'stale', 'refused']),
    reason: z.enum(['standalone', 'not_running', 'recording', 'unsupported', 'failed']).optional(),
    message: z.string().min(1).optional(),
    moves: z.array(chapterFolderMoveSchema),
    expected: z.array(z.string().min(1)),
  })
  .refine(
    (value) => value.outcome !== 'refused' || (value.reason !== undefined && value.message !== undefined),
    'a refusal says why',
  ) satisfies z.ZodType<ChapterFolders>;

export const chapterTrackSummarySchema = z.object({
  guid: z.string(),
  index: z.number().int(),
  name: z.string(),
  color: z.string(),
  muted: z.boolean(),
  soloed: z.boolean(),
  depth: z.number().int().nonnegative(),
  isFolder: z.boolean(),
  itemCount: z.number().int().nonnegative(),
  playableCount: z.number().int().nonnegative(),
  missingSourceCount: z.number().int().nonnegative(),
  unsupportedCount: z.number().int().nonnegative(),
  span: z.object({ start: z.number(), end: z.number() }).nullable(),
  linkedChapterId: z.string(),
}) satisfies z.ZodType<ChapterTrackSummary>;

const chapterTrackLinkSchema = z.object({
  chapterId: z.string(),
  chapterTitle: z.string(),
  status: matchStatusSchema,
  track: chapterTrackCandidateSchema.nullable(),
  candidates: z.array(chapterTrackCandidateSchema),
  warnings: z.array(matchWarningSchema),
  links: z.array(trackMappingSchema),
  recordedEnd: recordedEndSchema.nullable(),
  members: z.array(z.object({ guid: z.string(), name: z.string(), isVoice: z.boolean(), notAVoice: z.boolean() })),
}) satisfies z.ZodType<ChapterTrackLink>;

export const chapterTrackLinksSchema = z.object({
  project: z.enum(['ready', 'none', 'choose', 'error']),
  message: z.string(),
  projectFile: z.string(),
  savedAt: z.string(),
  tracks: z.array(chapterTrackSummarySchema),
  chapters: z.array(chapterTrackLinkSchema),
}) satisfies z.ZodType<ChapterTrackLinks>;

const chapterRegionKindSchema = z.enum(['opening', 'chapter', 'closing']);

/** ChapterRegionsPreview's answer. */
export const chapterRegionPlanSchema = z.object({
  project: z.enum(['ready', 'none', 'choose', 'error']),
  message: z.string(),
  projectFile: z.string(),
  savedAt: z.string(),
  rows: z.array(
    z.object({
      kind: chapterRegionKindSchema,
      chapterId: z.string(),
      title: z.string().min(1),
      trackGuid: z.string(),
      trackName: z.string(),
      start: z.number().min(0),
      end: z.number(),
      state: z.enum(['new', 'exists', 'moves', 'ambiguous']),
    }),
  ),
  skipped: z.array(z.object({ kind: chapterRegionKindSchema, chapterId: z.string(), title: z.string(), reason: z.string() })),
}) satisfies z.ZodType<ChapterRegionPlan>;

const count = z.number().int().min(0);

/** ChapterRegionsCreate's answer: the rows sent and create_regions' counts. */
export const chapterRegionsCreatedSchema = z.object({
  sent: count,
  created: count,
  existing: count,
  invalid: count,
  updated: count,
  ambiguous: count,
  failed: count,
}) satisfies z.ZodType<ChapterRegionsCreated>;
