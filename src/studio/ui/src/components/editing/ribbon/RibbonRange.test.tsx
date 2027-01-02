// @vitest-environment jsdom
import { rangeFromAnywhere } from './makeRange';
import { sameClock } from './docClock';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { WorkspacePeaks } from '../../../api/contracts/workspace';
import { createMockApi } from '../../../api/mockApi';
import { EditingPageProvider, useEditingPage } from '../script/EditingPageState';
import { rangeDoc } from './rangeFixtures';
import { WaveDock } from './WaveDock';

afterEach(cleanup);

/** 50 buckets a second, the host's resolution (measure.DefaultPeaksPerSecond), over 20 s. */
const peaks: WorkspacePeaks = (() => {
  const n = 1000;
  const bytes = new Uint8Array(n * 2);
  for (let i = 0; i < n; i += 1) {
    bytes[2 * i] = 256 - 40;
    bytes[2 * i + 1] = 40;
  }
  return { startSeconds: 0, bucketsPerSecond: 50, buckets: n, minMax: btoa(String.fromCharCode(...bytes)), sampleRate: 48000, channels: 1 };
})();

// Paragraph p-1 (rangeFixtures.ts) runs 5.0 to 7.7 s: Alice 5.0-5.3, was 5.3-5.6, tired 5.6-5.9, of 5.9-6.2, sitting 6.2-6.5, quietly 6.5-6.8, by 6.8-7.1, her 7.1-7.4, sister 7.4-7.75.
// The line's window runs to 8.1 s: the last word's 7.75 s plus the 0.35 s runway the page keeps after a paragraph (editing/model/runway.ts).
// The waveform is 1000 px wide in these tests, so one pixel is 3.1 ms while the whole window shows.
const T0 = 5;
const LEN = 3.1;
const xAt = (t: number, view = { start: T0, len: LEN }): number => ((t - view.start) / view.len) * 1000;

let state: ReturnType<typeof useEditingPage>;
const doc = rangeDoc();

beforeEach(() => {
  // jsdom has no canvas: the drawing is checked in Ribbon.test.tsx, this file is about what sits over it.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const wide = this.hasAttribute('data-ribbon-surface');
    return { left: 0, top: 0, right: wide ? 1000 : 0, bottom: 56, width: wide ? 1000 : 0, height: 56, x: 0, y: 0, toJSON: () => ({}) };
  };
});

function Probe() {
  state = useEditingPage();
  return null;
}
function mount(start: 'cursor' | 'none' = 'cursor') {
  const api = {
    ...createMockApi(),
    workspacePeaks: async (chapterId: string) => ({ chapterId, items: [{ index: 0, peaks }] }),
  };
  const view = render(
    <ApiProvider api={api}>
      <EditingPageProvider doc={doc}>
        <Probe />
        <WaveDock chapterId="chapter-1" clocks={sameClock([0])} take={null} />
      </EditingPageProvider>
    </ApiProvider>,
  );
  if (start === 'cursor') act(() => state.dispatch({ type: 'place', key: 'p-1:0' }));
  return view;
}
const surface = (): HTMLElement => document.querySelector('[data-ribbon-surface]') as HTMLElement;
const ready = () => waitFor(() => expect(surface()).toBeTruthy());
const startHandle = () => screen.getByRole('slider', { name: 'Start of range' });
const endHandle = () => screen.getByRole('slider', { name: 'End of range' });
const now = (el: HTMLElement): number => Number(el.getAttribute('aria-valuenow'));
const drag = (target: HTMLElement, from: number, to: number, init: Record<string, unknown> = {}) => {
  fireEvent.pointerDown(target, { clientX: from, button: 0, pointerId: 1, ...init });
  fireEvent.pointerMove(target, { clientX: to, pointerId: 1, ...init });
  fireEvent.pointerUp(target, { clientX: to, pointerId: 1, ...init });
};
// Words selected as a drawn range does: selecting words alone draws none (see the first tests).
const select = (anchor: string, head: string) =>
  act(() => {
    const items = doc.paras.find((p) => p.p.id === 'p-1')?.items ?? [];
    const first = items.find((w) => w.key === anchor);
    const last = items.find((w) => w.key === head);
    state.dispatch({ type: 'selectSpan', span: { start: first?.t0 ?? 0, end: last?.t1 ?? 0 }, anchor, head });
  });

describe('the range on the waveform', () => {
  it('a word placed or selected without a drag draws no range, handles or readout', async () => {
    mount();
    await ready();
    expect(screen.queryByRole('slider')).toBeNull();
    act(() => state.dispatch({ type: 'select', anchor: 'p-1:2', head: 'p-1:3' }));
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByText(/^Range /)).toBeNull();
  });

  it('a range drawn on the waveform has handles at its edges', async () => {
    mount();
    await ready();
    select('p-1:0', 'p-1:0');
    await waitFor(() => expect(startHandle()).toBeTruthy());
    expect(now(startHandle())).toBeCloseTo(5, 6);
    expect(now(endHandle())).toBeCloseTo(5.3, 6);
  });

  it('with nothing selected there is no range and no handles', async () => {
    mount('none');
    act(() => state.dispatch({ type: 'play', t: 5.1 }));
    await ready();
    expect(screen.queryByRole('slider', { name: 'Start of range' })).toBeNull();
    // How to make one is behind the "?", not a line under the waveform (#2251).
    expect(document.querySelector('[data-ribbon-notes]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Waveform gestures' }).getAttribute('aria-description')).toMatch(/^Drag: select\./);
  });

  it('selecting words sets the range to their span', async () => {
    mount();
    await ready();
    select('p-1:2', 'p-1:3');
    await waitFor(() => expect(now(startHandle())).toBeCloseTo(5.6, 6));
    expect(now(endHandle())).toBeCloseTo(6.2, 6);
  });

  it('a drag creates a range from the pointer-down to the pointer-up and selects the words it covers', async () => {
    mount();
    await ready();
    drag(surface(), xAt(5.54), xAt(6.296));
    await waitFor(() => expect(now(startHandle())).toBeCloseTo(5.54, 2));
    expect(now(endHandle())).toBeCloseTo(6.296, 2);
    // "tired" and "of" are covered; "was" is 20% covered and "sitting" 32%, so neither is selected
    expect(state.state.sel).toEqual({ anchor: 'p-1:2', head: 'p-1:3' });
    expect(state.state.span?.start).toBeCloseTo(5.54, 2);
  });

  it('a drag to the left makes the same range as one to the right', async () => {
    mount();
    await ready();
    drag(surface(), xAt(6.296), xAt(5.54));
    await waitFor(() => expect(now(startHandle())).toBeCloseTo(5.54, 2));
    expect(now(endHandle())).toBeCloseTo(6.296, 2);
  });

  it('a drag that goes past either side stops at the edge of what is on screen', async () => {
    mount();
    await ready();
    drag(surface(), xAt(7.0), 99999);
    await waitFor(() => expect(now(endHandle())).toBeCloseTo(8.1, 6));
    drag(surface(), xAt(5.5), -99999);
    await waitFor(() => expect(now(startHandle())).toBeCloseTo(5, 6));
    expect(now(endHandle())).toBeCloseTo(5.5, 2);
  });

  it('a tap with no drag puts the cursor on the word under it and draws no range', async () => {
    mount();
    await ready();
    select('p-1:2', 'p-1:3');
    await waitFor(() => expect(startHandle()).toBeTruthy());
    // 6.35 s is in "sitting", 6.2 to 6.5
    drag(surface(), xAt(6.35), xAt(6.35));
    await waitFor(() => expect(state.state.cursor).toBe('p-1:4'));
    expect(screen.queryByRole('slider')).toBeNull();
    expect(state.state.sel).toBeNull();
    expect(state.state.span ?? null).toBeNull();
  });

  it('only the primary button draws a range', async () => {
    mount();
    await ready();
    fireEvent.pointerDown(surface(), { clientX: 100, button: 2, pointerId: 1 });
    fireEvent.pointerMove(surface(), { clientX: 500, pointerId: 1 });
    fireEvent.pointerUp(surface(), { clientX: 500, pointerId: 1 });
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('a handle moves its own edge and the words follow', async () => {
    mount();
    await ready();
    select('p-1:2', 'p-1:3');
    await waitFor(() => expect(now(endHandle())).toBeCloseTo(6.2, 6));
    drag(endHandle(), xAt(6.2), xAt(6.8));
    await waitFor(() => expect(now(endHandle())).toBeCloseTo(6.8, 2));
    expect(now(startHandle())).toBeCloseTo(5.6, 6);
    // 5.6 to 6.8 covers tired, of, sitting and quietly whole
    expect(state.state.sel?.head).toBe('p-1:5');
  });

  it('a handle stops a minimum short of the other one instead of crossing it', async () => {
    mount();
    await ready();
    select('p-1:2', 'p-1:3');
    await waitFor(() => expect(startHandle()).toBeTruthy());
    drag(startHandle(), xAt(5.6), xAt(7.5));
    await waitFor(() => expect(now(startHandle())).toBeCloseTo(6.15, 6));
    expect(now(endHandle())).toBeCloseTo(6.2, 6);
  });

  it('dragging inside the range moves all of it, keeping its width', async () => {
    mount();
    await ready();
    select('p-1:2', 'p-1:3');
    await waitFor(() => expect(startHandle()).toBeTruthy());
    const body = document.querySelector('[data-range-body]') as HTMLElement;
    drag(body, xAt(5.9), xAt(6.5));
    await waitFor(() => expect(now(startHandle())).toBeCloseTo(6.2, 2));
    expect(now(endHandle())).toBeCloseTo(6.8, 2);
    expect(state.state.sel).toEqual({ anchor: 'p-1:4', head: 'p-1:5' });
  });

  it('moving the range past the end of the recording stops there', async () => {
    mount();
    await ready();
    select('p-1:2', 'p-1:3');
    await waitFor(() => expect(startHandle()).toBeTruthy());
    drag(document.querySelector('[data-range-body]') as HTMLElement, xAt(5.9), 99999);
    await waitFor(() => expect(now(endHandle())).toBeCloseTo(8.1, 6));
    expect(now(startHandle())).toBeCloseTo(7.5, 6);
  });
});

describe('snapping to word boundaries', () => {
  it('with Alt held, a drag snaps both edges to the nearest word boundary', async () => {
    mount();
    await ready();
    drag(surface(), xAt(5.54), xAt(6.296), { altKey: true });
    await waitFor(() => expect(now(startHandle())).toBeCloseTo(5.6, 6));
    expect(now(endHandle())).toBeCloseTo(6.2, 6);
    expect(screen.queryByText(/Sub-word edge/)).toBeNull();
  });

  it('with Alt held, a handle snaps; without it the handle goes where the pointer is', async () => {
    mount();
    await ready();
    select('p-1:2', 'p-1:3');
    await waitFor(() => expect(endHandle()).toBeTruthy());
    drag(endHandle(), xAt(6.2), xAt(6.62));
    await waitFor(() => expect(now(endHandle())).toBeCloseTo(6.62, 2));
    drag(endHandle(), xAt(6.62), xAt(6.62), { altKey: true });
    await waitFor(() => expect(now(endHandle())).toBeCloseTo(6.5, 6));
  });
});

describe('the keyboard', () => {
  it('Arrow keys nudge the focused edge by a step, Shift by ten steps, and stay off the page', async () => {
    mount();
    await ready();
    select('p-1:2', 'p-1:3');
    await waitFor(() => expect(endHandle()).toBeTruthy());
    const end = endHandle();
    // the view is 2.7 s: a step is a hundredth of it to the hundredth, 0.03 s
    expect(fireEvent.keyDown(end, { key: 'ArrowRight' })).toBe(false);
    expect(now(endHandle())).toBeCloseTo(6.23, 6);
    fireEvent.keyDown(end, { key: 'ArrowRight', shiftKey: true });
    expect(now(endHandle())).toBeCloseTo(6.53, 6);
    fireEvent.keyDown(end, { key: 'ArrowLeft' });
    expect(now(endHandle())).toBeCloseTo(6.5, 6);
    fireEvent.keyDown(startHandle(), { key: 'ArrowLeft' });
    expect(now(startHandle())).toBeCloseTo(5.57, 6);
    expect(state.state.span?.start).toBeCloseTo(5.57, 6);
  });

  it('a nudge keeps the minimum width, and may reach past the line into the one before', async () => {
    mount();
    await ready();
    select('p-1:0', 'p-1:0');
    fireEvent.keyDown(startHandle(), { key: 'ArrowLeft', shiftKey: true });
    expect(now(startHandle())).toBeCloseTo(4.7, 6);
    fireEvent.keyDown(startHandle(), { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(startHandle(), { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(startHandle(), { key: 'ArrowRight', shiftKey: true });
    expect(now(startHandle())).toBeCloseTo(5.25, 6);
  });

  it('Alt with an arrow jumps the edge to the next word boundary', async () => {
    mount();
    await ready();
    select('p-1:2', 'p-1:3');
    await waitFor(() => expect(endHandle()).toBeTruthy());
    fireEvent.keyDown(endHandle(), { key: 'ArrowRight', altKey: true });
    expect(now(endHandle())).toBeCloseTo(6.5, 6);
    fireEvent.keyDown(endHandle(), { key: 'ArrowLeft', altKey: true });
    expect(now(endHandle())).toBeCloseTo(6.2, 6);
  });

  it('other keys are left alone for the page', async () => {
    mount();
    await ready();
    select('p-1:0', 'p-1:0');
    expect(fireEvent.keyDown(startHandle(), { key: 'Delete' })).toBe(true);
    expect(fireEvent.keyDown(startHandle(), { key: 'm' })).toBe(true);
  });
});

describe('what a screen reader hears', () => {
  it('names both handles, gives each its time, and names the range with its length and its words', async () => {
    mount();
    await ready();
    drag(surface(), xAt(5.54), xAt(6.296));
    await waitFor(() => expect(now(startHandle())).toBeCloseTo(5.54, 2));
    expect(startHandle().getAttribute('aria-valuetext')).toMatch(/^Start 00:00:05\.540, range 00:00:05\.540 to 00:00:06\.296, 0\.8 seconds, 2 words$/);
    expect(endHandle().getAttribute('aria-valuetext')).toMatch(/^End 00:00:06\.296, range 00:00:05\.540 to 00:00:06\.296, 0\.8 seconds, 2 words$/);
    expect(startHandle().getAttribute('aria-orientation')).toBe('horizontal');
    // A range can reach anywhere in the recording: the waveform scrolls the whole chapter.
    expect(Number(startHandle().getAttribute('aria-valuemin'))).toBe(0);
    expect(Number(startHandle().getAttribute('aria-valuemax'))).toBeCloseTo(6.296 - 0.05, 2);
    expect(Number(endHandle().getAttribute('aria-valuemax'))).toBeCloseTo(8.1, 6);
    expect(screen.getByRole('group', { name: /^Range 00:00:05\.540 to 00:00:06\.296, 0\.8 seconds, 2 words/ })).toBeTruthy();
  });

  it('announces a range once it is set, not at every move of the pointer', async () => {
    mount();
    await ready();
    const status = () => screen.getByRole('status').textContent;
    fireEvent.pointerDown(surface(), { clientX: xAt(5.54), button: 0, pointerId: 1 });
    fireEvent.pointerMove(surface(), { clientX: xAt(6.296), pointerId: 1 });
    expect(status()).not.toMatch(/Range set/);
    fireEvent.pointerUp(surface(), { clientX: xAt(6.296), pointerId: 1 });
    await waitFor(() =>
      expect(status()).toMatch(
        /^Range set: 00:00:05\.540 to 00:00:06\.296, 0\.8 seconds\. 2 words selected, \d\d:\d\d:\d\d\.\d{3} to \d\d:\d\d:\d\d\.\d{3}, \d+\.\d seconds\.$/,
      ),
    );
  });

  it('says the same range again when it is drawn again, and drops the sentence with the range (#3696)', async () => {
    mount();
    await ready();
    const status = () => screen.getByRole('status').textContent;
    drag(surface(), xAt(5.54), xAt(6.296));
    await waitFor(() => expect(status()).toMatch(/^Range set/));
    act(() => state.dispatch({ type: 'clear' }));
    await waitFor(() => expect(status()).toBe(''));
    drag(surface(), xAt(5.54), xAt(6.296));
    await waitFor(() => expect(status()).toMatch(/^Range set/));
  });

  it('says nothing of its own when a key moves a handle (#3696)', async () => {
    mount();
    await ready();
    drag(surface(), xAt(5.54), xAt(6.296));
    const status = () => screen.getByRole('status').textContent;
    await waitFor(() => expect(status()).toMatch(/^Range set/));
    fireEvent.keyDown(endHandle(), { key: 'ArrowRight' });
    await waitFor(() => expect(status()).toBe(''));
  });

  it('has no axe violations with a range and zoomed in', async () => {
    const { container } = mount();
    await ready();
    drag(surface(), xAt(5.54), xAt(6.296));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });
});

describe('a drawn range writes nothing under the waveform', () => {
  it('a range ending inside words is its drawn body and a tooltip: no readout, partial-word or sub-word text on the page (#2251)', async () => {
    mount();
    await ready();
    drag(surface(), xAt(5.54), xAt(6.296));
    await waitFor(() => expect(startHandle()).toBeTruthy());
    const body = document.querySelector<HTMLElement>('[data-range-body]');
    expect(body?.title).toMatch(/^00:00:05\.540/);
    expect(document.querySelector('[data-ribbon-notes]')).toBeNull();
    expect(document.querySelector('[data-range-notes]')).toBeNull();
    expect(screen.queryByTestId('range-partial')).toBeNull();
    expect(screen.queryByText(/Sub-word edge|Covers \d+%|covers the (last|first)|This range covers no words/)).toBeNull();
    // Nothing the dock draws in flow is a sentence: its own text is the controls' and the tooltip's.
    const dock = document.querySelector<HTMLElement>('[data-wave-dock]');
    const flow = [...(dock?.querySelectorAll('p:not(.sr-only)') ?? [])].map((p) => p.textContent);
    expect(flow).toEqual([]);
  });
});

describe('the range label at a narrow width (#2642)', () => {
  it('truncates its clock text and says the whole range in a tooltip, so it never runs under the gestures mark', async () => {
    mount();
    await ready();
    const label = document.querySelector<HTMLElement>('[data-view-label]')!;
    expect(label.className).toMatch(/(^|\s)truncate(\s|$)/);
    expect(label.className).toMatch(/(^|\s)min-w-0(\s|$)/);
    expect(label.parentElement?.getAttribute('title')).toBe('Showing 00:00:05.000 to 00:00:08.100');
  });
});

describe('zoom', () => {
  it('has zoom out and zoom in buttons that step 3.1 s, 2 s, 1 s and stop there', async () => {
    mount();
    await ready();
    const label = () => document.querySelector('[data-view-label]')?.textContent;
    expect(label()).toBe('00:00:05.000 to 00:00:08.100');
    const zin = screen.getByRole('button', { name: 'Zoom in' });
    fireEvent.click(zin);
    expect(label()).toBe('00:00:05.550 to 00:00:07.550');
    fireEvent.click(zin);
    expect(label()).toBe('00:00:06.050 to 00:00:07.050');
    expect(zin.getAttribute('aria-disabled') ?? zin.hasAttribute('disabled')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(label()).toBe('00:00:05.550 to 00:00:07.550');
  });

  it('draws the range and reads the pointer against the zoomed view', async () => {
    mount();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    const view = { start: 6.05, len: 1 };
    drag(surface(), xAt(6.1, view), xAt(6.4, view));
    await waitFor(() => expect(now(startHandle())).toBeCloseTo(6.1, 2));
    expect(now(endHandle())).toBeCloseTo(6.4, 2);
    expect(startHandle().hasAttribute('data-offscreen')).toBe(false);
  });

  it('control-wheel zooms about the pointer, and a plain vertical wheel scrolls the waveform instead of the page', async () => {
    mount();
    await ready();
    const label = () => document.querySelector('[data-view-label]')?.textContent;
    expect(label()).toBe('00:00:05.000 to 00:00:08.100');
    // 100 px of wheel on a 1000 px waveform moves it a tenth of what shows: 0.31 s back, toward the line before.
    expect(fireEvent.wheel(surface(), { deltaY: -100, clientX: 500 })).toBe(false);
    expect(label()).toBe('00:00:04.690 to 00:00:07.790');
    expect(fireEvent.wheel(surface(), { deltaY: -100, ctrlKey: true, clientX: 0 })).toBe(false);
    // the time at the left edge stays at the left edge
    expect(label()).toBe('00:00:04.690 to 00:00:06.690');
  });

  it('a sideways wheel or two-finger swipe scrolls, and the view stops at the end of the recording', async () => {
    mount();
    await ready();
    const label = () => document.querySelector('[data-view-label]')?.textContent;
    // The line's window already ends where the recording does.
    fireEvent.wheel(surface(), { deltaX: 100 });
    expect(label()).toBe('00:00:05.000 to 00:00:08.100');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.wheel(surface(), { deltaY: 100, shiftKey: true });
    expect(label()).toBe('00:00:06.150 to 00:00:07.150');
    fireEvent.wheel(surface(), { deltaX: -100 });
    expect(label()).toBe('00:00:06.050 to 00:00:07.050');
  });

  it('has no scrollbar: the end arrows step the view, and turn off at either end of the recording', async () => {
    mount();
    await ready();
    expect(screen.queryByRole('slider', { name: 'Visible part' })).toBeNull();
    expect(document.querySelector('[data-ribbon-pan]')).toBeNull();
    const label = () => document.querySelector('[data-view-label]')?.textContent;
    const back = screen.getByRole('button', { name: 'Scroll the waveform back' });
    const forward = screen.getByRole('button', { name: 'Scroll the waveform forward' });
    expect(forward.getAttribute('aria-disabled')).toBe('true');
    // A step (15 to 30 s) is longer than this 8.1 s recording: one press reaches the start and stops there.
    fireEvent.click(back);
    await waitFor(() => expect(label()).toBe('00:00:00.000 to 00:00:03.100'));
    await waitFor(() => expect(back.getAttribute('aria-disabled')).toBe('true'));
    fireEvent.click(forward);
    await waitFor(() => expect(label()).toBe('00:00:05.000 to 00:00:08.100'));
  });

  it("an arrow's step ends exactly at the end of the recording even when a late frame lands in its last millisecond (#3756)", async () => {
    // The arrow turns off a hair (1 microsecond) before the end; a step still gliding there must finish at the end, not stop short of it. Frames are driven by hand
    // so the late one is the same on every machine: 199 ms into the 200 ms glide the view is 0.6 microseconds short, inside that hair.
    const frames: Array<(now: number) => void> = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const frame = (now: number) => act(() => frames.splice(0).forEach((cb) => cb(now)));
    try {
      mount();
      await ready();
      const label = () => document.querySelector('[data-view-label]')?.textContent;
      document.documentElement.dataset.motion = 'reduce';
      fireEvent.click(screen.getByRole('button', { name: 'Scroll the waveform back' }));
      delete document.documentElement.dataset.motion;
      await waitFor(() => expect(label()).toBe('00:00:00.000 to 00:00:03.100'));
      fireEvent.click(screen.getByRole('button', { name: 'Scroll the waveform forward' }));
      frame(1000);
      frame(1000 + 100);
      frame(1000 + 199);
      expect(label()).toBe('00:00:05.000 to 00:00:08.100');
      expect(screen.getByRole('button', { name: 'Scroll the waveform forward' }).getAttribute('aria-disabled')).toBe('true');
    } finally {
      delete document.documentElement.dataset.motion;
      vi.unstubAllGlobals();
    }
  });

  it('a press and release with the mouse steps once, not once for the press and again for the click', async () => {
    document.documentElement.dataset.motion = 'reduce';
    try {
      mount();
      await ready();
      const label = () => document.querySelector('[data-view-label]')?.textContent;
      fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
      fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
      fireEvent.click(screen.getByRole('button', { name: 'Scroll the waveform back' }));
      expect(label()).toBe('00:00:00.000 to 00:00:01.000');
      const forward = screen.getByRole('button', { name: 'Scroll the waveform forward' });
      fireEvent.pointerDown(forward, { button: 0, pointerId: 1 });
      fireEvent.pointerUp(forward, { button: 0, pointerId: 1 });
      fireEvent.click(forward, { detail: 1 });
      // The end of the recording is 8.1 s and the step is 20 s by default: one step, clamped.
      expect(label()).toBe('00:00:07.100 to 00:00:08.100');
    } finally {
      delete document.documentElement.dataset.motion;
    }
  });

  it('keeps the selection where it is on the audio while the arrows scroll the view', async () => {
    document.documentElement.dataset.motion = 'reduce';
    try {
      mount();
      await ready();
      select('p-1:0', 'p-1:1');
      await waitFor(() => expect(startHandle()).toBeTruthy());
      fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
      fireEvent.click(screen.getByRole('button', { name: 'Scroll the waveform back' }));
      fireEvent.click(screen.getByRole('button', { name: 'Scroll the waveform forward' }));
      expect(now(startHandle())).toBeCloseTo(5, 6);
      expect(now(endHandle())).toBeCloseTo(5.6, 6);
    } finally {
      delete document.documentElement.dataset.motion;
    }
  });

  it('on the focused waveform the arrows scroll (Shift a window), Home and End go to either end, and plus and minus zoom', async () => {
    mount();
    await ready();
    const label = () => document.querySelector('[data-view-label]')?.textContent;
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    // The page's own arrows step the word cursor: these stay on the waveform.
    expect(fireEvent.keyDown(surface(), { key: 'ArrowRight' })).toBe(false);
    expect(label()).toBe('00:00:06.150 to 00:00:07.150');
    fireEvent.keyDown(surface(), { key: 'ArrowLeft', shiftKey: true });
    expect(label()).toBe('00:00:05.150 to 00:00:06.150');
    fireEvent.keyDown(surface(), { key: 'Home' });
    expect(label()).toBe('00:00:00.000 to 00:00:01.000');
    fireEvent.keyDown(surface(), { key: 'End' });
    expect(label()).toBe('00:00:07.100 to 00:00:08.100');
    fireEvent.keyDown(surface(), { key: '-' });
    expect(label()).toBe('00:00:06.100 to 00:00:08.100');
    fireEvent.keyDown(surface(), { key: '+' });
    expect(label()).toBe('00:00:06.600 to 00:00:07.600');
    expect(fireEvent.keyDown(surface(), { key: 'Delete' })).toBe(true);
  });

  it('follows the playhead out of a zoomed view, until the narrator pans away while it plays', async () => {
    mount();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    const label = () => document.querySelector('[data-view-label]')?.textContent;
    act(() => state.dispatch({ type: 'play', t: 6.2 }));
    expect(label()).toBe('00:00:06.050 to 00:00:07.050');
    act(() => state.dispatch({ type: 'play', t: 7.2 }));
    expect(label()).toBe('00:00:06.700 to 00:00:07.700');
    fireEvent.keyDown(surface(), { key: 'ArrowLeft', shiftKey: true });
    expect(label()).toBe('00:00:05.700 to 00:00:06.700');
    act(() => state.dispatch({ type: 'play', t: 7.3 }));
    expect(label()).toBe('00:00:05.700 to 00:00:06.700');
    act(() => state.dispatch({ type: 'play', t: null }));
    act(() => state.dispatch({ type: 'play', t: 7.3 }));
    expect(label()).toBe('00:00:06.800 to 00:00:07.800');
  });

  it('keeps the range when the view moves, and the handles stay on their times', async () => {
    mount();
    await ready();
    select('p-1:2', 'p-1:3');
    await waitFor(() => expect(startHandle()).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(now(startHandle())).toBeCloseTo(5.6, 6);
    expect(now(endHandle())).toBeCloseTo(6.2, 6);
  });
});

describe('states', () => {
  it('without audio there is no surface, no range and no zoom, and it says so', async () => {
    const api = { ...createMockApi(), workspacePeaks: async (chapterId: string) => ({ chapterId, items: [{ index: 0, reason: 'The source is not a WAV.' }] }) };
    render(
      <ApiProvider api={api}>
        <EditingPageProvider doc={doc}>
          <Probe />
          <WaveDock chapterId="chapter-1" clocks={sameClock([0])} take={null} />
        </EditingPageProvider>
      </ApiProvider>,
    );
    act(() => state.dispatch({ type: 'place', key: 'p-1:0' }));
    await waitFor(() => expect(screen.getByText(/No audio to draw/)).toBeTruthy());
    expect(document.querySelector('[data-ribbon-surface]')).toBeNull();
    // The zoom buttons keep their place, off with the reason, and no range is said (#3696).
    for (const name of ['Zoom in', 'Zoom out']) {
      const zoom = screen.getByRole('button', { name });
      expect(zoom.getAttribute('aria-disabled')).toBe('true');
    }
    expect(document.querySelector('[data-view-label]')).toBeNull();
  });

  it('says a waveform that could not be read in one sentence, with no "No audio to draw" before it', async () => {
    const api = { ...createMockApi(), workspacePeaks: () => Promise.reject(new Error('')) };
    render(
      <ApiProvider api={api}>
        <EditingPageProvider doc={doc}>
          <Probe />
          <WaveDock chapterId="chapter-1" clocks={sameClock([0])} take={null} />
        </EditingPageProvider>
      </ApiProvider>,
    );
    act(() => state.dispatch({ type: 'place', key: 'p-1:0' }));
    await waitFor(() => expect(screen.getByText('The waveform could not be read.')).toBeTruthy());
  });

  it('makes no range from outside the waveform when it has none to draw, and gives the lane’s reason (#4844)', async () => {
    const api = { ...createMockApi(), workspacePeaks: async (chapterId: string) => ({ chapterId, items: [{ index: 0, reason: 'The source is not a WAV.' }] }) };
    render(
      <ApiProvider api={api}>
        <EditingPageProvider doc={doc}>
          <Probe />
          <WaveDock chapterId="chapter-1" clocks={sameClock([0])} take={null} />
        </EditingPageProvider>
      </ApiProvider>,
    );
    act(() => state.dispatch({ type: 'select', anchor: 'p-1:0', head: 'p-1:1' }));
    expect(rangeFromAnywhere(doc, state.state).unavailable).toBe('The waveform is still being read.');
    await waitFor(() => expect(screen.getByText(/No audio to draw/)).toBeTruthy());
    expect(rangeFromAnywhere(doc, state.state).unavailable).toBe('No audio to draw. The source is not a WAV.');
  });

  it('moving the cursor lets the range go', async () => {
    mount();
    await ready();
    drag(surface(), xAt(5.54), xAt(6.296));
    await waitFor(() => expect(state.state.span).toBeTruthy());
    act(() => state.dispatch({ type: 'place', key: 'p-0:0' }));
    await waitFor(() => expect(state.state.span ?? null).toBeNull());
    expect(within(document.body).queryByRole('slider', { name: 'Start of range' })).toBeNull();
  });

  it('a pointer that is cancelled mid-drag ends the drag with the range it had', async () => {
    mount();
    await ready();
    fireEvent.pointerDown(surface(), { clientX: xAt(5.54), button: 0, pointerId: 1 });
    fireEvent.pointerMove(surface(), { clientX: xAt(6.296), pointerId: 1 });
    fireEvent.pointerCancel(surface(), { pointerId: 1 });
    await waitFor(() => expect(now(endHandle())).toBeCloseTo(6.296, 2));
    fireEvent.pointerMove(surface(), { clientX: xAt(7.5), pointerId: 1 });
    expect(now(endHandle())).toBeCloseTo(6.296, 2);
  });

  it('a double-fired pointer-up changes nothing the second time', async () => {
    mount();
    await ready();
    drag(surface(), xAt(5.54), xAt(6.296));
    fireEvent.pointerUp(surface(), { clientX: xAt(6.296), pointerId: 1 });
    await waitFor(() => expect(now(endHandle())).toBeCloseTo(6.296, 2));
    expect(state.state.span).toBeTruthy();
  });

  it('has the pointer cursors the controls promise', async () => {
    mount();
    await ready();
    select('p-1:2', 'p-1:3');
    await waitFor(() => expect(startHandle()).toBeTruthy());
    expect(startHandle().className).toContain('cursor-ew-resize');
    expect(endHandle().className).toContain('cursor-ew-resize');
    expect((document.querySelector('[data-range-body]') as HTMLElement).className).toContain('cursor-grab');
    expect(surface().className).toContain('cursor-crosshair');
  });
});

describe('a stretch with nothing to draw (#5000)', () => {
  /** The same audio, starting `startSeconds` into the chapter and `seconds` long: the rest of the chapter has nothing to draw. */
  const part = (startSeconds: number, seconds: number): WorkspacePeaks => {
    const n = Math.round(seconds * 50);
    return { ...peaks, startSeconds, buckets: n, minMax: btoa(atob(peaks.minMax).slice(0, n * 2)) };
  };
  const mountPart = (read: () => Promise<WorkspacePeaks>) =>
    render(
      <ApiProvider api={{ ...createMockApi(), workspacePeaks: async (chapterId: string) => ({ chapterId, items: [{ index: 0, peaks: await read() }] }) }}>
        <EditingPageProvider doc={doc}>
          <Probe />
          <WaveDock chapterId="chapter-1" clocks={sameClock([0])} take={null} />
        </EditingPageProvider>
      </ApiProvider>,
    );
  const sentences = () => screen.queryAllByText(/No audio to draw/);

  it('keeps the waveform, the keyboard and the keys, with the sentence inside it, and goes back', async () => {
    mountPart(async () => part(0, 2));
    await ready();
    const lane = surface();
    lane.focus();
    fireEvent.keyDown(lane, { key: 'Home' });
    await waitFor(() => expect(sentences()).toHaveLength(0));

    fireEvent.keyDown(lane, { key: 'End' });
    await waitFor(() => expect(sentences()).toHaveLength(1));
    expect(surface()).toBe(lane);
    expect(document.activeElement).toBe(lane);
    expect(lane.contains(sentences()[0])).toBe(true);
    expect(sentences()[0].closest('[aria-live="polite"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Zoom out' }).getAttribute('aria-disabled')).not.toBe('true');
    expect(rangeFromAnywhere(doc, state.state).unavailable).toMatch(/No audio to draw/);
    // Nothing is drawn where there is nothing to draw, and a drag there chooses nothing.
    expect(lane.querySelector('canvas')!.style.visibility).toBe('hidden');
    drag(lane, 100, 600);
    expect(screen.queryByRole('slider')).toBeNull();

    fireEvent.keyDown(lane, { key: 'Home' });
    await waitFor(() => expect(sentences()).toHaveLength(0));
    expect(document.activeElement).toBe(lane);
  });

  it('pages into it and on, and the wheel over it scrolls back', async () => {
    mountPart(async () => part(0, 2));
    await ready();
    const lane = surface();
    lane.focus();
    fireEvent.keyDown(lane, { key: 'Home' });
    for (let i = 0; i < 20 && sentences().length === 0; i += 1) fireEvent.keyDown(lane, { key: 'PageDown' });
    expect(sentences()).toHaveLength(1);
    expect(document.activeElement).toBe(lane);
    fireEvent.wheel(lane, { deltaY: -100000 });
    await waitFor(() => expect(sentences()).toHaveLength(0));
  });

  it('pages on from a silent stretch to sound, with the keyboard still there', async () => {
    mountPart(async () => part(7, 13));
    await ready();
    const lane = surface();
    lane.focus();
    fireEvent.keyDown(lane, { key: 'Home' });
    await waitFor(() => expect(sentences()).toHaveLength(1));
    for (let i = 0; i < 20 && sentences().length > 0; i += 1) fireEvent.keyDown(lane, { key: 'PageDown' });
    expect(sentences()).toHaveLength(0);
    expect(surface()).toBe(lane);
    expect(document.activeElement).toBe(lane);
  });

  it('keeps the keyboard while the waveform is read again', async () => {
    let answer: (p: WorkspacePeaks) => void = () => {};
    let reads = 0;
    const api = { ...createMockApi(), workspacePeaks: async (chapterId: string) => ({ chapterId, items: [{ index: 0, peaks: await read() }] }) };
    const read = () => (reads++ === 0 ? Promise.resolve(peaks) : new Promise<WorkspacePeaks>((resolve) => (answer = resolve)));
    const dock = (itemsReading: boolean) => (
      <ApiProvider api={api}>
        <EditingPageProvider doc={doc}>
          <WaveDock chapterId="chapter-1" clocks={sameClock([0])} take={null} itemsReading={itemsReading} />
        </EditingPageProvider>
      </ApiProvider>
    );
    const view = render(dock(false));
    await ready();
    const lane = surface();
    lane.focus();
    view.rerender(dock(true));
    await waitFor(() => expect(lane.hasAttribute('data-ribbon-loading')).toBe(true));
    expect(surface()).toBe(lane);
    expect(document.activeElement).toBe(lane);
    // The whole window losing focus leaves the keyboard on the waveform, which stays.
    fireEvent.blur(lane);
    expect(surface()).toBe(lane);
    view.rerender(dock(false));
    expect(document.activeElement).toBe(lane);
    answer(peaks);
  });

  it.each([
    ['one of its range handles', true],
    ['something outside it', false],
  ])('while it is read again, the keyboard on %s keeps the waveform: %s', async (_where, kept) => {
    let reads = 0;
    const api = { ...createMockApi(), workspacePeaks: async (chapterId: string) => ({ chapterId, items: [{ index: 0, peaks: await read() }] }) };
    const read = () => (reads++ === 0 ? Promise.resolve(peaks) : new Promise<WorkspacePeaks>(() => {}));
    const dock = (itemsReading: boolean) => (
      <ApiProvider api={api}>
        <EditingPageProvider doc={doc}>
          <Probe />
          <button type="button">elsewhere</button>
          <WaveDock chapterId="chapter-1" clocks={sameClock([0])} take={null} itemsReading={itemsReading} />
        </EditingPageProvider>
      </ApiProvider>
    );
    const view = render(dock(false));
    await ready();
    act(() => state.dispatch({ type: 'place', key: 'p-1:0' }));
    select('p-1:0', 'p-1:1');
    await waitFor(() => expect(startHandle()).toBeTruthy());
    const lane = surface();
    act(() => lane.focus());
    act(() => (kept ? startHandle() : screen.getByRole('button', { name: 'elsewhere' })).focus());
    view.rerender(dock(true));
    await waitFor(() => expect(surface() === lane).toBe(kept));
  });
});
