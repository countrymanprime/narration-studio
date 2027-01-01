import type { KeyHintItem, KeyStrip } from './keyHint';
import { sliderStep } from './sliderStep';
import type { CommandId } from './commands.catalog';
import { serializeGesture, type Gesture } from './gestures';
import type { Keymap } from './keymap';

// A resolved keyboard gesture's `code` is the physical key, not the character it types, so it reads "Slash" rather than
// "?"; this is the one place that turns a code back into a cap a narrator recognises. The sheet, the Settings key list and
// the footers all draw their caps from here (docs/architecture/studio-shell-and-registries.md#command-providers-and-go-to: help is derived, not a second list).
const NAMED_CODES: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  BracketLeft: '[',
  BracketRight: ']',
  Slash: '/',
  Comma: ',',
  Period: '.',
  Equal: '=',
  Minus: '-',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Backslash: '\\',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
  NumpadDecimal: 'Num .',
  ContextMenu: 'Menu',
  Escape: 'Esc',
  NumpadEnter: 'Num Enter',
  Space: 'Space',
  BrowserBack: 'Browser Back',
  BrowserForward: 'Browser Forward',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
};

export function codeLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad') && code.length === 7) return `Num ${code.slice(6)}`;
  return NAMED_CODES[code] ?? code;
}

/** The caps for one gesture, modifiers first, named as `KeyChord` knows them. A MIDI or HID gesture has no key caps to
 * draw, so it falls back to its serialised form rather than pretending to be a keyboard chord. */
export function gestureKeys(gesture: Gesture): string[] {
  if (gesture.source !== 'keyboard') return [serializeGesture(gesture)];
  return [...gesture.modifiers, codeLabel(gesture.code)];
}

// The values `aria-keyshortcuts` names keys by (the key's own value, not the physical code a gesture holds): "Control", "Enter", "/".
const ARIA_MODIFIERS: Record<string, string> = { Ctrl: 'Control', Alt: 'Alt', Shift: 'Shift', Meta: 'Meta' };
const ARIA_KEYS: Record<string, string> = {
  NumpadEnter: 'Enter',
  Slash: '/',
  Quote: "'",
  Backquote: '`',
  Semicolon: ';',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Equal: '=',
  Minus: '-',
  Comma: ',',
  Period: '.',
  NumpadAdd: 'Plus',
  NumpadSubtract: '-',
  NumpadDecimal: '.',
  NumpadMultiply: '*',
  NumpadDivide: '/',
};
const ariaKey = (code: string): string =>
  code.startsWith('Key') ? code.slice(3) : code.startsWith('Digit') ? code.slice(5) : /^Numpad\d$/.test(code) ? code.slice(6) : (ARIA_KEYS[code] ?? code);

/** One keyboard gesture as an `aria-keyshortcuts` value ("Control+Z", "Control+PageUp"), built from the key's code, not from the caps drawn for it. Empty for MIDI or HID. */
export function gestureAriaShortcut(gesture: Gesture): string {
  if (gesture.source !== 'keyboard') return '';
  return [...gesture.modifiers.map((modifier) => ARIA_MODIFIERS[modifier] ?? modifier), ariaKey(gesture.code)].join('+');
}

/** The value of `aria-keyshortcuts` for a command's gestures, from the keymap: each keyboard gesture as its modifiers and key joined by "+" (ARIA's key values), separated by spaces. A pedal has no keys to name. */
export function ariaKeyShortcuts(gestures: readonly Gesture[]): string | undefined {
  const once = [...new Set(gestures.map(gestureAriaShortcut).filter((value) => value !== ''))];
  return once.length > 0 ? once.join(' ') : undefined;
}

/** The narrator's take keys as caps, first the one drawn and then the alternatives: Space, Enter and Num Enter by default, a rebound F8 or a pedal as they are bound. */
export function takeKeyChords(keymap: Keymap): string[][] {
  const seen = new Set<string>();
  // A key bound twice is one key: it is named once.
  return (keymap['reading.toggle'] ?? []).map(gestureKeys).filter((chord) => !seen.has(chord.join('+')) && seen.add(chord.join('+')) !== undefined);
}

/** A fact about the screen that decides whether a conditional hint shows. */
type FooterCondition = 'pickupSession' | 'chapterView' | 'voiceFolders' | 'coldRead' | 'narratorOff' | 'bookmarks' | 'recordingEnd';

/**
 * One footer's hints: the command whose first gesture is drawn, any `with` commands whose caps follow it in one chord
 * ("↑ ↓"), and the short word beside them. A `when` hint shows only while that condition is active; an `off` hint is drawn struck through while one of its conditions is active.
 */
export type FooterSpec = readonly {
  id: CommandId;
  with?: readonly CommandId[];
  /** The label while the main button reads Cold read, when the key then does that. */
  coldLabel?: string;
  /** The label in a pickup session, when the key then goes somewhere else. */
  pickupLabel?: string;
  label: string;
  when?: FooterCondition;
  /** Every gesture the command has is drawn, the first as the hint's keys and the rest as `also` (the take keys: Space, Enter and a pedal's key). */
  every?: true;
  /** The hint keeps the first row when the strip wraps (`KeyHintItem.pin`). */
  pin?: true;
  /** Where a page that shows its keys where they act (#5144) puts this label, and the button it stands over. */
  place?: KeyHintItem['place'];
  target?: KeyHintItem['target'];
  stacked?: boolean;
  span?: boolean;
  unless?: string;
  /** The hint is drawn struck through while the first of these conditions that is active holds, with its reason as the tooltip. */
  off?: readonly { when: FooterCondition; reason: string }[];
  /** What stands here while a slider has the keyboard (`KeyHintItem.held`): these caps and words, whatever the command's keys are. */
  held?: KeyHintItem['held'];
  /** While one of these has the keyboard, the hint shows the first keys of its commands that the slider does not take, or nothing. */
  besideSlider?: readonly KeyStrip[];
}[];

/** A hint that is not a key ("Right-click"), drawn right after the hint of the command it names. */
export type FooterExtra = readonly { after: CommandId; keys: string[]; label: string }[];

export type FooterSurface = 'booth' | 'proof';

/**
 * The footers' specs, in the order of the mock's key hints. A spec may name only an id the catalogue has (`hints.test.ts`
 * fails otherwise), so the Editing footer joins this table in the slice that adds its commands.
 */
// The Booth names no label for `booth.mode.switch`, the text size or the rest of the sheet: "All shortcuts" has them.
/** Why the Booth's voice keys do nothing in a cold read: the hints' tooltip, and the start of the sentence the keys answer with. */
export const COLD_READ_NO_VOICE_REASON = 'A cold read needs no voice';

/** Why R does nothing to a take the DAW started: the sentence its key answers with (#5053 will bring it into the app). */
export const STOP_FIRST_TO_ROLL = 'Stop this take first, then roll again.';
const COLD_READ = { when: 'coldRead', reason: COLD_READ_NO_VOICE_REASON } as const;
/** Why the voice keys do nothing to a take the DAW started: the voice control and the keys' answer. */
export const STOP_FIRST_FOR_VOICE = 'Stop this take first, then change the voice.';

/** Why Num 0 chooses no Narrator (#3581): the struck hint's tooltip and the "Who is in" dialog say it. */
export const NARRATOR_OFF_REASON = 'The Narrator track is turned off as not a voice';
const NARRATOR_OFF = { when: 'narratorOff', reason: NARRATOR_OFF_REASON } as const;

const SELECTED_NOTE = 'tr[data-row][aria-current="true"]';
const DECISIONS = '[aria-label="Resolution"] button';

export const FOOTER_SPECS: Record<FooterSurface, FooterSpec> = {
  booth: [
    // The line: what moves the reading. The top edge: what goes back; the bottom edge: what goes forward. A button's label points at it (#5144).
    { id: 'booth.word.prev', label: 'Word back', place: 'line' },
    { id: 'booth.word.next', label: 'Next word', place: 'line' },
    { id: 'booth.phrase.prev', label: 'Phrase back', place: 'line' },
    { id: 'booth.phrase.next', label: 'Next phrase', place: 'line' },
    { id: 'bookmark.here', label: 'Bookmark', place: 'line' },
    { id: 'booth.exit', label: 'Exit to Script', pickupLabel: 'Exit to Pickups', place: 'top' },
    { id: 'booth.fullscreen', label: 'Full screen', place: 'top' },
    { id: 'booth.top', label: 'Back to top', place: 'top' },
    { id: 'bookmark.prev', label: 'Bookmark before', when: 'bookmarks', place: 'top' },
    { id: 'booth.pickup.prev', label: 'Previous pickup', when: 'pickupSession', place: 'top' },
    { id: 'reading.toggle', label: 'Record', coldLabel: 'Cold read', every: true, place: 'button', target: '[data-keys-target="record"]' },
    { id: 'booth.voice.list', label: 'Voices', when: 'voiceFolders', off: [COLD_READ], place: 'button', target: '[data-keys-target="voice"]' },
    // With no take running these start one on that voice, so their words say "Record"; each key has its own label, so two never read as a chord.
    { id: 'booth.voice.0', label: 'Record the Narrator', when: 'voiceFolders', off: [COLD_READ, NARRATOR_OFF], place: 'bottom' },
    { id: 'booth.voice.prev', label: 'Record previous voice', when: 'voiceFolders', off: [COLD_READ], place: 'bottom' },
    { id: 'booth.voice.next', label: 'Record next voice', when: 'voiceFolders', off: [COLD_READ], place: 'bottom' },
    { id: 'booth.end', label: 'Where the recording ends', when: 'recordingEnd', place: 'bottom' },
    { id: 'bookmark.next', label: 'Bookmark after', when: 'bookmarks', place: 'bottom' },
    { id: 'booth.pickup.next', label: 'Next pickup', when: 'pickupSession', place: 'bottom' },
    { id: 'help.shortcuts', label: 'All shortcuts', place: 'keys' },
  ],
  proof: [
    // With the keys shown (#5144): the notes' keys by the selected row, the chapter's at its picker. The decisions name their keys on their buttons.
    { id: 'proof.note.prev', with: ['proof.note.next'], label: 'Notes', besideSlider: ['window', 'window-edge'], place: 'line' },
    { id: 'proof.note.hear', label: 'Hear', place: 'line' },
    {
      id: 'proof.chapter.prev',
      with: ['proof.chapter.next'],
      label: 'Previous / next chapter',
      // The arrows are the slider's there, also when Chapter has other keys (#4833).
      held: { window: { keys: ['←', '→'], label: 'Window' }, 'window-edge': { keys: ['←', '→'], label: 'Edge' } },
      place: 'button',
      target: '[role="group"][aria-label="Chapter"] button:not([data-chapter-picker])',
      stacked: true,
      span: true,
    },
    // With the selected row out of view, or a button too far down to see, their keys are named at the bottom of the window (`unless`).
    { id: 'proof.note.prev', with: ['proof.note.next'], label: 'Notes', place: 'keys', unless: SELECTED_NOTE },
    { id: 'proof.note.hear', label: 'Hear', place: 'keys', unless: SELECTED_NOTE },
    { id: 'proof.decide.pickup', label: 'Pickup', place: 'keys', unless: DECISIONS },
    { id: 'proof.decide.edit', label: 'Edit', place: 'keys', unless: DECISIONS },
    { id: 'proof.decide.waive', label: 'Fine', place: 'keys', unless: DECISIONS },
    { id: 'proof.decide.defer', label: 'Defer', place: 'keys', unless: DECISIONS },
    { id: 'proof.escape', label: 'All chapters', when: 'chapterView', place: 'keys' },
    { id: 'undo.last', label: 'Undo', place: 'keys' },
    { id: 'help.shortcuts', label: 'All shortcuts', place: 'keys' },
  ],
};

const FOOTER_EXTRAS: Record<FooterSurface, FooterExtra> = {
  booth: [],
  proof: [],
};

/** The non-key hints of one footer (a right-click is not a bindable gesture, so it is no catalogue row). The shortcut sheet draws each beside the command it follows. */
export function nonKeyHints(surface: FooterSurface): FooterExtra {
  return FOOTER_EXTRAS[surface];
}

/** Whether a focused slider takes this gesture for itself, so the page never sees it. */
const sliderTakes = (gesture: Gesture): boolean =>
  gesture.source === 'keyboard' &&
  sliderStep({
    key: gesture.code,
    shiftKey: gesture.modifiers.includes('Shift'),
    altKey: gesture.modifiers.includes('Alt'),
    ctrlKey: gesture.modifiers.includes('Ctrl'),
    metaKey: gesture.modifiers.includes('Meta'),
  }) !== null;

/** `held` for a hint beside a slider: the commands' first keys that still reach the page there, Previous then Next as everywhere, or `null` when none is left. */
function besideSliderHeld(keymap: Keymap, ids: readonly CommandId[], strips: readonly KeyStrip[], label: string): KeyHintItem['held'] {
  const left = ids.flatMap((id) => keymap[id]?.find((gesture) => !sliderTakes(gesture)) ?? []);
  const stands = left.length > 0 ? { keys: chordKeys(left), label } : null;
  return Object.fromEntries(strips.map((strip) => [strip, stands]));
}

/** The caps of commands drawn as one chord. A key that carries the same modifiers as the one before is drawn without them ("Alt [ ]", not "Alt [ Alt ]"). */
function chordKeys(gestures: readonly Gesture[]): string[] {
  return gestures.flatMap((gesture, i) => {
    const keys = gestureKeys(gesture);
    const before = gestures[i - 1];
    if (!before || gesture.source !== 'keyboard' || before.source !== 'keyboard') return keys;
    const same = gesture.modifiers.length === before.modifiers.length && gesture.modifiers.every((modifier, k) => modifier === before.modifiers[k]);
    return same ? keys.slice(gesture.modifiers.length) : keys;
  });
}

/**
 * `KeyHints` props for one footer from the narrator's keymap: the first gesture of each command in spec order. A command
 * with no gesture is left out, not drawn as an empty cap. `spec` and `extra` default to the surface's own; a test passes
 * others. `active` holds the conditions that are true now, so a `when` hint shows only while its condition is in it.
 */
export function footerHints(
  surface: FooterSurface,
  keymap: Keymap,
  spec: FooterSpec = FOOTER_SPECS[surface],
  extra: FooterExtra = FOOTER_EXTRAS[surface],
  active: ReadonlySet<FooterCondition> = new Set(),
): KeyHintItem[] {
  const hints: KeyHintItem[] = [];
  for (const {
    id,
    with: more = [],
    label,
    coldLabel,
    pickupLabel,
    when,
    off,
    every,
    pin,
    place,
    target,
    stacked,
    span,
    unless,
    held: fixed,
    besideSlider,
  } of spec) {
    if (when && !active.has(when)) continue;
    // A pair with one key taken away keeps its word beside the key that is left (#4857).
    const gestures = [id, ...more].flatMap((commandId) => keymap[commandId]?.[0] ?? []);
    const held = besideSlider ? besideSliderHeld(keymap, [id, ...more], besideSlider, label) : fixed;
    // A command with no key still has a place for what stands there while a slider has the keyboard.
    if (held && gestures.length === 0) hints.push({ keys: [], label, id: `hint-${id}`, held });
    if (gestures.length > 0) {
      const struck = off?.find((each) => active.has(each.when));
      hints.push({
        keys: chordKeys(gestures),
        ...(every && (keymap[id]?.length ?? 0) > 1 ? { also: (keymap[id] ?? []).slice(1).map(gestureKeys) } : {}),
        label: (active.has('coldRead') && coldLabel) || (active.has('pickupSession') && pickupLabel) || label,
        id: `hint-${id}`,
        ...(pin ? { pin: true } : {}),
        ...(place ? { place } : {}),
        ...(target ? { target } : {}),
        ...(stacked ? { stacked } : {}),
        ...(span ? { span } : {}),
        ...(unless ? { unless } : {}),
        ...(held ? { held } : {}),
        ...(struck ? { off: true, offReason: struck.reason } : {}),
      });
    }
    for (const hint of extra) if (hint.after === id) hints.push({ keys: hint.keys, label: hint.label });
  }
  return hints;
}
