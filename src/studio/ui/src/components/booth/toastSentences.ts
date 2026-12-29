// The Booth's own sentences that a narrator reads in a toast. Each fits two lines beside the buttons it comes with (`TOAST_CHAR_BUDGET`, #4095): the reason and the fix are on screen
// without a scroll. They live here, with no imports of the hooks that say them, so the guard (`refusalSentences.test.ts`) and the layout check
// (`tests/visual/booth-refusals-two-lines.spec.ts`) read the same text the Booth shows.
import type { DawKind } from '../../api/contracts/daw';
import { recorderName, recorderNameCapital, recordsInApp } from '../../studio/dawNames';

/** The sentences a failed stop says: plain messages, or with Retry. */
export const LISTENING_STILL_OPEN = 'The Booth could not stop listening, so your microphone may still be open. Quit and reopen the app.';
export const LISTENING_STOP_FAILED = 'The Booth could not stop listening, so your microphone may still be open. Press Retry.';

/** Said when a take that is still recording lost its text-following. */
export const TAKE_UNFOLLOWED = 'The text could not follow your voice for this take. Press Stop, then record again.';

/** Where the narrator is sent to look: the recorder by name, except the app's own, whose name is too long for two lines and which has no window of its own ("the take"). */
const lookIn = (daw: DawKind | undefined): string => (recordsInApp(daw) ? 'the take' : recorderName(daw));

/** Said when a roll the Booth stopped waiting for lands after all. */
export const rollLandedSentence = (daw: DawKind | undefined): string =>
  recordsInApp(daw)
    ? 'A late roll has landed and a take may have been cut. Check the take.'
    : `A late roll has landed, so ${recorderName(daw)} may be recording and a take may have been cut. Check ${recorderName(daw)}.`;

/** Said when the recorder did not answer a roll in time. */
export const rollTimeoutSentence = (daw: DawKind | undefined): string =>
  `${recorderNameCapital(daw)} did not answer the roll. The take may still run; check ${lookIn(daw)}, then roll again.`;

/** Where a passage was recorded is not known, could not be read, or did not come back in time: nothing was started. */
export const NOT_KNOWN = 'Where this passage was recorded is not known, so no take was started.';
export const LOOKUP_FAILED = 'The earlier recording could not be read.';
export const LOOKUP_SLOW = 'The earlier recording could not be read in time.';

/**
 * What the Booth says when the DAW answered that a take this app started has stopped: the narrator's own Stop there. The app's own
 * recorder has no other place to stop a take, so its take ended by itself: `why` is the recorder's own sentence for it (the host words it, so it is not held to the budget), if it has one.
 */
export const stoppedInDaw = (daw: DawKind | undefined, why = ''): string =>
  recordsInApp(daw)
    ? `${why ? `${why.replace(/[.\s]+$/, '')}. ` : ''}The take ended. Its audio is kept in the project's Recordings folder; press Record for the next one.`
    : `${recorderNameCapital(daw)} stopped recording. The take ended there; press Record to start the next one.`;

/**
 * What the Booth says once a DAW that went quiet during a take answers again: its own take ended when it went quiet, and what the DAW did with the audio is for the narrator to check.
 * A take the DAW started (`byDaw`) is only followed, so the app's own recorder never has one: its name would not fit the sentence.
 */
export const backInDaw = (daw: DawKind | undefined, byDaw: boolean): string => {
  const name = recorderNameCapital(daw);
  // A take the DAW started was only followed: the Booth stopped listening, it did not end anything.
  if (byDaw) return `${name} answers again. The Booth stopped listening; check in ${recorderName(daw)} that it still records.`;
  return `${name} answers again. This window ended the take when it went quiet; check that ${recorderName(daw)} kept it.`;
};

/** What the Booth says when the DAW stopped answering during a take: it did not say the take ended, and may still be recording. */
export const lostInDaw = (daw: DawKind | undefined): string =>
  `${recorderNameCapital(daw)} stopped answering, so the Booth can't tell if the take still runs. Check ${lookIn(daw)}.`;

/** What the Booth says when Stop (or a roll, or a voice change) is pressed on a take the DAW started: the app never stops a take it did not start (#3666). */
export const heldInDawSentence = (daw: DawKind | undefined, what: 'stop it' | 'roll again' | 'change the voice' = 'stop it'): string =>
  `${recorderNameCapital(daw)} started this take, so ${what} in ${recorderName(daw)}.`;

/** What the Booth says when a press inside the start guard is ignored. */
export const START_GUARD_SENTENCE = 'Recording just started. Press again in a moment if you meant to stop.';

/** What the Booth says when a take key lands inside the second after "Stop recording?" was answered with Keep recording or its Close (`takeKeys.ts`): the press is ignored, and it says so. */
export const KEEP_HOLD_SENTENCE = 'You kept the take going. Press again in a moment if you meant to stop.';

/** What the Booth says when an Enter is taken for the second press of a double one (`pickHold.ts`), with a take running or with none: a press that does nothing says so (#4339). */
export const PICK_HOLD_IDLE_SENTENCE = 'Enter came just after a choice, so nothing started. Press again to record.';
export const PICK_HOLD_SENTENCE = 'Enter came just after a choice, so the take goes on. Press again to stop.';

/** What the Booth says when a take key lands while a chapter change is under way (the address asks for a chapter this page does not draw yet): nothing started, and it says so. */
export const CHAPTER_OPENING_SENTENCE = 'The chapter is opening, so nothing started. Press again in a moment.';

/** A press kept while the DAW was asked what it records, and not answered within its limit (#5019). */
export const dawNoAnswerSentence = (name: string): string => `${name} did not say in time whether it is recording, so no take was started.`;
/** The narrator stopped the DAW while a press waited for its take. */
export const dawStoppedSentence = (name: string): string => `${name} stopped recording, so the Booth started no take.`;
/** The take the DAW held turned out to be this chapter's. */
export const dawFollowedSentence = (name: string): string => `${name} is already recording this chapter’s take, so the Booth is following it.`;
/** The button, the menu rows and Home that take the reading to the chapter's first word (#5039). */
export const BACK_TO_TOP = 'Back to the top';
/** What Record does next, said once back at the top of a chapter that has audio. */
export const TOP_KEEPS_AUDIO = 'At the top. Record starts here, over the earlier audio.';
/** The built-in recorder writes each take as its own file. */
export const TOP_NEW_TAKE = 'At the top. Record makes a new take; the old takes are kept.';
/** Another DAW that cannot punch in. */
export const TOP_APPENDS = 'At the top. The new take goes after the old audio.';
/** A DAW whose punch replaces audio, and asks first. */
export const TOP_ASKS = 'At the top. Record asks before it replaces any audio.';
/** At the top, where what Record will do cannot be known (the DAW is off or not read yet). */
export const TOP_ONLY = 'At the top.';
/** At the top, where the host says Record would refuse the start: for want of a recording check, or for anything else. The press gives the reason:
 * with it here, the notice was cut off at 960. */
export const TOP_NEEDS_CHECK = 'At the top. Record needs a new recording check to start here.';
export const TOP_REFUSED = 'At the top, but Record cannot start here.';
/** "Back to the top" with the reading already there and nothing recorded: the press is answered all the same. */
export const TOP_ALREADY = 'Already at the top.';
export const NOTHING_TO_READ = 'There is nothing to read here yet.';
/** A press right after a take that ended by itself (the chapter's last word, a stop in the DAW): it was aimed at Stop, so it starts nothing and says so. */
export const TAKE_JUST_ENDED = 'The take had just ended, so that press started nothing. Press Record to start a new one.';
/** A press dropped before the DAW had it, because the narrator moved on: said where they land (#5027). */
export const DROPPED_BY_CHAPTER = 'No take was started: the chapter changed first. Press Record to start one here.';
export const DROPPED_BY_LEAVING = 'No take was started: you left the Booth first. Press Record in the Booth to start one.';
/** Said while a press waits for the chapter's microphone and devices to be read (a chapter just opened); the take then starts (#5019). */
export const WAITING_FOR_MICROPHONE = 'Getting the microphone ready, then the take starts.';

/** Said when the DAW refuses a roll and gives no words (or only characters that draw nothing). */
export const ROLL_REFUSED = 'The DAW refused to roll again.';

/** Said when the listening has not answered about 10 s into a press (#3389); `recorder` names what records meanwhile, null when nothing does yet. */
export const notFollowingYet = (recorder: string | null): string => `The text is not following yet.${recorder ? ` ${recorder} is still recording.` : ''}`;
/** Said when the listening is given up on while the take runs: the take stays. */
export const KEPT_UNFOLLOWED = 'The take is kept, but the text will not follow it.';

/** Said about a second into a take's wait for the chapter's text (#4543). */
export const WAITING_FOR_TEXT = 'Waiting for the chapter’s text.';
/** Said when the text a take waited for could not be read. */
export const TEXT_NOT_READ = 'The chapter’s text could not be read, so no take was started.';

/** Said when a chapter change ends a cold read. */
export const COLD_READ_CHAPTER_CHANGED = 'The cold read ended because the chapter changed.';

/** The offer to check a take against the script, with the Check recordings button. */
export const CHECK_OFFER = 'Check this recording against the script?';

/** Said when a start the press had given up on went through after all, or a take began as the Booth was left, and then could not be stopped: the take is still recording in the DAW. */
export const unseenTakeNotStopped = (how: 'late' | 'leaving', why: string, recorder: string): string =>
  `${how === 'late' ? 'A late take' : 'A take started as you left'} could not be stopped: ${why} Stop it in ${recorder}.`;

/** Said when Record did not start because the text could not follow the voice: `reason` is the listening's own, `kept` when the take was kept (nothing is then said to be unrecorded). */
export const listeningFailedSentence = (reason: string, kept: boolean): string =>
  `Recording did not start: ${(reason || 'the text could not follow the voice').replace(/[.\s]+$/, '')}.${kept ? '' : ' Nothing was recorded.'}`;

/** Said once when a restore never got to the host; the host's own sentence for the other case (`soloLeftSentence` in bindings_daw_solo.go, the golden `daw-solo-restore-refused.json`) reads the same. */
export const soloLeftSentence = (dawName: string): string =>
  `${dawName} could not unsolo the chapter's track, so others may stay silent. Unsolo it in ${dawName}.`;

/** A record start that is taking long (a slow DAW link), said once, a few seconds in (#4355). */
export const startWaitingSentence = (daw: DawKind | undefined): string => `Waiting for ${recorderName(daw)} to start the take. Press again to call it off.`;
/** The DAW records the take that was called off, and its stop is not yet answered. */
export const startedCalledOffSentence = (daw: DawKind | undefined): string => `${recorderNameCapital(daw)} started the take you called off. Stopping it…`;
/** A voice chosen while a take is starting: it changes nothing, calls nothing off and starts nothing (#4355, #4380). The host says the same. */
export const VOICE_KEY_START_OUT = 'A take is starting. Choose the voice once it has started.';
/** A voice key's take that is not started, since the DAW never confirmed the voice (#4355). */
export const NO_TAKE_UNCONFIRMED_VOICE = 'No take was started, because the voice was not confirmed in time.';
/** The take key called off a start the DAW did not have yet: nothing will be recorded. */
export const START_CALLED_OFF = 'Take called off.';
/** The take key called off a start the DAW already has. */
export const START_CALLED_OFF_SENT = (daw: DawKind | undefined): string => `Take called off. If ${recorderName(daw)} starts it, the Booth stops it.`;
