// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLayoutEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PickupItem, PickupList } from '../../../api/contracts/pickups';
import { CommandScope } from '../../../input/router';
import { createOverlayService, overlay as appOverlay } from '../../../overlay/overlayService';
import { announcePickupListChanged, onPickupListChanged } from '../../pickups/pickupListChanged';
import { boothSections } from '../side/sections';
import { BoothSidePanel } from '../side/BoothSidePanel';
import { sideData } from '../side/fixture';
import { BoothHost, dawFor, newJournal, pageApi } from '../page/testPage';
import { boothUnits } from '../reading/boothUnits';
import { createJournal } from '../../../studio/journal/createJournal';
import { failTwiceMore, fakeClock } from '../../../fixtures/toasts';
import { PickupSession, PickupSessionProvider, registerPickupSession } from './PickupSession';
import { useSuspectedPickups } from '../suspected/useSuspectedPickups';
import { LIVE_TRACKS_ABANDON_MS } from '../../engine/useLiveTracks';
import { usePickupSession, type PickupSessionModel, type StoppedTake } from './usePickupSession';

afterEach(cleanup);

const line = (id: string, chapterId: string, paragraphId: string, extra: Partial<PickupItem> = {}): PickupItem => ({
  id,
  chapterId,
  paragraphId,
  paragraph: null,
  time: 65,
  at: null,
  type: 'misread',
  script: `Line ${id}`,
  context: '',
  source: 'you',
  confidence: null,
  confReason: '',
  included: true,
  done: false,
  waiting: false,
  ...extra,
});

const PARAGRAPHS = ['p1', 'p2', 'p3', 'p4'].map((id) => ({ id, text: `Text of ${id}.` }));
const UNITS = boothUnits(PARAGRAPHS);

/** The host: one list, a done state that the DAW can change behind the app's back, and a refusal on demand. */
function host(initial: PickupItem[]) {
  let items = initial;
  const state = { refuse: null as string | null };
  const answer = (): PickupList => ({ pickups: items.map((item) => ({ ...item })), leftOut: [] });
  return {
    items: () => items,
    /** A marker renamed in the DAW. */
    inDaw: (id: string, done: boolean) => {
      items = items.map((item) => (item.id === id ? { ...item, done } : item));
    },
    refuse: (reason: string | null) => {
      state.refuse = reason;
    },
    api: {
      pickupsList: vi.fn(async () => answer()),
      pickupsSetDone: vi.fn(async (id: string, done: boolean) => {
        if (state.refuse) throw new Error(state.refuse);
        items = items.map((item) => (item.id === id ? { ...item, done } : item));
        return answer();
      }),
      pickupsRemove: vi.fn(async (id: string) => {
        items = items.filter((item) => item.id !== id);
        return answer();
      }),
    },
  };
}

const LIST = (): PickupItem[] => [line('a', 'c3', 'p1'), line('b', 'c3', 'p2'), line('c', 'c3', 'p4'), line('d', 'c5', 'q1')];

let model: PickupSessionModel;
let stop: (take: StoppedTake) => Promise<number>;
let overlay = createOverlayService();

function Session({
  ids,
  recording = false,
  whileRecording,
  jumps,
  reading = 'p1',
  onDrawn,
}: {
  ids: string[];
  /** Runs once, as the lines are first drawn: before any effect that follows the draw. */
  onDrawn?: () => void;
  /** The paragraph the reading is on: the page puts it on the session's first line. */
  reading?: string;
  recording?: boolean;
  whileRecording?: string;
  jumps: (line: PickupItem) => void;
}) {
  const session = usePickupSession({ ids, chapterId: 'c3', units: UNITS, recording, whileRecording, onJump: jumps, reading });
  model = session;
  const drawn = useRef(false);
  useLayoutEffect(() => {
    if (drawn.current || session.lines.length === 0) return;
    drawn.current = true;
    onDrawn?.();
  });
  // As the page stops a take: the marks, then the suspected lines' step, which raises the take's one message.
  const suspected = useSuspectedPickups({ chapterId: 'c3', flags: [] });
  stop = async (take) => {
    const marks = await session.takeStopped(take);
    await suspected.takeStopped({ ...take, paragraphIds: new Set(), before: marks });
    return marks?.count ?? 0;
  };
  return (
    <>
      {PARAGRAPHS.map((paragraph) => {
        const bar = session.bars.find((item) => item.paragraphId === paragraph.id);
        return (
          <p key={paragraph.id} data-bar={bar ? (bar.done ? 'ok' : 'open') : undefined}>
            {paragraph.text}
          </p>
        );
      })}
      <PickupSession session={session} chapterLabel={(id) => `Ch ${id.slice(1)}`} />
    </>
  );
}

function mount(
  h: ReturnType<typeof host>,
  props: { ids: string[]; recording?: boolean; whileRecording?: string; reading?: string; onDrawn?: () => void },
  journal = newJournal(),
) {
  const jumps = vi.fn();
  const api = pageApi(h.api as never);
  const tree = (next: { ids: string[]; recording?: boolean; whileRecording?: string; reading?: string; onDrawn?: () => void }) => (
    <BoothHost api={api} daw={dawFor('reaper')} journal={journal} overlay={overlay}>
      <CommandScope kind="booth">
        <Session {...next} jumps={jumps} />
      </CommandScope>
    </BoothHost>
  );
  const view = render(tree(props));
  return {
    jumps,
    journal,
    rerender: (next: { ids: string[]; recording?: boolean; whileRecording?: string; reading?: string }) => view.rerender(tree(next)),
    unmount: view.unmount,
  };
}

const toasts = () => overlay.getSnapshot().toasts.map((toast) => toast.text);
const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    fireEvent.keyDown(document.body, { key, code: key.toLowerCase() === 'n' ? 'KeyN' : key, ...init });
  });
const bars = () => [...document.querySelectorAll('p[data-bar]')].map((node) => `${node.textContent}:${node.getAttribute('data-bar')}`);

beforeEach(() => {
  overlay = createOverlayService();
});

describe('a pickup session in the Booth', () => {
  it('lines-are-marked-listed-and-counted: a bar in the text, a row in the panel, the open ones counted', async () => {
    mount(host(LIST()), { ids: ['a', 'b', 'c'] });
    expect(await screen.findByText('Pickups · 3 of 3 left')).toBeTruthy();
    expect(bars()).toEqual(['Text of p1.:open', 'Text of p2.:open', 'Text of p4.:open']);
    expect(document.querySelectorAll('[data-pj]')).toHaveLength(3);
    // The first line is the current one.
    expect(document.querySelector('[data-pj="a"]')?.getAttribute('aria-current')).toBe('true');
    const card = (document.querySelector('[data-pj="a"]') as HTMLElement).closest('li') as HTMLElement;
    expect(within(card).getByText('Ch 3 · 00:01:05')).toBeTruthy();
    expect(within(card).getByText('Open')).toBeTruthy();
  });

  // #3380: the script of a pickup row is clamped to three lines, so the whole line is its title.
  it('gives a clamped pickup line its whole script as a title', async () => {
    mount(host(LIST()), { ids: ['a', 'b', 'c'] });
    await screen.findByText('Pickups · 3 of 3 left');
    const card = (document.querySelector('[data-pj="a"]') as HTMLElement).closest('li') as HTMLElement;
    const clamped = card.querySelector('.line-clamp-3') as HTMLElement;
    expect(clamped.getAttribute('title')).toBe(clamped.textContent);
    expect(clamped.getAttribute('title')).not.toBe('');
  });

  it('n-goes-to-the-next-pickup-even-in-another-chapter: Shift+N back, wrapping', async () => {
    const { jumps } = mount(host(LIST()), { ids: ['a', 'c', 'd'] });
    await screen.findByText('Pickups · 3 of 3 left');
    press('n');
    expect(model.at).toBe('c');
    press('n');
    expect(model.at).toBe('d');
    expect(jumps).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'd', chapterId: 'c5' }));
    press('n');
    expect(model.at).toBe('a');
    press('N', { shiftKey: true });
    expect(model.at).toBe('d');
  });

  it.each([
    ['p1', 'b', 'c'],
    ['p2', 'c', 'd'],
  ])('N pressed as the list is drawn, with the reading on %s, goes on from that line and the next press on', async (reading, first, second) => {
    const { jumps } = mount(host(LIST()), {
      ids: ['a', 'b', 'c', 'd'],
      reading,
      // Sent as the browser sends it: `act` inside a commit would hold the draw back.
      onDrawn: () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', code: 'KeyN', bubbles: true })),
    });
    await screen.findByText('Pickups · 4 of 4 left');
    expect(jumps).toHaveBeenLastCalledWith(expect.objectContaining({ id: first }));
    expect(model.at).toBe(first);
    press('n');
    expect(jumps).toHaveBeenLastCalledWith(expect.objectContaining({ id: second }));
  });

  it('until the reading comes on a line, N goes to the marked one and Shift+N to the last', async () => {
    const { jumps } = mount(host(LIST()), { ids: ['b', 'c', 'd'], reading: 'p1' });
    await screen.findByText('Pickups · 3 of 3 left');
    expect(model.at).toBe('b');
    press('n');
    expect(jumps).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'b' }));
    press('n');
    expect(jumps).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'c' }));
    cleanup();
    const back = mount(host(LIST()), { ids: ['b', 'c', 'd'], reading: 'p1' });
    await screen.findByText('Pickups · 3 of 3 left');
    press('N', { shiftKey: true });
    expect(back.jumps).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'd' }));
  });

  it('the line the reading comes on by itself is the one the session is on, and N goes on from it', async () => {
    const { jumps, rerender } = mount(host(LIST()), { ids: ['a', 'b', 'c'], reading: 'p3' });
    await screen.findByText('Pickups · 3 of 3 left');
    rerender({ ids: ['a', 'b', 'c'], reading: 'p2' });
    await waitFor(() => expect(model.at).toBe('b'));
    rerender({ ids: ['a', 'b', 'c'], reading: 'p3' });
    press('n');
    expect(jumps).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'c' }));
  });

  it('a first line with no place in the text does not hold N', async () => {
    const { jumps } = mount(host([{ ...line('u', 'c3', ''), paragraphId: null }, ...LIST()]), { ids: ['u', 'b'], reading: 'p1' });
    await screen.findByText('Pickups · 2 of 2 left');
    press('n');
    expect(jumps).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'b' }));
  });

  it('n-goes-to-the-next-pickup: N and Shift+N do nothing outside a session', async () => {
    const { jumps } = mount(host(LIST()), { ids: [] });
    press('n');
    press('N', { shiftKey: true });
    expect(jumps).not.toHaveBeenCalled();
    expect(model.at).toBeNull();
  });

  it('clicking-a-pickup-jumps-to-it-not-while-recording', async () => {
    const h = host(LIST());
    const { jumps, rerender } = mount(h, { ids: ['a', 'c'] });
    await userEvent.click(await screen.findByRole('button', { name: /Line c/ }));
    expect(model.at).toBe('c');
    expect(jumps).toHaveBeenCalledTimes(1);
    rerender({ ids: ['a', 'c'], recording: true });
    await userEvent.click(screen.getByRole('button', { name: /Line a/ }));
    press('n');
    expect(model.at).toBe('c');
    expect(jumps).toHaveBeenCalledTimes(1);
    expect(toasts()).toContain('Not while recording. Stop the take first.');
  });

  it('a pickup jump during a take the DAW started says to stop it there, not "Stop the take first" (UX 1)', async () => {
    const h = host(LIST());
    const { jumps, rerender } = mount(h, { ids: ['a', 'c'] });
    await screen.findByRole('button', { name: /Line c/ });
    rerender({ ids: ['a', 'c'], recording: true, whileRecording: 'REAPER started this take, so stop it in REAPER.' });
    await userEvent.click(screen.getByRole('button', { name: /Line a/ }));
    expect(jumps).not.toHaveBeenCalled();
    expect(toasts()).toContain('REAPER started this take, so stop it in REAPER.');
  });

  it('the marks a take makes are one journal entry, and Ctrl+Z opens the lines again', async () => {
    const h = host(LIST());
    const { journal } = mount(h, { ids: ['a', 'b', 'c'] });
    await screen.findByText('Pickups · 3 of 3 left');
    await act(async () => {
      await stop({ began: 0, stopped: 2 });
    });
    const [row] = await journal.entries();
    expect(row).toMatchObject({ label: '2 pickups marked recorded', touches: ['pickups'], undoable: true });
    await act(async () => {
      await journal.undoLast();
    });
    expect(h.api.pickupsSetDone).toHaveBeenLastCalledWith('b', false);
    expect(await screen.findByText('Pickups · 3 of 3 left')).toBeTruthy();
  });

  it('a-take-that-ran-over-a-line-marks-it-recorded-and-the-toast-can-undo', async () => {
    const h = host(LIST());
    mount(h, { ids: ['a', 'b', 'c'] });
    await screen.findByText('Pickups · 3 of 3 left');
    // Began on the first sentence, stopped on the third paragraph: the lines on p1 and p2 are read over, p4 is not.
    await act(async () => {
      await stop({ began: 0, stopped: 2 });
    });
    expect(h.api.pickupsSetDone.mock.calls).toEqual([
      ['a', true],
      ['b', true],
    ]);
    expect(await screen.findByText('Pickups · 1 of 3 left')).toBeTruthy();
    expect(bars()).toEqual(['Text of p1.:ok', 'Text of p2.:ok', 'Text of p4.:open']);
    expect(toasts()).toContain('Take saved · 2 pickups marked recorded');
    const toast = overlay.getSnapshot().toasts.find((item) => item.text.startsWith('Take saved'));
    await act(async () => {
      toast?.action?.onAction();
    });
    await waitFor(() => expect(h.items().filter((item) => item.done)).toEqual([]));
    expect(await screen.findByText('Pickups · 3 of 3 left')).toBeTruthy();
  });

  it('a take the DAW started is not said to be saved: the toast says it ended', async () => {
    const h = host(LIST());
    mount(h, { ids: ['a', 'c'] });
    await screen.findByText('Pickups · 2 of 2 left');
    await act(async () => {
      expect(await stop({ began: 0, stopped: 0, byDaw: true })).toBe(1);
    });
    expect(toasts()).toContain('The take ended · 1 pickup marked recorded');
    expect(toasts()).not.toContain('Take saved · 1 pickup marked recorded');
  });

  /** A DAW take in the journal as the Booth keeps one, then the take stopped over the first two lines. */
  async function stopOverDawTake(extra: Partial<StoppedTake> = {}, answer: 'this' | 'other' = 'this') {
    const h = host(LIST());
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => answer });
    mount(h, { ids: ['a', 'b', 'c'] }, journal);
    await screen.findByText('Pickups · 3 of 3 left');
    const removeTake = vi.fn(async () => ({ ok: true as const, value: null }));
    const taken = await journal.act({
      label: 'Recorded a take',
      touches: ['takes'],
      daw: true,
      dawAction: () => ({ kind: 'record_take', steps: 1 }),
      run: async () => ({ ok: true as const, value: null }),
      undo: removeTake,
    });
    const entry = taken.ok ? taken.value.id : -1;
    await act(async () => {
      await stop({ began: 0, stopped: 2, entry, undoTake: () => journal.undo(entry), ...extra });
    });
    const pressUndo = () =>
      act(async () => {
        overlay
          .getSnapshot()
          .toasts.find((item) => item.action?.label === 'Undo')
          ?.action?.onAction();
      });
    return { h, journal, removeTake, pressUndo };
  }
  const announced = () => overlay.getSnapshot().announcement;

  // #3545: the marks are the newer journal entry, so asking for the DAW take first was refused every time.
  it('Undo on a pickup take opens the lines, then removes the take, and says both', async () => {
    const { h, journal, removeTake, pressUndo } = await stopOverDawTake();
    await pressUndo();
    await waitFor(() => expect(removeTake).toHaveBeenCalledTimes(1));
    expect(h.items().filter((item) => item.done)).toEqual([]);
    expect(await screen.findByText('Pickups · 3 of 3 left')).toBeTruthy();
    expect(await journal.entries()).toEqual([]);
    expect(toasts()).toContain('Removed the last take. 2 pickups are open again.');
  });

  it('Undo on a pickup take the DAW will not take back says why, then that the lines are open', async () => {
    const { h, removeTake, pressUndo } = await stopOverDawTake({}, 'other');
    await pressUndo();
    await waitFor(() =>
      expect(toasts()).toContain("REAPER's last action is not this one, so it was left alone. Use Edit > Undo in REAPER. 2 pickups are open again."),
    );
    expect(removeTake).not.toHaveBeenCalled();
    expect(h.items().filter((item) => item.done)).toEqual([]);
  });

  it('Undo on the toast after Ctrl+Z took the marks back still removes the take', async () => {
    const { journal, removeTake, pressUndo } = await stopOverDawTake();
    await act(async () => {
      await journal.undoLast();
    });
    await pressUndo();
    await waitFor(() => expect(removeTake).toHaveBeenCalledTimes(1));
    expect(announced()).not.toContain('Already undone');
    expect(toasts().join()).not.toContain('Already undone');
  });

  it('the toast Undo during a running Ctrl+Z waits for it and still removes the take', async () => {
    const { h, journal, removeTake, pressUndo } = await stopOverDawTake();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const setDone = h.api.pickupsSetDone.getMockImplementation()!;
    h.api.pickupsSetDone.mockImplementation(async (id: string, done: boolean) => {
      await held;
      return setDone(id, done);
    });
    let keys: Promise<unknown> = Promise.resolve();
    act(() => void (keys = journal.undoLast()));
    await pressUndo();
    await act(async () => {
      release();
      await keys;
    });
    await waitFor(() => expect(removeTake).toHaveBeenCalledTimes(1));
    expect(toasts().join()).not.toContain('Already undone');
  });

  // #3545: the rail counts from the list, so it is told when the marks are written and when they are taken back.
  it('tells the rail when a take marks pickups and when its Undo opens them', async () => {
    const changed = vi.fn();
    const unlisten = onPickupListChanged(changed);
    const { pressUndo } = await stopOverDawTake();
    expect(changed).toHaveBeenCalled();
    changed.mockClear();
    await pressUndo();
    await waitFor(() => expect(changed).toHaveBeenCalled());
    unlisten();
  });

  it('reads the list again when another Booth session changes it (the Undo after "Stop and open")', async () => {
    const h = host(LIST());
    mount(h, { ids: ['a'] });
    await screen.findByText('Pickups · 1 left');
    h.inDaw('a', true);
    act(() => announcePickupListChanged());
    expect(await screen.findByText('Pickups · 1 done')).toBeTruthy();
  });

  it('a-take-that-ran-over-a-line: one line reads as singular, and a take that stopped before the line leaves it open', async () => {
    const h = host(LIST());
    mount(h, { ids: ['a', 'c'] });
    await screen.findByText('Pickups · 2 of 2 left');
    await act(async () => {
      expect(await stop({ began: 0, stopped: 0 })).toBe(1);
    });
    expect(toasts()).toContain('Take saved · 1 pickup marked recorded');
    await act(async () => {
      expect(await stop({ began: 1, stopped: 2 })).toBe(0);
    });
    expect(h.api.pickupsSetDone).toHaveBeenCalledTimes(1);
  });

  it('a-take-that-ran-over-a-line: leaving mid-take marks recorded lines quietly', async () => {
    const h = host(LIST());
    mount(h, { ids: ['a'] });
    await screen.findByText('Pickups · 1 left');
    await act(async () => {
      await stop({ began: 0, stopped: 1, quiet: true });
    });
    expect(h.items()[0].done).toBe(true);
    expect(toasts()).toEqual([]);
  });

  // #3529, #3545: Stop and leave says the take is saved and the pickups marked, with its Undo, and the move to the page landed on does not take it away.
  it('a-take-that-leaves-by-stop-and-leave-says-saved-with-undo-and-the-move-keeps-it', async () => {
    const { h, removeTake, pressUndo } = await stopOverDawTake({ quiet: true, survivesMoves: 1 });
    act(() => overlay.dismissUndo());
    expect(toasts()).toEqual(['Take saved · 2 pickups marked recorded']);
    await pressUndo();
    await waitFor(() => expect(removeTake).toHaveBeenCalledTimes(1));
    expect(h.items().filter((item) => item.done)).toEqual([]);
  });

  // #3529 (qa-breaker B1): with `later`, the sentence is raised when the page calls it (at the move), not while the marks are written.
  it('a-take-that-leaves-by-stop-and-leave-raises-its-sentence-when-the-move-calls-for-it', async () => {
    const h = host(LIST());
    mount(h, { ids: ['a'] });
    await screen.findByText('Pickups · 1 left');
    const held: (() => void)[] = [];
    await act(async () => {
      await stop({ began: 0, stopped: 1, quiet: true, survivesMoves: 1, later: (raise) => void held.push(raise) });
    });
    expect(h.items()[0].done).toBe(true);
    expect(toasts()).toEqual([]);
    expect(held).toHaveLength(1);
    act(() => held[0]());
    expect(toasts()).toEqual(['Take saved · 1 pickup marked recorded']);
  });

  it('done-writes-through-to-the-marker: both ways, and a refusal leaves the line open and says why', async () => {
    const h = host(LIST());
    mount(h, { ids: ['a'] });
    await screen.findByText('Pickups · 1 left');
    h.refuse('REAPER has no marker there.');
    await act(async () => {
      expect(await stop({ began: 0, stopped: 1 })).toBe(0);
    });
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toContain('REAPER has no marker there.');
    expect(screen.getByText('Pickups · 1 left')).toBeTruthy();
    h.refuse(null);
    await act(async () => {
      await stop({ began: 0, stopped: 1 });
    });
    expect(h.api.pickupsSetDone).toHaveBeenLastCalledWith('a', true);
    const toast = overlay.getSnapshot().toasts.find((item) => item.text.startsWith('Take saved'));
    await act(async () => {
      toast?.action?.onAction();
    });
    await waitFor(() => expect(h.api.pickupsSetDone).toHaveBeenLastCalledWith('a', false));
  });

  it('the-booth-reconciles-with-the-daw-on-open: done in the DAW is done here, and a reopened one is open', async () => {
    const h = host(LIST());
    h.inDaw('a', true);
    const first = mount(h, { ids: ['a', 'b'] });
    expect(await screen.findByText('Pickups · 1 of 2 left')).toBeTruthy();
    expect(bars()[0]).toBe('Text of p1.:ok');
    expect(within((document.querySelector('[data-pj="a"]') as HTMLElement).closest('li') as HTMLElement).getByText('Recorded')).toBeTruthy();
    first.unmount();
    cleanup();
    h.inDaw('a', false);
    mount(h, { ids: ['a', 'b'] });
    expect(await screen.findByText('Pickups · 2 of 2 left')).toBeTruthy();
    expect(h.api.pickupsList).toHaveBeenCalledTimes(2);
  });

  // Issue #2919: reading the list changes nothing, so the failed read's toast carries Retry, which reads it again.
  it('a failed read of the pickup list is read again by the app, and said with no button if it keeps failing', async () => {
    fakeClock();
    const h = host(LIST());
    for (let n = 0; n < 3; n += 1) h.api.pickupsList.mockRejectedValueOnce(new Error('the pickups file is locked'));
    mount(h, { ids: ['a', 'b'] });
    expect(screen.getByText('Reading the pickups…')).toBeTruthy();
    expect(await screen.findByText('The pickups could not be read.')).toBeTruthy();
    expect(screen.queryByText('Nothing left in this session.')).toBeNull();
    const said = () => appOverlay.getSnapshot().toasts.filter((toast) => toast.text.startsWith('The pickups could not be read.'));
    expect(said()).toHaveLength(0);
    await failTwiceMore();
    expect(said()).toMatchObject([{ text: expect.stringContaining('locked'), tone: 'error' }]);
    expect(said()[0].action).toBeUndefined();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(await screen.findByText('Pickups · 2 of 2 left')).toBeTruthy();
    expect(h.api.pickupsList).toHaveBeenCalledTimes(4);
    await waitFor(() => expect(said()).toHaveLength(0));
    expect(model.again.shown).toBe(false);
  });

  it('a Retry of a host that never answers ends', async () => {
    const h = host(LIST());
    h.api.pickupsList.mockRejectedValueOnce(new Error('locked'));
    mount(h, { ids: ['a'] });
    await screen.findByText('The pickups could not be read.');
    h.api.pickupsList.mockImplementation(() => new Promise(() => {}));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      act(() => model.again.run());
      expect(model.again.busy).toBe(true);
      await act(() => vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 500));
      expect(model.again).toMatchObject({ busy: false, shown: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a dismissal, whose answer is the whole list, settles a list that was not read again', async () => {
    const h = host([line('s', 'c3', 'p3', { source: 'speech', script: 'down the hole' }), ...LIST()]);
    mount(h, { ids: ['s', 'a'] });
    await screen.findByText('Automatic');
    h.api.pickupsList.mockRejectedValueOnce(new Error('locked'));
    act(() => announcePickupListChanged());
    await waitFor(() => expect(model.again.shown).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss: down the hole' }));
    await waitFor(() => expect(model.again.shown).toBe(false));
  });

  it('a take marks the lines it ran over though their list was read while it ran', async () => {
    const h = host(LIST());
    let answer = () => {};
    h.api.pickupsList.mockImplementationOnce(() => new Promise((resolve) => (answer = () => resolve({ pickups: h.items(), leftOut: [] }))));
    mount(h, { ids: ['a', 'b'], recording: true });
    await act(async () => answer());
    expect(document.querySelectorAll('[data-pj]')).toHaveLength(0);
    await act(async () => void (await stop({ began: 0, stopped: 2 })));
    expect(h.api.pickupsSetDone.mock.calls).toEqual([
      ['a', true],
      ['b', true],
    ]);
  });

  it('a list that began to be read before a line was dismissed does not bring the line back', async () => {
    const h = host([line('s', 'c3', 'p3', { source: 'speech', script: 'down the hole' }), ...LIST()]);
    mount(h, { ids: ['s', 'a'] });
    await screen.findByText('Automatic');
    const old = { pickups: h.items(), leftOut: [] };
    let answer = () => {};
    h.api.pickupsList.mockImplementationOnce(() => new Promise((resolve) => (answer = () => resolve(old))));
    act(() => announcePickupListChanged());
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss: down the hole' }));
    await waitFor(() => expect(screen.queryByText('Automatic')).toBeNull());
    await act(async () => answer());
    expect(screen.queryByText('Automatic')).toBeNull();
  });

  it('the pickup list is empty outside a session', async () => {
    const h = host(LIST());
    mount(h, { ids: [] });
    expect(document.querySelectorAll('[data-pj]')).toHaveLength(0);
    expect(document.querySelector('p[data-bar]')).toBeNull();
    expect(h.api.pickupsList).not.toHaveBeenCalled();
  });

  it('suspected-lines-use-the-pickups-shape: a line from the speech check is marked Automatic and can be dismissed', async () => {
    const h = host([line('s', 'c3', 'p3', { source: 'speech', gap: 'missing', script: 'down the hole' }), ...LIST()]);
    mount(h, { ids: ['s', 'a'] });
    expect(await screen.findByText('Automatic')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Dismiss:/ })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss: down the hole' }));
    expect(h.api.pickupsRemove).toHaveBeenCalledWith('s');
    expect(await screen.findByText('Pickups · 1 left')).toBeTruthy();
    expect(screen.queryByText('Automatic')).toBeNull();
    expect(toasts()).toContain('Dismissed.');
  });
});

describe('the side panel section', () => {
  it('registers ahead of the panel’s other sections and reads the page’s session', async () => {
    registerPickupSession();
    expect(boothSections()[0].id).toBe('pickups');
    const h = host(LIST());
    function Panel() {
      const session = usePickupSession({ ids: ['a', 'b'], chapterId: 'c3', units: UNITS, recording: false, reading: undefined, onJump: () => undefined });
      return (
        <PickupSessionProvider value={{ session }}>
          <BoothSidePanel data={sideData()} open drawer={false} onOpenChange={() => undefined} />
        </PickupSessionProvider>
      );
    }
    render(
      <BoothHost api={pageApi(h.api as never)} daw={dawFor('reaper')} journal={newJournal()} overlay={overlay}>
        <Panel />
      </BoothHost>,
    );
    const text = (await screen.findByRole('complementary', { name: 'Side panel' })).textContent ?? '';
    expect(text).toContain('Pickups · 2 of 2 left');
    expect(text.indexOf('Pickups')).toBeLessThan(text.indexOf('In this chapter'));
  });
});
