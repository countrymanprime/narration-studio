// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { HINT_POPUP_ATTRIBUTE, hintOwnsEscape, hintShowingIn, rememberHintHost } from './hintLayer';

afterEach(() => {
  document.body.innerHTML = '';
});

function hint(host: Element | null, note = false): HTMLElement {
  const popup = document.createElement('div');
  popup.setAttribute(HINT_POPUP_ATTRIBUTE, '');
  document.body.append(popup);
  rememberHintHost(popup, host, note);
  return popup;
}

// #3500: whose Escape a showing hint is. A hint left over from the control that opened a dialog (behind it, lingering for its exit animation) is not the dialog's to answer.
describe('hintOwnsEscape', () => {
  const dialog = document.createElement('div');
  const inside = document.createElement('button');
  const outside = document.createElement('button');
  dialog.append(inside);
  document.body.append(dialog, outside);

  it('is false with no hint showing', () => {
    expect(hintOwnsEscape(dialog)).toBe(false);
  });

  it('is true for a hint on a control inside the dialog that the keyboard is on', () => {
    document.body.append(dialog, outside);
    inside.focus();
    hint(inside);
    expect(hintOwnsEscape(dialog)).toBe(true);
  });

  it('is false for a hint a resting mouse brought, with the keyboard elsewhere (#3502)', () => {
    document.body.append(dialog, outside);
    hint(inside);
    expect(hintOwnsEscape(dialog)).toBe(false);
  });

  it("is true for an info icon's note inside the dialog, wherever the keyboard is", () => {
    document.body.append(dialog, outside);
    hint(inside, true);
    expect(hintOwnsEscape(dialog)).toBe(true);
  });

  it('is false for a hint left on the control that opened the dialog, behind it', () => {
    document.body.append(dialog, outside);
    hint(outside);
    expect(hintOwnsEscape(dialog)).toBe(false);
  });

  it('is true for a hint with no known owner, the safe default', () => {
    document.body.append(dialog, outside);
    hint(null);
    expect(hintOwnsEscape(dialog)).toBe(true);
  });

  it('is true when any one of several hints is on something inside', () => {
    document.body.append(dialog, outside);
    hint(outside);
    inside.focus();
    hint(inside);
    expect(hintOwnsEscape(dialog)).toBe(true);
  });

  it('hintShowingIn counts a hint a resting mouse brought, and not one behind the panel (#4787)', () => {
    document.body.append(dialog, outside);
    hint(outside);
    expect(hintShowingIn(dialog)).toBe(false);
    hint(inside);
    expect(hintShowingIn(dialog)).toBe(true);
  });
});
