import type { KeyHintItem } from '../../primitives/KeyHints';
import type { CommandId } from '../../../input/commands.catalog';
import { gestureAriaShortcut, gestureKeys } from '../../../input/hints';
import type { Keymap } from '../../../input/keymap';

/** One label: the command whose first gesture is drawn, the words beside it, and where it goes (`KeysLayer`). */
type HintSpec = {
  id: CommandId;
  /** The command whose key the label shows while `id` has none. */
  or?: CommandId;
  label: string;
  /** `button`: over the button that declares the key (`aria-keyshortcuts`), and nowhere while none is on screen. */
  place: NonNullable<KeyHintItem['place']>;
  off?: boolean;
  offReason?: string;
  /** What stands here while the waveform or a handle of the range has the keyboard (`KeyHintItem.held`). */
  held?: KeyHintItem['held'];
};

/** Editing's keys where they act (#5144). Only ids; the caps come from the narrator's keymap. */
export const EDITING_FOOTER_SPEC: readonly HintSpec[] = [
  { id: 'editing.escape', label: 'Clear', place: 'top' },
  { id: 'editing.drawer', label: 'Cleanup', place: 'button' },
  { id: 'editing.chapter.prev', label: 'Chapter', place: 'top' },
  { id: 'editing.chapter.next', label: 'Chapter', place: 'top' },
  {
    id: 'workspace.word.prev',
    label: 'Word back',
    place: 'button',
    held: { waveform: { keys: ['←', '→'], label: 'Scroll' }, 'range-edge': { keys: ['←', '→'], label: 'Edge' } },
  },
  { id: 'workspace.word.next', label: 'Next word', place: 'button', held: { waveform: null, 'range-edge': null } },
  {
    id: 'editing.word.extend.prev',
    label: 'Select back',
    place: 'line',
    held: { waveform: { keys: ['Shift', '←', '→'], label: 'Scroll, large step' }, 'range-edge': { keys: ['Shift', '←', '→'], label: 'Edge, large step' } },
  },
  { id: 'editing.word.extend.next', label: 'Select next', place: 'line', held: { waveform: null, 'range-edge': null } },
  { id: 'workspace.play', label: 'Play', place: 'button' },
  { id: 'editing.delete', label: 'Delete', place: 'button' },
  { id: 'editing.mute', label: 'Mute', place: 'button' },
  { id: 'editing.fx', label: 'Add FX', place: 'button' },
  { id: 'editing.voice-sample', label: 'Voice sample', place: 'button' },
  { id: 'editing.takes.next', or: 'editing.takes.prev', label: 'Takes', place: 'button' },
  { id: 'editing.keep', label: 'Keep take', place: 'bottom' },
  { id: 'editing.hide-others', label: 'Hide others', place: 'bottom' },
  { id: 'editing.strip', label: 'Timeline', place: 'button' },
  { id: 'help.shortcuts', label: 'All shortcuts', place: 'keys' },
];

/** The commands a refused edit turns off. */
const EDIT_OFF: ReadonlySet<CommandId> = new Set<CommandId>(['editing.delete', 'editing.mute', 'editing.fx']);

/** The labels with the ones a refused edit turns off marked so: a key that does nothing now shows none. */
export function editOffHints(spec: readonly HintSpec[], reason: string | null): HintSpec[] {
  return reason === null ? [...spec] : spec.map((hint) => (EDIT_OFF.has(hint.id) ? { ...hint, off: true, offReason: reason } : hint));
}

/**
 * What Enter does now, for its hint: it keeps the take the keys are on once T has opened the takes, opens the card on a flagged word, and
 * otherwise keeps the line's active take, so the hint points at the takes key, as it is now, for choosing.
 */
export function enterHintLabel({ takesOpen, onFlag, takesKey }: { takesOpen: boolean; onFlag: boolean; takesKey: string }): string {
  if (takesOpen) return 'Keep take';
  if (onFlag) return 'Open flag card';
  return takesKey ? `Keep take (${takesKey} picks which)` : 'Keep take';
}

/** "Escape" is drawn "Esc", as the mock draws it. */
const cap = (key: string): string => (key === 'Escape' ? 'Esc' : key);

/**
 * The labels from the narrator's keymap: the first gesture of each command, so a rebound key shows its new gesture. A command with no gesture
 * has no label, and a button's label finds its button by the same gesture the button declares.
 */
export function editingKeyHints(keymap: Keymap, spec: readonly HintSpec[] = EDITING_FOOTER_SPEC): KeyHintItem[] {
  return spec.flatMap(({ id, or, label, place, off, offReason, held }) => {
    // With the command's own key taken away, `or` names what the label shows instead.
    const shown = or && !keymap[id]?.[0] ? or : id;
    const gesture = keymap[shown]?.[0];
    // A command with no key still has a place for what stands there while a handle has the keyboard.
    if (!gesture) return held ? [{ keys: [], label, id: `hint-${id}`, place, held }] : [];
    const aria = gestureAriaShortcut(gesture);
    return [
      {
        keys: gestureKeys(gesture).map(cap),
        label,
        id: `hint-${id}`,
        place,
        ...(place === 'button' && aria ? { target: `button[aria-keyshortcuts~="${aria.replace(/["\\]/g, '\\$&')}"]` } : {}),
        ...(held ? { held } : {}),
        ...(off ? { off, ...(offReason ? { offReason } : {}) } : {}),
      },
    ];
  });
}
