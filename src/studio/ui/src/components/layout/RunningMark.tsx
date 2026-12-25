import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { DawKind } from '../../api/contracts/daw';
import { apiErrorMessage } from '../../api/errorMessage';
import { logUi } from '../../api/uiLog';
import { useIsRecording } from '../../daw/useIsRecording';
import { useOverlay } from '../../overlay/OverlayProvider';
import { usePort } from '../../ports/usePort';
import { recorderName, recorderNameCapital } from '../../studio/dawNames';
import { useJournal } from '../../studio/StudioProvider';
import type { TeleprompterState } from '../../types';
import { within } from '../../within';
import { appTakeChapter, stopLeftTake, useLeftTake } from '../booth/record/useRecordControl';
import { recordedTakeCommand } from '../booth/record/takeCommand';
import { TAKE_SAVED, TAKE_UNDONE } from '../booth/record/takeWords';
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

/** Whether the host runs (or is starting) a listening session. */
function useListening(): boolean {
  const api = usePort('teleprompter');
  const [phase, setPhase] = useState<TeleprompterState['phase']>('idle');
  useEffect(() => {
    let pushed = false;
    const off = api.subscribeTeleprompterState((state) => {
      pushed = true;
      setPhase(state.phase);
    });
    void api
      .teleprompterState()
      .then((state) => pushed || setPhase(state.phase))
      .catch(() => {});
    return off;
  }, [api]);
  // A Booth's stop that is still out has not failed yet, and 'stopping' is the host's side of the same thing: every ordinary way out passes through both.
  const beingStopped = useSyncExternalStore(subscribeListeningStops, listeningStopOut);
  return !beingStopped && (phase === 'starting' || phase === 'running');
}

/**
 * The header's one mark for what still runs that no page owns (#4533, #3409): a take this app started that the DAW still records, else a listening
 * session left open. The Booth and the Companion show their own, so it is not drawn there.
 */
export function RunningMark({
  pathname,
  daw,
  chapterTitle,
  onOpenBooth,
}: {
  pathname: string;
  daw: DawKind | undefined;
  chapterTitle: (chapterId: string | undefined) => string;
  onOpenBooth: () => void;
}) {
  const api = usePort('teleprompter');
  const port = usePort('daw');
  const journal = useJournal();
  const overlay = useOverlay();
  const leftTake = useLeftTake();
  const dawRecords = useIsRecording();
  const listening = useListening();
  const [busy, setBusy] = useState<'recording' | 'listening'>();
  const stopping = useRef(false);
  const owned = isActivePath(pathname, '/booth') || isActivePath(pathname, '/companion');
  const running = leftTake && dawRecords ? 'recording' : listening ? 'listening' : undefined;
  const shown = owned ? undefined : (busy ?? running);
  const said = shown === 'recording' ? `${recorderNameCapital(daw)} is still recording` : shown ? 'Microphone on' : '';
  // Set after the region is on the page, so a mark that is there as the header mounts is announced too.
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => setAnnouncement(said), [said]);
  // The message is about what ran when the stop failed: it goes when that changes.
  useEffect(() => () => overlay.dismissTopic(STOP_FAILED_TOPIC), [overlay, running]);

  const stopRecording = async (chapterId: string | undefined): Promise<void> => {
    const result = await stopLeftTake(port);
    if (!result) {
      overlay.toast(`${recorderNameCapital(daw)} did not stop. Stop it in ${recorderName(daw)}.`, { tone: 'error', topic: STOP_FAILED_TOPIC });
      return;
    }
    const done = result.undoSteps > 0 ? await journal.act(recordedTakeCommand({ daw: port, result, title: chapterTitle(chapterId) })) : undefined;
    const entry = done?.ok ? done.value.id : undefined;
    if (entry === undefined) overlay.toast(TAKE_SAVED);
    else overlay.toastUndo(TAKE_SAVED, () => journal.undo(entry), { entry, survivesMoves: 1, undone: TAKE_UNDONE, showUndone: true });
  };
  const stopListening = async (): Promise<void> => {
    let off = () => {};
    const ended = new Promise<void>((resolve) => {
      off = api.subscribeTeleprompterState((state) => {
        if (!ACTIVE_PHASES.includes(state.phase)) resolve();
      });
    });
    const answered = await within(
      api.teleprompterStop().then(() => ended),
      MIC_STOP_MS,
    ).catch((reason: unknown) => void logUi('ui.record', `The host refused to stop the listening session: ${apiErrorMessage(reason)}`));
    off();
    if (!answered) overlay.toast(LISTENING_STILL_OPEN, { tone: 'error', topic: STOP_FAILED_TOPIC });
  };
  // The mark goes with its buttons, however it went: a keyboard user on one of them lands on the DAW chip beside it.
  const keepFocus = useCallback((node: HTMLDivElement) => {
    return () => {
      if (node.contains(document.activeElement)) queueMicrotask(() => document.querySelector<HTMLElement>('[data-engine-chip] button')?.focus());
    };
  }, []);
  const stop = async () => {
    if (stopping.current || !shown) return;
    stopping.current = true;
    setBusy(shown);
    overlay.dismissTopic(STOP_FAILED_TOPIC);
    await (shown === 'recording' ? stopRecording(appTakeChapter()) : stopListening());
    stopping.current = false;
    setBusy(undefined);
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
            <HeaderChip tone={shown === 'recording' ? 'rec' : 'listening'} onClick={onOpenBooth}>
              {name}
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
