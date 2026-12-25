import { z } from 'zod';
import type {
  ManuscriptChapterKindResult,
  ManuscriptChapter,
  ManuscriptChapterList,
  ManuscriptCharacterCandidate,
  ManuscriptDropped,
  ManuscriptFileSelection,
  ManuscriptImportPreview,
  ManuscriptImportSection,
  ManuscriptNote,
  ManuscriptParagraph,
  ManuscriptSearchHit,
  ManuscriptSearchMatch,
  ManuscriptSearchResult,
  ReaderState,
  RecordedThrough,
  TextSpan,
  WorkJob,
  ParagraphIds,
} from '../contracts/manuscript';
import { listFromNull, optionalFromNull } from './base';
import { trackMappingSchema } from './chapterTrackMap';

const contentKindSchema = z.enum(['narration', 'opening', 'reference']);

// The host sends an empty string for the content kind of a manuscript imported before structural classification; the contract says omitted.
const contentKindFromWire = z
  .union([contentKindSchema, z.literal('')])
  .optional()
  .transform((value) => (value === '' ? undefined : value));

const recordedThroughSchema = z.object({
  paragraphId: z.string().min(1),
  paragraph: z.number().int().positive().optional(),
  word: z.number().int().nonnegative(),
  percent: z.number().int().min(0).max(100),
  complete: z.boolean(),
  source: z.enum(['proof', 'booth', 'daw']),
  confident: z.boolean(),
}) satisfies z.ZodType<RecordedThrough>;

export const chapterSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string().optional(),
  index: z.number(),
  wordCount: z.number(),
  recordedFraction: z.number().min(0).max(1).optional(),
  recordedSeconds: z.number().nonnegative().optional(),
  recordedUnavailable: z.enum(['unlinked', 'multiple_tracks', 'track_missing', 'no_project']).optional(),
  recordedThrough: recordedThroughSchema.optional(),
  nothingRecorded: z.literal(true).optional(),
  status: z.enum(['not_started', 'recording', 'editing', 'proofing', 'finalized']),
  contentKind: contentKindFromWire,
  kindChangedAt: z.string().optional(),
  removedFromRecording: z.literal(true).optional(),
  isCredits: z.literal(true).optional(),
}) satisfies z.ZodType<ManuscriptChapter>;

/** `ManuscriptSetChapterKind` (`src/studio/desktop/chapterkind.go`). */
export const chapterKindResultSchema = z.object({
  chapter: chapterSchema,
  previousKind: contentKindSchema,
  clearedLinks: z.array(trackMappingSchema),
}) satisfies z.ZodType<ManuscriptChapterKindResult>;

/** `ManuscriptParagraphIDs` (`src/studio/desktop/bindings.go`). */
export const paragraphIdsSchema = z.record(z.string(), z.array(z.object({ id: z.string(), index: z.number() }))) satisfies z.ZodType<ParagraphIds>;

const spanSchema = z.object({ start: z.number(), end: z.number(), style: z.enum(['bold', 'italic', 'underline']) }) satisfies z.ZodType<TextSpan>;

const paragraphSchema = z.object({
  id: z.string(),
  chapterId: z.string(),
  chapter: z.string(),
  index: z.number(),
  sourceLine: z.number().optional(),
  text: z.string(),
  spans: z.array(spanSchema).optional(),
  entityIds: listFromNull(z.string()),
}) satisfies z.ZodType<ManuscriptParagraph>;

const noteSchema = z.object({
  id: z.string(),
  chapter: z.string(),
  chapterId: optionalFromNull(z.string()),
  paragraph: z.number(),
  paragraphId: optionalFromNull(z.string()),
  text: z.string(),
  createdAt: z.string(),
  anchorStart: optionalFromNull(z.number()),
  anchorEnd: optionalFromNull(z.number()),
  anchorText: optionalFromNull(z.string()),
}) satisfies z.ZodType<ManuscriptNote>;

// A reader that has not been opened yet has null for every optional field and a null expanded list (manuscript/reader.go).
export const readerStateSchema = z.object({
  activeChapter: optionalFromNull(z.string()),
  activeSourceLine: optionalFromNull(z.number()),
  expandedChapters: optionalFromNull(z.array(z.string())),
}) satisfies z.ZodType<ReaderState>;

const searchMatchSchema = z
  .object({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative() })
  .refine((match) => match.end > match.start, 'A search match ends after it starts.') satisfies z.ZodType<ManuscriptSearchMatch>;

// Each match must lie inside its excerpt, and the hits can hold no more matches than the total counts.
const searchHitSchema = z
  .object({
    chapter: z.string(),
    chapterId: z.string(),
    paragraph: z.number(),
    paragraphId: z.string(),
    excerpt: z.string(),
    matches: z.array(searchMatchSchema).min(1),
  })
  .refine(
    (hit) => hit.matches.every((match) => match.end <= hit.excerpt.length),
    'A search match lies outside its excerpt.',
  ) satisfies z.ZodType<ManuscriptSearchHit>;

export const manuscriptSearchResultSchema = z
  .object({ hits: listFromNull(searchHitSchema), total: z.number().int().nonnegative(), truncated: z.boolean() })
  .refine((result) => {
    const sent = result.hits.reduce((count, hit) => count + hit.matches.length, 0);
    return result.truncated ? sent < result.total : sent === result.total;
  }, 'A search result says truncated exactly when its hits hold fewer matches than its total.') satisfies z.ZodType<ManuscriptSearchResult>;

const importSectionSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string().optional(),
  subtitleOff: z.enum(['title', 'body']).optional(),
  contentKind: contentKindSchema,
  paragraphCount: z.number(),
  wordCount: z.number().optional(),
  firstText: z.string().optional(),
}) satisfies z.ZodType<ManuscriptImportSection>;

const characterCandidateSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  sourceSectionId: z.string(),
  appearances: z.number().optional(),
  properties: z.array(z.object({ key: z.string(), value: z.string() })).optional(),
}) satisfies z.ZodType<ManuscriptCharacterCandidate>;

const importPreviewSchema = z.object({
  format: z.enum(['docx', 'markdown', 'txt', 'epub', 'pdf']),
  sourceName: z.string(),
  paragraphCount: z.number(),
  chapterTitles: listFromNull(z.string()),
  sections: z.array(importSectionSchema).optional(),
  characterCandidates: z.array(characterCandidateSchema).optional(),
  notices: z.array(z.string()).optional(),
}) satisfies z.ZodType<ManuscriptImportPreview>;

/** The `manuscript:dropped` event: an import begun on the dropped file, or the reason it was not. */
export const manuscriptDroppedSchema = z.union([
  z.object({ jobId: z.string(), name: z.string() }),
  z.object({ message: z.string() }),
]) satisfies z.ZodType<ManuscriptDropped>;

export const fileSelectionSchema = z.object({ selected: z.boolean(), jobId: z.string().optional() }) satisfies z.ZodType<ManuscriptFileSelection>;

/**
 * A manuscript import or a Story Bible build. A job that has just started has no log lines, which the host sends as null; an idle
 * Story Bible job has a null id.
 */
export const workJobSchema = z.object({
  id: z.string().nullable(),
  kind: z.enum(['manuscript_import', 'story_bible']),
  phase: z.enum(['idle', 'preparing', 'ready', 'committing', 'running', 'success', 'cancelled', 'error']),
  message: z.string(),
  percent: z.number(),
  logs: listFromNull(z.string()),
  elapsed: z.number(),
  preview: importPreviewSchema.nullish(),
  requiresReset: z.boolean().optional(),
  result: z
    .object({
      id: z.string().optional(),
      format: z.string().optional(),
      sourceName: z.string().optional(),
      importedAt: z.string().optional(),
      message: z.string().optional(),
    })
    .nullish(),
  error: z.string().optional(),
}) satisfies z.ZodType<WorkJob>;

// What each list binding returns. The host sends null for an empty list in places (a nil Go slice), so every one accepts it.
export const chaptersSchema = listFromNull(chapterSchema);
export const chapterListSchema = z.object({ project: z.string(), chapters: chaptersSchema }) satisfies z.ZodType<ManuscriptChapterList>;
export const paragraphsSchema = listFromNull(paragraphSchema);
export const notesSchema = listFromNull(noteSchema);
