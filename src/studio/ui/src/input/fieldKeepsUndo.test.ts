// @vitest-environment jsdom
// When a field keeps the undo key for its own undo (#4695).
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fieldKeepsUndo, noteTyped, watchTyping } from './targets';

beforeAll(() => watchTyping());
afterEach(() => void (document.body.innerHTML = ''));

function field(html: string): HTMLInputElement {
  document.body.innerHTML = html;
  return document.body.querySelector('[data-t]') as HTMLInputElement;
}
const type = (box: HTMLInputElement, value: string) => {
  box.value = value;
  box.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('fieldKeepsUndo', () => {
  it.each(['<select data-t><option>a</option></select>', '<input type="checkbox" data-t>', '<input type="radio" data-t>', '<input type="range" data-t>'])(
    'gives up the key from a field with no typing: %s',
    (html) => expect(fieldKeepsUndo(field(html))).toBe(false),
  );

  it.each(['<input type="text" data-t>', '<textarea data-t></textarea>'])(
    'gives it up from an untouched box, keeps it once typed in, even back to the start: %s',
    (html) => {
      const box = field(html);
      expect(fieldKeepsUndo(box)).toBe(false);
      type(box, 'a');
      expect(fieldKeepsUndo(box)).toBe(true);
      type(box, '');
      expect(fieldKeepsUndo(box)).toBe(true);
    },
  );

  it('keeps it for a box left and come back to', () => {
    const box = field('<div><textarea data-t></textarea><button></button></div>');
    box.focus();
    type(box, 'a');
    document.querySelector('button')!.focus();
    box.focus();
    expect(fieldKeepsUndo(box)).toBe(true);
  });

  it('keeps it for a box the narrator emptied without typing, as by a clear button (#4766)', () => {
    const box = field('<input type="text" data-t>');
    type(box, 'word');
    box.value = '';
    noteTyped(box);
    expect(fieldKeepsUndo(box)).toBe(true);
  });

  it('gives it up again once the app changes what was typed, as Add empties a reply box', () => {
    const box = field('<textarea data-t></textarea>');
    type(box, 'a reply');
    box.value = '';
    expect(fieldKeepsUndo(box)).toBe(false);
  });

  it('keeps it in a question or a dialog, untouched too', () => {
    expect(fieldKeepsUndo(field('<div role="dialog"><input data-t></div>'))).toBe(true);
    expect(fieldKeepsUndo(field('<div role="dialog" data-popover-popup><input data-t></div>'))).toBe(false);
  });

  it('keeps it in other editable text, and has nothing to say outside a field', () => {
    expect(fieldKeepsUndo(field('<div contenteditable="true" data-t></div>'))).toBe(true);
    expect(fieldKeepsUndo(field('<button data-t></button>'))).toBe(false);
  });
});
