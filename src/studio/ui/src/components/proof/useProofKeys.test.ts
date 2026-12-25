// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { press } from './useProofKeys';

afterEach(() => {
  document.body.innerHTML = '';
});

// #4108: Space on an off Hear it answers with its reason, which is the button's own to say, so the key presses it.
describe('press', () => {
  const inspector = (attrs: string) => {
    document.body.innerHTML = `<aside aria-label="Note"><button aria-label="Hear it, 3 s either side" ${attrs}></button></aside>`;
    const clicked = vi.fn();
    document.querySelector('button')!.addEventListener('click', clicked);
    press('Hear it');
    return clicked;
  };

  it('presses a control that is off with a reason, and never a disabled one', () => {
    expect(inspector('aria-disabled="true"')).toHaveBeenCalledTimes(1);
    expect(inspector('disabled')).not.toHaveBeenCalled();
  });
});
