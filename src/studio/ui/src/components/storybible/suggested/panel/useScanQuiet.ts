import { useEffect, useState } from 'react';
import type { ExtractionScanJob } from '../../../../api/contracts/extraction';

/** How long a stage that reports its count may show no change before the line says so. */
const QUIET_SECONDS = 3 * 60;
/**
 * The same for a source reading the book with no parts to count: BookNLP reports nothing until it ends (13 minutes for 90,000 words on the
 * large weights, docs/research/extraction-chunking-benchmark.md), so twice that.
 */
const QUIET_READING_SECONDS = 30 * 60;
/** How long the app may give no answer about a running scan before the line says it stopped answering. */
const SILENT_SECONDS = 60;

// The host's own stage lines for a source that is reading and has counted nothing (extraction_job.go); a counted one reads "GLiNER: …".
const readingWithoutParts = (message: string) => /^(Scanning with|Waiting for) /.test(message);

// When each scan last changed, by its id, in the scan's own seconds. Module state, so leaving the page and coming back does not restart it.
const changes = new Map<string | null, { key: string; at: number }>();

/**
 * `line` is what fits beside the elapsed time in the list column; `full` is the sentence the activity window and the line's title say;
 * `spoken` is that sentence as it first read, so a screen reader hears the warning once and not every minute.
 */
export type ScanQuiet = { line: string; full: string; spoken: string } | null;

const minutes = (seconds: number) => `${Math.floor(seconds / 60)} min`;

/** What to warn about a running scan: no answer from the app, or no change of stage or count for too long. `null` while all is well. */
export function useScanQuiet(job: ExtractionScanJob | null, unansweredSince: number | null): ScanQuiet {
  const [now, setNow] = useState(() => Date.now());
  const running = job?.phase === 'running';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  if (!job || !running) return null;

  const key = `${job.percent} ${job.message}`;
  let seen = changes.get(job.id);
  if (!seen || seen.key !== key || job.elapsed < seen.at) changes.set(job.id, (seen = { key, at: job.elapsed }));

  const silent = unansweredSince === null ? 0 : (now - unansweredSince) / 1000;
  if (silent >= SILENT_SECONDS) {
    const sentence = (time: number) => `The scan has not answered for ${minutes(time)}. Cancel it and scan again.`;
    return { line: `Not answering for ${minutes(silent)}`, full: sentence(silent), spoken: sentence(SILENT_SECONDS) };
  }
  const still = job.elapsed - seen.at;
  const limit = readingWithoutParts(job.message) ? QUIET_READING_SECONDS : QUIET_SECONDS;
  if (still < limit) return null;
  const sentence = (time: number) =>
    `No change for ${minutes(time)}: ${job.message.replace(/\.$/, '')}. You can keep waiting or cancel. Cancelling keeps what was found, but loses a source still reading.`;
  return { line: `No change for ${minutes(still)}`, full: sentence(still), spoken: sentence(limit) };
}
