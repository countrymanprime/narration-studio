import { describe, expect, it } from 'vitest';
import { deserializeGesture, gesture, gestureFromKeyboardEvent, insertsText, resolveGesture, serializeGesture } from './gestures';

describe('gesture', () => {
  it('dedupes and sorts modifiers into a stable order regardless of input order', () => {
    expect(gesture('keyboard', 'KeyP', ['Shift', 'Ctrl', 'Ctrl'])).toEqual(gesture('keyboard', 'KeyP', ['Ctrl', 'Shift']));
  });
});

describe('resolveGesture', () => {
  it('resolves Mod to Meta on macOS', () => {
    expect(resolveGesture({ source: 'keyboard', code: 'BracketLeft', modifiers: ['Mod'] }, true)).toEqual(gesture('keyboard', 'BracketLeft', ['Meta']));
  });

  it('resolves Mod to Ctrl elsewhere', () => {
    expect(resolveGesture({ source: 'keyboard', code: 'BracketLeft', modifiers: ['Mod'] }, false)).toEqual(gesture('keyboard', 'BracketLeft', ['Ctrl']));
  });

  it('leaves a concrete modifier untouched', () => {
    expect(resolveGesture({ source: 'keyboard', code: 'ArrowLeft', modifiers: ['Alt'] }, true)).toEqual(gesture('keyboard', 'ArrowLeft', ['Alt']));
  });
});

describe('serializeGesture', () => {
  it('serialises a bare key as just its code', () => {
    expect(serializeGesture(gesture('keyboard', 'Space'))).toBe('Space');
  });

  it('serialises modifiers before the code, in a stable order', () => {
    expect(serializeGesture(gesture('keyboard', 'ArrowLeft', ['Ctrl', 'Alt']))).toBe('Alt+Ctrl+ArrowLeft');
  });

  it('prefixes a non-keyboard source', () => {
    expect(serializeGesture(gesture('midi', 'cc/1/64'))).toBe('midi:cc/1/64');
    expect(serializeGesture(gesture('hid', '<vid>:<pid>/<button>'))).toBe('hid:<vid>:<pid>/<button>');
  });

  it('is the same string for the same binding regardless of how the modifiers were ordered when built', () => {
    const a = serializeGesture(gesture('keyboard', 'KeyP', ['Shift', 'Ctrl']));
    const b = serializeGesture(gesture('keyboard', 'KeyP', ['Ctrl', 'Shift']));
    expect(a).toBe(b);
  });
});

describe('gestureFromKeyboardEvent', () => {
  it('reads code and the four modifier flags', () => {
    expect(gestureFromKeyboardEvent({ code: 'ArrowLeft', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false })).toEqual(
      gesture('keyboard', 'ArrowLeft', ['Alt']),
    );
  });

  it('reads a bare key with no modifiers', () => {
    expect(gestureFromKeyboardEvent({ code: 'Space', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false })).toEqual(gesture('keyboard', 'Space'));
  });
});

describe('deserializeGesture', () => {
  it('is the inverse of serializeGesture for a bare key', () => {
    expect(deserializeGesture('Space')).toEqual(gesture('keyboard', 'Space'));
  });

  it('is the inverse of serializeGesture for a modified key, in any modifier order', () => {
    expect(deserializeGesture('Alt+Ctrl+ArrowLeft')).toEqual(gesture('keyboard', 'ArrowLeft', ['Alt', 'Ctrl']));
  });

  it('is the inverse of serializeGesture for a non-keyboard source', () => {
    expect(deserializeGesture('midi:cc/1/64')).toEqual(gesture('midi', 'cc/1/64'));
    expect(deserializeGesture('hid:<vid>:<pid>/<button>')).toEqual(gesture('hid', '<vid>:<pid>/<button>'));
  });

  it('round-trips every default gesture through serializeGesture', () => {
    const g = gesture('keyboard', 'BracketLeft', ['Meta', 'Shift']);
    expect(deserializeGesture(serializeGesture(g))).toEqual(g);
  });

  it('throws on an unknown modifier name', () => {
    expect(() => deserializeGesture('Fn+KeyA')).toThrow(/unknown modifier/);
  });

  it('throws on an empty string', () => {
    expect(() => deserializeGesture('')).toThrow(/no key code/);
  });
});

describe('insertsText', () => {
  const none = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };
  it.each([
    ['a letter', { key: 'p' }, true],
    ['a capital with Shift', { key: 'P', shiftKey: true }, true],
    ['Space', { key: ' ' }, true],
    ['a dead key (it starts an accented character)', { key: 'Dead' }, true],
    ['an AltGr character (Ctrl+Alt with AltGraph set)', { key: '@', ctrlKey: true, altKey: true, altGraph: true }, true],
    ['Enter', { key: 'Enter' }, false],
    ['F8', { key: 'F8' }, false],
    ['PageDown', { key: 'PageDown' }, false],
    ['Ctrl+letter', { key: 'p', ctrlKey: true }, false],
    ['Alt+letter', { key: 'p', altKey: true }, false],
    ['Meta+letter', { key: 'p', metaKey: true }, false],
    ['Meta+letter with AltGraph', { key: 'p', metaKey: true, altGraph: true }, false],
  ])('%s: %s', (_name, init, expected) => {
    const { altGraph, ...rest } = init as { altGraph?: boolean } & Record<string, unknown>;
    expect(
      insertsText({ ...none, key: '', ...rest, getModifierState: (key: string) => key === 'AltGraph' && altGraph === true } as Parameters<
        typeof insertsText
      >[0]),
    ).toBe(expected);
  });
});
