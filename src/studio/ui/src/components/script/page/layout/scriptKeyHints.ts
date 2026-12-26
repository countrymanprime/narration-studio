// The key hints under the Script reader: the mock's `Legend.tsx`, drawn by the shared footer (`KeyHints`) from the narrator's
// keymap, so a rebound key shows its new gesture and a command with no gesture leaves its hint out.

import type { CommandId } from '../../../../input/commands.catalog';
import { gestureKeys } from '../../../../input/hints';
import type { Keymap } from '../../../../input/keymap';
import type { KeyHintItem } from '../../../primitives/KeyHints';

type HintSpec = { id: CommandId; with?: readonly CommandId[]; label: string };

/** The reader's own scrolling is the browser's, so no command holds these two caps. */
const SCROLL_HINT: KeyHintItem = { keys: ['↑', '↓'], label: 'scroll' };

/** The commands after the scroll hint, in the mock's order. Stepping between bookmarks is left to the shortcuts list, so the footer stays one row at 960 wide. */
export const SCRIPT_FOOTER_SPEC: readonly HintSpec[] = [
  { id: 'script.prep.prev', with: ['script.prep.next'], label: 'prep state' },
  { id: 'script.select.shrink', with: ['script.select.extend'], label: 'select words' },
  { id: 'editing.chapter.prev', with: ['editing.chapter.next'], label: 'chapter' },
  { id: 'bookmark.here', label: 'bookmark' },
  { id: 'jump.page', label: 'search' },
];

/** With words selected, what the keys do then: the prep state is out of their reach, and the chapter and bookmark steps make room. */
const WORDS_FOOTER_SPEC: readonly HintSpec[] = [
  { id: 'script.prep.prev', with: ['script.prep.next'], label: 'word' },
  { id: 'script.select.shrink', with: ['script.select.extend'], label: 'select words' },
  { id: 'script.escape', label: 'clear' },
  { id: 'bookmark.here', label: 'bookmark' },
  { id: 'jump.page', label: 'search' },
];
/** The way into the toolbar, which no command holds. */
const TOOLBAR_HINT: KeyHintItem = { keys: ['Enter'], label: 'toolbar' };

/** The caps of commands drawn as one chord: a key with the modifiers of the one before is drawn without them ("Alt [ ]"). Null when a command has no gesture. */
function chord(commandIds: readonly CommandId[], keymap: Keymap): string[] | null {
  const gestures = commandIds.map((id) => keymap[id]?.[0]);
  if (!gestures.every(Boolean)) return null;
  const rows = gestures.map((gesture) => gestureKeys(gesture!));
  return rows.flatMap((keys, i) => {
    const modifiers = keys.slice(0, -1);
    const before = rows[i - 1]?.slice(0, -1);
    return before && modifiers.length === before.length && modifiers.every((key, k) => key === before[k]) ? keys.slice(-1) : keys;
  });
}

/** The footer's hints from the narrator's keymap. */
export function scriptKeyHints(keymap: Keymap, words = false): KeyHintItem[] {
  const hints: KeyHintItem[] = [SCROLL_HINT];
  for (const { id, with: more = [], label } of words ? WORDS_FOOTER_SPEC : SCRIPT_FOOTER_SPEC) {
    const keys = chord([id, ...more], keymap);
    if (keys) hints.push({ keys, label, id: `hint-${id}` });
  }
  // Before "clear", or last where that key is unbound.
  const clear = hints.findIndex((hint) => hint.label === 'clear');
  if (words) hints.splice(clear < 0 ? hints.length : clear, 0, TOOLBAR_HINT);
  return hints;
}
