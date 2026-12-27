// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PageScroll, type HistoryEntry } from './PageScroll';

afterEach(cleanup);

/** A scroller whose height can be grown, as a page that draws its skeleton first. */
function mount() {
  let room = 2000;
  const at = (page: string, entry: HistoryEntry, rows = 1) => (
    <div data-testid="scroller">
      <PageScroll page={page} entry={entry} />
      {Array.from({ length: rows }, (_, i) => (
        <p key={i}>row</p>
      ))}
    </div>
  );
  const view = render(at('production', { key: 'a', popped: false }));
  const scroller = view.getByTestId('scroller');
  let top = 0;
  Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (value: number) => (top = Math.min(value, room)) });
  const scrollTo = (value: number) =>
    act(() => {
      scroller.scrollTop = value;
      scroller.dispatchEvent(new Event('scroll'));
    });
  return {
    scroller,
    scrollTo,
    go: (page: string, entry: HistoryEntry, rows?: number) => view.rerender(at(page, entry, rows)),
    room: (value: number) => (room = value),
  };
}

describe('PageScroll', () => {
  it('opens a page reached by navigation at its top, and returns to the old place on Back', () => {
    const { scroller, scrollTo, go } = mount();
    scrollTo(600);
    go('master', { key: 'b', popped: false });
    expect(scroller.scrollTop).toBe(0);
    scrollTo(90);
    go('production', { key: 'a', popped: true });
    expect(scroller.scrollTop).toBe(600);
    go('master', { key: 'b', popped: true });
    expect(scroller.scrollTop).toBe(90);
  });

  it('leaves the scroll alone on a move within a page', () => {
    const { scroller, scrollTo, go } = mount();
    go('editing', { key: 'c', popped: false });
    scrollTo(300);
    go('editing', { key: 'd', popped: false });
    expect(scroller.scrollTop).toBe(300);
  });

  it('waits for a page that is not yet tall enough, and gives up once something else has scrolled', async () => {
    const first = mount();
    first.scrollTo(600);
    first.go('master', { key: 'b', popped: false });
    first.room(100);
    first.go('production', { key: 'a', popped: true });
    expect(first.scroller.scrollTop).toBe(100);
    first.room(2000);
    await act(async () => first.go('production', { key: 'a', popped: true }, 5));
    expect(first.scroller.scrollTop).toBe(600);

    cleanup();
    const second = mount();
    second.scrollTo(600);
    second.go('master', { key: 'b', popped: false });
    second.room(100);
    second.go('production', { key: 'a', popped: true });
    second.scrollTo(40);
    second.room(2000);
    await act(async () => second.go('production', { key: 'a', popped: true }, 5));
    expect(second.scroller.scrollTop).toBe(40);
  });
});
