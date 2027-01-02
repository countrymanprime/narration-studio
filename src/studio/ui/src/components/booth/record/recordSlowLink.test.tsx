// @vitest-environment jsdom
// #4355: a record start on a slow DAW link. It is waited for, never claimed to have failed while it is unknown, never sent twice, and a start the
// narrator called off is stopped when the DAW reports it running, with what it recorded kept.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import type { DawProjectState, DawResult, DawTransport } from '../../../api/contracts/daw';
import type { NarrationApi } from '../../../types';
import type { DawClient, DawRecordStart } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { OverlayProvider } from '../../../overlay/OverlayProvider';
import { createOverlayService } from '../../../overlay/overlayService';
import { dawClientFor } from './fixtures';
import { START_GUARD_SENTENCE } from '../toastSentences';
import { PRESS_LIMITS_MS } from './pressLimits';
import { CALLED_OFF_NOT_STARTED, CALLED_OFF_STOPPED, forgetAppTake, useRecordControl } from './useRecordControl';

vi.mock('../../../api/uiLog', () => ({ logUi: vi.fn() }));

beforeEach(() => {
  forgetAppTake();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const OK = { ok: true, changed: true, message: '', undoSteps: 0, position: 3 } as DawRecordStart;
const STOPPED: DawResult = { ok: true, changed: true, message: '', undoSteps: 2 };
const UNKNOWN = 'The app cannot tell whether REAPER started the take, so it asked REAPER to stop it.';
const unconfirmed = { ok: false, changed: false, message: UNKNOWN, refused: UNKNOWN, undoSteps: 0, unconfirmed: true } as DawRecordStart;

async function mount() {
  let answer: (result: DawRecordStart) => void = () => {};
  const start = vi.fn(() => new Promise<DawRecordStart>((resolve) => (answer = resolve)));
  let recording = false;
  const stops = vi.fn(async (_dawTake?: boolean): Promise<DawResult> => {
    recording = false;
    return STOPPED;
  });
  const listeners = new Set<(next: DawTransport) => void>();
  let quiet = false;
  const base = dawClientFor('reaper');
  const client: DawClient = {
    ...base,
    capabilities: async () => (quiet ? Promise.reject(new Error('gone')) : base.capabilities()),
    recordStart: start,
    recordStop: stops,
    subscribeTransport: (listener) => (listeners.add(listener), () => void listeners.delete(listener)),
    projectState: async (): Promise<DawProjectState> => ({
      savedAt: null,
      unsavedChanges: false,
      playState: recording ? 'recording' : 'stopped',
      playPosition: 3,
    }),
  };
  const api = createMockApi({
    readAloudReaperState: async () => ({
      status: recording ? 'recording_here' : 'ready',
      message: '',
      trackGuid: '{T}',
      armedCount: 1,
      playing: recording,
      recording,
    }),
    bootstrap: async () => ({ ...(await createMockApi().bootstrap()), dawFileLinked: true, dawReachable: true, dawProjectMatches: true }),
  } as Partial<NarrationApi>);
  const overlay = createOverlayService();
  const notify = vi.fn();
  const onBlocked = vi.fn();
  const onStopped = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api}>
      <PortOverrides clients={{ daw: client }}>
        <OverlayProvider service={overlay}>{children}</OverlayProvider>
      </PortOverrides>
    </ApiProvider>
  );
  const view = renderHook(() => useRecordControl({ chapterId: 'c1', notify, onBlocked, onStopped }), { wrapper });
  await waitFor(() => expect(view.result.current.capabilities).not.toBeNull());
  const calledOff = { current: false };
  let pressed: Promise<boolean> = Promise.resolve(false);
  return {
    ...view,
    setQuiet: (on: boolean) => (quiet = on),
    setRecording: (on: boolean) => (recording = on),
    start,
    stops,
    overlay,
    notify,
    onBlocked,
    onStopped,
    calledOff,
    toasts: () => overlay.getSnapshot().toasts.map((toast) => toast.text),
    press: async () => {
      act(() => void (pressed = view.result.current.toggle(undefined, { calledOff: () => calledOff.current })));
      await act(() => vi.advanceTimersByTimeAsync(50));
    },
    answer: async (result: DawRecordStart) => {
      await act(async () => {
        answer(result);
        await pressed;
      });
    },
    /** The DAW starts recording by itself, as a start it was slow to run does. */
    dawRecords: async () => {
      recording = true;
      await act(async () => {
        listeners.forEach((listener) => listener({ playing: true, recording: true, position: 3 }));
        await vi.advanceTimersByTimeAsync(200);
      });
    },
  };
}

describe('a slow start', () => {
  it('is waited for: a late answer is a take, sent once, and no failure is said meanwhile', async () => {
    const view = await mount();
    await view.press();
    await act(() => vi.advanceTimersByTimeAsync(45_000));
    expect(view.result.current.starting).toBe(true);
    expect(view.onBlocked).not.toHaveBeenCalled();
    expect(view.toasts()).toEqual([]);
    // A second press meanwhile sends nothing.
    await act(async () => void (await view.result.current.toggle()));
    await view.answer(OK);
    expect(view.result.current.recording).toBe(true);
    expect(view.start).toHaveBeenCalledTimes(1);
    expect(view.stops).not.toHaveBeenCalled();
  });

  it('says it has sent the start only once the DAW has it', async () => {
    const view = await mount();
    expect(view.result.current.startSent()).toBe(false);
    await view.press();
    expect(view.result.current.startSent()).toBe(true);
    await view.answer(OK);
    expect(view.result.current.startSent()).toBe(false);
  });

  it('called off before the DAW has it: nothing is sent', async () => {
    const view = await mount();
    view.calledOff.current = true;
    await view.press();
    expect(view.start).not.toHaveBeenCalled();
  });

  it('called off, then the DAW reports it running: stopped once, what it recorded kept, and said', async () => {
    const view = await mount();
    await view.press();
    view.calledOff.current = true;
    await view.answer(OK);
    expect(view.stops).toHaveBeenCalledTimes(1);
    expect(view.onStopped).toHaveBeenCalledWith(STOPPED);
    expect(view.result.current.recording).toBe(false);
    expect(view.toasts()).toEqual([CALLED_OFF_STOPPED('REAPER')]);
  });

  it('called off and the stop fails: the take is shown as running, so it can be stopped', async () => {
    const view = await mount();
    view.stops.mockResolvedValueOnce({ ok: false, changed: false, message: 'REAPER is not answering.', undoSteps: 0 });
    await view.press();
    view.calledOff.current = true;
    await view.answer(OK);
    expect(view.result.current.recording).toBe(true);
    expect(view.toasts()).toEqual(['The take you called off is still recording: REAPER is not answering.']);
  });

  it('called off and the stop call fails: the take is shown as running, never said to have not started', async () => {
    const view = await mount();
    view.stops.mockRejectedValueOnce(new Error('host gone'));
    await view.press();
    view.calledOff.current = true;
    await view.answer(OK);
    expect(view.result.current.recording).toBe(true);
    expect(view.onBlocked).not.toHaveBeenCalled();
    expect(view.toasts()).toEqual([expect.stringMatching(/^The take you called off is still recording: /)]);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    await act(async () => void (await view.result.current.toggle()));
    expect(view.stops).toHaveBeenCalledTimes(2);
    expect(view.result.current.recording).toBe(false);
  });

  it('a start given up on after it was called off, answering with a take, is stopped', async () => {
    const view = await mount();
    await view.press();
    view.calledOff.current = true;
    await act(() => vi.advanceTimersByTimeAsync(PRESS_LIMITS_MS.recordStart));
    view.calledOff.current = false; // the page resets it once the press has ended
    await view.answer(OK);
    expect(view.stops).toHaveBeenCalledTimes(1);
  });

  it('"Recording just started" does not come back once the take has stopped', async () => {
    const view = await mount();
    view.notify.mockImplementation((text: string, topic?: string) => view.overlay.toast(text, { topic }));
    await view.press();
    await view.answer(OK);
    await act(async () => void (await view.result.current.toggle()));
    expect(view.toasts()).toContain(START_GUARD_SENTENCE);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await act(async () => void (await view.result.current.toggle()));
    expect(view.stops).toHaveBeenCalledTimes(1);
    expect(view.toasts()).not.toContain(START_GUARD_SENTENCE);
  });

  it('called off and the DAW did not start it: said, with no failure dialog', async () => {
    const view = await mount();
    await view.press();
    view.calledOff.current = true;
    await view.answer({ ok: false, changed: false, message: 'No track is armed in REAPER.', undoSteps: 0 });
    expect(view.onBlocked).not.toHaveBeenCalled();
    expect(view.stops).not.toHaveBeenCalled();
    expect(view.toasts()).toEqual([CALLED_OFF_NOT_STARTED]);
  });
});

describe('a start whose outcome is not known', () => {
  const unknown = async (calledOff = false) => {
    const view = await mount();
    await view.press();
    view.calledOff.current = calledOff;
    await view.answer(unconfirmed);
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    return { view, wait };
  };

  it('is said once with no button, never as the block that claims a failure', async () => {
    const { view } = await unknown();
    expect(view.toasts()).toEqual([UNKNOWN]);
    expect(view.overlay.getSnapshot().toasts[0]!.action).toBeUndefined();
    expect(view.onBlocked).not.toHaveBeenCalled();
    expect(view.result.current.recording).toBe(false);
  });

  it('the app asks by itself, and with no take running says so in place of the first message (#5046)', async () => {
    const { view, wait } = await unknown();
    await wait(2500);
    // The start may still be on the link, so it says what is true now and no more.
    await waitFor(() => expect(view.toasts()).toEqual(['REAPER is not recording now.']));
    expect(view.result.current.recording).toBe(false);
    expect(view.result.current.reason).toBe('');
    // Nothing more of that kind, however long the Booth stays.
    await wait(70_000);
    expect(view.toasts()).toEqual([]);
  });

  it('a DAW that cannot be reached is asked again, with the one message, until it answers', async () => {
    const { view, wait } = await unknown();
    view.setQuiet(true);
    await wait(2500);
    await wait(70_000);
    expect(view.toasts()).toEqual([UNKNOWN]);
    view.setQuiet(false);
    await wait(61_000);
    // Said once and gone by its own time within that minute; the sentence about not knowing is withdrawn.
    expect(view.result.current.reason).toBe('');
    expect(view.toasts()).not.toContain(UNKNOWN);
  });

  it('a press asks the DAW first, and stops the take when one is running (#5046, #5052)', async () => {
    const { view } = await unknown();
    view.setRecording(true);
    await act(async () => void (await view.result.current.toggle()));
    expect(view.start).toHaveBeenCalledTimes(1);
    expect(view.stops).toHaveBeenCalledTimes(1);
    expect(view.result.current.recording).toBe(false);
    expect(view.onStopped).toHaveBeenCalled();
    expect(view.toasts()).not.toContain(UNKNOWN);
  });

  it('a press with no take running starts one', async () => {
    const { view } = await unknown();
    await view.press();
    expect(view.start).toHaveBeenCalledTimes(2);
    await view.answer(OK);
    expect(view.result.current.recording).toBe(true);
    expect(view.stops).not.toHaveBeenCalled();
  });

  it('a new start takes the sentence and its message away', async () => {
    const { view } = await unknown();
    await view.press();
    expect(view.result.current.starting).toBe(true);
    expect(view.result.current.reason).toBe('');
    expect(view.toasts()).not.toContain(UNKNOWN);
    await view.answer(OK);
  });

  // The app claims only what it can tell it asked for: a take seen now may be the narrator's own, started in the DAW, and the host's stop is
  // already behind the start it asked for. So it is shown with Stop, and only a stop the DAW accepts makes it the app's.
  it('a take seen running afterwards is followed, not claimed: Stop asks the host, and an accepted stop ends it', async () => {
    const { view } = await unknown();
    await view.dawRecords();
    await waitFor(() => expect(view.result.current.recording).toBe(true));
    expect(view.result.current.startedByApp).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    await act(async () => void (await view.result.current.toggle()));
    expect(view.stops).toHaveBeenCalledTimes(1);
    expect(view.result.current.recording).toBe(false);
    expect(view.onStopped).toHaveBeenCalled();
  });

  it('a take the narrator started by hand after a called-off unknown start is sent no stop by itself, and their Stop stops it (#5052)', async () => {
    const { view } = await unknown(true);
    // The app's own stop is refused for a take it did not start, so the press is asked again as a stop of the DAW's take.
    const no = 'REAPER is not recording anything this app started, so nothing was stopped.';
    view.stops.mockImplementation(async (dawTake?: boolean) =>
      dawTake ? { ok: true, changed: true, message: '', undoSteps: 0 } : { ok: false, changed: false, message: no, refused: no, undoSteps: 0, notOurs: true },
    );
    await view.dawRecords();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(view.stops).not.toHaveBeenCalled();
    expect(view.result.current.recording).toBe(true);
    await act(async () => void (await view.result.current.toggle()));
    expect(view.stops.mock.calls).toEqual([[false], [true]]);
    expect(view.onBlocked).not.toHaveBeenCalled();
  });

  it('the unknown sentence stays for screen readers without a footer line until the app knows', async () => {
    const { view, wait } = await unknown();
    expect(view.result.current.reason).toBe(UNKNOWN);
    expect(view.result.current.told).toBe(true);
    await wait(2500);
    await waitFor(() => expect(view.result.current.reason).toBe(''));
  });
});
