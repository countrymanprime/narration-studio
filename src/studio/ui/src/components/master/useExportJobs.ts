import { isolatedIfRtl } from '../../visibleText';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '../../api/ApiContext';
import { apiErrorMessage, readableFailure } from '../../api/errorMessage';
import { overlay } from '../../overlay/overlayService';
import type { ExportItem, ExportJob, ExportPlan, MasteringApproval } from '../../types';
import { answerOrder } from '../../studio/answerOrder';
import { useBusyUntilAnswered } from '../layout/useBusyUntilAnswered';
import { startExportRequest, useExportStarting } from './masterRequests';
import { kindFromFileName } from './packageKind';
import { plural } from '../../plural';

/** How a request to start the export ended for the panel that sent it. */
export type ExportStartOutcome = 'started' | 'refused' | 'no-answer' | 'busy';

/** The toast for a start the host did not answer in time. */
export const EXPORT_START_NO_ANSWER = 'The app did not answer when asked to start the export. What it is doing was read again.';

/** The toast for a plan the host did not answer in time. */
export const EXPORT_PLAN_NO_ANSWER = 'The app did not answer when asked what the export would do. Nothing was started.';

/** How often a running export or package job is read. */
const POLL_MS = 500;

/** The file name, with its extension, for display and labels. */
export const fileName = (path: string): string => path.split(/[\\/]/).pop() ?? path;

/** The file name without its extension, seeded as a chapter's default title. */
const titleFromPath = (path: string): string => fileName(path).replace(/\.[^.]+$/, '');

/**
 * Master & QC's export and package jobs: the narrator picks rendered files, gives each a role
 * and (for a chapter) a title, masters them to spec (internal/masteringport's chain, on by default: the mock's "Master all to
 * spec"), encodes them (internal/encodeport) and assembles one delivery profile's package (internal/packager). One hook, so the
 * files panel and the package panel beside it read the same jobs. The host keeps both jobs, so leaving the page and coming back
 * shows them again, and one still running is followed. Nothing here changes a source file: every stage writes a new one.
 */
export function useExportJobs() {
  const api = useApi();
  const [picking, setPicking] = useState(false);
  const [items, setItems] = useState<ExportItem[]>([]);
  const [master, setMaster] = useState(true);
  const [exportJob, setExportJob] = useState<ExportJob>();
  // A pick, start or cancel the host refused, and a read of the job that failed: the read's goes once a read answers again.
  const [problem, setProblem] = useState<string>();
  const [readProblem, setReadProblem] = useState<string>();
  // Each poll below re-arms on its job's next answer; a failed read changes no job, so it bumps its counter instead, or one failed
  // read would stop the poll for good with the job still drawn as running (#2935 review).
  const [exportRetry, setExportRetry] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const cancelSent = useRef(false);
  // Picked files whose row no longer shows the last job's result: removed since that job, or about to be exported again.
  const [cleared, setCleared] = useState<ReadonlySet<string>>(() => new Set());
  // Whether the job the page opened on, once it has ended, still gives its files to an empty list: once, so removing them dismisses it.
  const adoptOpeningJob = useRef(true);
  const starting = useExportStarting();

  // Reads, starts and cancels are numbered as they are sent: a read that answers after a newer start or cancel does not put the older job back.
  const [order] = useState(answerOrder);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  /** Reads the job, and answers whether it is known now. */
  const readExport = useCallback((): Promise<boolean> => {
    const answer = order();
    return api.exportState().then(
      (state) => {
        if (!alive.current || !answer.show()) return true;
        setReadProblem(undefined);
        setExportJob(state);
        return true;
      },
      (error) => {
        if (!alive.current || answer.late()) return true;
        setReadProblem(readableFailure(error, 'The host gave no reason.'));
        return false;
      },
    );
  }, [api, order]);
  useEffect(() => {
    void readExport();
  }, [readExport]);
  const again = useBusyUntilAnswered(readExport);
  /** The host's answer to a start or a cancel, which says what the job is as a read does. */
  const heard = (answer: { show: () => boolean }, job: ExportJob) => {
    if (!answer.show()) return;
    setReadProblem(undefined);
    setExportJob(job);
  };

  const exportRunning = exportJob?.phase === 'running';
  useEffect(() => {
    if (!exportRunning) return;
    let active = true;
    const timer = setTimeout(() => {
      void readExport().then((known) => active && !known && setExportRetry((count) => count + 1));
    }, POLL_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [readExport, exportRunning, exportJob, exportRetry]);

  // The job the page opened on, once it is not running: its files become the picked files when none are picked, so the last run's rows
  // can be changed, removed or run again like any others (#2935 review). Only once: removing them all dismisses the last run.
  useEffect(() => {
    if (!adoptOpeningJob.current || !exportJob || exportJob.phase === 'running') return;
    adoptOpeningJob.current = false;
    if (exportJob.files.length === 0) return;
    setItems((current) => (current.length > 0 ? current : exportJob.files.map(({ kind, title, path }) => ({ kind, title, path }))));
  }, [exportJob]);

  const pick = async () => {
    setPicking(true);
    setProblem(undefined);
    try {
      // An answer with no paths at all is a cancel, as an empty list is (qa on #2988).
      const paths = (await api.exportPickFiles())?.paths ?? [];
      if (paths.length === 0) return;
      // A path picked twice in one batch is one row; one already listed adds none, and the narrator is told so, once per pick.
      const batch = [...new Set(paths)];
      const listed = new Set(items.map((item) => item.path));
      const repeats = batch.filter((path) => listed.has(path));
      setItems((current) => {
        const existing = new Set(current.map((item) => item.path));
        const added = batch
          .filter((path) => !existing.has(path))
          .map((path): ExportItem => ({ kind: kindFromFileName(fileName(path)), title: titleFromPath(path), path }));
        return [...current, ...added];
      });
      if (repeats.length === 1) overlay.toast(`${isolatedIfRtl(fileName(repeats[0] ?? ''), 'ltr')} is already in the list.`);
      else if (repeats.length > 1) overlay.toast(`${plural(repeats.length, 'file')} are already in the list.`);
    } catch (error) {
      setProblem(apiErrorMessage(error));
    } finally {
      setPicking(false);
    }
  };

  const updateItem = (path: string, patch: Partial<ExportItem>) =>
    setItems((current) => current.map((item) => (item.path === path ? { ...item, ...patch } : item)));
  // A removed row's result goes with it: picked again, it is a new file to this list, not the last run's.
  const removeItem = (path: string) => {
    setItems((current) => current.filter((item) => item.path !== path));
    setCleared((current) => new Set(current).add(path));
  };
  /** The last job's result for a picked file, or none when the row was removed since or is being exported again. */
  const resultFor = (path: string) => (cleared.has(path) ? undefined : exportJob?.files.find((file) => file.path === path));

  // "What it is doing was read again" is not said beside a message that it could not be.
  const rereadExport = () => void readExport().then((known) => !known && setProblem((said) => (said === EXPORT_START_NO_ANSWER ? undefined : said)));

  /**
   * Starts Master & encode with `approval`, the narrator's yes from the approval dialog (null without one). One start at a time
   * (`startExportRequest`): a second press while one waits sends nothing and answers 'busy'. A refusal is a toast in the host's
   * words; no answer within the bound is a toast too, and the job is read again, as it is when that late answer comes.
   */
  const startExport = (approval: MasteringApproval | null = null): Promise<ExportStartOutcome> =>
    new Promise((resolve) => {
      setProblem(undefined);
      // While the start waits, no row shows the last run's result; a start that does not happen gives them back.
      const before = cleared;
      const answer = order();
      const sent = startExportRequest(() => api.exportStart({ items, master, format: 'mp3', approval }), {
        answered: (job) => {
          adoptOpeningJob.current = false;
          setCleared(new Set());
          heard(answer, job);
          resolve('started');
        },
        refused: (error) => {
          setCleared(before);
          setProblem(apiErrorMessage(error));
          resolve('refused');
        },
        timedOut: () => {
          setCleared(before);
          setProblem(EXPORT_START_NO_ANSWER);
          rereadExport();
          resolve('no-answer');
        },
        late: rereadExport,
      });

      if (!sent) resolve('busy');
      else setCleared(new Set([...before, ...items.map((item) => item.path)]));
    });

  /**
   * Asks the host what Master & encode would do (ExportPlan), starting nothing: the row it masters with, whether it needs the
   * narrator's approval or a macro, and the items as the host will export them. Held with the start (`startExportRequest`), so a
   * press while either waits sends nothing. A refusal is a toast in the host's words, as a start's is; so is no answer in time.
   */
  const planExport = (): Promise<{ outcome: ExportStartOutcome; plan?: ExportPlan }> =>
    new Promise((resolve) => {
      setProblem(undefined);
      const sent = startExportRequest(() => api.exportPlan({ items, master, format: 'mp3', approval: null }), {
        answered: (plan) => resolve({ outcome: 'started', plan }),
        refused: (error) => {
          setProblem(apiErrorMessage(error));
          resolve({ outcome: 'refused' });
        },
        timedOut: () => {
          setProblem(EXPORT_PLAN_NO_ANSWER);
          resolve({ outcome: 'no-answer' });
        },
        late: () => undefined,
      });
      if (!sent) resolve({ outcome: 'busy' });
    });
  // One cancel at a time: Cancel is busy while its request is out, and a second press sends nothing (#2935 review).
  const cancelExport = () => {
    if (cancelSent.current) return;
    cancelSent.current = true;
    setCancelling(true);
    const answer = order();
    void api
      .exportCancel()
      .then(
        (job) => heard(answer, job),
        (error) => setProblem(apiErrorMessage(error)),
      )
      .finally(() => {
        cancelSent.current = false;
        setCancelling(false);
      });
  };

  return {
    picking,
    items,
    master,
    setMaster,
    exportJob,
    exportRunning,
    starting,
    problem,
    /** Why the last read of the job failed, until one works; `readAgain` reads it again, for the message and for the card's Retry (#3850). */
    readProblem,
    readAgain: again.run,
    readingAgain: again.busy,
    /** Whether a job runs, and what the last one did, is not known: the read failed, and nothing reads it again by itself. */
    unread: again.busy || (readProblem !== undefined && !exportRunning),
    pick,
    updateItem,
    removeItem,
    resultFor,
    startExport,
    planExport,
    cancelExport,
    cancelling,
  };
}

export type ExportJobs = ReturnType<typeof useExportJobs>;
