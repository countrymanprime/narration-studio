// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { markDialogClosed } from './dialogClosed';

// A held Escape closes one layer (#3549 B3): its repeats are stopped before any listener, a new press always goes through. A stopped event reads
// `stopImmediatePropagation` call, which the test watches, so it needs no keydown listener of its own.
describe('held Escape', () => {
  const stop = vi.spyOn(Event.prototype, 'stopImmediatePropagation');
  afterEach(() => stop.mockClear());
  const stopped = (init: KeyboardEventInit): boolean => {
    stop.mockClear();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
    return stop.mock.calls.length > 0;
  };

  it('stops the auto-repeats of Escape and lets a press through', () => {
    expect(stopped({ key: 'Escape' })).toBe(false);
    expect(stopped({ key: 'Escape', repeat: true })).toBe(true);
    expect(stopped({ key: 'Escape', repeat: true })).toBe(true);
    expect(stopped({ key: 'Escape' })).toBe(false);
  });

  it('leaves the repeat of any other key alone', () => {
    expect(stopped({ key: 'ArrowDown', repeat: true })).toBe(false);
  });
});

// A held Enter that answered a dialog does not press the control focus went back to (#3555 item 1).
describe('a held answer key after a dialog closed', () => {
  const press = (target: Element, init: KeyboardEventInit): boolean => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'alertdialog');
  const inside = document.createElement('button');
  dialog.append(inside);
  const outside = document.createElement('button');
  document.body.append(dialog, outside);

  it('stops the repeats of an Enter that began in a dialog once they land outside it, until the key comes up', () => {
    expect(press(inside, { key: 'Enter' })).toBe(false);
    expect(press(inside, { key: 'Enter', repeat: true })).toBe(false);
    expect(press(outside, { key: 'Enter', repeat: true })).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));
    expect(press(outside, { key: 'Enter', repeat: true })).toBe(false);
  });

  it('lets a new press and a repeat of a key that began outside through', () => {
    expect(press(outside, { key: 'Enter' })).toBe(false);
    expect(press(outside, { key: 'Enter', repeat: true })).toBe(false);
    press(inside, { key: ' ' });
    expect(press(outside, { key: ' ' })).toBe(false);
    expect(press(outside, { key: ' ', repeat: true })).toBe(false);
  });
});

// The second click of a double click that closed a dialog presses nothing behind it (#4523).
describe('the second click of a double click that closed a dialog', () => {
  const click = (target: Element, detail: number): boolean => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const outside = document.createElement('button');
  const open = () => {
    const viewport = document.createElement('div');
    viewport.setAttribute('data-dialog-viewport', '');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'alertdialog');
    viewport.append(dialog);
    document.body.append(outside, viewport);
    return { viewport, dialog };
  };
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });
  const close = async (viewport: Element) => {
    markDialogClosed();
    viewport.remove();
    await Promise.resolve();
  };

  it.each([0, 700])('is stopped %i ms after the close, whether the first click was in the dialog or on the dim area', async (wait) => {
    for (const where of ['dialog', 'viewport'] as const) {
      vi.useFakeTimers();
      const layers = open();
      click(layers[where], 1);
      await close(layers.viewport);
      vi.advanceTimersByTime(wait);
      expect(click(outside, 2)).toBe(true);
      vi.useRealTimers();
      document.body.replaceChildren();
    }
  });

  it('is stopped when the first click shut the drawer it was on, which is inert while it slides out (#4650)', () => {
    const drawer = document.createElement('div');
    const row = document.createElement('button');
    drawer.append(row);
    document.body.append(drawer, outside);
    click(row, 1);
    expect(click(row, 2)).toBe(false);
    click(row, 1);
    drawer.setAttribute('inert', '');
    expect(click(outside, 2)).toBe(true);
  });

  it('lets a double click through after a press by key closed the dialog', async () => {
    const { viewport, dialog } = open();
    click(dialog, 0);
    await close(viewport);
    expect(click(outside, 2)).toBe(false);
  });

  it('lets a separate click, a double click inside a dialog and one begun outside through', async () => {
    const first = open();
    click(first.dialog, 1);
    expect(click(first.dialog, 2)).toBe(false);
    await close(first.viewport);
    expect(click(outside, 1)).toBe(false);
    expect(click(outside, 2)).toBe(false);
  });
});
