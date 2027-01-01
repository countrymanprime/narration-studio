// The sentences the Booth says about a take, written once: the record control, the page's status, the toasts that say what a take left behind and the setup
// dialog all use these, so the words cannot drift apart.

import { isolatedIfRtl, shortened } from '../../../visibleText';

/** How long an offer or a note about the take that just stopped stays ("Check recordings", the recorded amount being old). */
export const AFTER_TAKE_MS = 10_000;
/** The topic of the message that says the recorded amount is from before the take: an undo of the take takes it away (#3848). */
export const RECORDED_STALE_TOPIC = 'booth-recorded-stale';

/** What the app says of a take it stopped (and saved). */
export const TAKE_SAVED = 'Take saved';
/** Said when the lines held from a take the Booth was left with cannot go on Pickups: the take is saved all the same. */
export const LEFT_LINES_NOT_ADDED = `${TAKE_SAVED}, but the suspected lines were not added to Pickups. They are on Proof.`;
/** What is announced once a take's Undo has taken it back: "Undid: Take saved" read as if the take were saved (#4246). It names the chapter (#4777). */
export const takeUndone = (title?: string): string => (title ? `Removed the last take in ${isolatedIfRtl(shortened(title, 60))}.` : 'Removed the last take.');
/** What it says of a take it only saw end (one the DAW started). */
const TAKE_ENDED = 'The take ended';
/** What a toast that says what a take left behind opens with. */
export const takeToastOpener = (byDaw: boolean): string => (byDaw ? TAKE_ENDED : TAKE_SAVED);
/** The sentence for a take the DAW started that has ended there; `name` is the recorder as `recorderName` words it. */
export const takeEndedIn = (name: string): string => `${TAKE_ENDED} in ${name}.`;
/** "<DAW> is recording a take now.": what the wrong-project refusal and its dialog add when the DAW records; `name` as `recorderNameCapital` words it. */
export const recordingATakeNow = (name: string): string => `${name} is recording a take now.`;
/** The header's Stop answered that the recording is not one this app started. */
export const NOT_OUR_RECORDING = (name: string, short: string) =>
  `${name} is recording something this app did not start, so it was not stopped. Stop it in ${short}.`;
