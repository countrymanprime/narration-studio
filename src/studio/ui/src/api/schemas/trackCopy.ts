import { z } from 'zod';
import { TRACK_COPY_SCHEMA, type TrackCopy } from '../contracts/trackCopy';
import { chapterTrackLinksSchema, chapterTrackSummarySchema, trackMappingSchema } from './chapterTrackMap';
import { tracksStampSchema } from './tracks';

/** The copy of a project's tracks and links kept in browser storage: what a relaunch trusts only when it decodes (a value from an older build or a damaged one does not). */
const linksPartSchema = z.object({
  stamp: tracksStampSchema,
  readAt: z.number(),
  mappings: z.array(trackMappingSchema),
  details: chapterTrackLinksSchema.optional(),
});
const tracksPartSchema = z.object({
  stamp: tracksStampSchema,
  readAt: z.number(),
  path: z.string(),
  source: z.enum(['live', 'saved']),
  reason: z.enum(['', 'standalone', 'not_running', 'unsupported', 'other_project', 'outdated', 'too_many', 'failed']),
  message: z.string(),
  revision: z.string(),
  outline: z.array(chapterTrackSummarySchema),
});
export const trackCopySchema = z.object({
  schema: z.literal(TRACK_COPY_SCHEMA),
  folder: z.string(),
  documentId: z.string(),
  writtenAt: z.number(),
  links: linksPartSchema.optional(),
  tracks: tracksPartSchema.optional(),
}) satisfies z.ZodType<TrackCopy>;
