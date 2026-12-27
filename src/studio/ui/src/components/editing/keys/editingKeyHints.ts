import type { KeyHintItem } from '../../primitives/KeyHints';
import type { CommandId } from '../../../input/commands.catalog';
import { gestureKeys } from '../../../input/hints';
import type { Keymap } from '../../../input/keymap';

/** One hint of the footer: the command whose first gesture is drawn, the commands whose caps join it in one chord, and the word beside them. */
type HintSpec = {
  id: CommandId;
  with?: readonly CommandId[];
  /** The command whose key the hint shows while `id` has none. */
  or?: CommandId;
  label: string;
  off?: boolean;
  offReason?: string;
  /** What stands here while a handle of the range has the keyboard (`KeyHintItem.held`). */
  held?: KeyHintItem['held'];
};

/** The Editing footer in the order of the mock's key hints. Only ids; the caps come from the narrator's keymap. */
export const EDITING_FOOTER_SPEC: readonly HintSpec[] = [
  { id: 'workspace.play', label: 'Play from here' },
  {
    id: 'workspace.word.prev',
    with: ['workspace.word.next'],
    label: 'Word',
    held: { waveform: { keys: ['←', '→'], label: 'Scroll' }, 'range-edge': { keys: ['←', '→'], label: 'Edge' } },
  },
  {
    id: 'editing.word.extend.prev',
    with: ['editing.word.extend.next'],
    label: 'Select words',
    held: { waveform: { keys: ['Shift', '←', '→'], label: 'Scroll, large step' }, 'range-edge': { keys: ['Shift', '←', '→'], label: 'Edge, large step' } },
  },
  { id: 'editing.delete', label: 'Delete words and audio' },
  { id: 'editing.fx', label: 'Add FX' },
  { id: 'editing.takes.next', or: 'editing.takes.prev', label: 'Takes' },
  { id: 'editing.keep', label: 'Keep take' },
  { id: 'editing.hide-others', label: 'Hide others' },
  { id: 'editing.strip', label: 'Timeline' },
  { id: 'editing.escape', label: 'Clear' },
];

/** The commands the edit-off notice says are off (Delete, Mute and Add FX); Mute has no hint. */
const EDIT_OFF: ReadonlySet<CommandId> = new Set<CommandId>(['editing.delete', 'editing.fx']);

/**
 * The footer with the hints of commands that are off drawn off (struck through, the reason after them), so the hints never offer what the notice above them says is off (R4TA-8).
 * They stay listed: dropping them shortened a wrapped footer by a line and moved the page when the DAW went away (#4060).
 */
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
 * The footer's hints from the narrator's keymap: the first gesture of each command, so a rebound key shows its new gesture. A chord of two
 * commands that share modifiers draws them once ("Shift ← →"). A command with no gesture leaves its keys out, and a hint with none left is not listed.
 */
export function editingKeyHints(keymap: Keymap, spec: readonly HintSpec[] = EDITING_FOOTER_SPEC): KeyHintItem[] {
  const hints: KeyHintItem[] = [];
  for (const { id, or, with: more = [], label, off, offReason, held } of spec) {
    // With the command's own key taken away, `or` names what the hint shows instead.
    const shown = or && !keymap[id]?.[0] ? or : id;
    const gestures = [shown, ...more].flatMap((commandId) => keymap[commandId]?.[0] ?? []);
    if (gestures.length === 0) {
      // A command with no key still has a place for what stands there while a handle has the keyboard.
      if (held) hints.push({ keys: [], label, id: `hint-${id}`, held });
      continue;
    }
    const [first, ...rest] = gestures.map((gesture) => gestureKeys(gesture));
    const keys = [...first];
    for (const next of rest) {
      const shared = next.filter((k, i) => i < next.length - 1 && first.includes(k));
      keys.push(...next.filter((k) => !shared.includes(k)));
    }
    hints.push({ keys: keys.map(cap), label, id: `hint-${id}`, ...(held ? { held } : {}), ...(off ? { off, ...(offReason ? { offReason } : {}) } : {}) });
  }
  return hints;
}
