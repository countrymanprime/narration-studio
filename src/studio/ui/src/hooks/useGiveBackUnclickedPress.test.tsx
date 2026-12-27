// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGiveBackUnclickedPress } from './useGiveBackUnclickedPress';

// A press dragged off a control: the keyboard goes back to where it was before the press (#4867).
describe('useGiveBackUnclickedPress', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<input id="field" /><button id="moving" data-moving>Next</button><button id="other">Other</button><p id="words">words</p>';
    renderHook(() => useGiveBackUnclickedPress('[data-moving]'));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const at = (id: string) => document.getElementById(id)!;
  const pointer = (type: string, target: EventTarget, button = 0) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, button }));
  /** A press as the browser makes it: the control takes the keyboard at the press, and clicks only when let go over it. */
  const press = (id: string, { click = false, end = 'pointerup', button = 0 } = {}) => {
    pointer('pointerdown', at(id), button);
    at(id).focus();
    pointer(end, document.body, button);
    if (click) at(id).click();
    vi.runAllTimers();
  };

  it.each(['pointerup', 'pointercancel'])('gives the keyboard back after a press ended by %s with no click', (end) => {
    at('field').focus();
    press('moving', { end });
    expect(document.activeElement).toBe(at('field'));
  });

  it('leaves the control with nothing to give back to', () => {
    press('moving');
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps the control that was clicked', () => {
    at('field').focus();
    press('moving', { click: true });
    expect(document.activeElement).toBe(at('moving'));
  });

  it('keeps the keyboard where the press itself took it elsewhere', () => {
    at('field').focus();
    pointer('pointerdown', at('moving'));
    at('other').focus();
    pointer('pointerup', document.body);
    vi.runAllTimers();
    expect(document.activeElement).toBe(at('other'));
  });

  it.each([
    ['a control the selector does not name', 'other', 0],
    ['another mouse button', 'moving', 2],
  ])('does nothing for %s', (_case, id, button) => {
    at('field').focus();
    press(id, { button });
    expect(document.activeElement).toBe(at(id));
  });

  it('ignores a press on nothing that is an element', () => {
    expect(() => pointer('pointerdown', document)).not.toThrow();
  });

  it('stops listening once the page is gone', () => {
    cleanup();
    at('field').focus();
    press('moving');
    expect(document.activeElement).toBe(at('moving'));
  });
});
