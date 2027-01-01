import { useGuardedNavigate } from '../../studio/drafts/unsavedDrafts';
import { chapterOnScreen } from './onScreenChapter';
import { keepFocusOnRemoval } from '../layout/keepFocusOnRemoval';
import { headingName } from '../../chapterHeading';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CoverageEngines, CoverageResult } from '../../api/contracts/coverage';
import type { WhisperInstallJob } from '../../api/contracts/whisper';
import { describeApiError, readableFailure } from '../../api/errorMessage';
import { UnreadLine } from '../layout/UnreadLine';
import { useAssetInstall } from '../../hooks/useAssetInstall';
import { addressPath } from '../../navigation/address';
import { scriptPath } from '../../navigation/scriptPath';
import { useOverlay } from '../../overlay/OverlayProvider';
import { usePort } from '../../ports/usePort';
import { useCapability } from '../../useCapability';
import { AssetFacts } from '../assets/AssetFacts';
import { AssetInstallPrompt } from '../assets/AssetInstallPrompt';
import { Button } from '../primitives/Button';
import { Checkbox } from '../primitives/Checkbox';
import { useDialogTakeKey } from '../primitives/Dialog';
import { isCreditsChapter } from '../../chapterKinds';
import { CheckResult, ReasonBlock } from './CheckResult';
import {
  audioToCheck,
  checkStateLabel,
  finishedToast,
  formatAudio,
  lastResultSentence,
  recordedChapters,
  runTotals,
  selectedIds,
  stoppedToast,
  unmeasuredNote,
} from './checkSelection';
import { checkRunStore } from './runStore';
import { RunOptions } from './RunOptions';
import { findProblem, startChoices, startOptions } from './runChoices';
import type { RunChoices } from './runChoices';
import { RunningView } from './RunningView';
import { CheckActivityPanel } from './CheckActivityPanel';
import { summarizeActivity } from './activityView';
import { plural } from '../../plural';
import { useReadChaptersWithLines } from '../../studio/useParagraphIds';
import type { ChapterWithLines } from '../../api/contracts/manuscript';
import { SectionLabel } from '../primitives/SectionLabel';

type Loaded = { chapters: ChapterWithLines[]; results: Record<string, CoverageResult>; engines: CoverageEngines };

/** A failed read as the line's sentence: what was not read, and why. */
const unreadSentence = (what: string, error: unknown) => `${what} could not be read: ${readableFailure(error, 'The host gave no reason.')}`;
const named = <T,>(what: string, read: Promise<T>): Promise<T> =>
  read.catch((error: unknown) => {
    throw new Error(unreadSentence(what, error));
  });

/**
 * Check recordings (mock pickups/CheckRecordings.tsx), the app's one recording check: how the check is made (`RunOptions`), the recorded
 * chapters with their check state and last result, the audio to check, and a live run of up to "Chapters at once" chapters (the host runs one
 * check per chapter and allows as many at once as each start names). Every entry, on every page and for one chapter or several, opens it
 * through `openCheckRecordings`, which hands it `preselected`, `onClosed` and `close`.
 *
 * A model the run needs and that is not installed is asked for here, with its facts and the real download (the host holds the start and
 * names the model); a missing larger model can instead be skipped with "Check with <model> only". After a single chapter's run, and from a
 * row's Show result, the dialog shows that chapter's full report (`CheckResult`); a refused chapter's row says why with the fix in place.
 */
export function CheckRecordingsDialog({ preselected, onClosed, close }: { preselected: readonly string[]; onClosed?: () => void; close: () => void }) {
  const readChapters = useReadChaptersWithLines();
  const coverage = usePort('coverage');
  const whisper = usePort('whisper');
  const system = usePort('system');
  const overlay = useOverlay();
  const navigate = useGuardedNavigate();
  const capability = useCapability('review');
  const [loaded, setLoaded] = useState<Loaded>();
  const [loadError, setLoadError] = useState('');
  const [choices, setChoices] = useState<RunChoices>();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(preselected));
  // The run lives outside the dialog (runStore.ts), so it goes on when the dialog is closed and is here again when it is opened.
  const store = checkRunStore(coverage, system, { toast: (text, options) => overlay.toast(text, options) });
  const { run, model: runModel, refusedWhy, ask } = useSyncExternalStore(store.subscribe, store.get);
  useEffect(() => store.attach(), [store]);
  // Refused rows whose cause was fixed in place (a track linked): their block goes.
  const [cleared, setCleared] = useState<ReadonlySet<string>>(() => new Set());
  // The chapter whose full result is shown instead of the form, and why its result could not be read again.
  const [viewing, setViewing] = useState<string>();
  const [viewFailure, setViewFailure] = useState<{ id: string; why: string }>();
  const viewError = viewFailure && viewFailure.id === viewing ? viewFailure.why : '';
  // When the run that produced the shown result ended, so its activity panel's clock stops there.
  const [endedAt, setEndedAt] = useState<number>();

  // However the dialog goes (Cancel, Escape, a finished run), the opener hears once; a run still going tells it again when it ends.
  const closed = useRef(onClosed);
  useEffect(
    () => () => {
      const opener = closed.current;
      if (!opener) return;
      opener();
      store.whenEnded(opener);
    },
    [store],
  );

  // The newest read is the one shown; Retry asks again and leaves the sentence up until it answers.
  const loads = useRef(0);
  const load = useCallback(async () => {
    const mine = ++loads.current;
    try {
      const [allChapters, engines] = await Promise.all([named('The chapters', readChapters()), named('The transcription models', coverage.coverageEngines())]);
      const chapters = recordedChapters(allChapters, preselected);
      const results = Object.fromEntries(
        await Promise.all(chapters.map(async (chapter) => [chapter.id, await named('The result', coverage.coverageResult(chapter.id))] as const)),
      );
      if (mine !== loads.current) return;
      store.learn(Object.fromEntries(allChapters.map((chapter) => [chapter.id, headingName(chapter)])));
      setLoaded({ chapters, results, engines });
      setLoadError('');
      setChoices((current) => current ?? startChoices(engines));
      // Opened with no chapter in mind (Proof's all chapters): the chapters whose check is not up to date, the rule every page's own list uses.
      setTicked((current) =>
        current.size === 0
          ? new Set(chapters.filter((chapter) => results[chapter.id]?.state !== 'current').map((chapter) => chapter.id))
          : new Set([...current].filter((id) => chapters.some((chapter) => chapter.id === id))),
      );
    } catch (error) {
      if (mine === loads.current) setLoadError(readableFailure(error, 'The host gave no reason.'));
    }
  }, [readChapters, coverage, preselected, store]);
  useEffect(() => {
    void load();
    return () => {
      loads.current += 1;
    };
  }, [load]);

  // A finished or stopped run reports from the stored results, not from the run. It closes unless a chapter was refused: the host's words stay in its row.
  useEffect(() => {
    if ((run.step !== 'done' && run.step !== 'stopped') || !store.claimReport()) return;
    void (async () => {
      // One chapter checked: its full result, in place of the form, which says more than a message would.
      const single = run.step === 'done' && run.ids.length === 1 && run.finished.length === 1;
      let finished: CoverageResult[];
      try {
        finished = await Promise.all(run.finished.map((id) => coverage.coverageResult(id)));
      } catch (error) {
        const why = unreadSentence('The result', error);
        if (!single) return setLoadError(why);
        setEndedAt(Date.now());
        setViewing(run.finished[0]);
        setViewFailure({ id: run.finished[0], why });
        return;
      }
      const merged = (current: Loaded | undefined) =>
        current && { ...current, results: { ...current.results, ...Object.fromEntries(run.finished.map((id, i) => [id, finished[i]])) } };
      if (single) {
        setLoaded(merged);
        setEndedAt(Date.now());
        setViewing(run.finished[0]);
        return;
      }
      if (run.step === 'stopped') overlay.toast(stoppedToast(finished.length, run.interrupted));
      // A run whose every chapter was refused checked nothing: the rows say why, so no "Checked 0 chapters" says it again.
      else if (finished.length > 0 || Object.keys(run.messages).length === 0) overlay.toast(finishedToast(runTotals(finished), store.namesOf(run.finished)));
      if (run.step === 'stopped' || Object.keys(run.messages).length === 0) close();
      else setLoaded(merged);
    })();
  }, [store, run.step, run.ids, run.finished, run.messages, run.interrupted, coverage, overlay, close]);

  const choicesRef = useRef(choices);
  choicesRef.current = choices;
  const enginesRef = useRef(loaded?.engines);
  enginesRef.current = loaded?.engines;
  const begin = useCallback(
    (runIds: readonly string[]) => {
      const chosen = choicesRef.current;
      if (!chosen) return;
      setCleared(new Set());
      setViewing(undefined);
      const label = enginesRef.current?.engines.find((candidate) => candidate.id === chosen.model)?.label ?? chosen.model;
      store.begin(runIds, chosen.chapters, startOptions(chosen), label, { toast: (text, options) => overlay.toast(text, options) });
    },
    [store, overlay],
  );

  // The chapters a held start was for, kept while the download runs (the ask is cleared as it ends).
  const askedIds = useRef<readonly string[]>([]);
  if (ask) askedIds.current = ask.ids;

  // The model's download, asked for when a start was held for it; once installed, the same chapters start again.
  const install = useAssetInstall<WhisperInstallJob>({
    start: () => (ask ? whisper.whisperInstall(ask.model.id) : Promise.reject(new Error('Check a recording first.'))),
    state: (jobId) => whisper.whisperInstallState(jobId),
    cancel: (jobId) => whisper.whisperInstallCancel(jobId),
    onSuccess: async () => {
      store.clearAsk();
      overlay.toast('Transcription model installed.');
      // The installed model's line drops its "not installed"; a failed read keeps the old list, and the run starts either way.
      const engines = await coverage.coverageEngines().catch(() => undefined);
      if (engines) setLoaded((current) => current && { ...current, engines });
      begin(askedIds.current);
    },
  });

  const reload = useCallback(
    async (id: string) => {
      try {
        const result = await coverage.coverageResult(id);
        setLoaded((current) => current && { ...current, results: { ...current.results, [id]: result } });
        setViewFailure(undefined);
      } catch (error) {
        setViewFailure({ id, why: unreadSentence('The result', error) });
      }
    },
    [coverage],
  );

  const running = run.step === 'running';

  const stop = useCallback(() => {
    void store.stop().catch((error: unknown) => overlay.toast(describeApiError(error), { tone: 'error' }));
  }, [store, overlay]);
  // Closing ends nothing while a check runs or its result is shown, so the dialog is only showing it then: Escape closes it as X does, and in the Booth a
  // take key closes it and acts, a run that ends under a take included.
  useDialogTakeKey(running || viewing ? 'close' : undefined);

  const chapters = useMemo(() => loaded?.chapters ?? [], [loaded]);
  const model = choices?.model ?? '';
  const engine = loaded?.engines.engines.find((candidate) => candidate.id === model);
  // A model that is not installed does not stop Check: the start asks to download it.
  const blocker = loaded && choices ? findProblem(choices, loaded.engines) : undefined;
  const blocked = !!blocker && !blocker.needsInstall;
  const ids = useMemo(() => selectedIds(chapters, ticked), [chapters, ticked]);
  const audio = audioToCheck(chapters, ticked);
  const note = unmeasuredNote(audio.unmeasured);
  const blockedByDaw = !capability.available && !!capability.message;

  // In a short window the dialog body is one scroll area that stays mounted across the form, the running view and a result, so each view starts at its top
  // rather than where the last one was scrolled to (a Stop button or a verdict out of sight above the dialog).
  const view = running ? 'running' : (viewing ?? 'form');
  useEffect(() => {
    // This dialog's own body, not that of a confirm or prompt open over it.
    const mine = [...document.querySelectorAll('[role=dialog]')].find((dialog) => dialog.querySelector('h2')?.textContent === 'Check recordings');
    const scroller = mine?.querySelector('[data-dialog-content]')?.parentElement;
    if (scroller) scroller.scrollTop = 0;
  }, [view]);
  // In a short window a long result view starts with its unread line under the sticky footer (#4963).
  useEffect(() => {
    if (viewError) document.querySelector('[role=dialog] [data-unread-line] button')?.scrollIntoView?.({ block: 'nearest' });
  }, [view, viewError]);

  // Not read yet, or not read: the line stands where the result or the list would, with its Retry once a read failed.
  if (loadError || !loaded || !choices) return <UnreadLine failed={!!loadError} reading="Loading…" unread={loadError} retry={load} />;
  if (running) {
    // Chapters this dialog was opened for that the run does not have (another check is going on): offered to wait their turn.
    const others = chapters.filter((chapter) => preselected.includes(chapter.id) && !run.ids.includes(chapter.id));
    return (
      <RunningView
        chapters={chapters}
        run={run}
        model={runModel}
        onStop={stop}
        others={others}
        onQueue={() =>
          store.queue(
            others.map((c) => c.id),
            choices ? startOptions(choices) : undefined,
          )
        }
      />
    );
  }

  const firstLabel = engine?.label ?? model;
  const prompt = ask ? (
    <AssetInstallPrompt
      ask={
        ask.status === 'asset_required'
          ? {
              title: 'Download the transcription model?',
              body: `The ${ask.model.displayName} model is needed to transcribe these recordings. It is downloaded once and kept on this computer.`,
              confirmLabel: 'Download model',
            }
          : {
              title: 'Download the larger model?',
              body: `The ${ask.model.displayName} model looks again at what the first model (${firstLabel}) reports missing or unsure. It is downloaded once and kept on this computer.`,
              confirmLabel: 'Download model',
              alternative: {
                label: `Check with ${firstLabel} only`,
                action: () => {
                  store.clearAsk();
                  install.reset();
                  setChoices((current) => current && { ...current, recheck: false });
                  if (choicesRef.current) choicesRef.current = { ...choicesRef.current, recheck: false };
                  begin(askedIds.current);
                },
              },
            }
      }
      workTitle="Downloading the transcription model"
      install={install}
      dismiss={() => {
        store.clearAsk();
        install.reset();
      }}
    >
      <AssetFacts
        label="Model"
        name={ask.model.displayName}
        version={ask.model.version}
        publisher={ask.model.publisher}
        license={ask.model.license}
        licenseUrl={ask.model.licenseUrl}
        modelCardUrl={ask.model.modelCardUrl}
        provenanceUrl={ask.model.provenanceUrl}
        downloadSize={ask.downloadSize}
        diskSize={ask.diskSize}
        installPath={ask.installPath}
      />
    </AssetInstallPrompt>
  ) : null;

  const shown = viewing ? chapters.find((chapter) => chapter.id === viewing) : undefined;
  if (shown) {
    const result = loaded.results[shown.id];
    const checked = result?.state === 'current' || result?.state === 'stale';
    const credits = isCreditsChapter(shown);
    // The dialog closes only once the move goes ahead: Cancel on the unsaved question leaves the narrator where they were, with the dialog open (#3400 E6).
    const leave = (path: string) => navigate(path, { after: close });
    return (
      <div className="flex max-h-[calc(80dvh-7rem)] min-h-0 flex-col gap-3 [@media(max-height:36rem)]:max-h-none [@media(max-height:36rem)]:[&_:is(a,button,input,select,summary,[tabindex])]:scroll-mb-14">
        <div className="scroll-y-edges flex min-h-0 flex-1 [scrollbar-gutter:auto] flex-col gap-3 overflow-y-auto [@media(max-height:36rem)]:overflow-visible">
          <h3 className="m-0 text-sm font-semibold">{headingName(shown)}</h3>
          {run.seen[shown.id] && endedAt !== undefined ? (
            <CheckActivityPanel
              view={summarizeActivity([{ activity: run.seen[shown.id], running: false }])}
              percent={100}
              startedAt={run.startedAt}
              ticking={false}
              now={() => endedAt}
            />
          ) : null}
          <CheckResult
            chapter={shown}
            result={result}
            loadError={viewError}
            retry={() => reload(shown.id)}
            // The credits have no paragraphs: a result's paragraph link opens their Script credits entry. Editing opens them like any chapter.
            goToParagraph={(index) => leave(credits ? scriptPath(shown.id) : scriptPath(shown.id, index))}
            // The chapter Editing already shows has nothing to open: Done closes (#4090 item 11).
            openWorkspace={shown.id === chapterOnScreen() ? undefined : () => leave(addressPath({ page: 'editing', chapter: shown.id }))}
            onNavigate={close}
            recheck={blocked || blockedByDaw ? undefined : () => begin([shown.id])}
            actions={
              <Button ref={keepFocusOnRemoval} data-starts disabled={blocked || blockedByDaw} onClick={() => begin([shown.id])}>
                {checked ? 'Check again' : 'Check recording'}
              </Button>
            }
          />
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 [@media(max-height:36rem)]:sticky [@media(max-height:36rem)]:bottom-0 [@media(max-height:36rem)]:bg-[var(--surface)] [@media(max-height:36rem)]:pt-2">
          <Button ref={keepFocusOnRemoval} data-retry-home variant="secondary" onClick={() => setViewing(undefined)}>
            Back to chapters
          </Button>
          <Button variant="primary" onClick={close}>
            Done
          </Button>
        </div>
        {prompt}
      </div>
    );
  }

  const change = (patch: Partial<RunChoices>) => setChoices((current) => current && { ...current, ...patch });
  const label = `Check ${plural(ids.length, 'chapter')}`;
  const toggle = (id: string, on: boolean) =>
    setTicked((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  // The dialog's 80dvh less its header and the body's padding (6.75rem) and its border: one scroll area for the form, the footer always shown.
  return (
    <div className="flex max-h-[calc(80dvh-7rem)] min-h-0 flex-col gap-3 [@media(max-height:36rem)]:max-h-none [@media(max-height:36rem)]:[&_:is(a,button,input,select,summary,[tabindex])]:scroll-mb-14">
      <div className="scroll-y-edges flex min-h-0 flex-1 [scrollbar-gutter:auto] flex-col gap-4 overflow-y-auto [@media(max-height:36rem)]:overflow-visible">
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3">
            <RunOptions engines={loaded.engines} choices={choices} onChange={change} />
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center gap-2">
              <SectionLabel className="flex-1">Chapters</SectionLabel>
              <Button variant="ghost" size="sm" onClick={() => setTicked(new Set(chapters.map((chapter) => chapter.id)))}>
                All
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setTicked(new Set())}>
                None
              </Button>
            </div>
            {chapters.length === 0 ? (
              <p className="m-0 text-[var(--text-muted)]">No chapter has a recording to check yet.</p>
            ) : (
              // No scroller of its own: the dialog's one scroll area holds it (alignment audit XPF-2).
              <ul data-retry-home className="m-0 flex list-none flex-col gap-2 p-0">
                {chapters.map((chapter) => {
                  const result = loaded.results[chapter.id];
                  const last = lastResultSentence(result);
                  const refused = cleared.has(chapter.id) ? undefined : run.messages[chapter.id];
                  const why = refusedWhy[chapter.id];
                  const hasResult = !!result && (result.state !== 'never' || result.reasons.length > 0);
                  return (
                    <li key={chapter.id} className="flex flex-col gap-1">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <Checkbox checked={ticked.has(chapter.id)} onChange={(on) => toggle(chapter.id, on)}>
                            <span className="block">{headingName(chapter)}</span>
                            <span className="block text-[var(--text-muted)]">{checkStateLabel(result)}</span>
                            {last ? <span className="block text-[var(--text-muted)]">{last}</span> : null}
                          </Checkbox>
                        </div>
                        {hasResult ? (
                          <Button
                            ref={keepFocusOnRemoval}
                            variant="ghost"
                            size="sm"
                            aria-label={`Show result: ${headingName(chapter)}`}
                            onClick={() => setViewing(chapter.id)}
                          >
                            Show result
                          </Button>
                        ) : null}
                      </div>
                      {refused && why ? (
                        <div className="pl-6">
                          <ReasonBlock
                            tone="alert"
                            title="The recording could not be checked"
                            reasons={[why]}
                            detail={refused}
                            chapter={chapter}
                            onNavigate={close}
                            onLinked={async () => {
                              setCleared((current) => new Set([...current, chapter.id]));
                              await reload(chapter.id);
                            }}
                          />
                        </div>
                      ) : refused ? (
                        <p role="alert" className="m-0 pl-6 text-[var(--danger-text)]">
                          {refused}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
      <div className="shrink-0 border-t border-[var(--border)] pt-3">
        <dl className="m-0 flex items-baseline justify-between gap-3">
          {/* The form's one label style (alignment audit XPF-20). */}
          <SectionLabel as="dt">Audio to check</SectionLabel>
          <dd className="m-0 font-mono">{audio.seconds === 0 && audio.unmeasured > 0 ? 'Not measured' : formatAudio(audio.seconds)}</dd>
        </dl>
        {note ? <p className="m-0 mt-1 text-sm text-[var(--text-muted)]">{note}</p> : null}
        <p className="m-0 mt-1 text-sm text-[var(--text-muted)]">Skipped, changed or unclear lines become pickups.</p>
      </div>
      {/* Cancel and Check on one row at the right at every width (alignment audit XPF-19). */}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 [@media(max-height:36rem)]:sticky [@media(max-height:36rem)]:bottom-0 [@media(max-height:36rem)]:bg-[var(--surface)] [@media(max-height:36rem)]:pt-2">
        <Button variant="secondary" onClick={close}>
          Cancel
        </Button>
        <Button ref={keepFocusOnRemoval} data-starts variant="primary" disabled={ids.length === 0 || blocked || blockedByDaw} onClick={() => begin(ids)}>
          {label}
        </Button>
      </div>
      {blockedByDaw ? (
        <p role="status" className="m-0 text-[var(--text-muted)]">
          {capability.message}
        </p>
      ) : null}
      {prompt}
    </div>
  );
}
