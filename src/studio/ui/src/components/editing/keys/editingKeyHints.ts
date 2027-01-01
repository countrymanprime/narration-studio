import type { KeyHintItem } from '../../primitives/KeyHints';
import type { CommandId } from '../../../input/commands.catalog';
import { gestureAriaShortcut, gestureKeys } from '../../../input/hints';
import type { Keymap } from '../../../input/keymap';

/** One label: the command whose first gesture is drawn, the words beside it, and where it goes (`KeysLayer`). */
type HintSpec = {
  id: CommandId;
  /** The command whose key the label shows while `id` has none. */
  or?: CommandId;
  /** A second command on the same label, its key after a slash. */
  with?: CommandId;
  /** The second key is drawn without the modifiers it shares with the first ("Shift ← / →"). */
  brief?: boolean;
  label: string;
  /** `button`: over the button that declares the key (`aria-keyshortcuts`). `beside`: in the row by the current line's takes button. */
  place: NonNullable<KeyHintItem['place']>;
  group?: KeyHintItem['group'];
  /** The button, where it is not the one that declares the key. */
  at?: string;
  off?: boolean;
  offReason?: string;
  /** What stands here while the waveform or a handle of the range has the keyboard (`KeyHintItem.held`). */
  held?: KeyHintItem['held'];
};

const TOOLBAR = '[role="toolbar"][aria-label="Selection"]';
const BAR = '[role="toolbar"][aria-label="Playback and selection"]';
const CHAPTER_ARROWS = '[role="group"][aria-label="Chapter"] button:not([data-chapter-picker])';

/** Editing's keys where they act (#5144). Only ids; the caps come from the narrator's keymap. */
export const EDITING_FOOTER_SPEC: readonly HintSpec[] = [
  { id: 'editing.escape', label: 'Clear', place: 'keys' },
  { id: 'help.shortcuts', label: 'All shortcuts', place: 'keys' },
  { id: 'editing.drawer', label: 'Cleanup', place: 'button' },
  { id: 'editing.strip', label: 'Timeline', place: 'button' },
  { id: 'editing.chapter.prev', with: 'editing.chapter.next', label: 'Previous / next chapter', place: 'button', at: CHAPTER_ARROWS },
  {
    id: 'workspace.word.prev',
    label: 'Word back',
    place: 'button',
    group: 'words',
    held: { waveform: { keys: ['←', '→'], label: 'Scroll' }, 'range-edge': { keys: ['←', '→'], label: 'Edge' } },
  },
  { id: 'workspace.word.next', label: 'Next word', place: 'button', group: 'words', held: { waveform: null, 'range-edge': null } },
  {
    id: 'editing.word.extend.prev',
    with: 'editing.word.extend.next',
    brief: true,
    label: 'Select words',
    place: 'line',
    held: { waveform: { keys: ['Shift', '←', '→'], label: 'Scroll, large step' }, 'range-edge': { keys: ['Shift', '←', '→'], label: 'Edge, large step' } },
  },
  { id: 'workspace.play', label: 'Play', place: 'button', group: 'actions' },
  { id: 'editing.fx', label: 'Add FX', place: 'button', group: 'actions' },
  { id: 'editing.mute', label: 'Mute', place: 'button', group: 'actions' },
  { id: 'editing.voice-sample', label: 'Voice', place: 'button', group: 'actions' },
  { id: 'editing.takes.next', or: 'editing.takes.prev', label: 'Takes', place: 'button', group: 'actions' },
  { id: 'editing.delete', label: 'Delete', place: 'button', group: 'actions' },
  { id: 'editing.takes.next', or: 'editing.takes.prev', label: 'Takes', place: 'beside' },
  { id: 'editing.keep', label: 'Keep take', place: 'beside' },
  { id: 'editing.hide-others', label: 'Hide others', place: 'beside' },
];

/** The commands a refused edit turns off. */
const EDIT_OFF: ReadonlySet<CommandId> = new Set<CommandId>(['editing.delete', 'editing.mute', 'editing.fx']);

/** The labels with the ones a refused edit turns off marked so: a key that does nothing now shows none. */
export function editOffHints(spec: readonly HintSpec[], reason: string | null): HintSpec[] {
  return reason === null ? [...spec] : spec.map((hint) => (EDIT_OFF.has(hint.id) ? { ...hint, off: true, offReason: reason } : hint));
}

/** What Enter does now, for its label: it opens the card on a flagged word until T has opened the takes, and otherwise keeps a take. */
export function enterHintLabel({ takesOpen, onFlag }: { takesOpen: boolean; onFlag: boolean }): string {
  return onFlag && !takesOpen ? 'Open flag card' : 'Keep take';
}

/** "Escape" is drawn "Esc", as the mock draws it. */
const cap = (key: string): string => (key === 'Escape' ? 'Esc' : key);

/** The button among `scope` that declares this gesture. */
const declaring = (aria: string, scope = '') => `${scope} button[aria-keyshortcuts~="${aria.replace(/["\\]/g, '\\$&')}"]`.trim();

/**
 * The labels from the narrator's keymap: the first gesture of each command, so a rebound key shows its new gesture. A command with no gesture
 * has no label, and a button's label finds its button by the same gesture the button declares. `takes` is the current line's takes button.
 */
export function editingKeyHints(keymap: Keymap, spec: readonly HintSpec[] = EDITING_FOOTER_SPEC, takes?: string): KeyHintItem[] {
  return spec.flatMap(({ id, or, with: second, brief, label, place, group, at, off, offReason, held }) => {
    // With the command's own key taken away, `or` names what the label shows instead.
    const shown = or && !keymap[id]?.[0] ? or : id;
    const gesture = keymap[shown]?.[0];
    const hintId = place === 'beside' ? `hint-${id}@row` : `hint-${id}`;
    // A command with no key still has a place for what stands there while a handle has the keyboard.
    if (!gesture) return held ? [{ keys: [], label, id: hintId, place, held }] : [];
    const other = second ? keymap[second]?.[0] : undefined;
    const keys = gestureKeys(gesture).map(cap);
    const more = other ? gestureKeys(other).map(cap) : undefined;
    const aria = gestureAriaShortcut(gesture);
    const target =
      place === 'beside'
        ? takes
        : place === 'button'
          ? (at ?? (aria ? declaring(aria, group === 'actions' ? TOOLBAR : group === 'words' ? BAR : '') : undefined))
          : undefined;
    return [
      {
        keys,
        ...(more ? { also: [brief ? more.filter((part) => !keys.includes(part)) : more] } : {}),
        label,
        id: hintId,
        place,
        ...(target ? { target } : {}),
        ...(group ? { group, stacked: true } : {}),
        ...(group === 'actions' && aria ? { fallback: declaring(aria, BAR) } : {}),
        ...(at ? { stacked: true, span: true } : {}),
        ...(second && !at ? { stacked: true } : {}),
        ...(held ? { held } : {}),
        ...(off ? { off, ...(offReason ? { offReason } : {}) } : {}),
      },
    ];
  });
}

/** The commands the labels drawn name, both of a label that names two: what a held Alt must not turn into another chord. */
export function editingKeyCommands(hints: readonly KeyHintItem[]): CommandId[] {
  return hints.flatMap((hint) => {
    const id = hint.id?.slice('hint-'.length).split('@')[0];
    return EDITING_FOOTER_SPEC.filter((spec) => spec.id === id).flatMap((spec) => [spec.id, ...(spec.or ? [spec.or] : []), ...(spec.with ? [spec.with] : [])]);
  });
}
