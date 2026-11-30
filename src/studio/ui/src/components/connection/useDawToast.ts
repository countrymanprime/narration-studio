import { useEffect, useRef } from 'react';
import { useOverlay } from '../../overlay/OverlayProvider';
import type { OverlayService } from '../../overlay/overlayService';
import { capitalised } from '../../studio/dawNames';
import { isolatedIfRtl } from '../../visibleText';
import { TOAST_ACTION_MS } from '../primitives/Toast';

/** The topic of the DAW's connection state while it is off (a newer word replaces the old one), and of the word that says it answered again. */
const DAW_TOPIC = 'daw-connection';
const ANSWERED_TOPIC = 'daw-connection-answered';

/** A change of the state is said at once when the last one is older than this; a faster one waits and only the state that holds is said, so a DAW that flaps cannot rewrite the live region over and over. */
const DAW_TOAST_SETTLE_MS = 1_000;

/** What the narrator was last told and when, module-wide: a sentence while the DAW was off, `null` while it answered, `undefined` before any page has looked. */
let told: string | null | undefined;
let toldAt = 0;
let saidAt = 0;
let pending: { run: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
/** The pages that say the DAW's state right now (a page and its dialog), the latest on top: the toast's button opens the dialog of the page that is up, not of the one that raised it. */
const owners: { open: () => void }[] = [];

/** Forgets what was told (tests, so one test's toast does not count as already shown for the next). */
export function resetDawToast(): void {
  told = undefined;
  toldAt = 0;
  saidAt = 0;
  if (pending) clearTimeout(pending.timer);
  pending = null;
  owners.length = 0;
}

/** Says `run` now when the last word is older than the settle time; else after it, the latest one only. */
function speak(run: () => void): void {
  if (pending) {
    clearTimeout(pending.timer);
    pending = null;
  }
  const wait = saidAt + DAW_TOAST_SETTLE_MS - Date.now();
  if (wait <= 0) {
    saidAt = Date.now();
    run();
    return;
  }
  const timer = setTimeout(() => {
    pending = null;
    saidAt = Date.now();
    run();
  }, wait);
  pending = { run, timer };
}

/** Takes the DAW's toasts off the screen: the state's own and the word that it answered (the navigation drawer opening, the DAW answering). */
export function dismissDawToasts(overlay: Pick<OverlayService, 'dismissTopic'>): void {
  overlay.dismissTopic(DAW_TOPIC);
  overlay.dismissTopic(ANSWERED_TOPIC);
}

/**
 * The DAW answers (called by the app's one `useDawAwayTracker`, wherever the narrator is). The standing toast about it being off goes at once. When the narrator was told it was off,
 * "<name> is connected." says it came back; when it came back while no page that says the state was mounted the toast's memory takes it as told and the dialog's open-once key may be
 * forgotten by the caller (`true`).
 */
export function noteAnswered(overlay: OverlayService, name: string): boolean {
  const wasTold = told;
  const away = owners.length === 0;
  told = null;
  toldAt = Date.now();
  overlay.dismissTopic(DAW_TOPIC);
  if (typeof wasTold === 'string') speak(() => overlay.toast(`${isolatedIfRtl(capitalised(name))} is connected.`, { topic: ANSWERED_TOPIC, yields: true }));
  else if (pending) {
    clearTimeout(pending.timer);
    pending = null;
  }
  return away;
}

/** The toast's button: the dialog of the page that is up. A page with no DAW dialog takes the button away (below), so there is nothing to press there. */
function openDawDetails(): void {
  owners.at(-1)?.open();
}

/** The one sentence for the DAW being off, in the dialog's own words ("REAPER is not connected"), or for a project the DAW turned away. The Booth's dialog says the same thing as the toast. */
export const connectSentence = (name: string, { turnedAway = false }: { turnedAway?: boolean } = {}): string =>
  turnedAway ? `${isolatedIfRtl(capitalised(name))} started, but its project was turned away.` : `${isolatedIfRtl(capitalised(name))} is not connected.`;

/**
 * The DAW's connection state as a toast (#4060): `off` is the sentence for a DAW that is not answering (the connecting one from `useDawConnecting`, or `connectSentence`), `null`
 * is one that answers. A toast is raised for a change seen while the page is mounted, once for each change of the sentence, never for a heartbeat, and a change that follows another within
 * `DAW_TOAST_SETTLE_MS` waits to see whether it holds. A page arriving finds the state as it is: on a DAW that is off it says so unless it said the same a moment ago (`TOAST_ACTION_MS`), so a narrator
 * on a limited page always knows why. The DAW answering again is not said here but by `useDawAwayTracker`, which is always mounted, so no page unmounting can leave the old toast up.
 * The toast carries the one button that opens the dialog with the reasons, for as long as an action toast stays, and no button while that dialog is up (closing it says the toast again, with the button);
 * it loses the button when no page with a dialog is mounted. It yields its place to feedback that arrives behind it (`yields`). Nothing is drawn in a page or its header.
 */
export function useDawToast(off: string | null, details: () => void, dialogOpen = false): void {
  const overlay = useOverlay();
  const owner = useRef({ open: details });
  owner.current.open = details;
  const dialog = useRef(dialogOpen);
  dialog.current = dialogOpen;
  useEffect(() => {
    const mine = owner.current;
    owners.push(mine);
    return () => {
      owners.splice(owners.indexOf(mine), 1);
      // The last page that has a dialog is gone: the button would open nothing, so the toast on screen is said again without it. A page that replaces this one (same commit) mounts before the check.
      setTimeout(() => {
        if (owners.length > 0 || typeof told !== 'string') return;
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
    const now = Date.now();
    const was = told;
    const say = (sentence: string) => {
      offered.current = !dialog.current;
      overlay.toast(sentence, {
        topic: DAW_TOPIC,
        yields: true,
        ...(dialog.current ? {} : { action: { label: 'Show details', onAction: openDawDetails }, durationMs: TOAST_ACTION_MS }),
      });
    };
    if (arriving) {
      // Said a moment ago and still on screen: not said again, but the button the last page took away comes back, since this page has a dialog.
      const standing = overlay.getSnapshot().toasts.find((toast) => toast.topic === DAW_TOPIC);
      const fresh = was === off && now - toldAt < TOAST_ACTION_MS && standing !== undefined;
      told = off;
      if (!fresh) {
        toldAt = now;
        speak(() => say(off));
        return;
      }
      if (standing && !standing.action && !dialog.current) say(standing.text);
      return;
    }
    if (off === was) return;
    told = off;
    toldAt = now;
    speak(() => say(off));
  }, [off, overlay]);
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
