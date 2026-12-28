import { describe, expect, it } from 'vitest';
import { sliderStep } from './sliderStep';
import { SLIDER_KEYS } from './targets';

const press = (key: string, over: Partial<Parameters<typeof sliderStep>[0]> = {}) =>
  sliderStep({ key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...over });

describe('the keys of a slider the app draws itself (#4762)', () => {
  it('answers every key the page leaves to a slider, and no other', () => {
    for (const key of SLIDER_KEYS) expect(press(key), key).not.toBeNull();
    for (const key of [' ', 'p', 'Enter', 'Escape']) expect(press(key), key).toBeNull();
  });
  it('steps large with Shift and the Page keys, and goes all the way with Home and End', () => {
    expect(press('ArrowUp')).toEqual({ dir: 1, big: false, toEnd: false });
    expect(press('ArrowLeft', { shiftKey: true })).toEqual({ dir: -1, big: true, toEnd: false });
    expect(press('PageDown')).toEqual({ dir: -1, big: true, toEnd: false });
    expect(press('Home')).toEqual({ dir: -1, big: false, toEnd: true });
  });
  it('leaves Alt+Up and Alt+Down to the page and keeps Alt+Left and Alt+Right', () => {
    expect(press('ArrowUp', { altKey: true })).toBeNull();
    expect(press('ArrowDown', { altKey: true })).toBeNull();
    expect(press('ArrowRight', { altKey: true })).not.toBeNull();
  });
});
