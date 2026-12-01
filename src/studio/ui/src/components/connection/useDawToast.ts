import { useEffect, useLayoutEffect, useRef } from 'react';
import { useOverlay } from '../../overlay/OverlayProvider';
import type { OverlayService } from '../../overlay/overlayService';
import { connectSentence } from '../../studio/dawNames';
import { TOAST_ACTION_MS, toastsAreHeld } from '../primitives/Toast';

/**
 * The DAW's connection state is ONE toast on one topic (#4060): the connecting word, "REAPER is not connected." and "REAPER is connected." each replace the one before at once, in the same
 * place, so the state never queues behind itself. It is a standing notice (`yields`): feedback that arrives while it waits shows first.
 */
const DAW_TOPIC = 'daw-connection';

/** A change of the state is said only when it holds this long, so a DAW that blips or flaps says nothing for the blips. A page arriving says what it finds at once. */
const SETTLE_MS = 1_000;

/** A page that said the state went a moment ago still counts as the one the narrator is on: the Booth's notice leaves in the same update that brings the answer. */
const RECENT_PAGE_MS = 1_500;

// What the narrator was told in the current stretch of the DAW being off: the sentence said (put in the queue) now, whether it was the final one ("not connected", as against "connecting"), and when. All of it
// is forgotten when the DAW answers. Module-wide, because a page that says the state comes and goes while the stretch goes on; `resetDawToast` is the one reset (test-setup.ts).
let saidOff: string | null = null;
let saidFinal = false;
let saidAt = 0;
/** "<DAW> is connected." is on the screen or waiting: it goes the moment the DAW drops again. */
let connectedStanding = false;
let pending: ReturnType<typeof setTimeout> | null = null;
/** The word waiting out the settle time is "connected" (not a word about the DAW being off): the last page leaving does not drop it. */
let pendingConnected = false;
let stripTimer: ReturnType<typeof setTimeout> | null = null;
let lastPageAt = 0;
/** The pages that say the DAW's state right now (a page and its dialog), the latest on top: the toast's button opens the dialog of the page that is up, not of the one that raised it. */
const owners: { open: () => void }[] = [];

/** Forgets everything (test-setup.ts, after each test: the state is the module's, not a test's). */
export function resetDawToast(): void {
  saidOff = null;
  saidFinal = false;
  saidAt = 0;
  connectedStanding = false;
  lastPageAt = 0;
  if (pending) clearTimeout(pending);
  pending = null;
  pendingConnected = false;
  if (stripTimer) clearTimeout(stripTimer);
  stripTimer = null;
  owners.length = 0;
}

function cancelPending(): void {
  if (pending) clearTimeout(pending);
  pending = null;
  pendingConnected = false;
}

/** Says `run` once the state has held for the settle time; a later state replaces it, so only the one that holds is said. */
function settle(run: () => void): void {
  cancelPending();
  pending = setTimeout(() => {
    pending = null;
    pendingConnected = false;
    run();
  }, SETTLE_MS);
}

/**
 * The DAW answers, positively (called by the app's one `useDawAwayTracker`, wherever the narrator is). The toast about it being off goes at once, and so does everything that was said or waiting to be said about
 * it: an unsaid loss is never said (a blip), a word that waited while a modal held the toasts is dropped (`dismissTopic` takes it out of the queue), and the next drop is said as a new one. "<name> is connected."
 * is said, once the answer has held, only when the narrator was told about the loss (a word held behind a modal was not told) and a page that says the state is up or just left (the Booth's notice leaves in the same update
 * that brings the answer); on Script or Settings the header chip shows it. Returns whether no such page is mounted, so the dialog that opened by itself for the earlier loss may open again for the next.
 */
export function noteAnswered(overlay: OverlayService, name: string): boolean {
  const away = owners.length === 0;
  const present = !away || Date.now() - lastPageAt < RECENT_PAGE_MS;
  const lossSaid = saidOff !== null && !toastsAreHeld();
  cancelPending();
  overlay.dismissTopic(DAW_TOPIC);
  connectedStanding = false;
  saidOff = null;
  saidFinal = false;
  saidAt = 0;
  if (lossSaid && present) {
    settle(() => {
      saidAt = Date.now();
      connectedStanding = true;
      overlay.toast(connectSentence(name, 'connected'), { topic: DAW_TOPIC, yields: true });
    });
    pendingConnected = true;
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
 * step it back (a project switch is not a DAW event), and the word for "connected" goes the instant the DAW drops again. The toast carries the one button that opens the dialog with the reasons, and no button
 * while that dialog is up (closing it says the toast again, with the button); it loses the button when no page with a dialog is mounted, and a word waiting to be said is dropped with the last page. It is a standing
 * notice (`yields`), and the toasts are held while the navigation drawer or the engine panel is open (`useHoldToasts`), a word raised meanwhile waiting in the queue. Nothing is drawn in a page or its header.
 */
export function useDawToast(off: string | null, final: boolean, details: () => void, dialogOpen = false): void {
  const overlay = useOverlay();
  const owner = useRef({ open: details });
  const dialog = useRef(dialogOpen);
  useLayoutEffect(() => {
    owner.current.open = details;
    dialog.current = dialogOpen;
  });
  useEffect(() => {
    const mine = owner.current;
    owners.push(mine);
    return () => {
      const at = owners.indexOf(mine);
      if (at >= 0) owners.splice(at, 1);
      lastPageAt = Date.now();
      // The last page that has a dialog is gone (a page that replaces this one mounts in the same commit, before the check): a word still waiting is dropped, and the toast on screen
      // is said again without its button, which would open nothing.
      if (stripTimer) clearTimeout(stripTimer);
      stripTimer = setTimeout(() => {
        stripTimer = null;
        if (owners.length > 0) return;
        if (!pendingConnected) cancelPending();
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
      connectedStanding = false;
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
        say();
      } else if (standing && !standing.action && !dialog.current) say();
      return;
    }
    // The DAW dropped again: "connected" must not stand while it is off, so it goes now; the new word still has to hold.
    if (connectedStanding) {
      overlay.dismissTopic(DAW_TOPIC);
      connectedStanding = false;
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
    if (dialogOpen && offered.current) {
      offered.current = false;
      overlay.toast(off, { topic: DAW_TOPIC, yields: true });
    } else if (closed) {
      offered.current = true;
      overlay.toast(off, { topic: DAW_TOPIC, yields: true, action: { label: 'Show details', onAction: openDawDetails }, durationMs: TOAST_ACTION_MS });
    }
  }, [dialogOpen, off, overlay]);
}
