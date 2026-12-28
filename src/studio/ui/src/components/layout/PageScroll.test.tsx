// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { noteBoxes, PageScroll, startAtTop, type HistoryEntry } from './PageScroll';

afterEach(cleanup);

/** A scroller whose height can be grown, as a page that draws its skeleton first. */
function mount() {
  let room = 2000;
  const places = new Map<string, number>();
  const at = (page: string, entry: HistoryEntry, rows = 1) => (
    <div data-testid="scroller">
      <PageScroll page={page} entry={entry} places={places} />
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

  it('puts the place back on a scroller drawn anew by Back, as after the Booth (#4946)', () => {
    const places = new Map<string, number>();
    const tops = new WeakMap<Element, number>();
    Object.defineProperty(HTMLDivElement.prototype, 'scrollTop', {
      configurable: true,
      get(this: Element) {
        return tops.get(this) ?? 0;
      },
      set(this: Element, value: number) {
        tops.set(this, value);
      },
    });
    try {
      const at = (page: string, entry: HistoryEntry) => (
        <div data-testid="scroller">
          <PageScroll page={page} entry={entry} places={places} />
        </div>
      );
      const first = render(at('proof', { key: 'a', popped: false }));
      act(() => {
        first.getByTestId('scroller').scrollTop = 600;
        first.getByTestId('scroller').dispatchEvent(new Event('scroll'));
      });
      first.unmount();
      const back = render(at('proof', { key: 'a', popped: true }));
      expect(back.getByTestId('scroller').scrollTop).toBe(600);
      back.unmount();
      // Reached by a link instead, the page opens at its top.
      expect(render(at('proof', { key: 'b', popped: false })).getByTestId('scroller').scrollTop).toBe(0);
    } finally {
      delete (HTMLDivElement.prototype as { scrollTop?: number }).scrollTop;
    }
  });

  it('puts a marked box inside the page back on Back, and only the box it was (#4980)', () => {
    const places = new Map<string, number>();
    const at = (page: string, entry: HistoryEntry, name: string) => (
      <div data-testid="scroller">
        <PageScroll page={page} entry={entry} places={places} />
        {page === 'story-bible' ? <div data-testid="box" data-keep-scroll={name} /> : null}
      </div>
    );
    const view = render(at('story-bible', { key: 'a', popped: false }, 'entry:1'));
    act(() => {
      view.getByTestId('box').scrollTop = 350;
      view.getByTestId('box').dispatchEvent(new Event('scroll'));
    });
    view.rerender(at('schedule', { key: 'b', popped: false }, ''));
    view.rerender(at('story-bible', { key: 'a', popped: true }, 'entry:1'));
    expect(view.getByTestId('box').scrollTop).toBe(350);
    // Another entry's box (the one asked for was deleted) starts at its top.
    view.rerender(at('schedule', { key: 'b', popped: true }, ''));
    view.rerender(at('story-bible', { key: 'a', popped: true }, 'entry:2'));
    expect(view.getByTestId('box').scrollTop).toBe(0);
  });

  it('notes the marked boxes when a new history entry starts on the page, with no scroll of theirs (#4980)', () => {
    const places = new Map<string, number>();
    const at = (page: string, entry: HistoryEntry) => (
      <div data-testid="scroller">
        <PageScroll page={page} entry={entry} places={places} />
        <div data-testid="box" data-keep-scroll="entries" />
      </div>
    );
    const view = render(at('story-bible', { key: 'a', popped: false }));
    view.getByTestId('box').scrollTop = 120;
    view.rerender(at('story-bible', { key: 'b', popped: false }));
    view.getByTestId('box').scrollTop = 0;
    view.rerender(at('story-bible', { key: 'a', popped: true }));
    view.rerender(at('story-bible', { key: 'b', popped: true }));
    expect(view.getByTestId('box').scrollTop).toBe(120);
    // What the places were places in is gone: the page and its boxes start at the top, and stay there.
    startAtTop(view.getByTestId('box'));
    expect(view.getByTestId('box').scrollTop).toBe(0);
    expect([...places.keys()].filter((kept) => kept.startsWith('b'))).toEqual([]);
  });

  it('takes a box drawn anew at its place, not where one of its name was left (#4980)', () => {
    const places = new Map<string, number>([['a\nentry:1', 350]]);
    const view = render(
      <div>
        <PageScroll page="story-bible" entry={{ key: 'a', popped: false }} places={places} />
        <div data-testid="box" data-keep-scroll="entry:1" />
      </div>,
    );
    places.set('a\nentry:1', 350);
    noteBoxes(view.getByTestId('box'));
    expect(places.get('a\nentry:1')).toBe(0);
  });
});
