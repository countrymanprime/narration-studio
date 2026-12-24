import { useEffect, useState } from 'react';
import type { ExtractionScanJob } from '../../../../api/contracts/extraction';

/** How long a stage that reports its count may show no change before the line says so. */
export const QUIET_SECONDS = 3 * 60;
/**
 * The same for a source reading the book with no parts to count: BookNLP reports nothing until it ends (13 minutes for 90,000 words on the
 * large weights, docs/research/extraction-chunking-benchmark.md), so twice that.
 */
export const QUIET_READING_SECONDS = 30 * 60;
/** How long the app may give no answer about a running scan before the line says it stopped answering. */
export const SILENT_SECONDS = 60;

// The host's own stage lines for a source that is reading and has counted nothing (extraction_job.go).
const readingWithoutParts = (message: string) => /^(Scanning with|Waiting for) /.test(message) && !message.includes(' parts');

// When each running scan last changed, in the scan's own seconds. Module state, so leaving the page and coming back does not restart it.
let seen: { id: string | null; key: string; at: number } | null = null;

export type ScanQuiet = { text: string; spoken: string } | null;

const minutes = (seconds: number) => `${Math.floor(seconds / 60)} min`;

/** What to warn about a running scan: no answer from the app, or no change of stage or count for too long. `null` while all is well. */
export function useScanQuiet(job: ExtractionScanJob | null, answeredAt: number): ScanQuiet {
  const [now, setNow] = useState(() => Date.now());
  const running = job?.phase === 'running';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  if (!job || !running) return null;

  const key = `${job.percent} ${job.message}`;
  if (!seen || seen.id !== job.id || seen.key !== key || job.elapsed < seen.at) seen = { id: job.id, key, at: job.elapsed };

  const silent = (now - answeredAt) / 1000;
  if (silent >= SILENT_SECONDS) {
    const stopped = 'The scan stopped answering';
    return { text: `${stopped} ${minutes(silent)} ago. Cancel it and scan again.`, spoken: `${stopped}. Cancel it and scan again.` };
  }
  const still = job.elapsed - seen.at;
  if (still < (readingWithoutParts(job.message) ? QUIET_READING_SECONDS : QUIET_SECONDS)) return null;
  return { text: `No change for ${minutes(still)}: ${job.message}`, spoken: `No change for a while: ${job.message}` };
}
