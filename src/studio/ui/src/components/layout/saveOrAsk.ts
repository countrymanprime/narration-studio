import { apiErrorMessage } from '../../api/errorMessage';
import { leaveQuestionOpen, SaveTimeout } from '../../studio/drafts/unsavedDrafts';
import type { OverlayService } from '../../overlay/overlayService';

/** A press aimed at whatever was under the dialog must not answer it: it takes none this long after it appears. */
const ARM_MS = 500;

/** The newest save of each thing, by `of`. */
const newest = new Map<string, symbol>();

/**
 * A save or change of the narrator's that failed is never left to a message (#5046): it is tried once more by itself, then asked about in a dialog with
 * **Retry** and **Cancel**. What they typed stays where it is. Resolves with whether it was saved.
 *
 * `failed` says what did not happen ("The settings were not saved"). `repeatable: false` is for a change that must not be sent twice by itself.
 * A `SaveTimeout` is asked about at once: a host that has not answered in all that time is not waited for a second time in silence.
 * `of` names what is saved ("zoom"): once a newer save of it has started, an older one that fails is neither tried again nor asked about, so a
 * **Retry** never puts an older choice back and quick presses ask once.
 * `wanted` is false once there is nothing left to ask about (the panel is gone): the failure is then only reported, never asked over another page.
 * It is only reported while the leave question is open too: one question at a time, and what was typed is still held for it.
 */
export async function saveOrAsk(
  overlay: Pick<OverlayService, 'confirm' | 'toast'>,
  { of, failed, save, repeatable = true, wanted }: { of: string; failed: string; save: () => Promise<unknown>; repeatable?: boolean; wanted: () => boolean },
): Promise<boolean> {
  let mayRepeat = repeatable;
  const mine = Symbol(of);
  newest.set(of, mine);
  try {
    return await tryThenAsk();
  } finally {
    // Nothing is kept for a save that has ended; an older one still out then reads as overtaken, which it is.
    if (newest.get(of) === mine) newest.delete(of);
  }
  async function tryThenAsk(): Promise<boolean> {
    for (;;) {
      try {
        await save();
        return true;
      } catch (error) {
        if (newest.get(of) !== mine) return false;
        const why = apiErrorMessage(error);
        if (!wanted()) {
          overlay.toast(`${failed}: ${why}`, { tone: 'error' });
          return false;
        }
        if (mayRepeat && !(error instanceof SaveTimeout)) {
          mayRepeat = false;
          continue;
        }
        if (leaveQuestionOpen()) {
          overlay.toast(`${failed}: ${why}`, { tone: 'error' });
          return false;
        }
        const again = await overlay.confirm({
          title: failed,
          body: why,
          confirmLabel: 'Retry',
          armAfterMs: ARM_MS,
          ignoreEnterAfterMs: ARM_MS,
        });
        if (!again || !wanted() || newest.get(of) !== mine) return false;
      }
    }
  }
}
