import type { CoverageApi, CoverageReason, CoverageStartOptions, CoverageStartResult } from '../../api/contracts/coverage';
import type { SystemApi } from '../../api/contracts/system';
import { describeApiError } from '../../api/errorMessage';
import { idleRun, runReducer, type RunAction, type RunState } from './checkRun';
import { finishedToast, runTotals, stoppedToast } from './checkSelection';

// The narrator's recording check, held outside the Check recordings dialog (#4090, item 8): closing the dialog does not stop it, chapters that wait
// their turn are still started, every page shows its progress, and the dialog shows it again when it is opened. One per coverage port. A page load
// finds the run the host still has; chapters that had not started yet are gone with the page.

/** A start the host held because a model it needs is not installed. */
type ModelAsk = Extract<CoverageStartResult, { status: 'asset_required' | 'recheck_asset_required' }> & {
  /** The chapters that were not checked yet, to start once the model is there, whichever dialog is open by then. */
  ids: readonly string[];
};

interface CheckRunView {
  run: RunState;
  /** The model the run checks with, for the running view; '' when the run was found on the host. */
  model: string;
  /** Why the host refused a chapter's start, by chapter id. */
  refusedWhy: Readonly<Record<string, CoverageReason>>;
  ask?: ModelAsk;
}

/** How a run that ends with no dialog open is told. */
export interface CheckRunNotice {
  toast: (text: string, options?: { tone?: 'error' }) => unknown;
}

export interface CheckRunStore {
  get: () => CheckRunView;
  subscribe: (listener: () => void) => () => void;
  begin: (ids: readonly string[], limit: number, options: CoverageStartOptions, model: string, notice: CheckRunNotice) => void;
  stop: () => Promise<void>;
  /** Adds chapters to the run in progress; `options` are used only by a run found after a reload, which has none of its own. */
  queue: (ids: readonly string[], options?: CoverageStartOptions) => void;
  /** Runs `ended` once, when the run in progress is over, whether or not a dialog shows it by then: for an opener that reads what the check changed. */
  whenEnded: (ended: () => void) => void;
  clearAsk: () => void;
  /** Ends a run that waits for a take without a word: its chapters are another project's. */
  dropWaiting: () => void;
  /** A dialog shows the run: it reports the end itself. Returns the way to let go; the last one gone leaves the telling to the store. */
  attach: () => () => void;
  attached: () => boolean;
  /** Remembers what chapters are called, so the end of a run can name them with no dialog open. */
  learn: (names: Readonly<Record<string, string>>) => void;
  /** The known names of these chapters, in their order. */
  namesOf: (ids: readonly string[]) => string[];
  /** True once, to whoever tells the run's end first. */
  claimReport: () => boolean;
}

const stores = new WeakMap<CoverageApi, CheckRunStore>();

export function checkRunStore(coverage: CoverageApi, system: Pick<SystemApi, 'subscribeProjectAttach'>, notice: CheckRunNotice): CheckRunStore {
  const known = stores.get(coverage);
  if (known) return known;
  const made = makeStore(coverage, notice);
  // Heard by the store, which outlives the shell the picker takes down. A download asked for in one project is not offered in the next, where its
  // chapter ids name other chapters; a switch the host refused changes nothing.
  system.subscribeProjectAttach((state) => {
    if (!state.attached) return;
    made.clearAsk();
    made.dropWaiting();
  });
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
  const names = new Map<string, string>();
  const namesOf = (ids: readonly string[]) => ids.flatMap((id) => names.get(id) ?? []);
  const openers = new Set<() => void>();
  /** Runs seen to be over, so a page load does not follow one that ended while its state was on the way. */
  const over = new Set<string>();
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
    if (run.step === 'done' || run.step === 'stopped') {
      const told = [...openers];
      openers.clear();
      for (const ended of told) ended();
    }
    report();
  };

  // Each chapter the reducer has handed out is started once. It holds at most "Chapters at once" of them, and the host allows that many because
  // every start names the same number.
  function start(): void {
    // A chapter put back in line for a take is no longer asked for, so its turn starts it again.
    if (view.run.waiting) for (const id of view.run.ids.slice(view.run.next)) requested.delete(id);
    for (const [id, active] of Object.entries(view.run.active)) {
      if (active.phase !== 'starting' || requested.has(id)) continue;
      requested.add(id);
      const mine = requested;
      void coverage.coverageStart(id, options).then(
        (answer) => {
          if (mine !== requested) return;
          if (answer.status === 'asset_required' || answer.status === 'recheck_asset_required') {
            // Nothing started: the run goes back to the form and the dialog asks for the model.
            publish({ ...view, ask: view.ask ?? { ...answer, ids: view.run.ids.filter((one) => !view.run.finished.includes(one)) } });
            dispatch({ type: 'halt' });
            if (!attached) notice.toast('The check needs a transcription model. Open Check recordings to download it.', { tone: 'error' });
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
    // Told, so the next dialog starts from the form.
    publish({ ...view, run: idleRun, refusedWhy: {} });
    void Promise.all(run.finished.map((id) => coverage.coverageResult(id))).then(
      (finished) => {
        if (run.step === 'stopped') tell.toast(stoppedToast(finished.length, run.interrupted));
        else {
          if (finished.length > 0) tell.toast(finishedToast(runTotals(finished), namesOf(run.finished)));
          for (const message of Object.values(run.messages)) tell.toast(message, { tone: 'error' });
        }
      },
      (error: unknown) => tell.toast(describeApiError(error), { tone: 'error' }),
    );
  }

  coverage.subscribeCoverage((state) => {
    // The take is over: what waited for it is started again.
    if (state.resume) return dispatch({ type: 'resume' });
    if (!state.runId) return;
    if (state.phase !== 'running') over.add(state.runId);
    // A check cancelled somewhere else (Proof's card, a project closing) stops the whole run: the next chapter must not start over that press.
    if (state.phase === 'cancelled' && !state.forTake && Object.values(view.run.active).some((one) => one.runId === state.runId))
      return dispatch({ type: 'stop' });
    if (state.phase === 'running') dispatch({ type: 'progress', runId: state.runId, percent: state.percent, pass: state.pass, activity: state.activity });
    else if (state.phase === 'complete' || state.phase === 'cancelled' || state.phase === 'failed')
      dispatch({ type: 'ended', runId: state.runId, phase: state.phase, message: state.message, activity: state.activity, forTake: state.forTake });
  });
  // A page loaded while the host checks follows that run. A background check has its own place on the page.
  coverage.coverageState().then(
    (state) => {
      if (state.phase === 'running' && !state.background && state.runId && state.chapterId && !over.has(state.runId)) {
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
    queue: (ids, chosen) => {
      if (chosen && Object.keys(options).length === 0) options = chosen;
      dispatch({ type: 'queue', ids });
    },
    whenEnded: (ended) => {
      if (view.run.step === 'running') openers.add(ended);
    },
    clearAsk: () => {
      if (view.ask) publish({ ...view, ask: undefined });
    },
    dropWaiting: () => {
      if (view.run.waiting) dispatch({ type: 'halt' });
    },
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
    learn: (known) => {
      // A chapter with no title at all has no name to say: its run is counted.
      for (const [id, name] of Object.entries(known)) {
        if (name) names.set(id, name);
        else names.delete(id);
      }
    },
    namesOf,
    claimReport: () => {
      if (reported) return false;
      reported = true;
      return true;
    },
  };
}
