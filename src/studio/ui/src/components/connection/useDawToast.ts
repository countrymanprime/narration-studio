import { useEffect, useRef } from 'react';
import { useOverlay } from '../../overlay/OverlayProvider';
import type { OverlayService } from '../../overlay/overlayService';
import { capitalised } from '../../studio/dawNames';
import { isolatedIfRtl } from '../../visibleText';
import { TOAST_ACTION_MS } from '../primitives/Toast';

/**
 * The DAW's connection state is ONE toast on one topic (#4060): the connecting word, "REAPER is not connected." and "REAPER is connected." each replace the one before at once, in the same
 * place, so the state never queues behind itself. It is a standing notice (`yields`): feedback that arrives while it waits shows first.
 */
const DAW_TOPIC = 'daw-connection';

/** A change of the state is said only when it holds this long, so a DAW that blips or flaps says nothing for the blips. A page arriving says what it finds at once. */
const SETTLE_MS = 1_000;

// What the narrator was told in the current stretch of the DAW being off: the sentence standing now, whether it was the final one ("not connected", as against "connecting"), and when. All of
// it is forgotten when the DAW answers. Module-wide, because a page that says the state comes and goes while the stretch goes on; `resetDawToast` is the one reset (test-setup.ts).
let saidOff: string | null = null;
let saidFinal = false;
let saidAt = 0;
let pending: ReturnType<typeof setTimeout> | null = null;
/** What is held back while a modal that a toast would stand over is open (the navigation drawer, the engine panel): said when the last one closes, if it is still true. */
let held: (() => void) | null = null;
let holds = 0;
/** The pages that say the DAW's state right now (a page and its dialog), the latest on top: the toast's button opens the dialog of the page that is up, not of the one that raised it. */
const owners: { open: () => void }[] = [];

/** Forgets everything (test-setup.ts, after each test: the state is the module's, not a test's). */
export function resetDawToast(): void {
  saidOff = null;
  saidFinal = false;
  saidAt = 0;
  if (pending) clearTimeout(pending);
  pending = null;
  held = null;
  holds = 0;
  owners.length = 0;
}

function cancelPending(): void {
  if (pending) clearTimeout(pending);
  pending = null;
}

function deliver(run: () => void): void {
  if (holds > 0) held = run;
  else run();
}

/** Says `run` once the state has held for the settle time; a later state replaces it, so only the one that holds is said. */
function settle(run: () => void): void {
  cancelPending();
  pending = setTimeout(() => {
    pending = null;
    deliver(run);
  }, SETTLE_MS);
}

/** Keeps the DAW's toast from being drawn while `active` (a modal is open that it would stand over); what was held is said when the last one closes, if the state still stands. */
export function useHoldDawToasts(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    holds += 1;
    return () => {
      holds -= 1;
      if (holds === 0 && held) {
        const run = held;
        held = null;
        run();
      }
    };
  }, [active]);
}

/** Takes the DAW's toast off the screen and forgets that it was said (the navigation drawer or the engine panel opening: the header chip still shows the state). */
export function dismissDawToasts(overlay: Pick<OverlayService, 'dismissTopic'>): void {
  overlay.dismissTopic(DAW_TOPIC);
  held = null;
}

/**
 * The DAW answers, positively (called by the app's one `useDawAwayTracker`, wherever the narrator is). The toast about it being off goes at once. An unsaid loss is never said (a blip). "<name> is connected." is said,
 * once the answer has held, only when the narrator was told about the loss and a page that says the state is mounted: on Script or Settings the header chip shows it. Returns whether no such page was mounted,
 * so the dialog that opened by itself for the earlier loss may open again for the next.
 */
export function noteAnswered(overlay: OverlayService, name: string): boolean {
  const away = owners.length === 0;
  const lossSaid = saidOff !== null;
  cancelPending();
  overlay.dismissTopic(DAW_TOPIC);
  saidOff = null;
  saidFinal = false;
  if (lossSaid && !away) {
    settle(() => {
      if (owners.length === 0) return;
      saidAt = Date.now();
      overlay.toast(`${isolatedIfRtl(capitalised(name))} is connected.`, { topic: DAW_TOPIC, yields: true });
    });
  }
  return away;
}

/** The toast's button: the dialog of the page that is up. A page with no DAW dialog takes the button away (below), so there is nothing to press there. */
function openDawDetails(): void {
  owners.at(-1)?.open();
}

/**
 * The DAW's connection state as a toast (#4060): `off` is the sentence for a DAW that is not answering (the connecting one from `useDawConnecting`, or `connectSentence`; `final` is true for the latter), `null`
 * is one that answers (said by `useDawAwayTracker`, which is always mounted). A change seen while the page is mounted is said once it has held for the settle time; a page arriving says what it finds
 * at once, unless the same sentence is still on screen and less than `TOAST_ACTION_MS` old, so a narrator on a limited page always knows why. Once "not connected" has been said, the connecting word does not
 * step it back (a project switch is not a DAW event). The toast carries the one button that opens the dialog with the reasons, and no button while that dialog is up (closing it says the toast again, with
 * the button); it loses the button when no page with a dialog is mounted, and a word waiting to be said is dropped with the last page. It is a standing notice (`yields`). Nothing is drawn in a page or its header.
 */
export function useDawToast(off: string | null, final: boolean, details: () => void, dialogOpen = false): void {
  const overlay = useOverlay();
  const owner = useRef({ open: details });
  owner.current.open = details;
  const dialog = useRef(dialogOpen);
  dialog.current = dialogOpen;
  useEffect(() => {
    const mine = owner.current;
    owners.push(mine);
    return () => {
      const at = owners.indexOf(mine);
      if (at >= 0) owners.splice(at, 1);
      // The last page that has a dialog is gone (a page that replaces this one mounts in the same commit, before the check): a word still waiting is dropped, and the toast on screen
      // is said again without its button, which would open nothing.
      setTimeout(() => {
        if (owners.length > 0) return;
        cancelPending();
        const standing = overlay.getSnapshot().toasts.find((toast) => toast.topic === DAW_TOPIC && toast.action);
        if (standing) overlay.toast(standing.text, { topic: DAW_TOPIC, yields: true });
      }, 0);
    };
  }, [overlay]);
  const arrived = useRef(false);
  // Whether the toast on screen offers the dialog, so it can be said again without the button once the dialog is up.
  const offered = useRef(false);
  useEffect(() => {
    const arriving = !arrived.current;
    arrived.current = true;
    if (off === null) return;
    const say = () => {
      offered.current = !dialog.current;
      saidOff = off;
      saidFinal = saidFinal || final;
      saidAt = Date.now();
      overlay.toast(off, {
        topic: DAW_TOPIC,
        yields: true,
        ...(dialog.current ? {} : { action: { label: 'Show details', onAction: openDawDetails }, durationMs: TOAST_ACTION_MS }),
      });
    };
    if (arriving) {
      // Said a moment ago and still on screen: not said again, but the button the last page took away comes back, since this page has a dialog.
      const standing = overlay.getSnapshot().toasts.find((toast) => toast.topic === DAW_TOPIC);
      const fresh = saidOff === off && Date.now() - saidAt < TOAST_ACTION_MS && standing !== undefined;
      if (!fresh) {
        cancelPending();
        deliver(say);
      } else if (standing && !standing.action && !dialog.current) say();
      return;
    }
    if (off === saidOff || (!final && saidFinal)) return;
    settle(say);
  }, [off, final, overlay]);
  // The dialog and the toast do not say the same thing twice: while the dialog is up the toast has no button, and when the narrator closes it the toast is said again with the way back.
  const wasOpen = useRef(dialogOpen);
  useEffect(() => {
    const closed = wasOpen.current && !dialogOpen;
    wasOpen.current = dialogOpen;
    if (off === null) return;
    // Said like any other word: held while a modal it would stand over is open.
    if (dialogOpen && offered.current) {
      offered.current = false;
      deliver(() => overlay.toast(off, { topic: DAW_TOPIC, yields: true }));
    } else if (closed) {
      offered.current = true;
      deliver(() =>
        overlay.toast(off, { topic: DAW_TOPIC, yields: true, action: { label: 'Show details', onAction: openDawDetails }, durationMs: TOAST_ACTION_MS }),
      );
    }
  }, [dialogOpen, off, overlay]);
}
