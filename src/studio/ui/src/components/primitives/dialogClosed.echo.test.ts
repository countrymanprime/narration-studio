// @vitest-environment jsdom
// The second press of a double Enter on a dialog's button lands on the button focus returned to, and must not ask the question again (#4468).
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answeredFromBox, markDialogClosed } from './dialogClosed';
import { ECHO_WINDOW_MS } from './echoGuard';

describe('the key that answered a dialog, pressed again', () => {
  let inside: HTMLButtonElement;
  let opener: HTMLButtonElement;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button id="opener"></button><div role="alertdialog"><button id="confirm"></button></div>';
    opener = document.querySelector('#opener')!;
    inside = document.querySelector('#confirm')!;
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const answer = (key: string) => {
    fireEvent.keyDown(inside, { key });
    markDialogClosed();
    fireEvent.keyUp(opener, { key });
  };
  /** Whether the press is taken: `false` from `fireEvent` means it was prevented. */
  const taken = (key: string) => fireEvent.keyDown(opener, { key });

  it.each(['Enter', ' '])('%j at once is not taken, and one after a double press is', (key) => {
    answer(key);
    expect(taken(key)).toBe(false);
    expect(fireEvent.keyUp(opener, { key })).toBe(false);
    answer(key);
    vi.advanceTimersByTime(ECHO_WINDOW_MS);
    expect(taken(key)).toBe(true);
  });

  it('a space typed in the dialog is no answer, and a pointer that closed it after a key leaves the key alone', () => {
    const box = document.createElement('input');
    inside.after(box);
    fireEvent.keyDown(box, { key: ' ' });
    markDialogClosed();
    expect(taken(' ')).toBe(true);
    fireEvent.keyDown(inside, { key: 'Enter' });
    fireEvent.pointerDown(inside);
    markDialogClosed();
    expect(taken('Enter')).toBe(true);
  });

  it('the second press held down stays stopped', () => {
    answer('Enter');
    expect(taken('Enter')).toBe(false);
    expect(fireEvent.keyDown(opener, { key: 'Enter', repeat: true })).toBe(false);
  });

  it('another key, and a key that answered nothing, are taken', () => {
    answer('Enter');
    expect(taken(' ')).toBe(true);
    markDialogClosed();
    expect(taken('Enter')).toBe(true);
  });

  it('an Enter that saved from a box is an answer too: pressed again as the dialog closes, it is not taken (#3495)', () => {
    const box = document.createElement('input');
    inside.after(box);
    fireEvent.keyDown(box, { key: 'Enter' });
    answeredFromBox();
    markDialogClosed();
    expect(taken('Enter')).toBe(false);
  });
});
