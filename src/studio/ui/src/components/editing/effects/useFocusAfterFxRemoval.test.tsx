// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WordFx } from '../../../api/contracts/wordFx';
import { useFocusAfterFxRemoval, type FxRemovalPlace } from './useFocusAfterFxRemoval';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const fx = { id: 'fx1', keys: ['w1', 'w2'] } as unknown as WordFx;

/** Asks for the removal from `before`, then lets the DAW answer with the narrator at `after`. */
function remove(before: FxRemovalPlace, after: FxRemovalPlace = before) {
  document.body.innerHTML = '<div data-script tabindex="0"></div>';
  const placeCursor = vi.fn();
  const view = renderHook(({ effects, place }) => useFocusAfterFxRemoval(effects, place, placeCursor, false), {
    initialProps: { effects: [fx], place: before },
  });
  const done = view.result.current(fx);
  view.rerender({ effects: [fx], place: after });
  act(done);
  view.rerender({ effects: [], place: after });
  return { placeCursor, script: document.querySelector('[data-script]') };
}

describe('focus after an effect is taken off', () => {
  it('goes to the script with the cursor on the words', () => {
    const { placeCursor, script } = remove({ cursor: 'w9', sel: null });
    expect(placeCursor).toHaveBeenCalledWith('w1');
    expect(document.activeElement).toBe(script);
  });

  it('leaves a cursor the narrator moved while the DAW was working', () => {
    const { placeCursor, script } = remove({ cursor: 'w9', sel: null }, { cursor: 'w12', sel: null });
    expect(placeCursor).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(script);
  });

  it('leaves a selection, one wider than the effect included', () => {
    const { placeCursor } = remove({ cursor: 'w5', sel: { anchor: 'w0', head: 'w5' } });
    expect(placeCursor).not.toHaveBeenCalled();
  });
});
