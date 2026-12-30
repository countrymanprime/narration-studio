import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { DawKind } from '../../api/contracts/daw';
import type { DawClient } from '../../ports/daw';
import { LEAVE_WAIT_MS } from '../booth/leave/useBoothLeaveGuard';
import { apiErrorMessage } from '../../api/errorMessage';
import { logUi } from '../../api/uiLog';
import { useIsRecording } from '../../daw/useIsRecording';
import { useOverlay } from '../../overlay/OverlayProvider';
import { usePort } from '../../ports/usePort';
import { isSameProject } from '../../projectFolder';
import { recorderName, recorderNameCapital } from '../../studio/dawNames';
import { useJournal } from '../../studio/StudioProvider';
import type { TeleprompterState } from '../../types';
import { within } from '../../within';
import { leftTakeChapter, NOT_OURS, startedTake, stopLeftTake, useLeftTake, type LeftTakeStopped } from '../booth/record/useRecordControl';
import { recordedTakeCommand } from '../booth/record/takeCommand';
import { takeLeftLines, useLeftLinesAfterTake } from '../booth/suspected/leftTakeLines';
import type { SuspectedFlag } from '../booth/suspected/suspectedLinesModel';
import { useSuspectedPickups, type SuspectedTake } from '../booth/suspected/useSuspectedPickups';
import { NOT_OUR_RECORDING, TAKE_SAVED, takeUndone } from '../booth/record/takeWords';
import { LISTENING_STILL_OPEN } from '../booth/toastSentences';
import { ACTIVE_PHASES, listeningStopOut, subscribeListeningStops } from '../booth/useTeleprompterSession';
import { HeaderChip } from '../primitives/HeaderChip';
import { IconButton } from '../primitives/IconButton';
import { TooltipTarget } from '../primitives/Tooltip';
import { isActivePath } from './railPages';

/** How long the host is given to say the listening session ended: above its 8 s grace, as the Booth's own stop. */
const MIC_STOP_MS = 12_000;
/** The topic of the mark's own "did not stop" message: gone once a stop works, a new press goes out or nothing runs any more. */
const STOP_FAILED_TOPIC = 'running-mark-stop-failed';

type Running = 'recording' | 'listening';
const NO_FLAGS: readonly SuspectedFlag[] = [];
// The mark's own stop, held outside the component: the header unmounts for the Booth and the project picker while a stop is still out, and a
// stop must not be forgotten or sent twice for it (#4533). `micStuck`: the mark's stop of the listening failed, so the session is shown whatever phase it is in.
type Stop = { busy?: Running; micStuck: boolean };
let stopState: Stop = { micStuck: false };
const stopListeners = new Set<() => void>();
const setStop = (next: Partial<Stop>): void => {
  stopState = { ...stopState, ...next };
  stopListeners.forEach((listener) => listener());
};
const subscribeStop = (listener: () => void): (() => void) => {
  stopListeners.add(listener);
  return () => void stopListeners.delete(listener);
};
const readStop = (): Stop => stopState;
// How the header saves a take it stopped; a window close stops one through it too, so it is saved with its Undo.
let saveStopped: ((stopped: LeftTakeStopped, chapterId: string | undefined) => Promise<unknown>) | undefined;
/** Stops the take for a window close as the header's Stop does; answers the DAW's word, undefined when it gave none in time. */
export async function stopLeftTakeAndSave(daw: DawClient): Promise<Awaited<ReturnType<DawClient['recordStop']>> | undefined> {
  const chapterId = leftTakeChapter();
  let answer: Awaited<ReturnType<DawClient['recordStop']>> | undefined;
  const heard = { ...daw, recordStop: (dawTake?: boolean) => daw.recordStop(dawTake).then((result) => (answer = result)) };
  const stopped = await stopLeftTake(heard, (late) => void saveStopped?.(late, chapterId));
  if (stopped && stopped !== NOT_OURS && saveStopped) await within(saveStopped(stopped, chapterId), LEAVE_WAIT_MS);
  return answer;
}
// The project now open, outside the component too: a stop may answer after the header that sent it has gone to the picker and come back in another one.
let openFolder = '';
/** For tests that share the module. */
export const forgetRunningStop = (): void => {
  stopState = { micStuck: false };
};

/** Whether the host runs (or is starting) a listening session that no stop is out for. */
function useListening(micStuck: boolean): boolean {
  const api = usePort('teleprompter');
  const [phase, setPhase] = useState<TeleprompterState['phase']>('idle');
  useEffect(() => {
    let pushed = false;
    const off = api.subscribeTeleprompterState((state) => {
      pushed = true;
      setPhase(state.phase);
      if (!ACTIVE_PHASES.includes(state.phase)) setStop({ micStuck: false });
    });
    void api
      .teleprompterState()
      .then((state) => pushed || setPhase(state.phase))
      .catch(() => {});
    return off;
  }, [api]);
  // A Booth's stop that is still out has not failed yet, and 'stopping' is the host's side of the same thing: every ordinary way out passes through both.
  const beingStopped = useSyncExternalStore(subscribeListeningStops, listeningStopOut);
  if (micStuck) return ACTIVE_PHASES.includes(phase);
  return !beingStopped && (phase === 'starting' || phase === 'running');
}

/**
 * The header's one mark for what still runs that no page owns (#4533, #3409): a take this app started that the DAW still records, else a listening
 * session left open. The Booth and the Companion show their own, so it is not drawn there.
 */
export function RunningMark({
  pathname,
  daw,
  projectFolder,
  chapterTitle,
  onOpenBooth,
}: {
  pathname: string;
  daw: DawKind | undefined;
  projectFolder: string;
  chapterTitle: (chapterId: string | undefined) => string;
  onOpenBooth: () => void;
}) {
  const api = usePort('teleprompter');
  const port = usePort('daw');
  const system = usePort('system');
  const journal = useJournal();
  const overlay = useOverlay();
  const leftTake = useLeftTake();
  const dawRecords = useIsRecording();
  const { busy, micStuck } = useSyncExternalStore(subscribeStop, readStop);
  const listening = useListening(micStuck);
  useEffect(() => {
    openFolder = projectFolder;
  }, [projectFolder]);
  const owned = isActivePath(pathname, '/booth') || isActivePath(pathname, '/companion');
  const running = leftTake && dawRecords ? 'recording' : listening ? 'listening' : undefined;
  const shown = owned ? undefined : (busy ?? running);
  const said = shown === 'recording' ? `${recorderNameCapital(daw)} is still recording` : shown ? 'Microphone on' : '';
  // Set after the region is on the page, so a mark that is there as the header mounts is announced too.
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => setAnnouncement(said), [said]);
  // The message is about what ran when the stop failed: it goes when that changes.
  useEffect(() => (running ? () => overlay.dismissTopic(STOP_FAILED_TOPIC) : undefined), [overlay, running]);

  // The lines flagged before the Booth was left go on Pickups as after a plain Stop (#4560): the chapter and flags of this hook are unused for held lines.
  const suspected = useSuspectedPickups({ chapterId: '', flags: NO_FLAGS });
  const addLeft = (left: readonly SuspectedFlag[], take: Partial<SuspectedTake> = {}) =>
    suspected.takeStopped({ paragraphIds: new Set(), left, survivesMoves: 1, ...take });
  useLeftLinesAfterTake(projectFolder, busy === 'recording' || isActivePath(pathname, '/booth'), (left) => void addLeft(left));

  const saved = async ({ result, project }: LeftTakeStopped, chapterId: string | undefined) => {
    // Taken before any wait: this stop is the one that says them.
    const left = takeLeftLines(openFolder);
    overlay.dismissTopic(STOP_FAILED_TOPIC);
    // A take of another project has no place in this one's history: it is kept, with no Undo here.
    const here = project === undefined || isSameProject(project, openFolder);
    const done = here && result.undoSteps > 0 ? await journal.act(recordedTakeCommand({ daw: port, result, title: chapterTitle(chapterId) })) : undefined;
    const entry = done?.ok ? done.value.id : undefined;
    const undo = entry === undefined ? {} : { entry, undoTake: () => journal.undo(entry), title: chapterTitle(chapterId) };
    // One message for the take and its lines; with none to add, the take's own.
    if (left.length > 0 && (await addLeft(left, undo)) > 0) return;
    if (entry === undefined) overlay.toast(TAKE_SAVED);
    else overlay.toastUndo(TAKE_SAVED, () => journal.undo(entry), { entry, survivesMoves: 1, undone: takeUndone(chapterTitle(chapterId)) });
  };
  useEffect(() => {
    saveStopped = saved;
  });
  const stopRecording = async (chapterId: string | undefined): Promise<void> => {
    endedMeanwhile.current = null;
    const stopped = await stopLeftTake(port, (late) => void saved(late, chapterId));
    // The DAW's own Stop got there first: the take ended, so it is saved, whatever this Stop was answered.
    const byDaw = endedMeanwhile.current;
    if (byDaw !== null && (stopped === null || stopped === NOT_OURS))
      return saved({ result: { ok: true, changed: true, message: '', undoSteps: byDaw }, project: startedTake().project }, chapterId);
    // No topic: the mark goes with this answer, and the message stays.
    if (stopped === NOT_OURS) return overlay.toast(NOT_OUR_RECORDING(recorderNameCapital(daw), recorderName(daw)), { tone: 'error' });
    if (stopped) return saved(stopped, chapterId);
    const otherProject = await system.bootstrap().then(
      (boot) => boot.dawFileLinked === true && boot.dawReachable === true && boot.dawProjectMatches === false,
      () => false,
    );
    const why = otherProject ? ': it has another project open' : '';
    overlay.toast(`${recorderNameCapital(daw)} did not stop${why}. Stop it in ${recorderName(daw)}.`, { tone: 'error', topic: STOP_FAILED_TOPIC });
  };
  // The DAW's own Stop ended a take no Booth is on screen to hear (#4637): the entry and the message the mark's own Stop makes. The Booth hears its own.
  const endedMeanwhile = useRef<number | null>(null);
  const ended = useRef<(undoSteps: number) => void>(() => undefined);
  ended.current = (undoSteps) => {
    if (isActivePath(pathname, '/booth')) return;
    // While the mark's own Stop is out its answer says what happened; this is kept for a Stop that answers it stopped nothing.
    if (stopState.busy === 'recording') return void (endedMeanwhile.current = undoSteps);
    const take = startedTake();
    void saved({ result: { ok: true, changed: true, message: '', undoSteps }, project: take.project }, take.chapterId);
  };
  useEffect(() => port.subscribeRecordEnded?.((undoSteps) => ended.current(undoSteps)), [port]);
  const stopListening = async (): Promise<void> => {
    let off = () => {};
    const ended = new Promise<void>((resolve) => {
      off = api.subscribeTeleprompterState((state) => {
        if (!ACTIVE_PHASES.includes(state.phase)) resolve();
      });
    });
    // The session's end is the answer, whether or not the call has returned: only a refusal or a session still open counts.
    const answered = await within(Promise.race([ended, api.teleprompterStop().then(() => ended)]), MIC_STOP_MS).catch(
      (reason: unknown) => void logUi('ui.record', `The host refused to stop the listening session: ${apiErrorMessage(reason)}`),
    );
    off();
    if (answered) return;
    setStop({ micStuck: true });
    overlay.toast(LISTENING_STILL_OPEN, { tone: 'error', topic: STOP_FAILED_TOPIC });
  };
  // The mark goes with its buttons, however it went: a keyboard user on one of them lands on the DAW chip beside it.
  const keepFocus = useCallback((node: HTMLDivElement) => {
    return () => {
      if (node.contains(document.activeElement)) queueMicrotask(() => document.querySelector<HTMLElement>('[data-engine-chip] button')?.focus());
    };
  }, []);
  const stop = async () => {
    if (stopState.busy || !shown) return;
    setStop({ busy: shown });
    overlay.dismissTopic(STOP_FAILED_TOPIC);
    try {
      await (shown === 'recording' ? stopRecording(leftTakeChapter()) : stopListening());
    } finally {
      setStop({ busy: undefined });
    }
  };

  const name = shown === 'recording' ? `${recorderNameCapital(daw)} is recording` : 'Microphone on';
  return (
    <>
      <div role="status" aria-label="Still running" className="sr-only">
        {announcement}
      </div>
      {shown && (
        <div ref={keepFocus} data-running-mark className="flex flex-none items-center gap-1.5">
          <TooltipTarget text="Open the Booth">
            {/* Below `sm` the chip keeps its dot alone, so the project name keeps its place; the name stays on the button. */}
            <HeaderChip
              tone={shown === 'recording' ? 'rec' : 'listening'}
              dot={shown === 'recording' ? 'var(--rec-text)' : 'var(--info)'}
              short
              aria-label={name}
              onClick={onOpenBooth}
            >
              <span className="max-sm:hidden">{name}</span>
            </HeaderChip>
          </TooltipTarget>
          <TooltipTarget text={shown === 'recording' ? 'Stop the recording' : 'Turn the microphone off'}>
            <IconButton
              action="stop"
              label={shown === 'recording' ? 'Stop the recording' : 'Turn the microphone off'}
              size="sm"
              pending={busy !== undefined}
              onClick={() => void stop()}
            />
          </TooltipTarget>
        </div>
      )}
    </>
  );
}
