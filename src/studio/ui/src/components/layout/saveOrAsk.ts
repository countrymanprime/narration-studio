import { apiErrorMessage } from '../../api/errorMessage';
import type { OverlayService } from '../../overlay/overlayService';

/** A press aimed at whatever was under the dialog must not answer it: it takes none this long after it appears. */
const ARM_MS = 500;

/**
 * A save or change of the narrator's that failed is never left to a message (#5046): it is tried once more by itself, then asked about in a dialog with
 * **Try again** and **Cancel**. What they typed stays where it is. Resolves with whether it was saved.
 *
 * `failed` says what did not happen ("The settings were not saved"). `repeatable: false` is for a change that must not be sent twice by itself.
 * `wanted` is false once there is nothing left to ask about (the panel is gone): the failure is then only reported.
 */
export async function saveOrAsk(
  overlay: Pick<OverlayService, 'confirm' | 'toast'>,
  { failed, save, repeatable = true, wanted = () => true }: { failed: string; save: () => Promise<unknown>; repeatable?: boolean; wanted?: () => boolean },
): Promise<boolean> {
  let mayRepeat = repeatable;
  for (;;) {
    try {
      await save();
      return true;
    } catch (error) {
      const why = apiErrorMessage(error);
      if (!wanted()) {
        overlay.toast(`${failed}: ${why}`, { tone: 'error' });
        return false;
      }
      if (mayRepeat) {
        mayRepeat = false;
        continue;
      }
      const again = await overlay.confirm({
        title: failed,
        body: why,
        confirmLabel: 'Try again',
        armAfterMs: ARM_MS,
        ignoreEnterAfterMs: ARM_MS,
      });
      if (!again || !wanted()) return false;
    }
  }
}
