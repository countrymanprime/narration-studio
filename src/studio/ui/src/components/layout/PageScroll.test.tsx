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

  it('puts a page that is not yet tall enough back once it has grown', async () => {
    const { scroller, scrollTo, go, room } = mount();
    scrollTo(600);
    go('master', { key: 'b', popped: false });
    room(100);
    go('production', { key: 'a', popped: true });
    expect(scroller.scrollTop).toBe(100);
    room(2000);
    await frame();
    expect(scroller.scrollTop).toBe(600);
  });

  it('goes back to the place carried into a chapter that was never scrolled', () => {
    const { scroller, scrollTo, go } = mount();
    go('editing', { key: 'c', popped: false });
    scrollTo(300);
    go('editing', { key: 'd', popped: false });
    go('master', { key: 'e', popped: false });
    go('editing', { key: 'd', popped: true });
    expect(scroller.scrollTop).toBe(300);
  });

  const frame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

  it('holds the place while the page moves on, until the narrator takes over', async () => {
    const { scroller, scrollTo, go } = mount();
    scrollTo(600);
    go('master', { key: 'b', popped: false });
    go('production', { key: 'a', popped: true });
    scrollTo(794);
    await frame();
    expect(scroller.scrollTop).toBe(600);
    window.dispatchEvent(new Event('wheel'));
    scrollTo(40);
    await frame();
    expect(scroller.scrollTop).toBe(40);
  });
});
