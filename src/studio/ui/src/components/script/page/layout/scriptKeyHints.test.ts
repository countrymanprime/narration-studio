import { describe, expect, it } from 'vitest';
import { COMMAND_CATALOG } from '../../../../input/commands.catalog';
import { gesture } from '../../../../input/gestures';
import { defaultKeymap } from '../../../../input/keymap';
import { SCRIPT_FOOTER_SPEC, WORDS_FOOTER_SPEC, scriptKeyHints } from './scriptKeyHints';

describe('the key hints under the Script reader', () => {
  const keymap = defaultKeymap(COMMAND_CATALOG, false);

  it('names only commands the catalogue has', () => {
    const ids = new Set(COMMAND_CATALOG.map((command) => command.id));
    for (const { id, with: more = [] } of [...SCRIPT_FOOTER_SPEC, ...WORDS_FOOTER_SPEC])
      for (const named of [id, ...more]) expect(ids.has(named), named).toBe(true);
  });

  it('are in their order, with the caps from the keymap', () => {
    expect(scriptKeyHints(keymap).map((hint) => [hint.keys, hint.label])).toEqual([
      [['←', '→'], 'Prep state'],
      [['Alt', '↑', '↓'], 'Chapter'],
      [['Ctrl', 'F'], 'Search'],
      [['Shift', '←', '→'], 'Select words'],
      [['B'], 'Bookmark'],
      [['Shift', '/'], 'All shortcuts'],
    ]);
  });

  it('with words selected, say what the keys do then and leave the prep state out', () => {
    expect(scriptKeyHints(keymap, true).map((hint) => [hint.keys, hint.label])).toEqual([
      [['←', '→'], 'Word'],
      [['Shift', '←', '→'], 'Select words'],
      [['Ctrl', 'F'], 'Search'],
      [['B'], 'Bookmark'],
      [['Enter'], 'Toolbar'],
      [['Esc'], 'Clear'],
      [['Shift', '/'], 'All shortcuts'],
    ]);
  });

  it('a rebound key shows its new gesture, and a command with no gesture leaves its hint out', () => {
    const rebound = { ...keymap, 'bookmark.here': [gesture('keyboard', 'KeyM')], 'jump.page': [] };
    const hints = scriptKeyHints(rebound);
    expect(hints.find((hint) => hint.label === 'Bookmark')?.keys).toEqual(['M']);
    expect(hints.some((hint) => hint.label === 'Search')).toBe(false);
  });
});
