import type { CoverageApi, CoverageReason, CoverageStartOptions, CoverageStartResult } from '../../api/contracts/coverage';
import { describeApiError } from '../../api/errorMessage';
import { idleRun, runReducer, type RunAction, type RunState } from './checkRun';
import { finishedToast, runTotals, stoppedToast } from './checkSelection';

// The narrator's recording check, held outside the Check recordings dialog (#4090, item 8): closing the dialog does not stop it, chapters that wait
// their turn are still started, every page shows its progress, and the dialog shows it again when it is opened. One per coverage port. A page load
// finds the run the host still has; chapters that had not started yet are gone with the page.

/** A start the host held because a model it needs is not installed. */
export type ModelAsk = Extract<CoverageStartResult, { status: 'asset_required' | 'recheck_asset_required' }>;

export interface CheckRunView {
  run: RunState;
  /** The model the run checks with, for the running view; '' when the run was found on the host. */
  model: string;
  /** Why the host refused a chapter's start, by chapter id. */
  refusedWhy: Readonly<Record<string, CoverageReason>>;
  ask?: ModelAsk;
}

/** How a run that ends with no dialog open is told: a toast, and whatever the opener wanted done when the check was over. */
export interface CheckRunNotice {
  toast: (text: string, options?: { tone?: 'error' }) => unknown;
  ended?: () => void;
}

export interface CheckRunStore {
  get: () => CheckRunView;
  subscribe: (listener: () => void) => () => void;
  begin: (ids: readonly string[], limit: number, options: CoverageStartOptions, model: string, notice: CheckRunNotice) => void;
  stop: () => Promise<void>;
  clearAsk: () => void;
  /** A dialog shows the run: it reports the end itself. Returns the way to let go; the last one gone leaves the telling to the store. */
  attach: () => () => void;
  attached: () => boolean;
  /** True once, to whoever tells the run's end first. */
  claimReport: () => boolean;
}

const stores = new WeakMap<CoverageApi, CheckRunStore>();

export function checkRunStore(coverage: CoverageApi, notice: CheckRunNotice): CheckRunStore {
  const known = stores.get(coverage);
  if (known) return known;
  const made = makeStore(coverage, notice);
  stores.set(coverage, made);
  return made;
}

function makeStore(coverage: CoverageApi, first: CheckRunNotice): CheckRunStore {
  let view: CheckRunView = { run: idleRun, model: '', refusedWhy: {} };
  let options: CoverageStartOptions = {};
  let notice = first;
  let requested = new Set<string>();
  let reported = false;
  let attached = 0;
  const listeners = new Set<() => void>();

  const publish = (next: CheckRunView): void => {
    view = next;
    for (const listener of [...listeners]) listener();
  };
  const dispatch = (action: RunAction): void => {
    const run = runReducer(view.run, action);
    if (run === view.run) return;
    publish({ ...view, run });
    start();
    report();
  };

  // Each chapter the reducer has handed out is started once. It holds at most "Chapters at once" of them, and the host allows that many because
  // every start names the same number.
  function start(): void {
    for (const [id, active] of Object.entries(view.run.active)) {
      if (active.phase !== 'starting' || requested.has(id)) continue;
      requested.add(id);
      const mine = requested;
      void coverage.coverageStart(id, options).then(
        (answer) => {
          if (mine !== requested) return;
          if (answer.status === 'asset_required' || answer.status === 'recheck_asset_required') {
            // Nothing started: the run goes back to the form and the dialog asks for the model.
            publish({ ...view, ask: view.ask ?? answer });
            dispatch({ type: 'halt' });
            if (!attached) notice.toast('The check needs a speech model. Open Check recordings to download it.', { tone: 'error' });
            return;
          }
          if (answer.status === 'refused') publish({ ...view, refusedWhy: { ...view.refusedWhy, [id]: answer.reason } });
          dispatch({ type: 'answered', answer, id });
        },
        (error: unknown) => {
          if (mine === requested) dispatch({ type: 'answered', id, answer: { status: 'refused', reason: 'busy', message: describeApiError(error) } });
        },
      );
    }
  }

  // A run that ends with no dialog open is told here; the rows' own words are gone with the form, so a refusal is said too.
  function report(): void {
    const { run } = view;
    if ((run.step !== 'done' && run.step !== 'stopped') || attached || reported) return;
    reported = true;
    const tell = notice;
    void Promise.all(run.finished.map((id) => coverage.coverageResult(id))).then(
      (finished) => {
        if (run.step === 'stopped') tell.toast(stoppedToast(finished.length, run.interrupted));
        else {
          if (finished.length > 0) tell.toast(finishedToast(runTotals(finished)));
          for (const message of Object.values(run.messages)) tell.toast(message, { tone: 'error' });
        }
        tell.ended?.();
      },
      (error: unknown) => tell.toast(describeApiError(error), { tone: 'error' }),
    );
  }

  coverage.subscribeCoverage((state) => {
    if (!state.runId) return;
    if (state.phase === 'running') dispatch({ type: 'progress', runId: state.runId, percent: state.percent, pass: state.pass, activity: state.activity });
    else if (state.phase === 'complete' || state.phase === 'cancelled' || state.phase === 'failed')
      dispatch({ type: 'ended', runId: state.runId, phase: state.phase, message: state.message, activity: state.activity });
  });
  // A page loaded while the host checks follows that run. A background check has its own place on the page.
  coverage.coverageState().then(
    (state) => {
      if (state.phase === 'running' && !state.background && state.runId && state.chapterId) {
        dispatch({ type: 'adopt', id: state.chapterId, runId: state.runId, percent: state.percent, at: Date.now() });
      }
    },
    () => undefined,
  );

  return {
    get: () => view,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    begin: (ids, limit, startOptions, model, telling) => {
      options = startOptions;
      notice = telling;
      requested = new Set();
      reported = false;
      publish({ ...view, model, refusedWhy: {}, ask: undefined });
      dispatch({ type: 'begin', ids, limit, at: Date.now() });
    },
    stop: () => {
      dispatch({ type: 'stop' });
      return coverage.coverageCancel();
    },
    clearAsk: () => publish({ ...view, ask: undefined }),
    attach: () => {
      attached += 1;
      // The page's own progress goes while a dialog shows the run.
      publish({ ...view });
      return () => {
        attached -= 1;
        if (attached) return;
        // A run already told is over: the next dialog starts from the form.
        if (view.run.step === 'done' || view.run.step === 'stopped') publish({ run: idleRun, model: view.model, refusedWhy: {} });
        else publish({ ...view });
      };
    },
    attached: () => attached > 0,
    claimReport: () => {
      if (reported) return false;
      reported = true;
      return true;
    },
  };
}
