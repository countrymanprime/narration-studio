import { keymapFromBindings } from '../../../input/keymap';
import { describe, expect, it } from 'vitest';
import { COMMAND_CATALOG } from '../../../input/commands.catalog';
import { gesture } from '../../../input/gestures';
import { defaultKeymap, type Keymap } from '../../../input/keymap';
import { EDITING_FOOTER_SPEC, editOffHints, editingKeyHints, enterHintLabel } from './editingKeyHints';

describe('key-hints-footer', () => {
  const keymap = defaultKeymap(COMMAND_CATALOG, false);

  it('names only commands the catalogue has', () => {
    const ids = new Set(COMMAND_CATALOG.map((c) => c.id));
    for (const { id, with: more = [] } of EDITING_FOOTER_SPEC) for (const x of [id, ...more]) expect(ids.has(x), x).toBe(true);
  });

  it('is built from the default keymap, in the order of the mock', () => {
    expect(editingKeyHints(keymap).map((h) => [h.keys, h.label])).toEqual([
      [['Space'], 'Play from here'],
      [['←', '→'], 'Word'],
      [['Shift', '←', '→'], 'Select words'],
      [['Delete'], 'Delete words and audio'],
      [['F'], 'Add FX'],
      [['T'], 'Takes'],
      [['Enter'], 'Keep take'],
      [['H'], 'Hide others'],
      [['S'], 'Timeline'],
      [['Esc'], 'Clear'],
    ]);
  });

  it('keeps the hints of the commands that are off, drawn off with the reason, so the footer keeps its length (#4060)', () => {
    const hints = editingKeyHints(keymap, editOffHints(EDITING_FOOTER_SPEC, 'REAPER is not answering.'));
    expect(hints.map((h) => h.label)).toEqual(editingKeyHints(keymap).map((h) => h.label));
    expect(hints.filter((h) => h.off).map((h) => [h.label, h.offReason])).toEqual([
      ['Delete words and audio', 'REAPER is not answering.'],
      ['Add FX', 'REAPER is not answering.'],
    ]);
    expect(editingKeyHints(keymap, editOffHints(EDITING_FOOTER_SPEC, null)).some((h) => h.off)).toBe(false);
  });

  it('a rebound key shows its new gesture, and a command with no gesture leaves its hint out', () => {
    const rebound = { ...keymap, 'editing.fx': [gesture('keyboard', 'KeyX', ['Alt'])], 'editing.strip': [] };
    const hints = editingKeyHints(rebound);
    expect(hints.find((h) => h.label === 'Add FX')?.keys).toEqual(['Alt', 'X']);
    expect(hints.some((h) => h.label === 'Timeline')).toBe(false);
  });

  it('Enter names what it does in the state the page is in', () => {
    expect(enterHintLabel({ takesOpen: true, onFlag: false, takesKey: 'T' })).toBe('Keep take');
    expect(enterHintLabel({ takesOpen: true, onFlag: true, takesKey: 'T' })).toBe('Keep take');
    expect(enterHintLabel({ takesOpen: false, onFlag: true, takesKey: 'T' })).toBe('Open flag card');
    expect(enterHintLabel({ takesOpen: false, onFlag: false, takesKey: 'T' })).toBe('Keep take (T picks which)');
    const label = (spec: Parameters<typeof editingKeyHints>[1]) => editingKeyHints(keymap, spec).find((h) => h.id === 'hint-editing.keep')?.label;
    expect(
      label(EDITING_FOOTER_SPEC.map((h) => (h.id === 'editing.keep' ? { ...h, label: enterHintLabel({ takesOpen: false, onFlag: true, takesKey: 'T' }) } : h))),
    ).toBe('Open flag card');
  });
});

describe('a pair with one key taken away (#4857)', () => {
  it('keeps its word beside the key that is left, and goes only when both are gone', () => {
    const word = (changes: Keymap) => editingKeyHints({ ...defaultKeymap(), ...changes }).find((hint) => hint.label === 'Word');
    expect(word({ 'workspace.word.prev': [] })?.keys).toEqual(['→']);
    expect(word({ 'workspace.word.next': [] })?.keys).toEqual(['←']);
  });

  it('keeps the takes hint on the previous take’s key when the next one has none, and names no key when neither has', () => {
    const takes = (bindings: Record<string, string[]>) =>
      editingKeyHints(keymapFromBindings(bindings, COMMAND_CATALOG, false)).find((h) => h.id === 'hint-editing.takes.next');
    expect(takes({ 'editing.takes.next': [] })?.keys).toEqual(['Shift', 'T']);
    expect(takes({ 'editing.takes.next': [], 'editing.takes.prev': [] })).toBeUndefined();
    expect(enterHintLabel({ takesOpen: false, onFlag: false, takesKey: '' })).toBe('Keep take');
  });
});
