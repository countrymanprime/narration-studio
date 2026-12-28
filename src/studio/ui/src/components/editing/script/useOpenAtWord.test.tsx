// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWordInSight } from './useOpenAtWord';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A script 200 px high whose word stands 400 px below it: jsdom lays nothing out, so the boxes are said. */
function Script({ following, moves }: { following: boolean; moves: number }) {
  const box = useRef<HTMLDivElement>(null);
  useWordInSight(box, 'p-1:0', moves);
  return (
    <div data-script data-following={following ? '' : undefined} ref={box}>
      <span data-k="p-1:0">word</span>
    </div>
  );
}

const lay = () =>
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [top, height] = this.hasAttribute('data-script') ? [0, 200] : [600, 30];
    return { top, height, bottom: top + height } as DOMRect;
  });

describe("the cursor's word after a move by key (#4757)", () => {
  it.each([
    ['is brought into sight', false, 660 - 200],
    ['is left to the voice while the script follows it', true, 0],
  ])('%s', (_, following, scrolled) => {
    lay();
    const view = render(<Script following={following} moves={0} />);
    view.rerender(<Script following={following} moves={1} />);
    expect(view.container.querySelector('[data-script]')!.scrollTop).toBe(scrolled);
  });
});
