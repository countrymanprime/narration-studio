// @vitest-environment jsdom
// The row window against a laid-out list (#4351). jsdom lays nothing out, so each test says where the box, the body and the rows stand.
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revealRow, ROW_PX, useRowWindow, type RowSizes } from './rowWindow';

const COUNT = 400;
const HEIGHT = 40;
const VIEW = 400;
const sizes: RowSizes = { keyOf: (index) => `row-${index}`, estimate: () => HEIGHT };

/** Where the list is scrolled to, and how far the rows have been pushed down by something drawn above them. */
let scrolled = 0;
let pushed = 0;
let total = COUNT * HEIGHT;

beforeEach(() => {
  scrolled = 0;
  pushed = 0;
  total = COUNT * HEIGHT;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const key = (this as HTMLElement).dataset.windowKey;
    const top = key ? pushed + Number(key.slice(4)) * HEIGHT - scrolled : this.tagName === 'TBODY' ? -scrolled : 0;
    return { top, bottom: top + HEIGHT, height: key ? HEIGHT + 2 : VIEW } as DOMRect;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function List({ count = COUNT, box = true }: { count?: number; box?: boolean }) {
  const { ref, ranges } = useRowWindow(count, -1, sizes);
  return (
    <div
      data-testid="box"
      style={box ? { overflowY: 'auto' } : undefined}
      ref={(element) => {
        if (!element || !box) return;
        Object.defineProperties(element, {
          clientHeight: { configurable: true, get: () => VIEW },
          scrollHeight: { configurable: true, get: () => total },
          scrollTop: { configurable: true, get: () => scrolled, set: (value: number) => (scrolled = value) },
        });
      }}
    >
      <div>
        <table>
          <tbody ref={ref}>
            {ranges.flatMap(({ start, end }) =>
              Array.from({ length: end - start }, (_, i) => (
                <tr key={start + i} data-window-key={sizes.keyOf(start + i)}>
                  <td />
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const body = () => document.querySelector('tbody')!;
const frame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

describe('useRowWindow in a scroll box', () => {
  it('jumps to the end and stays there while the list grows, and back with Home', () => {
    const view = render(<List />);
    fireEvent.keyDown(document.body, { key: 'End' });
    expect(scrolled).toBe(total);
    total += 500;
    view.rerender(<List count={COUNT + 1} />);
    expect(scrolled).toBe(total);
    fireEvent.keyDown(document.body, { key: 'Home' });
    expect(scrolled).toBe(0);
  });

  it('keeps the row in view where it is when the rows above it move', () => {
    const view = render(<List />);
    scrolled = 2000;
    view.rerender(<List count={COUNT + 1} />);
    pushed = 30;
    view.rerender(<List count={COUNT + 2} />);
    expect(scrolled).toBe(2030);
  });

  it('follows the box after the window is resized', async () => {
    render(<List />);
    scrolled = 4000;
    fireEvent(window, new Event('resize'));
    await frame();
    expect(body().querySelector('[data-window-key="row-100"]')).not.toBeNull();
  });

  it('scrolls a row that is asked for to the middle of the box', () => {
    render(<List />);
    revealRow(body(), 100);
    expect(scrolled).toBe(100 * ROW_PX + ROW_PX / 2 - VIEW / 2);
  });
});

describe('useRowWindow in a page that scrolls as a whole', () => {
  it('moves the window to keep a row in place, and to reveal one', () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    const view = render(<List box={false} />);
    view.rerender(<List box={false} count={COUNT + 1} />);
    pushed = 30;
    view.rerender(<List box={false} count={COUNT + 2} />);
    expect(scrollBy).toHaveBeenCalledWith({ top: 30 });
    revealRow(body(), 100);
    expect(scrollBy).toHaveBeenCalledTimes(2);
  });

  it('leaves Home and End to the browser', () => {
    render(<List box={false} />);
    expect(fireEvent.keyDown(document.body, { key: 'End' })).toBe(true);
  });

  it('does nothing for a list whose body is not on the page', () => {
    const { result } = renderHook(() => useRowWindow(COUNT, -1, sizes));
    expect(result.current.windowed).toBe(true);
  });
});
