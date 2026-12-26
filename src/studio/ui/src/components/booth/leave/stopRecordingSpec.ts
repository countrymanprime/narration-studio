import { brand } from '../../../brand.gen';
import { keyName } from '../../primitives/KeyCap';
import type { ConfirmSpec } from '../../../studio/journal/leaveGuard';

/** The three take keys that press a focused button instead of stopping the take, in the order the line names them. */
const BUTTON_KEYS = ['Enter', 'Num Enter', 'Space'];

const joined = (names: string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/**
 * What the question says the narrator's take keys do in it, built from the keys they have bound (`takeKeys`, caps by chord): Enter, Num Enter and Space give way to a focused button, and only
 * those of them that are bound take keys are named; a take key bound to a chord, a rebound key or a pedal always stops, and only when one is bound. No chord that is not bound is said to stop.
 */
function takeKeyClauses(takeKeys: string[][]): { gives: string; always: string } {
  const bound = BUTTON_KEYS.filter((name) => takeKeys.some((chord) => chord.length === 1 && chord[0] === name));
  const others = takeKeys.filter((chord) => !(chord.length === 1 && BUTTON_KEYS.includes(chord[0])));
  return {
    gives: bound.length > 0 ? `, unless a button has focus: then ${joined(bound)} ${bound.length === 1 ? 'presses' : 'press'} it` : '',
    always: others.length > 0 ? ' A rebound key, a chord you bound or a MIDI or HID pedal always stops.' : '',
  };
}

/** The words beside the take keys in "Stop recording?": the guide quotes them for the default keys (`booth.md`, and a test holds it to `TAKE_KEY_LINE`). */
const takeKeyLine = (takeKeys: string[][]): string => {
  const { gives, always } = takeKeyClauses(takeKeys);
  return `Stops the take and stays${gives}.${always}`;
};

export const TAKE_KEY_LINE = takeKeyLine([['Space'], ['Enter'], ['Num Enter']]);

/** The cancel label the mock's question uses; the shell's `ConfirmSpec` carries it as `cancelLabel`. */
const KEEP_RECORDING = 'Keep recording';

/** The `destination` of a move to the project picker: the question says the narrator is switching project, not leaving for a page (#4099). */
export const SWITCH_PROJECT = 'another project';
/** The `destination` of the window closing: the question says what closing the app does to the take (#4769). */
export const CLOSE_APP = 'close';

/** How long the refusal's way out ignores a press after it appears: the second click of a double-click on the button it replaced. */
const LEAVE_ANYWAY_ARM_MS = 400;

/** The label of the stop on a question about opening another chapter, and of its refusal's way out. */
export const CHAPTER_STOP_LABEL = 'Stop and open';
export const CHAPTER_OPEN_ANYWAY = 'Open anyway';

/** The second Enter of a double Enter on a jump menu row lands on the question that row raised; it must not answer it (#3349). */
export const IGNORE_ENTER_MS = 400;

/**
 * The question asked when the narrator leaves the Booth while a take records. `dawName` comes from the capability report
 * (the name `recorderName` gives), never hard-coded. A recording the app did not start is never stopped
 * so that question says the DAW keeps recording and offers no stop. `destination` is the rail page the move goes to, named in the sentence when there is one. `endUnconfirmed`: the
 * take is over as far as the Booth can tell, but the DAW went quiet before it said so, so the question says it may still be recording and names the page in its title.
 */
/** The keys as a screen reader should hear them in a sentence: "Space", "Space or Enter", "Space, Enter or Num Enter". */
const spokenKeys = (chords: string[][]): string => {
  // A pedal's gesture is a code (`midi:note:60`), never read out: it is "a MIDI or HID pedal".
  const names = chords.map((chord) => (/^(midi|hid):/.test(chord[0]) ? 'a MIDI or HID pedal' : chord.map(keyName).join(' + ')));
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
};

export function stopRecordingSpec(
  dawName: string,
  startedByApp: boolean,
  startPending = false,
  destination?: string,
  endUnconfirmed = false,
  takeKeys: string[][] = [],
): ConfirmSpec {
  const subject = dawName.charAt(0).toUpperCase() + dawName.slice(1);
  // Where the move goes, when a page of the rail owns it: "Leaving the Booth for Script ..." (#3529).
  // A destination that is the Booth itself is another chapter of it: the take stops, but the narrator does not leave.
  const switching = destination === SWITCH_PROJECT;
  const closing = destination === CLOSE_APP;
  const leaving = closing
    ? `Closing ${brand.name}`
    : switching
      ? 'Switching project'
      : destination === 'Booth'
        ? 'Opening another chapter'
        : destination
          ? `Leaving the Booth for ${destination}`
          : 'Leaving the Booth';
  // A chapter question opens a chapter: the narrator stays in the Booth, so "Stop and leave" would say the opposite (#3555). Staying hands focus back to the picker the question was asked from.
  const opens = destination === 'Booth';
  const stopLabel = closing ? 'Stop and close' : opens ? CHAPTER_STOP_LABEL : 'Stop and leave';
  const returnFocus = opens ? () => document.querySelector<HTMLElement>('[data-chapter-picker]') : undefined;
  if (!startedByApp) {
    return {
      // Another chapter is not leaving the Booth, and the take is one only REAPER can stop.
      title: opens ? 'Open another chapter?' : 'Leave the Booth?',
      // A take whose end was not confirmed (REAPER went quiet after it) is not known to run: the question says so.
      body: endUnconfirmed
        ? `${subject} may still be recording, and keeps recording after you ${opens ? 'open another chapter' : 'leave'} if it is. The app did not start this take, so it will not stop it; stop it in ${dawName}.`
        : `${subject} is recording and keeps recording after you ${opens ? 'open another chapter' : 'leave'}. The app did not start this take, so it will not stop it; stop it in ${dawName}.`,
      confirmLabel: opens ? 'Open' : 'Leave',
      // Both answers leave REAPER recording, so "Keep recording" would promise something Stay does not.
      cancelLabel: 'Stay',
      safeDefault: true,
      ignoreEnterAfterMs: IGNORE_ENTER_MS,
      returnFocus,
    };
  }
  if (startPending) {
    // The DAW has not said it records: the question never claims it does. It closes by itself if the start ends with no take.
    return {
      title: closing ? 'Close while a take is starting?' : opens ? 'Open while a take is starting?' : 'Leave while a take is starting?',
      body: `${subject} is starting a take. ${leaving} stops it once it has started.`,
      confirmLabel: stopLabel,
      cancelLabel: 'Stay',
      safeDefault: true,
      ignoreEnterAfterMs: IGNORE_ENTER_MS,
      returnFocus,
    };
  }
  if (endUnconfirmed) {
    // The take ended in the Booth's eyes, but the DAW stopped answering before it said so: the question says only what is known (#3528), so its title does not claim a take is
    // running ("Leave for Script?", where "Stop recording?" would), and the page is named there (#3529's destination) so the body stays as short as it was: no longer than the
    // running question's in a 320 px window, so the dialog does not grow into the toast that says the DAW stopped answering. "Stay" does not claim the take is recording.
    return {
      title: closing
        ? `Close ${brand.name}?`
        : switching
          ? 'Switch project?'
          : destination === 'Booth'
            ? 'Open another chapter?'
            : destination
              ? `Leave for ${destination}?`
              : 'Leave the Booth?',
      body: `${subject} may still be recording. ${closing || switching || opens ? leaving : 'Leaving'} tries to stop the take.`,
      confirmLabel: stopLabel,
      cancelLabel: 'Stay',
      safeDefault: true,
      ignoreEnterAfterMs: IGNORE_ENTER_MS,
      returnFocus,
    };
  }
  return {
    title: 'Stop recording?',
    body: `${subject} is recording. ${leaving} stops it and saves the take.`,
    confirmLabel: stopLabel,
    cancelLabel: KEEP_RECORDING,
    safeDefault: true,
    // The take key stops the take while this is open (`takeKeys.ts`); focus opens on the question itself, no button, and Keep recording is one Escape away.
    stopsTake: true,
    // The take key's line: the question has no shortcut sheet (Shift+/ does nothing over it), so the keys that stop the take are named here.
    ...(takeKeys.length > 0
      ? {
          keyHint: {
            keys: takeKeys[0],
            also: takeKeys.slice(1),
            action: takeKeyLine(takeKeys),
            // What a screen reader reads, in the question's description: the same words with every key named the same way.
            spoken: `${takeKeys.length === 1 ? 'The take key is' : 'The take keys are'} ${spokenKeys(takeKeys)}. ${takeKeys.length === 1 ? 'It stops' : 'They stop'} the take and ${takeKeys.length === 1 ? 'stays' : 'stay'} in the Booth${takeKeyClauses(takeKeys).gives}.${takeKeyClauses(takeKeys).always}`,
          },
        }
      : {}),
    ignoreEnterAfterMs: IGNORE_ENTER_MS,
    returnFocus,
  };
}

/** The question after a stop that was refused or never answered: the take may still run, and the narrator has a way out all the same. `sentence` says why. */
export function stopRefusedSpec(asked: ConfirmSpec, sentence: string, destination?: string): ConfirmSpec {
  const way = destination === CLOSE_APP ? 'close' : destination === 'Booth' ? 'open it' : 'leave';
  return {
    ...asked,
    title: 'Could not stop the take',
    body: `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)} You can ${way} anyway, but it may keep recording.`.trim(),
    confirmLabel: destination === CLOSE_APP ? 'Close anyway' : destination === 'Booth' ? CHAPTER_OPEN_ANYWAY : 'Leave anyway',
    // A double-click on the stop must not land on the way out that replaces it before the sentence can be read.
    armAfterMs: LEAVE_ANYWAY_ARM_MS,
    // The take key answers only the running take's "Stop recording?" (by stopping the take): this question's confirm leaves with the DAW still recording, so it keeps Keep recording as its default.
    stopsTake: false,
    keyHint: undefined,
  };
}

/**
 * The question as it reads once the take it asked about is over (#4770): the same answers in the same places, and the narrator still decides. `kept`: the take is
 * known to be saved. `asked` is the question it replaces, whose words keep their room so no button moves.
 */
export function takeOverSpec(asked: ConfirmSpec, kept: boolean, destination?: string): ConfirmSpec {
  const closing = destination === CLOSE_APP;
  const switching = destination === SWITCH_PROJECT;
  const opens = destination === 'Booth';
  return {
    title: closing
      ? `Close ${brand.name}?`
      : switching
        ? 'Switch project?'
        : opens
          ? 'Open another chapter?'
          : destination
            ? `Leave the Booth for ${destination}?`
            : 'Leave the Booth?',
    body: kept ? 'The take is saved.' : 'The take has ended.',
    confirmLabel: closing ? 'Close the app' : switching ? 'Switch' : opens ? 'Open' : 'Leave',
    cancelLabel: 'Stay',
    safeDefault: true,
    focusQuestion: true,
    holdPressesMs: LEAVE_ANYWAY_ARM_MS,
    reserve: { body: asked.reserve?.body ?? asked.body, keyHint: asked.reserve?.keyHint ?? asked.keyHint },
    returnFocus: asked.returnFocus,
  };
}
