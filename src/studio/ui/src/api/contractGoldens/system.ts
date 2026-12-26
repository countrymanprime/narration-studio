// The golden payloads for the handshake, bootstrap, notices, job ends and the system bindings: which schema owns each file in tests/fixtures/contracts/ (see index.ts).
import { z } from 'zod';
import { dictionaryLookupResultSchema } from '../schemas/dictionary';
import {
  bootstrapSchema,
  diagnosticsPreviewSchema,
  jobEndedSchema,
  noticeSchema,
  saveDiagnosticsResultSchema,
  traceBatchResultSchema,
  windowCloseRequestedSchema,
  windowZoomSchema,
} from '../schemas/system';

export const systemGoldens: Record<string, z.ZodType> = {
  'bootstrap-manuscript.json': bootstrapSchema,
  'bootstrap-candidate.json': bootstrapSchema,
  'bootstrap-standalone.json': bootstrapSchema,
  'bootstrap-take.json': bootstrapSchema,
  'system-lookup-found.json': dictionaryLookupResultSchema,
  'system-lookup-asset-required.json': dictionaryLookupResultSchema,
  'system-save-diagnostics.json': saveDiagnosticsResultSchema,
  'system-trace-batch.json': traceBatchResultSchema,
  'system-diagnostics-preview.json': diagnosticsPreviewSchema,
  'window-zoom.json': windowZoomSchema,
  'window-close-requested.json': windowCloseRequestedSchema,
  'system-notice.json': noticeSchema,
  'job-ended-success.json': jobEndedSchema,
  'job-ended-error.json': jobEndedSchema,
  // The provider-port level vocabulary: not on the wire yet; the Go internal/port test writes it for Python to read back.
  'port-levels.json': z.object({
    levels: z.array(
      z.object({
        name: z.string(),
        wire: z.enum(['unsupported', 'not_yet_available', 'experimental', 'supported']),
        value: z.number().int(),
      }),
    ),
  }),
};
