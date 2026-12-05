// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { GestureEvent } from './InputSource';
import { createKeyboardSource } from './KeyboardSource';
import { gesture } from './gestures';

function keydown(init: Partial<KeyboardEventInit> & { code: string }): KeyboardEvent {
  return new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
}

function keyup(init: Partial<KeyboardEventInit> & { code: string }): KeyboardEvent {
  return new KeyboardEvent('keyup', { bubbles: true, cancelable: true, ...init });
}

/** The gestures of the ordinary pass (the bubble phase); the capture phase's `early` ones are asserted apart. */
const ordinary = (onGesture: ReturnType<typeof vi.fn>): GestureEvent[] =>
  onGesture.mock.calls.map((call) => call[0] as GestureEvent).filter((event) => !event.early);
const early = (onGesture: ReturnType<typeof vi.fn>): GestureEvent[] =>
  onGesture.mock.calls.map((call) => call[0] as GestureEvent).filter((event) => event.early);

describe('createKeyboardSource', () => {
  it('emits a resolved gesture for a plain key', () => {
    const source = createKeyboardSource(document);
    const onGesture = vi.fn();
    const unsubscribe = source.subscribe(onGesture);

    document.dispatchEvent(keydown({ code: 'Space' }));

    expect(ordinary(onGesture)).toHaveLength(1);
    expect(ordinary(onGesture)[0].gesture).toEqual(gesture('keyboard', 'Space'));
    unsubscribe();
  });

  it('reads the modifiers held', () => {
    const source = createKeyboardSource(document);
    const onGesture = vi.fn();
    const unsubscribe = source.subscribe(onGesture);

    document.dispatchEvent(keydown({ code: 'ArrowLeft', altKey: true }));

    expect(ordinary(onGesture)[0].gesture).toEqual(gesture('keyboard', 'ArrowLeft', ['Alt']));
    unsubscribe();
  });

  it('passes a repeated key (held down) on marked as a repeat, and a first press unmarked, so the router decides', () => {
    const source = createKeyboardSource(document);
    const onGesture = vi.fn();
    const unsubscribe = source.subscribe(onGesture);

    document.dispatchEvent(keydown({ code: 'Space' }));
    document.dispatchEvent(keydown({ code: 'Space', repeat: true }));

    expect(ordinary(onGesture)).toHaveLength(2);
    expect(ordinary(onGesture)[0].repeat).toBeFalsy();
    expect(ordinary(onGesture)[1].repeat).toBe(true);
    unsubscribe();
  });

  it('passes the real target and a working preventDefault', () => {
    const source = createKeyboardSource(document);
    const input = document.createElement('input');
    document.body.appendChild(input);
    const onGesture = vi.fn();
    const unsubscribe = source.subscribe(onGesture);

    const event = keydown({ code: 'Space' });
    input.dispatchEvent(event);

    expect(ordinary(onGesture)[0].target).toBe(input);
    ordinary(onGesture)[0].preventDefault();
    expect(event.defaultPrevented).toBe(true);

    unsubscribe();
    input.remove();
  });

  it('stops listening once unsubscribed', () => {
    const source = createKeyboardSource(document);
    const onGesture = vi.fn();
    const unsubscribe = source.subscribe(onGesture);
    unsubscribe();

    document.dispatchEvent(keydown({ code: 'Space' }));
    document.dispatchEvent(keyup({ code: 'Space' }));

    expect(onGesture).not.toHaveBeenCalled();
  });
});

// The capture phase offers a key to the router before any control has acted on it (`takeKeys.ts`).
describe('createKeyboardSource, the early (capture) pass', () => {
  it('offers each key down once in the capture phase, before the page sees it, and once more in the ordinary pass', () => {
    const source = createKeyboardSource(document);
    const order: string[] = [];
    const onGesture = vi.fn((event: GestureEvent) => order.push(event.early ? 'early' : 'ordinary'));
    const unsubscribe = source.subscribe(onGesture);
    const button = document.createElement('button');
    button.addEventListener('keydown', () => order.push('button'));
    document.body.appendChild(button);

    button.dispatchEvent(keydown({ code: 'Enter' }));

    expect(order).toEqual(['early', 'button', 'ordinary']);
    expect(early(onGesture)[0].gesture).toEqual(gesture('keyboard', 'Enter'));
    expect(early(onGesture)[0].target).toBe(button);
    unsubscribe();
    button.remove();
  });

  it('stop() keeps the key from the control and from the ordinary pass, and takes its default', () => {
    const source = createKeyboardSource(document);
    const onGesture = vi.fn((event: GestureEvent) => event.early && event.stop?.());
    const unsubscribe = source.subscribe(onGesture);
    const button = document.createElement('button');
    const reached = vi.fn();
    button.addEventListener('keydown', reached);
    document.body.appendChild(button);

    const event = keydown({ code: 'Enter' });
    button.dispatchEvent(event);

    expect(reached).not.toHaveBeenCalled();
    expect(ordinary(onGesture)).toHaveLength(0);
    expect(event.defaultPrevented).toBe(true);
    unsubscribe();
    button.remove();
  });

  it('stop() keeps a later document-capture listener from seeing the key too', () => {
    const source = createKeyboardSource(document);
    const unsubscribe = source.subscribe((event) => event.early && event.stop?.());
    const later = vi.fn();
    document.addEventListener('keydown', later, true);

    document.dispatchEvent(keydown({ code: 'Space' }));

    expect(later).not.toHaveBeenCalled();
    document.removeEventListener('keydown', later, true);
    unsubscribe();
  });

  it('swallows the key up of a key that stop() took, once, and no other key up', () => {
    const source = createKeyboardSource(document);
    const unsubscribe = source.subscribe((event) => event.early && event.stop?.());
    const button = document.createElement('button');
    const reached = vi.fn();
    button.addEventListener('keyup', reached);
    document.body.appendChild(button);

    button.dispatchEvent(keydown({ code: 'Space' }));
    const taken = keyup({ code: 'Space' });
    button.dispatchEvent(taken);
    expect(taken.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();

    const next = keyup({ code: 'Space' });
    button.dispatchEvent(next);
    expect(next.defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledTimes(1);

    const other = keyup({ code: 'KeyA' });
    button.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
    unsubscribe();
    button.remove();
  });

  it('leaves the key up alone when nothing took the key down', () => {
    const source = createKeyboardSource(document);
    const unsubscribe = source.subscribe(() => undefined);
    const up = keyup({ code: 'Space' });
    document.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(false);
    unsubscribe();
  });

  it('offers no early gesture for a key pressed while composing text (an IME owns its Enter and Space)', () => {
    const source = createKeyboardSource(document);
    const onGesture = vi.fn();
    const unsubscribe = source.subscribe(onGesture);

    document.dispatchEvent(keydown({ code: 'Enter', isComposing: true }));

    expect(early(onGesture)).toHaveLength(0);
    unsubscribe();
  });

  it('a lost key up with no blur: a fresh press of that key is judged on its own, and its key up is not cancelled', () => {
    const source = createKeyboardSource(document);
    let claimIt = true;
    const unsubscribe = source.subscribe((event) => event.early && claimIt && event.stop?.());
    const button = document.createElement('button');
    const reached = vi.fn();
    button.addEventListener('keyup', reached);
    document.body.appendChild(button);

    button.dispatchEvent(keydown({ code: 'Space' }));
    // No key up came. The next press is not claimed.
    claimIt = false;
    button.dispatchEvent(keydown({ code: 'Space' }));
    const up = keyup({ code: 'Space' });
    button.dispatchEvent(up);

    expect(up.defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledTimes(1);
    unsubscribe();
    button.remove();
  });

  it.each([
    ['a letter', { code: 'KeyP', key: 'p' }, true],
    ['Space', { code: 'Space', key: ' ' }, true],
    ['Enter', { code: 'Enter', key: 'Enter' }, false],
    ['F8', { code: 'F8', key: 'F8' }, false],
    ['Ctrl+letter', { code: 'KeyP', key: 'p', ctrlKey: true }, false],
    ['Alt+letter', { code: 'KeyP', key: 'p', altKey: true }, false],
    ['Meta+letter', { code: 'KeyP', key: 'p', metaKey: true }, false],
    ['a dead key', { code: 'Quote', key: 'Dead' }, true],
  ])('says whether %s would insert text', (_name, init, expected) => {
    const source = createKeyboardSource(document);
    const onGesture = vi.fn();
    const unsubscribe = source.subscribe(onGesture);
    document.dispatchEvent(keydown(init));
    expect(early(onGesture)[0].types).toBe(expected);
    unsubscribe();
  });

  it('offers no early gesture for the keyCode 229 an IME sends while composing, even when isComposing is not set', () => {
    const source = createKeyboardSource(document);
    const onGesture = vi.fn();
    const unsubscribe = source.subscribe(onGesture);

    document.dispatchEvent(keydown({ code: 'Space', keyCode: 229 }));

    expect(early(onGesture)).toHaveLength(0);
    unsubscribe();
  });

  it.each([
    ['the window loses focus', () => window.dispatchEvent(new Event('blur'))],
    [
      'the page is hidden',
      () => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      },
    ],
  ])('forgets a key up that never came when %s: the next key up of that key is not cancelled', (_name, lose) => {
    const source = createKeyboardSource(document);
    const unsubscribe = source.subscribe((event) => event.early && event.stop?.());
    const button = document.createElement('button');
    const reached = vi.fn();
    button.addEventListener('keyup', reached);
    document.body.appendChild(button);

    button.dispatchEvent(keydown({ code: 'Space' }));
    lose();
    const up = keyup({ code: 'Space' });
    button.dispatchEvent(up);

    expect(up.defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledTimes(1);
    unsubscribe();
    button.remove();
  });

  it('leaves no listener behind once unsubscribed: every one added to the window and the document is removed', () => {
    const added: Array<[string, unknown]> = [];
    const removed: Array<[string, unknown]> = [];
    const spies = [
      vi.spyOn(window, 'addEventListener').mockImplementation((type, listener) => void added.push([type, listener])),
      vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener) => void removed.push([type, listener])),
      vi.spyOn(document, 'addEventListener').mockImplementation((type, listener) => void added.push([type, listener])),
      vi.spyOn(document, 'removeEventListener').mockImplementation((type, listener) => void removed.push([type, listener])),
    ];
    try {
      createKeyboardSource(document).subscribe(vi.fn())();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    expect(added.length).toBeGreaterThan(3);
    for (const entry of added) expect(removed, `${entry[0]} was left added`).toContainEqual(entry);
  });
});
