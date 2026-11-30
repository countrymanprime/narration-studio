import { useEffect, useRef } from 'react';
import { useOverlay } from '../../overlay/OverlayProvider';
import { isolatedIfRtl } from '../../visibleText';
import { openMountedEnginePanel } from '../engine/EnginePanelContext';
import { TOAST_ACTION_MS } from '../primitives/Toast';

/** The one topic of the DAW's connection state: a newer word replaces the old one. */
const DAW_TOPIC = 'daw-connection';

/** What the narrator was last told and when, module-wide: a sentence while the DAW was off, `null` while it answered, `undefined` before any page has looked. */
let told: string | null | undefined;
let toldAt = 0;
/** The pages that say the DAW's state right now (a page and its dialog), the latest on top: the toast's button opens the dialog of the page that is up, not of the one that raised it. */
const owners: { open: () => void }[] = [];

/** Forgets what was told (tests, so one test's toast does not count as already shown for the next). */
export function resetDawToast(): void {
  told = undefined;
  toldAt = 0;
  owners.length = 0;
}

/**
 * The DAW answered while no page that says its state was mounted (Script, Settings and the Booth's own pages say nothing): the narrator was not there to see it, so it is
 * remembered as told, with no word, and the answer is `true` so the dialog that opened for the earlier loss may open again for the next one.
 */
export function noteAnsweredWhileAway(): boolean {
  if (owners.length > 0) return false;
  told = null;
  toldAt = Date.now();
  return true;
}

/** The toast's button: the dialog of the page that is up; on a page that has none, the audio engine panel, which names the state and shows the link. */
function openDawDetails(): void {
  const owner = owners.at(-1);
  if (owner) owner.open();
  else openMountedEnginePanel();
}

/** "REAPER" or "The DAW", for the start of a sentence. */
const sentenceName = (name: string): string => (name === 'the DAW' ? 'The DAW' : name);

/** The sentence for a DAW that is not answering, in the dialog's own words ("REAPER is not connected"), the name isolated for a right-to-left one. */
export const notConnectedSentence = (name: string, answering = false): string =>
  `${isolatedIfRtl(sentenceName(name))} is not ${answering ? 'answering' : 'connected'}.`;

/**
 * The DAW's connection state as a toast (#4060): `off` is the sentence for a DAW that is not answering (the connecting one from `useDawConnecting`, or `notConnectedSentence`), `null`
 * is one that answers. A toast is raised for a change seen while the page is mounted, once for each change of the sentence, never for a heartbeat. A page arriving finds the state as it is:
 * on a DAW that is off it says so unless it said the same a moment ago (`TOAST_ACTION_MS`), so a narrator on a limited page always knows why; on a DAW that answers it says nothing,
 * and never "connected" for a change the narrator was not there to see. The toast carries the one button that opens the dialog with the reasons, for as long as an action toast stays, and no
 * button while that dialog is already open (closing it says the toast again, with the button). It yields its place to feedback that arrives behind it (`yields`). Nothing is drawn in a page or its header.
 */
export function useDawToast(off: string | null, name: string, details: () => void, dialogOpen = false): void {
  const overlay = useOverlay();
  const owner = useRef({ open: details });
  owner.current.open = details;
  useEffect(() => {
    const mine = owner.current;
    owners.push(mine);
    return () => {
      owners.splice(owners.indexOf(mine), 1);
    };
  }, []);
  const dialog = useRef(dialogOpen);
  dialog.current = dialogOpen;
  const arrived = useRef(false);
  // Whether the toast on screen offers the dialog, so it can be said again without the button once the dialog is up.
  const offered = useRef(false);
  useEffect(() => {
    const arriving = !arrived.current;
    arrived.current = true;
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
      if (off === null) {
        told = null;
        toldAt = now;
        return;
      }
      const fresh = was === off && now - toldAt < TOAST_ACTION_MS;
      told = off;
      if (!fresh) {
        toldAt = now;
        say(off);
      }
      return;
    }
    if (off === was) return;
    told = off;
    toldAt = now;
    if (off !== null) say(off);
    else if (was) {
      offered.current = false;
      overlay.toast(`${isolatedIfRtl(sentenceName(name))} is connected.`, { topic: DAW_TOPIC, yields: true });
    }
  }, [off, name, overlay]);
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
