import { keymapFromBindings } from '../../../input/keymap';
import { describe, expect, it } from 'vitest';
import { COMMAND_CATALOG } from '../../../input/commands.catalog';
import { gesture } from '../../../input/gestures';
import { defaultKeymap } from '../../../input/keymap';
import { EDITING_FOOTER_SPEC, editOffHints, editingKeyHints, enterHintLabel } from './editingKeyHints';

describe('key-hints-footer', () => {
  const keymap = defaultKeymap(COMMAND_CATALOG, false);

  it('names only commands the catalogue has', () => {
    const ids = new Set(COMMAND_CATALOG.map((c) => c.id));
    for (const { id, or, with: second } of EDITING_FOOTER_SPEC)
      for (const x of [id, ...(or ? [or] : []), ...(second ? [second] : [])]) expect(ids.has(x), x).toBe(true);
  });

  it('is built from the default keymap, each label with its place (#5144)', () => {
    expect(editingKeyHints(keymap).map((h) => [h.keys.join('+'), h.label, h.place])).toEqual([
      ['Esc', 'Clear', 'keys'],
      ['Shift+/', 'All shortcuts', 'keys'],
      ['Ctrl+Shift+C', 'Cleanup', 'button'],
      ['S', 'Timeline', 'button'],
      ['Alt+↑', 'Previous / next chapter', 'button'],
      ['←', 'Word back', 'button'],
      ['→', 'Next word', 'button'],
      ['Shift+←', 'Select back', 'line'],
      ['Shift+→', 'Select next', 'line'],
      ['Space', 'Play', 'button'],
      ['F', 'Add FX', 'button'],
      ['M', 'Mute', 'button'],
      ['V', 'Voice', 'button'],
      ['T', 'Takes', 'button'],
      ['Delete', 'Delete', 'button'],
      ['T', 'Takes', 'beside'],
      ['Enter', 'Keep take', 'beside'],
      ['H', 'Hide others', 'beside'],
    ]);
  });

  it('a button label finds its button by the gesture the button declares', () => {
    expect(editingKeyHints(keymap).find((h) => h.label === 'Add FX')?.target).toBe('[role="toolbar"][aria-label="Selection"] button[aria-keyshortcuts~="F"]');
    expect(editingKeyHints(keymap).find((h) => h.label === 'Add FX')?.fallback).toBe(
      '[role="toolbar"][aria-label="Playback and selection"] button[aria-keyshortcuts~="F"]',
    );
  });

  it('marks the labels of the commands that are off, with the reason', () => {
    const hints = editingKeyHints(keymap, editOffHints(EDITING_FOOTER_SPEC, 'REAPER is not answering.'));
    expect(hints.filter((h) => h.off).map((h) => [h.label, h.offReason])).toEqual([
      ['Add FX', 'REAPER is not answering.'],
      ['Mute', 'REAPER is not answering.'],
      ['Delete', 'REAPER is not answering.'],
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
    expect(enterHintLabel({ takesOpen: true, onFlag: false })).toBe('Keep take');
    expect(enterHintLabel({ takesOpen: true, onFlag: true })).toBe('Keep take');
    expect(enterHintLabel({ takesOpen: false, onFlag: true })).toBe('Open flag card');
    expect(enterHintLabel({ takesOpen: false, onFlag: false })).toBe('Keep take');
  });
});

describe('a command with its key taken away (#4857)', () => {
  it('keeps the takes hint on the previous take’s key when the next one has none, and names no key when neither has', () => {
    const takes = (bindings: Record<string, string[]>) =>
      editingKeyHints(keymapFromBindings(bindings, COMMAND_CATALOG, false)).find((h) => h.id === 'hint-editing.takes.next');
    expect(takes({ 'editing.takes.next': [] })?.keys).toEqual(['Shift', 'T']);
    expect(takes({ 'editing.takes.next': [], 'editing.takes.prev': [] })).toBeUndefined();
  });
});
