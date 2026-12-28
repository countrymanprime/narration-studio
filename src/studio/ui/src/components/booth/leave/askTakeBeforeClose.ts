import type { OverlayService } from '../../../overlay/overlayService';
import type { DawClient } from '../../../ports/daw';
import type { DawKind } from '../../../api/contracts/daw';
import { brand } from '../../../brand.gen';
import { TO_CLOSE, type ConfirmSpec, type LeaveGuardStore } from '../../../studio/journal/leaveGuard';
import { noAnswerSentence, recorderName, recordsInApp } from '../../../studio/dawNames';
import { within } from '../../../within';
import { appTakeClaimed, leftTakeChapter } from '../record/useRecordControl';
import { CLOSE_APP, stopRecordingSpec, stopRefusedSpec, takeOverSpec } from './stopRecordingSpec';
import { LEAVE_WAIT_MS, sayStoppingTake } from './useBoothLeaveGuard';

type Deps = {
  journal: Pick<LeaveGuardStore, 'checkLeave'>;
  overlay: Pick<OverlayService, 'confirm' | 'toast' | 'dismissTopic'>;
  daw: DawClient;
  dawKind: DawKind | undefined;
  /** Whether the host says it holds a take of this app's, running or starting: the close request carries it, so no read is waited for. */
  taking: boolean | undefined;
  starting: boolean | undefined;
  /** Stops the take as the header's Stop does, so it is saved with its Undo; undefined when the DAW never answered. */
  stop: (daw: DawClient) => Promise<Awaited<ReturnType<DawClient['recordStop']>> | undefined>;
};

/** Asked when the take could not be asked about (something broke): the narrator decides, so the window can always close (#4769). */
export const uncheckedTakeSpec = (daw: string): ConfirmSpec => ({
  title: 'Could not check for a take',
  body: `If ${daw} is recording, closing ${brand.name} may leave it recording.`,
  confirmLabel: 'Close anyway',
  cancelLabel: 'Stay open',
  safeDefault: true,
});

/**
 * The take's part of closing the window (#4769): true once the window may close. An open Booth asks its own leave question; with none on the
 * page (the narrator left it, or the page was reloaded) a take this app started, by the page's claim or the host's word, is asked about here. A take started in the DAW is not asked about.
 */
export async function askTakeBeforeClose({ journal, overlay, daw, dawKind, taking, starting, stop }: Deps): Promise<boolean> {
  const verdict = journal.checkLeave(TO_CLOSE);
  if (verdict !== 'allow') return verdict.decide ? verdict.decide() : overlay.confirm(verdict.ask);
  if (!taking && !appTakeClaimed() && leftTakeChapter() === undefined) return true;
  const read = await within(Promise.all([daw.capabilities(), daw.projectState()]), LEAVE_WAIT_MS).catch(() => undefined);
  const answering = read?.value[0].reachable === true;
  // The page's claim can outlive its take; the host's word does not (it checks the DAW). A DAW that answers it records nothing has no take to ask about.
  if (!taking && answering && read.value[1].playState !== 'recording') return true;
  const name = recorderName(dawKind);
  const spec = stopRecordingSpec(name, true, starting === true, CLOSE_APP, !answering);
  // No Booth is here to hear the take key, so the question does not say it stops the take.
  const asked = { ...spec, stopsTake: false };
  // The take can end while this is up (#4770): the question is then asked again as one about a take that is over.
  const ended = new AbortController();
  let kept = recordsInApp(dawKind);
  // "Record ended" comes by its own route and may come after the question was already asked again: it is then asked once more, saying saved.
  const late = new AbortController();
  const offKept = daw.subscribeRecordEnded?.((undoSteps) => {
    if (undoSteps <= 0 || kept) return;
    kept = true;
    late.abort();
  });
  const offTransport =
    answering && read.value[1].playState === 'recording'
      ? daw.subscribeTransport?.((transport) => {
          if (transport.recording) return;
          // A stopped transport is heard from a DAW that went quiet, and on subscribing: only a DAW that answers it records nothing has ended the take.
          void Promise.all([daw.capabilities(), daw.projectState()]).then(
            ([picture, state]) => picture.reachable && state.playState !== 'recording' && ended.abort(),
            () => undefined,
          );
        })
      : undefined;
  const yes = await overlay.confirm(asked, ended.signal);
  offTransport?.();
  if (ended.signal.aborted) {
    const saidSaved = kept;
    const answer = await overlay.confirm(takeOverSpec(asked, kept, CLOSE_APP), saidSaved ? undefined : late.signal);
    offKept?.();
    return !saidSaved && late.signal.aborted ? overlay.confirm(takeOverSpec(asked, true, CLOSE_APP)) : answer;
  }
  offKept?.();
  if (!yes) return false;
  const said = sayStoppingTake(overlay);
  const stopped = await stop(daw)
    .catch(() => undefined)
    .finally(said);
  if (stopped?.ok || stopped?.notOurs) return true;
  const sentence = stopped ? (stopped.refused ?? stopped.message) : noAnswerSentence(name);
  return overlay.confirm(stopRefusedSpec(asked, sentence, CLOSE_APP));
}
