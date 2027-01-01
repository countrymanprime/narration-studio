// What a launch's DAW kind is called in a sentence, and whether the app's own recorder is what records. Pages ask these, never type a DAW's name.
import type { DawKind } from '../api/contracts/daw';
import { readableFailure, reasonSentence } from '../api/errorMessage';
import { isolatedIfRtl } from '../visibleText';

/** What the Booth calls what records: the DAW's name, "the built-in recorder" for the app's own, "the DAW" before anything is known. */
export function recorderName(daw: DawKind | undefined): string {
  if (daw === 'Built-in') return 'the built-in recorder';
  return daw && daw !== 'none' ? daw : 'the DAW';
}

/** A recorder's name for the start of a sentence: the one place the capital is made. */
export const capitalised = (name: string): string => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;

/** `recorderName` for the start of a sentence. */
export function recorderNameCapital(daw: DawKind | undefined): string {
  return capitalised(recorderName(daw));
}

/**
 * What the Booth says when a stop, an undo or a start got no answer in the time given: who did not answer, never "the stop did". What that leaves unknown
 * (the take may still run) is said by the question or the toast around it. `name` is the recorder as the page writes it (`recorderName`).
 */
export function noAnswerSentence(name: string): string {
  return `${capitalised(name)} did not answer in time.`;
}

/**
 * The one sentence for the DAW being off, in the dialog's own words ("REAPER is not connected."), or for a project the DAW turned away, or for its answering again (`form`). The DAW's toast, the Booth's dialog and the dialog's title say the
 * same thing; the name is isolated for a right-to-left one. `name` is as the page writes it (`recorderName`).
 */
export type ConnectForm = 'notConnected' | 'title' | 'turnedAway' | 'connected';
export function connectSentence(name: string, form: ConnectForm = 'notConnected'): string {
  if (form === 'title') return `${isolatedIfRtl(capitalised(name))} is not connected`;
  if (form === 'turnedAway') return `${isolatedIfRtl(capitalised(name))} started, but its project was turned away.`;
  if (form === 'connected') return `${isolatedIfRtl(capitalised(name))} is connected.`;
  return `${isolatedIfRtl(capitalised(name))} is not connected.`;
}

/** What a page says when a call to the DAW threw (the bridge is down) before the DAW was asked: who was not asked, and the reason. `name` is as the page writes it (`dawNameOf`, `recorderName`); `action` says what it was not asked to do ("stop"). It ends without a full stop: `playThrough` and `reasonSentence` add one. */
export function notAskedSentence(name: string, error: unknown, action?: string): string {
  return `${capitalised(name)} was not asked${action ? ` to ${action}` : ''}: ${readableFailure(error, 'the host gave no reason')}`;
}

/** What a page says when a stop it asked for failed: the reason (a refusal's `message`, or the thrown error as `notAskedSentence` words it) and where to stop it. `name` is as the page writes it. */
export function stopFailedSentence(name: string, failure: { refused: string } | { thrown: unknown }): string {
  const reason = 'refused' in failure ? failure.refused : notAskedSentence(name, failure.thrown, 'stop');
  return `${reasonSentence(reason)} Stop it in ${name}.`;
}

/** What the Booth says when a stop or an undo threw (the bridge is down): the recorder, not "the stop", is who could not be reached. Same `name` as `noAnswerSentence`. */
export function unreachedSentence(name: string): string {
  return `${capitalised(name)} could not be reached.`;
}

/** Whether the app's own recorder is what records: nothing else can start or end its take, so a take it reports is the app's. */
export const recordsInApp = (daw: DawKind | undefined): boolean => daw === 'Built-in';

/** The refusal for a DAW that has a different project open than the one linked here: a take or an edit would land in the wrong project. The Booth and the DAW tools menu say it the same way. */
export function wrongProjectReason(daw: DawKind | undefined, canOpen = false): string {
  const name = recorderNameCapital(daw);
  if (canOpen) return `${name} has a different project open than this book's. Open this book's project, or link the open one.`;
  return `${name} has a different project open than the one linked here. Open the linked project in ${name}, or link the open project.`;
}
