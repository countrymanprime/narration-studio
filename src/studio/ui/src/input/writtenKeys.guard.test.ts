// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, test } from 'vitest';
import { COMMAND_CATALOG } from './commands.catalog';
import { gestureKeys } from './hints';
import { defaultKeymap } from './keymap';

// A command can be given another key, or none, in Settings, so nothing that names its key writes it out (#4855): it asks the keymap
// (`commandKey`). This scan fails on a key written where a hint goes. It cannot see a key built up from parts.
const WRITTEN: readonly [string, RegExp][] = [
  ['aria-keyshortcuts written out', /aria-keyshortcuts=(?:"|\{\s*['"`])/g],
  ['a chapter arrow’s key written out', /stepKeys=\{\[\s*['"`]/g],
  ['a chord written into a tip or a label', /['"`>][^'"`<>\n]*\((?:Ctrl|Alt|Shift|Meta)\+(?![a-z])[^)\n]*\)/g],
  ['a chord written for the icon catalogue', /action\([^\n]*'(?:Ctrl|Alt|Shift|Meta)\+[^']*'\)/g],
  ['a menu row’s key written out', /shortcut: \[\s*['"`]/g],
  ['a button’s key written out', /shortcut=['"{]/g],
  ['one key written into a tip', /['"`][^'"`<>\n]* \((?:[A-Z]|Del|Delete|Enter|Space|F\d{1,2})\)['"`]/g],
  ['a key written into a sentence', /['"`][^'"`\n]*(?:\b[Pp]ress [A-Z]\b|\bCtrl \+ (?:plus|minus|\d))[^'"`\n]*['"`]/g],
];

/** The caps of the commands' own default keys. Escape is left out: a dialog, a drawer and the Companion close on it themselves, with no command. */
const COMMAND_CAPS = new Set(
  Object.values(defaultKeymap(COMMAND_CATALOG, false))
    .flatMap((gestures) => gestures.map((gesture) => gestureKeys(gesture).join('+')))
    .filter((cap) => cap !== 'Esc'),
);
const CAPS = /keys=\{\[([^\]{}]*)\]\}/g;

const root = join(__dirname, '..');
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.(test|stories)\.tsx?$/.test(entry.name) ? [path] : [];
  });
/** The code with its comments blanked, which may name a default key. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');

function found(text: string): string[] {
  const plain = code(text);
  const hits = WRITTEN.flatMap(([what, pattern]) => [...plain.matchAll(pattern)].map((hit) => `${what}: ${hit[0]}`));
  for (const hit of plain.matchAll(CAPS)) {
    const cap = [...hit[1]!.matchAll(/['"]([^'"]*)['"]/g)].map((part) => part[1]).join('+');
    if (COMMAND_CAPS.has(cap)) hits.push(`a command’s key drawn as written: ${hit[0]}`);
  }
  return hits;
}

describe('written keys', () => {
  test('a mouse gesture is not a key', () => {
    expect(found("'The resize re-read (Ctrl+wheel outside this hook)'")).toEqual([]);
  });

  test('no source writes out the key of a command', () => {
    const hits = sources(root).flatMap((path) => found(readFileSync(path, 'utf8')).map((hit) => `${relative(root, path).split(sep).join('/')}: ${hit}`));
    expect(hits).toEqual([]);
  });

  test.each([
    'aria-keyshortcuts="Space"',
    "stepKeys={['Alt+↑', 'Alt+↓']}",
    '<TooltipTarget text="Timeline strip (Shift+S)">',
    "history: action(faClock, 'undo history', 'Open the undo history', 'Ctrl+Shift+H'),",
    "<KeyChord keys={['Ctrl', 'Z']} />",
    "<Kbd keys={['Space']} />",
    "{ key: 'show', label: 'Show takes', shortcut: ['T'] }",
    '<SelectionActionButton shortcut="Delete" />',
    'hint="Add FX (F)"',
    "hint: 'Delete words and audio (Del)',",
    "const HOW = 'select words and press V.';",
    "more: 'Ctrl + plus and Ctrl 0 change it.',",
  ])('it sees %s', (line) => {
    expect(found(line)).not.toEqual([]);
  });

  test('REAPER’s own key is not a command’s', () => {
    expect(found("<Kbd keys={['Ctrl', 'Alt', 'R']} />")).toEqual([]);
  });
});
