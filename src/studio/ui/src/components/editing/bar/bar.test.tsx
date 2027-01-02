// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useRef, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import type { PlaylistSegment } from '../../proof/playlist';
import { EditingPageProvider, useEditingPage } from '../script/EditingPageState';
import { marksDoc } from '../script/scriptFixtures';
import { MIN_TAIL_SECONDS } from '../model';
import { HEADING_PARAGRAPH } from '../../../ports/alignment';
import { clock } from '../../../clock';
import { SelectionActionButton } from './SelectionActionButton';
import { SelectionBar } from './SelectionBar';
import { SelToolbar, toolbarPlace } from './SelToolbar';
import { overlay } from '../../../overlay/overlayService';
import { registerSelectionAction } from './selectionActions';
import { playSample, stopSample } from '../../voicesamples/samplePlayerStore';
import { OUTPUT_DRAIN_SECONDS, STOP_FADE_SECONDS } from './playbackStop';
import { AUDIO_FAILED, useScriptPlayback, type ScriptPlayback } from './useScriptPlayback';

class FakeAudio extends EventTarget {
  src = '';
  currentTime = 0;
  volume = 1;
  play = vi.fn().mockResolvedValue(undefined);
  pause = vi.fn();
}
const instances: FakeAudio[] = [];
const audio = (): FakeAudio => instances[instances.length - 1];

const SEGMENT: PlaylistSegment = {
  itemGuid: 'g',
  sourceFile: 'a.wav',
  sourceStart: 0,
  sourceEnd: 60,
  elapsedStart: 0,
  elapsedEnd: 60,
  overlapsPrevious: false,
};
const base = marksDoc();
const notify = vi.fn();
let playback: ScriptPlayback;
let page: ReturnType<typeof useEditingPage>;

function Probe() {
  page = useEditingPage();
  return <output data-testid="state">{JSON.stringify({ cursor: page.state.cursor, sel: page.state.sel, playT: page.state.playT })}</output>;
}
function Harness({ playlist = [SEGMENT], children, unavailable }: { playlist?: PlaylistSegment[]; children?: ReactNode; unavailable?: string }) {
  playback = useScriptPlayback({ playlist, mediaUrl: (f) => `media/${f}`, notify });
  return (
    <>
      <Probe />
      <SelectionBar playback={playback} end={843} {...(unavailable ? { unavailable } : {})} />
      {children}
    </>
  );
}
const diagnostic = vi.fn().mockResolvedValue(undefined);
const mount = (node: ReactNode = null, doc = base, playlist = [SEGMENT], unavailable?: string) =>
  render(
    // The playback hook reads the DAW sync port; with no DAW sync asked for it does nothing.
    <ApiProvider api={{ ...createMockApi(), reportClientDiagnostic: diagnostic }}>
      <EditingPageProvider doc={doc}>
        <Harness playlist={playlist} {...(unavailable ? { unavailable } : {})}>
          {node}
        </Harness>
      </EditingPageProvider>
    </ApiProvider>,
  );
const state = () => JSON.parse(screen.getByTestId('state').textContent ?? '{}') as { cursor: string | null; sel: unknown; playT: number | null };
const dispatch = (a: Parameters<typeof page.dispatch>[0]) => act(() => page.dispatch(a));
const t0 = (key: string) => base.items[base.index.get(key) ?? -1].t0 as number;
const tick = (seconds: number) =>
  act(() => {
    audio().currentTime = seconds;
    audio().dispatchEvent(new Event('timeupdate'));
  });

beforeEach(() => {
  instances.length = 0;
  notify.mockClear();
  diagnostic.mockClear();
  vi.stubGlobal(
    'Audio',
    class extends FakeAudio {
      constructor() {
        super();
        instances.push(this);
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('play on a chapter with nothing to play', () => {
  it('turns Play off and says why, and a press plays nothing', async () => {
    const why = 'Chapter 1 is not linked to a track in REAPER, so there is no audio to edit.';
    mount(null, base, [SEGMENT], why);
    const play = screen.getByRole('button', { name: /^Play/ });
    expect(play.getAttribute('aria-disabled')).toBe('true');
    dispatch({ type: 'place', key: base.items[0].key });
    fireEvent.click(play);
    expect(state().playT).toBeNull();
    await userEvent.hover(play);
    expect(await screen.findByText(why)).toBeTruthy();
  });
});

describe('play from the cursor', () => {
  it('lights the word it plays and pauses on the word it reached', () => {
    mount();
    dispatch({ type: 'place', key: 'p-1:1' });
    act(() => playback.toggle());
    expect(audio().src).toBe('media/a.wav');
    expect(audio().currentTime).toBeCloseTo(t0('p-1:1'));
    expect(state().playT).toBeCloseTo(t0('p-1:1'));
    tick(t0('p-1:3') + 0.05);
    expect(state().playT).toBeCloseTo(t0('p-1:3') + 0.05);
    act(() => playback.toggle());
    expect(audio().pause).toHaveBeenCalled();
    expect(state()).toMatchObject({ cursor: 'p-1:3', playT: null });
  });

  it('follows the text until a hand scroll says otherwise, and the next play turns it back on', () => {
    mount();
    dispatch({ type: 'place', key: 'p-1:1' });
    act(() => playback.toggle());
    expect(playback.follow).toBe(true);
    act(() => playback.setFollow(false));
    expect(playback.follow).toBe(false);
    act(() => playback.toggle());
    act(() => playback.toggle());
    expect(playback.follow).toBe(true);
  });

  it('says so when nothing was recorded from here and plays nothing', async () => {
    mount(null, base, []);
    dispatch({ type: 'place', key: 'p-1:1' });
    act(() => playback.toggle());
    // The providers answer on a microtask (playback/providers.ts).
    await act(async () => {});
    expect(notify).toHaveBeenCalledWith('Nothing was recorded from here.');
    expect(state().playT).toBeNull();
    expect(audio().play).not.toHaveBeenCalled();
  });
  it.each([
    ['the heading', true, 'Nothing was recorded for the heading.'],
    ['a word', false, 'Nothing was recorded for this word.'],
  ])('says nothing was recorded for %s under the cursor, and does not play on from the next heard word', async (_name, heading, said) => {
    const first = base.items[0];
    const unheard = { ...first, t0: null, t1: null, st: 'miss' as const, ...(heading ? { pid: HEADING_PARAGRAPH } : {}) };
    const doc = { ...base, items: [unheard, ...base.items.slice(1)] };
    mount(null, doc);
    dispatch({ type: 'place', key: first.key });
    act(() => playback.toggle());
    await act(async () => {});
    expect(notify).toHaveBeenCalledWith(said);
    expect(state().playT).toBeNull();
    expect(audio().play).not.toHaveBeenCalled();
  });
});

describe('play the selection', () => {
  /** Past the fade-out and the drain that end a play of words (bar/playbackStop.ts). */
  const settle = (): void => {
    act(() => vi.advanceTimersByTime((STOP_FADE_SECONDS + OUTPUT_DRAIN_SECONDS) * 1000 + 20));
  };
  it('plays only its span, stops at its end and shows its start while stopped', () => {
    vi.useFakeTimers();
    mount();
    dispatch({ type: 'select', anchor: 'p-1:1', head: 'p-1:4' });
    const start = t0('p-1:1');
    const end = base.items[base.index.get('p-1:4') ?? -1].t1 as number;
    act(() => playback.toggle());
    expect(audio().currentTime).toBeCloseTo(start);
    // The recognizer's end falls before the word's tail, so the play runs on past it (model/runway.ts) and stops before the next word's middle.
    tick(end + 0.01);
    expect(state().playT).not.toBeNull();
    tick(end + MIN_TAIL_SECONDS);
    // The sound fades out over the last moments and the element keeps running, silent, a little past the stop before it is paused.
    expect(audio().pause).not.toHaveBeenCalled();
    settle();
    expect(audio().pause).toHaveBeenCalled();
    expect(audio().volume).toBe(1);
    expect(state().playT).toBeNull();
    expect(state().sel).not.toBeNull();
    // The total in the position's own form (#3696).
    const total = screen.getByText('/ 00:14:03', { exact: false });
    expect(total.parentElement?.textContent).toMatch(new RegExp(`^${clock(start, { full: true })} / 00:14:03\\.\\d{3}$`));
    vi.useRealTimers();
  });
  it('writes one line to the host log about how the play of words ended', () => {
    vi.useFakeTimers();
    try {
      mount();
      dispatch({ type: 'select', anchor: 'p-1:1', head: 'p-1:4' });
      const word = base.items[base.index.get('p-1:4') ?? -1];
      act(() => playback.toggle());
      tick(t0('p-1:1'));
      expect(diagnostic).not.toHaveBeenCalled();
      tick((word.t1 as number) + MIN_TAIL_SECONDS);
      settle();
      expect(diagnostic).toHaveBeenCalledTimes(1);
      const [kind, line] = diagnostic.mock.calls[0] as [string, string];
      expect(kind).toBe('play_stop');
      expect(line).toContain(`word="${word.text}"`);
      expect(line).toContain(`alignment_end=${(word.t1 as number).toFixed(3)}`);
      expect(line).toContain('path=app');
      expect(line).toMatch(/planned_stop=\d+\.\d{3} tail_ms=\d+ actual_stop=\d+\.\d{3} actual_minus_planned_ms=-?\d+/);
    } finally {
      vi.useRealTimers();
    }
  });
  it('after a play of words ends by itself, a late timeupdate does not bring the play back', () => {
    vi.useFakeTimers();
    try {
      mount();
      dispatch({ type: 'select', anchor: 'p-1:1', head: 'p-1:1' });
      const end = base.items[base.index.get('p-1:1') ?? -1].t1 as number;
      act(() => playback.toggle());
      tick(t0('p-1:1'));
      tick(end + MIN_TAIL_SECONDS);
      // The element reports a last time right after it was paused, before the page has re-rendered (one batch, as the browser delivers it).
      act(() => {
        vi.advanceTimersByTime((STOP_FADE_SECONDS + OUTPUT_DRAIN_SECONDS) * 1000 + 20);
        audio().currentTime = end + MIN_TAIL_SECONDS + 0.001;
        audio().dispatchEvent(new Event('timeupdate'));
      });
      expect(state().playT).toBeNull();
      expect(playback.playing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('a play started during the fade-out is not faded out', () => {
    vi.useFakeTimers();
    try {
      mount();
      dispatch({ type: 'select', anchor: 'p-1:1', head: 'p-1:1' });
      const end = base.items[base.index.get('p-1:1') ?? -1].t1 as number;
      act(() => playback.toggle());
      tick(t0('p-1:1'));
      tick(end + MIN_TAIL_SECONDS);
      act(() => vi.advanceTimersByTime(STOP_FADE_SECONDS * 500));
      act(() => playback.playFrom(t0('p-1:1')));
      audio().pause.mockClear();
      act(() => vi.advanceTimersByTime(1000));
      expect(audio().volume).toBe(1);
      expect(audio().pause).not.toHaveBeenCalled();
      expect(diagnostic).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it('a stop by the narrator during the fade-out ends the play at once and puts the volume back', () => {
    vi.useFakeTimers();
    try {
      mount();
      dispatch({ type: 'select', anchor: 'p-1:1', head: 'p-1:1' });
      const end = base.items[base.index.get('p-1:1') ?? -1].t1 as number;
      act(() => playback.toggle());
      tick(t0('p-1:1'));
      tick(end + MIN_TAIL_SECONDS);
      act(() => vi.advanceTimersByTime(STOP_FADE_SECONDS * 500));
      act(() => playback.stop());
      expect(audio().volume).toBe(1);
      expect(state().playT).toBeNull();
      act(() => vi.advanceTimersByTime(1000));
      expect(audio().volume).toBe(1);
      expect(diagnostic).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it('stops on time between timeupdates, which come only every 250 ms or so', () => {
    vi.useFakeTimers();
    try {
      mount();
      dispatch({ type: 'select', anchor: 'p-1:1', head: 'p-1:1' });
      const start = t0('p-1:1');
      const end = base.items[base.index.get('p-1:1') ?? -1].t1 as number;
      act(() => playback.toggle());
      tick(start);
      expect(state().playT).not.toBeNull();
      audio().currentTime = end + MIN_TAIL_SECONDS;
      act(() => vi.advanceTimersByTime((end + MIN_TAIL_SECONDS - start) * 1000 + 1));
      settle();
      expect(state().playT).toBeNull();
      expect(audio().pause).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('previous and next word', () => {
  it('move the cursor to the heard words when nothing plays', () => {
    mount();
    dispatch({ type: 'place', key: 'p-1:1' });
    fireEvent.click(screen.getByRole('button', { name: 'Go to the next word' }));
    const next = state().cursor;
    expect(next).not.toBe('p-1:1');
    expect(next).not.toBe('p-1:2');
    fireEvent.click(screen.getByRole('button', { name: 'Go to the previous word' }));
    expect(state().cursor).toBe('p-1:1');
  });

  it('say so when there is no word to move to, never nothing (#3276)', () => {
    notify.mockClear();
    mount();
    dispatch({ type: 'place', key: 'p-1:0' });
    fireEvent.click(screen.getByRole('button', { name: 'Go to the previous word' }));
    expect(notify).toHaveBeenCalledWith('No earlier word with audio.');
  });

  it('move the playing position while it plays', () => {
    mount();
    dispatch({ type: 'place', key: 'p-1:1' });
    act(() => playback.toggle());
    fireEvent.click(screen.getByRole('button', { name: 'Go to the next word' }));
    expect(state().playT).toBeGreaterThan(t0('p-1:1'));
    expect(audio().currentTime).toBeCloseTo(state().playT as number);
  });
});

describe('the selection summary', () => {
  // Screen-reader walkthrough of #4253 (E) and qa-breaker B26: the summary, a live region, was read in fragments ("00:00:01.687", "0.4") just before a cut's toast, and a
  // line added to fix that said the selection a second time beside the overlay's announcer (`useAnnounceCursor`). The bar says nothing itself: the selection is said once.
  it('shows the words, the range and the pill, and is not a live region: the selection is said once, by the announcer', () => {
    mount();
    dispatch({ type: 'select', anchor: 'p-1:0', head: 'p-1:1' });
    const summary = screen.getByText('2 words').closest('[data-bar-summary]')!;
    expect(summary.textContent).toMatch(/\d{2}:\d{2}:\d{2}\.\d{3} to\s\d{2}:\d{2}:\d{2}\.\d{3} · \d\.\d s/);
    expect(summary.textContent).toContain('In the script');
    expect(screen.getByRole('toolbar', { name: 'Playback and selection' }).querySelector('[aria-live]')).toBeNull();
  });

  it('says not in the script for a said word, cut for cut words and counts low confidence', () => {
    const extra = base.items.find((i) => i.st === 'extra')!;
    const { unmount } = mount();
    dispatch({ type: 'select', anchor: extra.key, head: extra.key });
    expect(screen.getByText('Not in the script')).toBeTruthy();
    // Words said again (issue #2251 item 30) are a second read.
    extra.dup = true;
    dispatch({ type: 'select', anchor: 'p-1:0', head: 'p-1:0' });
    dispatch({ type: 'select', anchor: extra.key, head: extra.key });
    expect(screen.getByText('Read twice')).toBeTruthy();
    extra.dup = undefined;
    dispatch({ type: 'select', anchor: 'p-1:0', head: 'p-1:3' });
    expect(screen.getByText('1 low confidence')).toBeTruthy();
    unmount();
    const cut = marksDoc({ cuts: [{ id: 'c1', a: 5, b: 5.3, mode: 'gap', keys: ['p-1:0'], off0: 0, off1: 0.3 }] });
    mount(null, cut);
    dispatch({ type: 'select', anchor: 'p-1:0', head: 'p-1:0' });
    expect(screen.getByText('Cut')).toBeTruthy();
  });

  it('says nothing when nothing is selected: the key hints below name how to select', () => {
    mount();
    expect(screen.queryByText(/Click a word to place the cursor/)).toBeNull();
    expect(screen.getByRole('toolbar', { name: 'Playback and selection' }).querySelector('[data-bar-summary]')?.textContent).toBe('');
  });
});

describe('the actions are slots', () => {
  const removers: (() => void)[] = [];
  afterEach(() => removers.splice(0).forEach((r) => r()));

  it('shows none until one is registered, and draws a refusal disabled with its reason', () => {
    mount();
    dispatch({ type: 'select', anchor: 'p-1:0', head: 'p-1:1' });
    expect(screen.getAllByRole('button')).toHaveLength(3);
    const onClick = vi.fn();
    act(() => {
      removers.push(
        registerSelectionAction({
          id: 'mute',
          order: 20,
          where: 'both',
          render: ({ allCut }) =>
            allCut ? null : <SelectionActionButton label="Mute" hint="Mute, keep the audio (M)" reason="REAPER is not connected." onClick={onClick} />,
        }),
      );
    });
    const mute = screen.getByRole('button', { name: 'Mute' });
    expect(mute.getAttribute('aria-disabled')).toBe('true');
    expect(mute.getAttribute('aria-description')).toContain('REAPER is not connected.');
    fireEvent.click(mute);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('draws them in order, and Restore replaces the others when every word is cut', () => {
    const cut = marksDoc({ cuts: [{ id: 'c1', a: 5, b: 5.3, mode: 'gap', keys: ['p-1:0'], off0: 0, off1: 0.3 }] });
    mount(null, cut);
    act(() => {
      removers.push(
        registerSelectionAction({
          id: 'delete',
          order: 30,
          where: 'bar',
          render: ({ allCut }) => (allCut ? null : <SelectionActionButton label="Delete" onClick={() => {}} />),
        }),
        registerSelectionAction({
          id: 'fx',
          order: 10,
          where: 'bar',
          render: ({ allCut }) => (allCut ? null : <SelectionActionButton label="Add FX" onClick={() => {}} />),
        }),
        registerSelectionAction({
          id: 'restore',
          order: 5,
          where: 'bar',
          render: ({ allCut }) => (allCut ? <SelectionActionButton label="Restore" onClick={() => {}} /> : null),
        }),
      );
    });
    dispatch({ type: 'select', anchor: 'p-1:1', head: 'p-1:1' });
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(expect.arrayContaining(['Add FX', 'Delete']));
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
    dispatch({ type: 'select', anchor: 'p-1:0', head: 'p-1:0' });
    expect(screen.getByRole('button', { name: 'Restore' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });
});

describe('the floating toolbar', () => {
  const host = (
    <div data-testid="host">
      {base.items.map((i) => (
        <span key={i.key} data-k={i.key}>
          {i.text}
        </span>
      ))}
    </div>
  );
  function Toolbar({ hidden, unavailable }: { hidden?: boolean; unavailable?: string }) {
    const ref = useRef<HTMLDivElement>(null);
    return (
      <div ref={ref}>
        {host}
        <SelToolbar host={ref} playback={playback} hidden={hidden} {...(unavailable ? { unavailable } : {})} />
      </div>
    );
  }
  const removers: (() => void)[] = [];
  afterEach(() => removers.splice(0).forEach((r) => r()));

  it('gives Play the reason the transport gives while the page cannot play, and presses say it, never the false no-audio sentence', () => {
    mount(<Toolbar unavailable="Reading tracks…" />);
    dispatch({ type: 'select', anchor: 'p-1:0', head: 'p-1:1' });
    const play = within(screen.getByRole('toolbar', { name: 'Selection' })).getByRole('button', { name: 'Play the selection' });
    expect(play.getAttribute('aria-disabled')).toBe('true');
    expect(play.getAttribute('aria-description')).toBe('Reading tracks…');
    act(() => play.click());
    expect(overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain('Reading tracks…');
  });

  it('follows the selection with the registered actions, and is gone while playing, with a card open or with no selection', () => {
    mount(<Toolbar />);
    expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull();
    act(() => {
      removers.push(
        registerSelectionAction({ id: 'fx', order: 10, where: 'toolbar', render: () => <SelectionActionButton label="Add FX" onClick={() => {}} /> }),
      );
    });
    dispatch({ type: 'select', anchor: 'p-1:0', head: 'p-1:1' });
    const bar = screen.getByRole('toolbar', { name: 'Selection' });
    expect(bar.querySelector('[aria-label="Add FX"]')).toBeTruthy();
    expect(bar.querySelector('[aria-label="Play the selection"]')).toBeTruthy();
    dispatch({ type: 'openFlag', key: 'p-1:1' });
    expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull();
    dispatch({ type: 'closeFlag' });
    expect(screen.getByRole('toolbar', { name: 'Selection' })).toBeTruthy();
    act(() => playback.toggle());
    expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull();
  });
});

// R3ED-3, XED-23, XED-24: the toolbar goes over the first selected line, inside the text column, so it hides neither the next line nor the
// time gutter, and the voice-sample card that opens under its dot cannot land on it.
describe('where the floating toolbar goes', () => {
  const host = { left: 100, top: 50, right: 900, bottom: 650, width: 800, scrollTop: 0 };
  const size = { width: 300, height: 46 };
  it('sits above the first selected line, starting at the first word', () => {
    const first = { left: 400, top: 300, right: 460, bottom: 330 };
    const last = { left: 200, top: 340, right: 260, bottom: 370 };
    expect(toolbarPlace(first, last, host, 180, size)).toEqual({ x: 300, y: 300 - 50 - 6 - 46 });
  });
  it('never starts left of the text column, nor runs past the right edge', () => {
    const word = (left: number) => ({ left, top: 300, right: left + 40, bottom: 330 });
    expect(toolbarPlace(word(120), word(120), host, 180, size).x).toBe(80);
    expect(toolbarPlace(word(850), word(850), host, 180, size).x).toBe(800 - 300 - 8);
  });

  it('starts over the time column where the drawer leaves the text column too little room (#5001)', () => {
    const host = { left: 100, top: 0, right: 700, bottom: 600, width: 600, scrollTop: 0 };
    const word = { left: 400, top: 300, right: 440, bottom: 320 };
    const size = { width: 285, height: 46 };
    // Free: 600 - 300 = 300, the text column starts at 100 of it.
    expect(toolbarPlace(word, word, host, 200, size, 300).x).toBe(8);
    expect(toolbarPlace(word, word, host, 200, size, 250).x).toBe(57);
  });
  it('goes under the last line when there is no room above, in scrolled coordinates', () => {
    const first = { left: 400, top: 60, right: 460, bottom: 90 };
    const last = { left: 400, top: 100, right: 460, bottom: 130 };
    expect(toolbarPlace(first, last, { ...host, scrollTop: 500 }, 180, size)).toEqual({ x: 300, y: 130 - 50 + 6 + 500 });
  });
});

// R3ED-9, XED-26: in a narrow bar the summary takes its own row, and the actions stay at the right of the transport row.
describe('the bar in a narrow card', () => {
  it('moves the summary to its own row and keeps the actions at the right', () => {
    mount();
    const bar = screen.getByRole('toolbar', { name: 'Playback and selection' });
    expect(bar.className).toMatch(/@container\/bar/);
    expect(bar.querySelector('[data-bar-summary]')!.className).toMatch(/@max-\[60rem\]\/bar:order-last @max-\[60rem\]\/bar:basis-full/);
    expect(bar.querySelector('[data-bar-actions]')!.className).toMatch(/\bml-auto\b/);
  });
});

describe('the audio element', () => {
  it('stops and says why when play is refused, and ignores an AbortError', async () => {
    mount();
    dispatch({ type: 'place', key: 'p-1:1' });
    audio().play.mockRejectedValueOnce(new DOMException('interrupted', 'AbortError'));
    await act(async () => playback.toggle());
    expect(notify).not.toHaveBeenCalled();
    expect(state().playT).not.toBeNull();
    act(() => playback.toggle());
    audio().play.mockRejectedValueOnce(new DOMException('no', 'NotSupportedError'));
    await act(async () => playback.toggle());
    expect(notify).toHaveBeenCalledWith(AUDIO_FAILED, expect.any(Function));
    expect(state().playT).toBeNull();
    // The failure offers the same play again (#4043): Retry plays it.
    const retry = notify.mock.calls.at(-1)![1] as () => void;
    audio().play.mockClear();
    await act(async () => retry());
    expect(audio().play).toHaveBeenCalled();
    expect(state().playT).not.toBeNull();
  });

  it('ignores an error from a file that was still loading when the narrator stopped', async () => {
    mount();
    dispatch({ type: 'place', key: 'p-1:1' });
    await act(async () => playback.toggle());
    act(() => playback.toggle());
    notify.mockClear();
    act(() => {
      audio().dispatchEvent(new Event('error'));
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it('stops when a voice sample starts, and leaves the cursor on the word it reached', () => {
    mount();
    dispatch({ type: 'place', key: 'p-1:1' });
    act(() => playback.toggle());
    tick(t0('p-1:3') + 0.05);
    const chapterAudio = audio();

    act(() => playSample('a'.repeat(32), { by: Symbol('test'), url: '/media?sample=a', report: vi.fn() }));

    expect(chapterAudio.pause).toHaveBeenCalled();
    expect(state().playT).toBeNull();
    act(() => stopSample());
  });

  it('stops and says why when a segment fails to load, and when play throws', () => {
    mount();
    dispatch({ type: 'place', key: 'p-1:1' });
    act(() => playback.toggle());
    act(() => {
      audio().dispatchEvent(new Event('error'));
    });
    expect(notify).toHaveBeenCalledWith(AUDIO_FAILED, expect.any(Function));
    expect(state().playT).toBeNull();
    notify.mockClear();
    audio().play.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    expect(() => act(() => playback.toggle())).not.toThrow();
    expect(notify).toHaveBeenCalledWith(AUDIO_FAILED, expect.any(Function));
  });
});

describe('the folder', () => {
  it('imports nothing from the old workspace except playlist.ts', () => {
    const dir = __dirname;
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !/\.(test|stories)\./.test(f));
    const bad = files.flatMap((f) =>
      [...readFileSync(join(dir, f), 'utf8').matchAll(/from '([^']*proof\/[^']*)'/g)]
        .map((m) => m[1])
        .filter((p) => !p.endsWith('proof/playlist'))
        .map((p) => `${f}: ${p}`),
    );
    expect(bad).toEqual([]);
  });
});
