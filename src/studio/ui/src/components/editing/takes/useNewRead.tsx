import { useCallback, useRef } from 'react';
import { askFocus, focusIsLost } from '../../../hooks/focusIsLost';
import type { RetakePlan } from '../../../api/contracts/replace';
import { apiErrorMessage } from '../../../api/errorMessage';
import { usePort } from '../../../ports/usePort';
import { overlay, pressError } from '../../../overlay/overlayService';
import { useDawCapabilities } from '../../../hooks/useDawCapabilities';
import { dawUndoRefusal, PROJECT_CHANGED, type Command, type Journal } from '../../../studio/journal/createJournal';
import type { DawClient } from '../../../ports/daw';
import type { ReplaceAudioApi } from '../../../api/contracts/replace';
import { choosableTakes, type LinePassage, type LineTake } from './types';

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
    'The old read goes to the muted Cuts track and can be put back.',
  ].join(' '),
});

/** Using a retake as one history entry: the inverse asks the DAW to undo its one point, and only then opens the note again. */
function retakeCommand(
  deps: { api: Pick<ReplaceAudioApi, 'dawUseRetake' | 'retakeForget'>; daw: Pick<DawClient, 'undoLast'>; changed: () => void; undone?: () => void },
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
      deps.undone?.();
      return { ok: true, value };
    },
  };
}

/** How many frames the takes have to be read again before the keyboard is left as it is (about ten seconds). */
const REREAD_FRAMES = 600;

/**
 * Gives `place` the keyboard after a retake was used, and again if it is lost before the takes are read again: the closing
 * question hands the keyboard back to **Use the new read…**, which then leaves the takes with it. A narrator who clicked or
 * typed meanwhile keeps their place (the ask has ended).
 */
function keepPlace(ask: ReturnType<typeof askFocus>, place: () => HTMLElement | null): void {
  const button = (at: Element) => at.matches('[data-tuse]');
  const follow = (frames: number) =>
    requestAnimationFrame(() => {
      const gone = !document.querySelector('[data-tuse]');
      if (gone && focusIsLost()) ask.give(place);
      if (frames > 0 && !gone) follow(frames - 1);
      else ask.cancel();
    });
  ask.give(place, { also: button });
  follow(REREAD_FRAMES);
}

/** **Use the new read…** on a retake: asks first, moves it in the DAW and offers Undo. `changed` reads the takes again. */
export function useNewRead(journal: Pick<Journal, 'act' | 'undo'>, changed: () => void): (passage: LinePassage, take: LineTake) => Promise<void> {
  const api = usePort('replaceAudio');
  const daw = usePort('daw');
  const { caps } = useDawCapabilities();
  const dawName = caps && caps.daw !== 'none' ? caps.daw : 'the DAW';
  // One question at a time: a second press, by button, menu or key, asks nothing while the first is open or the DAW works.
  const asking = useRef(false);
  return useCallback(
    async (passage, take) => {
      const findingId = take.retake;
      if (!findingId || asking.current) return;
      asking.current = true;
      // The retake leaves the takes once used, so the keyboard goes to the line's takes button, or to the script when the line
      // has nothing left to set side by side.
      const several = choosableTakes(passage.takes).length > 1;
      const place = () =>
        (several ? document.querySelector<HTMLElement>(`[data-tchip="${passage.id}"]`) : null) ??
        document.querySelector<HTMLElement>('[role="textbox"][aria-label="Script with what was heard"]');
      // After an Undo only a keyboard left nowhere is placed: a narrator who went on keeps their place.
      const focusIfLost = () => {
        const ask = askFocus();
        requestAnimationFrame(() => {
          ask.give(() => (focusIsLost() ? place() : null));
          ask.cancel();
        });
      };
      try {
        const plan = await api.retakePlan(passage.chapterId, findingId);
        if (!plan.result.ok) return void overlay.toast(plan.result.refused ?? plan.result.message, pressError(plan.result.code));
        const question = newReadQuestion(plan);
        const yes = await overlay.confirm({ title: question.title, body: question.body, confirmLabel: 'Use new read' });
        if (!yes) return;
        // Asked now, given when the DAW has answered: a narrator who clicks or types meanwhile keeps their place.
        const ask = askFocus();
        const deps = { api, daw, changed, undone: focusIfLost };
        const command = retakeCommand(deps, passage.chapterId, findingId, `Used the new read of ${paragraphs(plan)}`);
        const result = await journal.act(command);
        if (!result.ok) {
          ask.cancel();
          return void overlay.toast(result.refusal.reason, pressError(result.refusal.code));
        }
        keepPlace(ask, place);
        overlay.toastUndo(result.value.value.message, () => journal.undo(result.value.id), { entry: result.value.id });
      } catch (e) {
        overlay.toast(`${dawName} could not use the new read: ${apiErrorMessage(e)}`, { tone: 'error' });
      } finally {
        asking.current = false;
      }
    },
    [api, daw, dawName, journal, changed],
  );
}
