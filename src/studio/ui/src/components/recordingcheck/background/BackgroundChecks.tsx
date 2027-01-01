import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ChapterSyncState } from '../../../api/contracts/chapterSync';
import type { CoverageState } from '../../../api/contracts/coverage';
import { describeApiError } from '../../../api/errorMessage';
import { overlay } from '../../../overlay/overlayService';
import { handFocusToPage } from '../../primitives/focusReturn';
import { usePort } from '../../../ports/usePort';
import { BackgroundCheckStatus, cornerFor } from './BackgroundCheckStatus';
import { BackgroundChecksNotice } from './BackgroundChecksNotice';
import { needsNotice, startedToast } from './backgroundCheckText';
import { overallPercent } from '../checkRun';
import { openCheckRecordings } from '../openCheckRecordings';
import { checkRunStore } from '../runStore';

const TOOL = 'RecordingCoverage';
/** How long "Background checks done" stays once nothing runs or waits. */
const DONE_MS = 8_000;

/** A chapter's title from the chapter sync rows, or a plain word when the rows have not arrived. */
function titleIn(titles: ReadonlyMap<string, string>, chapterId: string | undefined): string {
  return (chapterId && titles.get(chapterId)) || 'a chapter';
}

/**
 * Background recording checks, app-wide (#2251): the first-time notice before the host checks anything on its own, a toast when
 * a background check starts (`job:ended` already says when it ends), and the progress that stays on screen whatever page the
 * narrator is on, with Pause and Cancel. `chapterSync` is App's one `chaptersync:state` subscription.
 */
export function BackgroundChecks({
  chapterSync,
  chipInto,
}: {
  chapterSync: ChapterSyncState | undefined;
  /** The header's slot for the chip (BackgroundCheckStatus). */
  chipInto?: HTMLElement | null;
}) {
  const coverage = usePort('coverage');
  const system = usePort('system');
  const [running, setRunning] = useState<CoverageState>();
  const [answering, setAnswering] = useState<'allow' | 'later' | null>(null);
  /* The notice's answer is saved: it closes on that, not on the host's next report of its state, which can be a while (#4395). */
  const [answered, setAnswered] = useState(false);
  const [paused, setPaused] = useState(false);
  // Chapters background checks finished since the corner was last empty, and whether the "done" line is still showing.
  const [done, setDone] = useState(0);
  const [finished, setFinished] = useState(false);
  const announced = useRef(new Set<string>());
  const background = chapterSync?.background;
  const backgroundRef = useRef(background);
  backgroundRef.current = background;
  const titles = useRef(new Map<string, string>());
  for (const row of chapterSync?.chapters ?? []) titles.current.set(row.chapterId, row.chapterTitle);
  const titleOf = (chapterId: string | undefined) => titleIn(titles.current, chapterId);

  // The narrator's own check: shown here while no dialog shows it (runStore.ts).
  const store = checkRunStore(coverage, system, { toast: (text, options) => overlay.toast(text, options) });
  const { run, model } = useSyncExternalStore(store.subscribe, store.get);
  const mine = run.step === 'running' && !store.attached() ? run : undefined;
  const checking = mine ? Object.keys(mine.active) : [];
  // Said once as the dialog is closed mid-run (or a run is found after a reload): the chip alone would be silent to a screen reader.
  const [said, setSaid] = useState('');
  const goingOn = !!mine;
  useEffect(() => {
    setSaid(goingOn ? 'The recording check goes on. Its progress stays on screen.' : '');
  }, [goingOn]);

  useEffect(() => {
    let active = true;
    const apply = (state: CoverageState) => {
      if (!active) return;
      const mine = state.background === true && state.phase === 'running';
      setRunning((current) => (mine ? state : current?.runId === state.runId || !state.runId ? undefined : current));
      if (state.background === true && state.phase === 'complete' && state.runId && announced.current.has(state.runId)) {
        announced.current.delete(state.runId);
        setDone((count) => count + 1);
        setFinished(true);
      }
      if (mine && state.runId && !announced.current.has(state.runId)) {
        announced.current.add(state.runId);
        overlay.toast(startedToast(titleIn(titles.current, state.chapterId), state, backgroundRef.current));
      }
    };
    const unsubscribe = coverage.subscribeCoverage(apply);
    // A failed seed leaves the pill on what the events say next.
    coverage.coverageState().then(apply, () => undefined);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [coverage]);

  // The "done" line stays for a few seconds once nothing runs or waits, then the count starts again.
  const idle = !running && !(background && background.enabled && background.queued > 0);
  useEffect(() => {
    if (!finished || !idle) return;
    const clear = window.setTimeout(() => {
      setFinished(false);
      setDone(0);
    }, DONE_MS);
    return () => window.clearTimeout(clear);
  }, [finished, idle]);
  // Paused ends when checks are turned on again anywhere (Settings, the toast's Resume): once the host has said off, an on clears it.
  const offSeen = useRef(false);
  useEffect(() => {
    if (!paused) offSeen.current = false;
    else if (background?.enabled === false) offSeen.current = true;
    else if (background?.enabled && offSeen.current) setPaused(false);
  }, [background?.enabled, paused]);

  const save = (values: Record<string, string | null>) => system.saveSettings(TOOL, 'global', values);
  // The host layers a project's own value over Global, so Pause and Resume clear it too, or the toast would say what the host ignores.
  const saveOnOff = async (value: string | null) => {
    await save({ background_checks: value });
    const project = await system.settingsForScope('project').then(
      (fields) => fields[TOOL]?.find((field) => field.key === 'background_checks'),
      () => undefined,
    );
    if (project?.isSet) await system.saveSettings(TOOL, 'project', { background_checks: null });
  };
  const answer = (allow: boolean) => {
    setAnswering(allow ? 'allow' : 'later');
    void save(allow ? { background_checks_confirmed: 'true' } : { background_checks_confirmed: 'true', background_checks: 'false' })
      .then(() => {
        setAnswered(true);
        if (!allow) overlay.toast('Background checks are off. Turn them on in Settings › Speech to text › Background checks.');
      })
      .catch((error) => overlay.toast(describeApiError(error), { tone: 'error' }))
      .finally(() => setAnswering(null));
  };
  const resume = () =>
    void saveOnOff(null)
      .then(() => {
        setPaused(false);
        overlay.toast('Background checks resumed.');
      })
      .catch((error) => overlay.toast(describeApiError(error), { tone: 'error' }));
  const pause = () => {
    const wasRunning = running;
    void saveOnOff('false')
      .then(() => setPaused(true))
      .then(() => (wasRunning ? coverage.coverageCancel() : undefined))
      .then(() =>
        overlay.toast(wasRunning ? 'Background checks paused. The audio already checked is kept.' : 'Background checks paused.', {
          action: { label: 'Resume', onAction: resume },
        }),
      )
      .catch((error) => overlay.toast(describeApiError(error), { tone: 'error' }));
  };
  const cancel = () => {
    handFocusToPage();
    void coverage
      .coverageCancel()
      .then(() => overlay.toast('Background check cancelled. It starts again when the chapter changes.'))
      .catch((error) => overlay.toast(describeApiError(error), { tone: 'error' }));
  };

  return (
    <>
      <span role="status" className="sr-only">
        {said}
      </span>
      <BackgroundCheckStatus
        background={background}
        corner={
          mine
            ? {
                kind: 'mine',
                percent: overallPercent(mine),
                waiting: mine.waiting,
                headline: mine.waiting ? 'Waits for your take' : `Checking ${checking.map(titleOf).join(', ') || 'recordings'}`,
                detail: [mine.ids.length > 1 ? `${mine.finished.length} of ${mine.ids.length} checked` : '', model ? `with ${model}` : '']
                  .filter(Boolean)
                  .join(' · '),
              }
            : cornerFor({ background, running, title: titleOf(running?.chapterId), done, finished, paused })
        }
        onShow={() => openCheckRecordings(run.ids)}
        onStop={() => {
          // The chip goes with the run: the keyboard is left on the page, not on nothing.
          handFocusToPage();
          void store.stop().catch((error) => overlay.toast(describeApiError(error), { tone: 'error' }));
        }}
        onPause={pause}
        onCancel={cancel}
        onResume={resume}
        chipInto={chipInto}
      />
      {background && needsNotice(background) && !answered && !chapterSync?.ask && (
        <BackgroundChecksNotice background={background} answering={answering} onAllow={() => answer(true)} onNotNow={() => answer(false)} />
      )}
    </>
  );
}
