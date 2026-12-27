import { useCallback, useEffect, useRef, useState } from 'react';
import { describeApiError } from '../../../../api/errorMessage';
import type { ExtractionDecision, ExtractionScanJob, ExtractionSource, ExtractionSuggestion } from '../../../../api/contracts/extraction';
import { overlay } from '../../../../overlay/overlayService';
import { usePort } from '../../../../ports/usePort';
import { useToldRead, type ReadAgain } from '../../useToldRead';
import { availableSourceIds } from './selectors';

/** How often a running scan is asked for its progress. Nothing is asked while the scan is idle or after it ended. */
const POLL_MS = 1000;

export type ExtractionScan = {
  /** The running or last scan; `null` until the host has answered. */
  job: ExtractionScanJob | null;
  /** Scan was pressed and the host has not answered yet. */
  starting: boolean;
  running: boolean;
  /** Starts a scan with the sources that can run now; while one runs this joins it. */
  start: () => Promise<void>;
  /** When the oldest question about the scan that has had no answer was asked (ms since the epoch); `null` once answered. */
  unansweredSince: number | null;
  /** Stops the running scan; what the sources that finished added stays. */
  cancel: () => Promise<void>;
};

export type Suggestions = {
  suggestions: readonly ExtractionSuggestion[];
  /** The host's source list, for the row's source marks. */
  sources: readonly ExtractionSource[];
  loaded: boolean;
  reload: () => Promise<void>;
  /** The Retry of each read. A running scan is asked again every second by itself, so its state needs none. */
  again: { list: ReadAgain; sources: ReadAgain; scan: ReadAgain };
  /** Shows a decision, or the undo of one, in the list without asking the host again. */
  changed: (decision: ExtractionDecision) => void;
  scan: ExtractionScan;
};

/**
 * The suggestions the host lists and the extraction scan that makes more, over `usePort('extraction')` (docs/architecture/interaction-feedback.md#job-end-events: the scan is a host job
 * that ends with one `job:ended` event). A running scan is asked for its percent and message on a timer; when the event arrives the
 * list is read once and the timer stops, so nothing polls while idle or after the end.
 */
export function useSuggestions({ pollMs = POLL_MS }: { pollMs?: number } = {}): Suggestions {
  const port = usePort('extraction');
  const system = usePort('system');
  const [suggestions, setSuggestions] = useState<readonly ExtractionSuggestion[]>([]);
  const [sources, setSources] = useState<readonly ExtractionSource[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [job, setJob] = useState<ExtractionScanJob | null>(null);
  const [starting, setStarting] = useState(false);
  const [unansweredSince, setUnansweredSince] = useState<number | null>(null);
  const alive = useRef(true);
  const busy = useRef({ starting: false, cancelling: false });

  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const fail = useCallback((cause: unknown) => alive.current && overlay.toast(describeApiError(cause), { tone: 'error' }), []);

  const list = useToldRead({
    what: 'The suggestions',
    ask: () => port.extractionList(),
    show: (next) => {
      setSuggestions(next);
      setLoaded(true);
    },
  });
  const sourceList = useToldRead({ what: 'The names of the suggestions’ sources', ask: () => port.extractionSources(), show: setSources });
  const scanState = useToldRead({
    what: 'The state of the scan',
    ask: () => {
      // Counted from the question, not from the last answer: after the computer has slept, nothing has been left unanswered.
      setUnansweredSince((since) => since ?? Date.now());
      return port.extractionScanState();
    },
    show: (state) => {
      setUnansweredSince(null);
      setJob(state);
    },
  });
  const { read: reload } = list;
  const { read: readSources } = sourceList;
  const { read: readScan } = scanState;

  // The first load: the list, the sources and the scan left running when the narrator was elsewhere.
  useEffect(() => {
    void reload();
    void readSources();
    void readScan();
  }, [reload, readSources, readScan]);

  // The end of a scan: its last state (the sentences of what failed) and the list, once each.
  useEffect(
    () =>
      system.subscribeJobEnded((event) => {
        if (event.kind !== 'extraction_scan') return;
        void readScan();
        void reload();
      }),
    [system, reload, readScan],
  );

  const running = job?.phase === 'running';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void readScan(), pollMs);
    return () => clearInterval(timer);
  }, [running, pollMs, readScan]);

  const start = useCallback(async () => {
    if (busy.current.starting) return;
    busy.current.starting = true;
    setStarting(true);
    try {
      const ids = availableSourceIds(await port.extractionSources());
      const started = await port.extractionScan(ids);
      if (alive.current) setJob(started);
    } catch (cause) {
      fail(cause);
    } finally {
      busy.current.starting = false;
      if (alive.current) setStarting(false);
    }
  }, [port, fail]);

  const cancel = useCallback(async () => {
    if (busy.current.cancelling) return;
    busy.current.cancelling = true;
    try {
      const stopped = await port.extractionScanCancel();
      if (alive.current) setJob(stopped);
    } catch (cause) {
      fail(cause);
    } finally {
      busy.current.cancelling = false;
    }
  }, [port, fail]);

  const changed = useCallback((decision: ExtractionDecision) => {
    const now = new Map([decision.suggestion, ...decision.settled].map((s) => [s.id, s]));
    setSuggestions((list) => list.map((s) => now.get(s.id) ?? s));
  }, []);

  const again = { list: list.again, sources: sourceList.again, scan: running ? { ...scanState.again, unread: false } : scanState.again };
  return { suggestions, sources, loaded, reload, again, changed, scan: { job, starting, running, unansweredSince, start, cancel } };
}
