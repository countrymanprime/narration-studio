// The Script reader's keys where they act (#5144), from the narrator's keymap, so a rebound key shows its new gesture and a command with no
// gesture leaves its label out.

import type { CommandId } from '../../../../input/commands.catalog';
import { gestureKeys } from '../../../../input/hints';
import type { Keymap } from '../../../../input/keymap';
import type { KeyHintItem } from '../../../../input/keyHint';

type HintSpec = {
  id: CommandId;
  with?: readonly CommandId[];
  label: string;
  /** Where the label goes with the keys shown (#5144, `KeysLayer`), and the control it stands over. */
  place: NonNullable<KeyHintItem['place']>;
  target?: string;
  stacked?: boolean;
  focus?: string;
  before?: boolean;
  /** `KeyHintItem.spill`. */
  spill?: boolean;
};

/** The commands after the scroll hint, in the mock's order. Stepping between bookmarks is left to the shortcuts list, so the footer stays one row at 960 wide. */
export const SCRIPT_FOOTER_SPEC: readonly HintSpec[] = [
  // ← → change the prep state only while the keyboard is on the reader's text (`useScriptRegistry`), so the label shows only then.
  {
    id: 'script.prep.prev',
    with: ['script.prep.next'],
    label: 'Prep state',
    place: 'button',
    target: '[role="group"][aria-label^="Prep state"]',
    focus: '[data-para], :has(> [data-reader])',
  },
  {
    id: 'editing.chapter.prev',
    with: ['editing.chapter.next'],
    label: 'Chapter',
    place: 'beside',
    target: '[data-keys-button]',
    before: true,
    stacked: true,
    spill: true,
  },
  { id: 'jump.page', label: 'Search', place: 'beside', target: '[data-keys-button]', before: true, spill: true },
  { id: 'script.select.shrink', with: ['script.select.extend'], label: 'Select words', place: 'keys' },
  { id: 'bookmark.here', label: 'Bookmark', place: 'keys' },
  { id: 'help.shortcuts', label: 'All shortcuts', place: 'keys' },
];

/** With words selected, what the keys do then: the prep state is out of their reach, and the chapter and bookmark steps make room. */
export const WORDS_FOOTER_SPEC: readonly HintSpec[] = [
  { id: 'script.prep.prev', with: ['script.prep.next'], label: 'Word', place: 'line', spill: true },
  { id: 'script.select.shrink', with: ['script.select.extend'], label: 'Select words', place: 'line', spill: true },
  { id: 'jump.page', label: 'Search', place: 'beside', target: '[data-keys-button]', before: true, spill: true },
  { id: 'bookmark.here', label: 'Bookmark', place: 'keys' },
  { id: 'script.escape', label: 'Clear', place: 'keys' },
  { id: 'help.shortcuts', label: 'All shortcuts', place: 'keys' },
];
/** The way into the toolbar, which no command holds. */
const TOOLBAR_HINT: KeyHintItem = {
  keys: ['Enter'],
  label: 'Toolbar',
  id: 'hint-toolbar',
  place: 'beside',
  target: '[role="toolbar"][aria-label="Selection tools"]',
  spill: true,
};

/** The caps of commands drawn as one chord: a key with the modifiers of the one before is drawn without them ("Alt [ ]"). A command with no gesture leaves its keys out; null when none is left. */
function chord(commandIds: readonly CommandId[], keymap: Keymap): string[] | null {
  const gestures = commandIds.flatMap((id) => keymap[id]?.[0] ?? []);
  if (gestures.length === 0) return null;
  const rows = gestures.map((gesture) => gestureKeys(gesture));
  return rows.flatMap((keys, i) => {
    const modifiers = keys.slice(0, -1);
    const before = rows[i - 1]?.slice(0, -1);
    return before && modifiers.length === before.length && modifiers.every((key, k) => key === before[k]) ? keys.slice(-1) : keys;
  });
}

/** The footer's hints from the narrator's keymap. */
export function scriptKeyHints(keymap: Keymap, words = false): KeyHintItem[] {
  const hints: KeyHintItem[] = [];
  for (const { id, with: more = [], label, place, target, stacked, focus, before, spill } of words ? WORDS_FOOTER_SPEC : SCRIPT_FOOTER_SPEC) {
    const keys = chord([id, ...more], keymap);
    if (keys)
      hints.push({
        keys,
        label,
        id: `hint-${id}`,
        place,
        ...(target ? { target } : {}),
        ...(stacked ? { stacked } : {}),
        ...(focus ? { focus } : {}),
        ...(before ? { before } : {}),
        ...(spill ? { spill } : {}),
      });
  }
  // Before "Clear", or last where that key is unbound.
  const clear = hints.findIndex((hint) => hint.label === 'Clear');
  if (words) hints.splice(clear < 0 ? hints.length : clear, 0, TOOLBAR_HINT);
  return hints;
}
