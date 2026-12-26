import type { OverlayService } from '../../../overlay/overlayService';
import type { DawClient } from '../../../ports/daw';
import type { SystemApi } from '../../../api/contracts/system';
import type { DawKind } from '../../../api/contracts/daw';
import { TO_CLOSE, type LeaveGuardStore } from '../../../studio/journal/leaveGuard';
import { noAnswerSentence, recorderName } from '../../../studio/dawNames';
import { within } from '../../../within';
import { appTakeClaimed, leftTakeChapter } from '../record/useRecordControl';
import { CLOSE_APP, stopRecordingSpec, stopRefusedSpec } from './stopRecordingSpec';
import { LEAVE_STOP_WAIT_MS, LEAVE_WAIT_MS } from './useBoothLeaveGuard';

type Deps = {
  journal: Pick<LeaveGuardStore, 'checkLeave'>;
  overlay: Pick<OverlayService, 'confirm'>;
  daw: DawClient;
  system: Pick<SystemApi, 'bootstrap'>;
  dawKind: DawKind | undefined;
};

/**
 * The take's part of closing the window (#4769): true once the window may close. An open Booth asks its own leave question; with none on the
 * page (the narrator left it, or the page was reloaded) a take this app started is asked about here. A take started in the DAW is not asked about.
 */
export async function askTakeBeforeClose({ journal, overlay, daw, system, dawKind }: Deps): Promise<boolean> {
  const verdict = journal.checkLeave(TO_CLOSE);
  if (verdict !== 'allow') return verdict.decide ? verdict.decide() : overlay.confirm(verdict.ask);
  if (!appTakeClaimed() && leftTakeChapter() === undefined) {
    const boot = await within(system.bootstrap(), LEAVE_WAIT_MS).catch(() => undefined);
    if (!boot?.value.takeChapterId) return true;
  }
  const answering = await within(daw.capabilities(), LEAVE_WAIT_MS).then(
    (picture) => picture?.value.reachable === true,
    () => false,
  );
  const name = recorderName(dawKind);
  const spec = stopRecordingSpec(name, true, false, CLOSE_APP, !answering);
  // No Booth is here to hear the take key, so the question does not say it stops the take.
  const asked = { ...spec, stopsTake: false };
  if (!(await overlay.confirm(asked))) return false;
  const stopped = await within(daw.recordStop(), LEAVE_STOP_WAIT_MS).catch(() => undefined);
  if (stopped?.value.ok || stopped?.value.notOurs) return true;
  const sentence = stopped ? (stopped.value.refused ?? stopped.value.message) : noAnswerSentence(name);
  return overlay.confirm(stopRefusedSpec(asked, sentence, CLOSE_APP));
}
