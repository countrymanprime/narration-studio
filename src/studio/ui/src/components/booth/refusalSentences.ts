import { RECORDING_OVER_FROM_START } from './roll/useRoll';
// The Booth's own sentences that a narrator reads in a toast as plain messages or beside Retry or Check again, with the button each comes with, for the guard
// (`refusalSentences.test.ts`) and the layout check (`tests/visual/booth-refusals-two-lines.spec.ts`), for every recorder. The sentences are in `toastSentences.ts`,
// `recordCheck.ts` and `destination.ts`. Not listed: a sentence the DAW or the host words and the Booth shows as it came; `wrongProjectReason` (`dawNames.ts`, 122 characters for REAPER; the Booth
// toasts it only before the project's facts load or during a take, and the DAW tools menu shares it); and, for the app's own recorder, `stoppedInDaw` is 100 of 104 characters before the
// recorder's own reason (`why`), which opens it and is host-worded, so the real toast for Built-in nearly always scrolls.
import { DAW_KINDS, type DawCapabilities, type DawKind } from '../../api/contracts/daw';
import { noAnswerSentence } from '../../studio/dawNames';
import { createdSentence, destinationFor, LINK_GONE, TRACKS_UNREAD } from '../engine/destination';
import type { ToastButton } from '../primitives/toastBudget';
import { NOT_FOLLOWED_WHYS, recordCheck, type NotFollowedWhy } from './record/recordCheck';
import {
  backInDaw,
  CHECK_OFFER,
  heldInDawSentence,
  listeningFailedSentence,
  LISTENING_STILL_OPEN,
  LISTENING_STOP_FAILED,
  LOOKUP_FAILED,
  LOOKUP_SLOW,
  lostInDaw,
  NOT_KNOWN,
  ROLL_REFUSED,
  rollLandedSentence,
  rollTimeoutSentence,
  soloLeftSentence,
  CHAPTER_OPENING_SENTENCE,
  DROPPED_BY_CHAPTER,
  DROPPED_BY_LEAVING,
  TAKE_JUST_ENDED,
  TOP_APPENDS,
  TOP_ASKS,
  TOP_KEEPS_AUDIO,
  TOP_ALREADY,
  TOP_NEEDS_CHECK,
  TOP_NEW_TAKE,
  TOP_ONLY,
  TOP_REFUSED,
  dawFollowedSentence,
  dawNoAnswerSentence,
  dawStoppedSentence,
  WAITING_FOR_MICROPHONE,
  KEEP_HOLD_SENTENCE,
  PICK_HOLD_SENTENCE,
  PICK_HOLD_IDLE_SENTENCE,
  START_GUARD_SENTENCE,
  stoppedInDaw,
  TAKE_UNFOLLOWED,
  unseenTakeNotStopped,
} from './toastSentences';

export type BoothToastSentence = { button: ToastButton; name: string; text: string };

const capabilitiesOf = (daw: DawKind): DawCapabilities => ({ daw, reachable: true, capabilities: { record: { level: 'supported', available: true } } });

/** What Record says when pressed while the DAW records elsewhere, for a recorder and a reason: a message with Check again. */
export const elsewhereRefusal = (daw: DawKind, why: NotFollowedWhy) =>
  recordCheck(capabilitiesOf(daw), { tracks: 'unread', message: '', elsewhere: true, notFollowed: why });

export const BOOTH_TOAST_SENTENCES: readonly BoothToastSentence[] = [
  // The app's own recorder (`Built-in`) never records "elsewhere": nothing else can start or end its take (`recordsInApp`), so the refusal is not said there and its longer name is not held to the budget.
  ...DAW_KINDS.filter((daw) => daw !== 'Built-in').flatMap((daw) =>
    NOT_FOLLOWED_WHYS.map((why) => ({
      button: 'checkAgain' as const,
      name: `recording elsewhere, ${daw}, ${why}`,
      text: elsewhereRefusal(daw, why)?.reason ?? '',
    })),
  ),
  { button: 'checkAgain', name: 'a stop call that failed', text: 'Stop did not go through: REAPER did not answer. Check REAPER first.' },
  { button: 'retry', name: 'the listening did not stop (Retry)', text: LISTENING_STOP_FAILED },
  { button: 'plain', name: 'the listening may still be open', text: LISTENING_STILL_OPEN },
  { button: 'plain', name: 'the take lost the text', text: TAKE_UNFOLLOWED },
  { button: 'plain', name: 'the DAW did not say in time what it records', text: dawNoAnswerSentence('REAPER') },
  { button: 'plain', name: 'the DAW was stopped while a press waited', text: dawStoppedSentence('REAPER') },
  { button: 'plain', name: "the DAW already records this chapter's take", text: dawFollowedSentence('REAPER') },
  { button: 'plain', name: 'a press waits for the microphone', text: WAITING_FOR_MICROPHONE },
  { button: 'plain', name: "recording over from the start of the chapter's audio", text: RECORDING_OVER_FROM_START },
  { button: 'checkAgain', name: 'back at the top of a recorded chapter', text: TOP_KEEPS_AUDIO },
  { button: 'checkAgain', name: 'back at the top, a recorder that cannot punch', text: TOP_APPENDS },
  { button: 'checkAgain', name: 'back at the top, a punch that asks first', text: TOP_ASKS },
  { button: 'checkAgain', name: 'back at the top, the built-in recorder', text: TOP_NEW_TAKE },
  { button: 'checkAgain', name: 'back at the top, a DAW that is off', text: TOP_ONLY },
  { button: 'plain', name: 'already at the top', text: TOP_ALREADY },
  { button: 'checkAgain', name: 'back at the top where Record would refuse', text: TOP_REFUSED },
  { button: 'checkAgain', name: 'back at the top with no usable recording check', text: TOP_NEEDS_CHECK },
  { button: 'plain', name: 'a press just after a take ended by itself', text: TAKE_JUST_ENDED },
  { button: 'plain', name: 'a press was dropped by a chapter change', text: DROPPED_BY_CHAPTER },
  { button: 'plain', name: 'a press was dropped by leaving the Booth', text: DROPPED_BY_LEAVING },
  { button: 'plain', name: 'where the passage was recorded is not known', text: NOT_KNOWN },
  { button: 'fromEnd', name: 'where the passage was recorded could not be read', text: LOOKUP_FAILED },
  { button: 'fromEnd', name: 'where the passage was recorded did not come back in time', text: LOOKUP_SLOW },
  // A refused start's sentences are the host's (bindings_booth_punch.go), held to it by refusalSentences.test.ts: all but the last come with Record from the end.
  ...[
    'Not found: the chapter has not been checked yet.',
    'Not found: the chapter changed since its last check.',
    'This word is not in the last check of the chapter.',
    'No single spot to record over: part of it was cut.',
    'No one track to record over: two voices read it.',
  ].map((text): BoothToastSentence => ({ button: 'fromEnd', name: `the host refuses a chosen start: ${text}`, text })),
  {
    button: 'checkAgain',
    name: 'Record from the end with a script older than the app',
    text: "The app's script in REAPER is out of date. Restart REAPER, then try again.",
  },
  {
    button: 'plain',
    name: 'the host refuses a chosen start while the DAW does not answer',
    text: 'The audio engine is not answering. Check that it is open, then press Record again.',
  },
  ...DAW_KINDS.flatMap((daw): BoothToastSentence[] => [
    { button: 'plain', name: `a late roll landed (${daw})`, text: rollLandedSentence(daw) },
    { button: 'plain', name: `the roll got no answer (${daw})`, text: rollTimeoutSentence(daw) },
    { button: 'plain', name: `the take ended in the recorder (${daw})`, text: stoppedInDaw(daw) },
    { button: 'plain', name: `the recorder stopped answering during a take (${daw})`, text: lostInDaw(daw) },
  ]),
  // A take the DAW started is only followed, and the app's own recorder does not go quiet, so neither sentence is said for `Built-in`.
  ...DAW_KINDS.filter((daw) => daw !== 'Built-in').flatMap((daw): BoothToastSentence[] => [
    { button: 'plain', name: `the recorder answers again after a take it started (${daw})`, text: backInDaw(daw, true) },
    { button: 'plain', name: `the recorder answers again after a take this window ended (${daw})`, text: backInDaw(daw, false) },
  ]),
  // What the DAW made and linked (`createdSentence`), which names no track or chapter.
  ...(['REAPER', 'Audacity'] as const).flatMap((daw): BoothToastSentence[] => [
    { button: 'plain', name: `a track was made and linked (${daw})`, text: createdSentence({ track: { name: 'Opening' } }, daw) },
    {
      button: 'plain',
      name: `a folder was made and linked (${daw})`,
      text: createdSentence({ track: { name: 'Opening' }, voice: { guid: '{1}', name: 'Narrator', index: 1 } }, daw),
    },
  ]),
  { button: 'plain', name: 'a press inside the start guard is ignored', text: START_GUARD_SENTENCE },
  { button: 'plain', name: 'a take key right after Keep recording is ignored', text: KEEP_HOLD_SENTENCE },
  { button: 'plain', name: 'an Enter right after a choice is ignored during a take', text: PICK_HOLD_SENTENCE },
  { button: 'plain', name: 'an Enter right after a choice is ignored with no take', text: PICK_HOLD_IDLE_SENTENCE },
  { button: 'plain', name: 'a take key while a chapter is opening is refused', text: CHAPTER_OPENING_SENTENCE },
  { button: 'plain', name: 'the DAW refused a roll and gave no words', text: ROLL_REFUSED },
  // Its own button is Check recordings, a longer label than Check again; the question is 40 characters, so the Check again budget stands for it.
  { button: 'checkAgain', name: 'the offer to check a take against the script', text: CHECK_OFFER },
  { button: 'plain', name: 'the tracks are still being read', text: TRACKS_UNREAD },
  { button: 'plain', name: 'the chapter’s track is gone from the project', text: LINK_GONE },
  ...DAW_KINDS.flatMap((daw): BoothToastSentence[] =>
    (['stop it', 'roll again', 'change the voice'] as const).map((what) => ({
      button: 'plain',
      name: `${what} in the recorder that started the take (${daw})`,
      text: heldInDawSentence(daw, what),
    })),
  ),
  // A voice key pressed where no voice is listed, for every layout and what the chapter is linked to (`unknown` and `unread` are `LINK_GONE` and `TRACKS_UNREAD` above).
  ...(['flat', 'folders'] as const).flatMap((layout) =>
    (['none', 'track', 'empty', 'marked'] as const).map((link): BoothToastSentence => ({
      button: 'plain',
      name: `a voice key with no voice listed (${layout}, ${link})`,
      text: destinationFor(layout).noVoiceKeys(link),
    })),
  ),
  // The reasons the listening gives are the host's (`heard.reason`): these are the longest it is known to say; a longer one makes the toast scroll, with all of it reachable.
  ...(['The microphone could not be opened', 'The live model is not on this computer'] as const).flatMap((reason): BoothToastSentence[] => [
    { button: 'retry', name: `Record did not start: ${reason} (nothing kept)`, text: listeningFailedSentence(reason, false) },
    { button: 'retry', name: `Record did not start: ${reason} (take kept)`, text: listeningFailedSentence(reason, true) },
  ]),
  ...(['REAPER', 'Audacity'] as const).flatMap((daw): BoothToastSentence[] => [
    { button: 'plain', name: `a late take could not be stopped (${daw})`, text: unseenTakeNotStopped('late', noAnswerSentence(daw), daw) },
    { button: 'plain', name: `a take as the Booth was left could not be stopped (${daw})`, text: unseenTakeNotStopped('leaving', noAnswerSentence(daw), daw) },
    { button: 'plain', name: `the solo could not be taken off (${daw})`, text: soloLeftSentence(daw) },
  ]),
];
