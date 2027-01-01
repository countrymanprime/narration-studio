import { useCallback } from 'react';
import type { RetakePlan } from '../../../api/contracts/replace';
import { apiErrorMessage } from '../../../api/errorMessage';
import { useApi } from '../../../api/ApiContext';
import { usePort } from '../../../ports/usePort';
import { overlay } from '../../../overlay/overlayService';
import { useDawCapabilities } from '../../../hooks/useDawCapabilities';
import { dawUndoRefusal, PROJECT_CHANGED, type Command, type Journal } from '../../../studio/journal/createJournal';
import type { DawClient } from '../../../ports/daw';
import type { ReplaceAudioApi } from '../../../api/contracts/replace';
import type { LinePassage, LineTake } from './types';

const USE_RETAKE_KIND = 'use_retake';

/** "¶ 12", or "¶ 12 to 14". */
const paragraphs = (plan: RetakePlan): string => (plan.lastParagraph > plan.paragraph ? `¶ ${plan.paragraph} to ${plan.lastParagraph}` : `¶ ${plan.paragraph}`);

/** What happens to the audio after the old read. */
const moves = (shift: number): string =>
  Math.abs(shift) < 0.05 ? 'later audio stays where it is' : `later audio moves ${Math.abs(shift).toFixed(1)} s ${shift > 0 ? 'later' : 'earlier'}`;

/** The question before a retake takes the old read's place (#5114). */
export const newReadQuestion = (plan: RetakePlan): { title: string; body: string } => ({
  title: `Use the new read of ${paragraphs(plan)}?`,
  body: [
    `It goes in place of the old read, and ${moves(plan.shift)}.`,
    ...(plan.stopsAt ? [`The new read stops at ‘${plan.stopsAt}’, so it replaces only the words up to there.`] : []),
    'The old read can be put back. The old read goes to the muted Cuts track.',
  ].join(' '),
});

/** Using a retake as one history entry: the inverse asks the DAW to undo its one point, and only then opens the note again. */
export function retakeCommand(
  deps: { api: Pick<ReplaceAudioApi, 'dawUseRetake' | 'retakeForget'>; daw: Pick<DawClient, 'undoLast'>; changed: () => void },
  chapterId: string,
  findingId: string,
  label: string,
): Command<{ message: string }> {
  let dawUndone = false;
  return {
    label,
    touches: [`editing/${chapterId}/retake/${findingId}`],
    daw: true,
    dawAction: () => ({ kind: USE_RETAKE_KIND, steps: 1 }),
    async run() {
      try {
        const { result } = await deps.api.dawUseRetake(chapterId, findingId);
        if (!result.ok) return { ok: false, refusal: { code: result.code ?? 'daw_refused', reason: result.refused ?? result.message } };
        deps.changed();
        return { ok: true, value: { message: result.message } };
      } catch (e) {
        return { ok: false, refusal: { code: 'host_refused', reason: apiErrorMessage(e) } };
      }
    },
    async undo(value, stillOpen = () => true) {
      // A call that fails here may still have run in the DAW, so it is not sent again (#4417).
      if (!dawUndone) {
        const res = await deps.daw
          .undoLast(USE_RETAKE_KIND, 1)
          .catch((e: unknown) => ({ ok: false, changed: false, message: apiErrorMessage(e), undoSteps: 0, code: 'unconfirmed' as const }));
        if (!res.ok) return dawUndoRefusal(res);
        dawUndone = true;
      }
      if (!(await stillOpen())) return PROJECT_CHANGED;
      try {
        await deps.api.retakeForget(chapterId, findingId);
      } catch (e) {
        return { ok: false, refusal: { code: 'host_refused', reason: apiErrorMessage(e) } };
      }
      deps.changed();
      return { ok: true, value };
    },
  };
}

/** **Use the new read…** on a retake: asks first, moves it in the DAW and offers Undo. `changed` reads the takes again. */
export function useNewRead(journal: Pick<Journal, 'act' | 'undo'>, changed: () => void): (passage: LinePassage, take: LineTake) => Promise<void> {
  const api = useApi();
  const daw = usePort('daw');
  const { caps } = useDawCapabilities();
  const dawName = caps && caps.daw !== 'none' ? caps.daw : 'the DAW';
  return useCallback(
    async (passage, take) => {
      const findingId = take.retake;
      if (!findingId) return;
      try {
        const plan = await api.retakePlan(passage.chapterId, findingId);
        if (!plan.result.ok) return void overlay.toast(plan.result.refused ?? plan.result.message, { tone: 'error' });
        const question = newReadQuestion(plan);
        const yes = await overlay.confirm({ title: question.title, body: question.body, confirmLabel: 'Use new read' });
        if (!yes) return;
        const command = retakeCommand({ api, daw, changed }, passage.chapterId, findingId, `Used the new read of ${paragraphs(plan)}`);
        const result = await journal.act(command);
        if (!result.ok) return void overlay.toast(result.refusal.reason, { tone: 'error' });
        overlay.toastUndo(result.value.value.message, () => journal.undo(result.value.id), { entry: result.value.id });
      } catch (e) {
        overlay.toast(`${dawName} could not use the new read: ${apiErrorMessage(e)}`, { tone: 'error' });
      }
    },
    [api, daw, dawName, journal, changed],
  );
}
