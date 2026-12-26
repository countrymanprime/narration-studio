import { describe, expect, it } from 'vitest';
import { COMMAND_CATALOG } from './commands.catalog';
import { findConflicts } from './findConflicts';
import { serializeGesture, type Gesture } from './gestures';
import { addKey, describeChange, isWindowsKey, removeKey, setKeys } from './keymapEdits';
import { defaultKeymap } from './keymap';

const defaults = defaultKeymap(COMMAND_CATALOG, false);
const key = (code: string, modifiers: Gesture['modifiers'] = []): Gesture => ({ source: 'keyboard', code, modifiers });
const everyKey = [
  ...new Map(
    Object.values(defaults)
      .flat()
      .map((gesture) => [serializeGesture(gesture), gesture]),
  ).values(),
];

describe('keymapEdits', () => {
  it('has no clash among the defaults', () => {
    expect(findConflicts(COMMAND_CATALOG, defaults)).toEqual([]);
  });

  // No edit may make one: every command, given every key any command has by default. One case a command: as one case the whole product (commands by keys,
  // each a full conflict search) outlasted the time limit on a loaded machine (#4828).
  it.each(COMMAND_CATALOG.map((command) => command.id))('leaves no two commands that run together on one key, whichever edit gives %s the key', (id) => {
    for (const gesture of everyKey) {
      expect(findConflicts(COMMAND_CATALOG, addKey(COMMAND_CATALOG, defaults, id, gesture))).toEqual([]);
      expect(findConflicts(COMMAND_CATALOG, setKeys(COMMAND_CATALOG, defaults, id, [gesture]))).toEqual([]);
    }
  });

  it('leaves no clash when a row goes back to its default after its key was given away', () => {
    const moved = addKey(COMMAND_CATALOG, defaults, 'reading.toggle', key('KeyR'));
    const reset = setKeys(COMMAND_CATALOG, moved, 'booth.roll', defaults['booth.roll']);
    expect(findConflicts(COMMAND_CATALOG, reset)).toEqual([]);
  });

  it('names what each key now runs and every command left with none', () => {
    const moved = addKey(COMMAND_CATALOG, defaults, 'reading.toggle', key('KeyR'));
    expect(describeChange(COMMAND_CATALOG, defaults, moved)).toBe('R now runs Record or stop. Roll again has no key.');
    expect(describeChange(COMMAND_CATALOG, defaults, removeKey(defaults, 'reading.toggle', key('Space')))).toBe('Space no longer runs Record or stop.');
  });

  it('knows the keys Windows keeps', () => {
    expect([key('F4', ['Alt']), key('Space', ['Alt']), key('KeyE', ['Meta'])].map(isWindowsKey)).toEqual([true, true, true]);
    expect([key('F4'), key('Space', ['Ctrl', 'Alt']), key('ArrowLeft', ['Alt'])].map(isWindowsKey)).toEqual([false, false, false]);
  });
});
