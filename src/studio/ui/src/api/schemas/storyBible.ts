import { z } from 'zod';
import type {
  GuideAlias,
  GuideAppearance,
  CueSpeaker,
  GuideDialogueCue,
  GuideDialogueCueEvidence,
  GuideDeleted,
  GuideEntity,
  GuideEvidence,
  GuideAliasRemoveResult,
  GuideMergeResult,
  GuideNote,
  GuidePreview,
  GuidePronunciation,
  GuidePronunciationStatus,
  GuidePronunciationValue,
  GuideProperty,
  GuideRelationship,
  GuideType,
  SpeakerAttribution,
} from '../contracts/storyBible';
import { GUIDE_TYPE_COLOURS } from '../contracts/storyBible';
import { listFromNull, optionalFromNull } from './base';
import { ttsInstallStateSchema, ttsVoiceIdentitySchema } from './tts';

const evidenceSchema = z.object({
  chapter: z.string(),
  chapterId: z.string().optional(),
  paragraph: z.number(),
  paragraphId: z.string().optional(),
  excerpt: z.string(),
  sourceLine: z.number().optional(),
}) satisfies z.ZodType<GuideEvidence>;

// The guide file is written by a Python sidecar across several schema generations, and the host fills a missing pronunciation with
// an empty object and a missing description with an empty one (guide/service.go). The schema reads all of those as the complete
// shape, which replaces the hand-written normalizeGuideEntity and fixes the empty-object case it never handled.
const pronunciationStatusSchema = z.enum(['researched', 'query_sent', 'author_confirmed']) satisfies z.ZodType<GuidePronunciationStatus>;

// `source` is a registered source id, `manual` for the narrator's own, or `user` in a file written before docs/guides/using-the-app/story-bible.md#how-you-say-each-name: any string parses.
const pronunciationValueSchema = z.object({
  ipa: z.string().default(''),
  source: z.string().default(''),
  confidence: z.string().default(''),
}) satisfies z.ZodType<GuidePronunciationValue>;

export const guidePronunciationSchema = z
  .object({
    ipa: z.string().default(''),
    source: z.string().default(''),
    confidence: z.string().default(''),
    /** Set by `pronounce()` when the narrator explicitly chose this value; a rebuild's merge (the host's `mergeLocked`) keeps it (B11). Absent on an auto-generated value. */
    chosen: z.boolean().optional(),
    /** Absent on an entry written before status existed, which reads as researched. */
    status: pronunciationStatusSchema.default('researched'),
    note: z.string().optional(),
    alternate: pronunciationValueSchema.optional(),
  })
  .nullish()
  .transform((value): GuidePronunciation => value ?? { ipa: '', source: '', confidence: '', status: 'researched' });

const noteEvidenceSchema = z
  .object({ chapter: z.string().optional(), excerpt: z.string().optional() })
  .nullish()
  .transform((value): GuideNote['evidence'] => value ?? {});

const noteSchema = z.object({ text: z.string().default(''), evidence: noteEvidenceSchema }) satisfies z.ZodType<GuideNote>;

const aliasSchema = z.object({
  text: z.string(),
  pronunciation: guidePronunciationSchema,
  occurrences: listFromNull(evidenceSchema),
}) satisfies z.ZodType<GuideAlias>;

const relationshipSchema = z.object({ id: z.string(), name: z.string(), label: z.string() }) satisfies z.ZodType<GuideRelationship>;

const propertySchema = z.object({ key: z.string(), value: z.string() }) satisfies z.ZodType<GuideProperty>;

const appearanceSchema = z.object({ chapterId: z.string(), chapter: z.string(), sceneIndex: z.number() }) satisfies z.ZodType<GuideAppearance>;

/** The `properties` value of an edit or a create, which the host carries as JSON text; the mock parses it with this. */
export const guidePropertiesSchema = listFromNull(propertySchema);

const reviewSchema = z.object({ entry: z.boolean(), aliases: listFromNull(z.string()) });

const guideEntitySchema = z.object({
  id: z.string(),
  canonical_name: z.string(),
  aliases: listFromNull(aliasSchema),
  category: z.string(),
  occurrences: listFromNull(evidenceSchema),
  occurrence_count: z.number(),
  pronunciation: guidePronunciationSchema,
  description: noteSchema.nullish().transform((value): GuideNote => value ?? { text: '', evidence: {} }),
  personality_notes: listFromNull(noteSchema),
  relationships: listFromNull(relationshipSchema),
  /** A file written before properties existed has none, and the host fills the list; both read as empty. */
  properties: guidePropertiesSchema,
  locked: z.boolean(),
  review_state: z.string(),
  context: optionalFromNull(z.string()),
  /** Set by the sidecar on an entry the narrator wrote by hand; the page does not read it. */
  manual: z.boolean().optional(),
  /** Additive; a file written before it existed reads as an empty list. Not yet read by this page. */
  appearances: listFromNull(appearanceSchema),
  /** The review flags; an older host sends none. */
  review: optionalFromNull(reviewSchema),
  /** 1..7 when the narrator chose one; absent means automatic. */
  speaker_color: optionalFromNull(z.number().int().min(1).max(7)),
}) satisfies z.ZodType<GuideEntity>;

const guideTypeSchema = z.object({ name: z.string().min(1), colour: z.enum(GUIDE_TYPE_COLOURS), speaks: z.boolean() }) satisfies z.ZodType<GuideType>;

/** The Story Bible types: never empty, since the host sends the defaults for a Story Bible without a list. */
export const guideTypesSchema = z.array(guideTypeSchema).min(1);

/** GuideTypesChanged: a JSON boolean. */
export const guideTypesChangedSchema = z.boolean();

/** The list as the Story Bible file keeps it: each default row also names the extracted category it stands for (`builtin`), so a
 * rebuild files a new entry under the type it was renamed to. The host does not send it. */
export const guideTypesFileSchema = z.array(guideTypeSchema.extend({ builtin: z.string().optional() })).min(1);

/** The entity list: the host sends an empty list for no Story Bible yet, and an older host null. */
export const guideEntitiesSchema = listFromNull(guideEntitySchema);

export const guideCreatedSchema = z.object({ id: z.string() });

/** What GuideMerge answers: the undo id, in the form the host and the sidecar check. */
export const guideMergeResultSchema = z.object({ undoId: z.string().regex(/^[0-9a-f]{16}$/) }).strict() satisfies z.ZodType<GuideMergeResult>;
/** `GuideAliasRemove`'s answer, the same shape as a merge's: an undo id. */
export const guideAliasRemoveResultSchema = guideMergeResultSchema satisfies z.ZodType<GuideAliasRemoveResult>;

/** What GuideDeleteAll answers: two counts. */
export const guideDeletedSchema = z
  .object({ entries: z.number().int().nonnegative(), suggestions: z.number().int().nonnegative() })
  .strict() satisfies z.ZodType<GuideDeleted>;

export const guidePreviewSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ready'), audioBase64: z.string(), mimeType: z.string() }),
  z.object({
    status: z.literal('asset_required'),
    voice: ttsVoiceIdentitySchema,
    installState: ttsInstallStateSchema,
    downloadSize: z.number(),
    diskSize: z.number(),
    installPath: z.string(),
  }),
]) satisfies z.ZodType<GuidePreview>;

const guideDialogueCueEvidenceSchema = z.object({
  chapterId: z.string(),
  paragraphId: z.string(),
  excerpt: z.string(),
  tag: z.string(),
  reason: z.string().optional(),
}) satisfies z.ZodType<GuideDialogueCueEvidence>;

const speakerSourceSchema = z.enum(['tag', 'continuation', 'proximity', 'unknown', 'correction', 'local-model', 'narration']);

const guideDialogueCueSchema = z.object({
  id: z.string(),
  chapterId: z.string(),
  paragraphId: z.string(),
  quote_start: z.number(),
  quote_end: z.number(),
  quote_text: z.string(),
  speaker_entity_id: z.string().nullable(),
  speaker_source: speakerSourceSchema,
  evidence: guideDialogueCueEvidenceSchema,
  corrected: z.boolean(),
}) satisfies z.ZodType<GuideDialogueCue>;

/** The dialogue cue list: the host sends an empty list for a guide with none, and older guide a missing key. */
export const guideDialogueCuesSchema = listFromNull(guideDialogueCueSchema);

const cueSpeakerSchema = z.object({
  cueId: z.string(),
  speakerEntityId: z.string().nullable(),
  speakerSource: speakerSourceSchema,
}) satisfies z.ZodType<CueSpeaker>;

/** What an attribution run did; `previous` is every filled or changed line's earlier suggestion. */
export const speakerAttributionSchema = z.object({
  cues: z.number(),
  attributed: z.number(),
  filled: z.number(),
  changed: z.number(),
  keptConfirmed: z.number(),
  previous: listFromNull(cueSpeakerSchema),
  modelFilled: z.number(),
  modelNote: z.string(),
}) satisfies z.ZodType<SpeakerAttribution>;

/** How many lines an undo restored. */
export const restoredSpeakersSchema = z.number();
