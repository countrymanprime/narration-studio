import { apiErrorMessage } from '../../api/errorMessage';
import { leaveQuestionOpen, SaveTimeout } from '../../studio/drafts/unsavedDrafts';
import type { OverlayService } from '../../overlay/overlayService';

/** A press aimed at whatever was under the dialog must not answer it: it takes none this long after it appears. */
const ARM_MS = 500;

/** The failure messages that are up, by topic: the things each one says were not saved. */
const reported = new Map<string, Set<string>>();

/** Says, with no button, that `things` were not saved. The message goes when they have all saved since, or their text is discarded. */
function report(overlay: Pick<OverlayService, 'toast'>, things: readonly string[], text: string): void {
  const topic = `save-failed:${[...things].sort().join()}`;
  reported.set(topic, new Set(things));
  overlay.toast(text, { tone: 'error', topic });
}

/** `things` have saved: a message about nothing else is no longer true. For a save that does not go through `saveOrAsk`. */
export function savedSince(overlay: Pick<OverlayService, 'dismissTopic'>, things: readonly string[]): void {
  for (const [topic, left] of reported) {
    for (const thing of things) left.delete(thing);
    if (left.size > 0) continue;
    reported.delete(topic);
    overlay.dismissTopic(topic);
  }
}

/** What was typed has been discarded, so none of the messages is about anything any more. */
export function forgetSaveReports(overlay: Pick<OverlayService, 'dismissTopic'>): void {
  for (const topic of reported.keys()) overlay.dismissTopic(topic);
  reported.clear();
}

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
 * `things` is what a failure message would be about, where `of` does not say it (rows saved together): it goes once they have saved.
 * `wanted` is false once there is nothing left to ask about (the panel is gone): the failure is then only reported, never asked over another page.
 * It is only reported while the leave question is open too: one question at a time, and what was typed is still held for it.
 */
export async function saveOrAsk(
  overlay: Pick<OverlayService, 'confirm' | 'toast' | 'dismissTopic'>,
  {
    of,
    failed,
    save,
    repeatable = true,
    wanted,
    things = [of],
  }: { of: string; failed: string; save: () => Promise<unknown>; repeatable?: boolean; wanted: () => boolean; things?: readonly string[] },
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
        savedSince(overlay, things);
        return true;
      } catch (error) {
        if (newest.get(of) !== mine) return false;
        const why = apiErrorMessage(error);
        if (!wanted()) {
          report(overlay, things, `${failed}: ${why}`);
          return false;
        }
        if (mayRepeat && !(error instanceof SaveTimeout)) {
          mayRepeat = false;
          continue;
        }
        if (leaveQuestionOpen()) {
          report(overlay, things, `${failed}: ${why}`);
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
