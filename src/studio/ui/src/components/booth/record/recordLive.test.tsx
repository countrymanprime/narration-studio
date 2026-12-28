// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { DawCapabilities } from '../../../api/contracts/daw';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS } from '../../../fixtures/daw';
import type { DawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { ProjectTrackProviders } from '../../chapterTracks/ChapterTrackState';
import type { NarrationApi } from '../../../types';
import { dawClientFor } from './fixtures';
import {
  POLL_MS,
  READY_FOLLOWING_POLL_MS,
  READY_POLL_MS,
  TAKE_TOPIC,
  useRecordControl,
  forgetAppTake,
  holdLeftTake,
  appTakeChapter,
  skipStartGuard,
} from './useRecordControl';

// A take one test leaves running is not the next test's.
beforeEach(() => forgetAppTake());

// Step 0 of the Booth resiliency pass: the launcher notice stayed up, Record stayed off, and nothing said why. These drive the live
// plumbing under it with a DAW whose answers the test controls, one dependency state at a time (definition-of-done, "Talking to an integration").

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const base = DAW_SETUPS.reaper;
const refused = (reason: 'standalone' | 'not_running'): DawCapabilities => ({
  ...base,
  reachable: false,
  capabilities: { ...base.capabilities, record: { level: 'experimental', available: false, reason, message: `refused: ${reason}` } },
});
const CONNECTED = base;

/** A DAW whose current picture the test sets, whose reads can fail or hang, and whose events the test sends by hand. */
function liveDaw(initial: DawCapabilities | 'fail') {
  let truth: DawCapabilities | 'fail' = initial;
  let emit: (next: DawCapabilities) => void = () => {};
  const reads = { count: 0, hold: null as null | Promise<void> };
  const client: DawClient = {
    ...dawClientFor('reaper'),
    capabilities: async () => {
      reads.count += 1;
      const answer = truth;
      if (reads.hold) await reads.hold;
      if (answer === 'fail') throw new Error('the host did not answer');
      return answer;
    },
    subscribeCapabilities: (listener) => ((emit = listener), () => {}),
    recordStart: async () => {
      throw new Error('the host went away');
    },
  };
  return {
    client,
    reads,
    set: (next: DawCapabilities | 'fail') => (truth = next),
    emit: (next: DawCapabilities) => emit(next),
  };
}

function mount(initial: DawCapabilities | 'fail', api = createMockApi(), options: { follow?: boolean; client?: Partial<DawClient> } = {}) {
  const daw = liveDaw(initial);
  Object.assign(daw.client, options.client);
  const notify = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api}>
      <PortOverrides clients={{ daw: daw.client }}>
        {options.follow ? (
          <ProjectTrackProviders projectFolder="C:/Projects/Alice" enabled notify={notify}>
            {children}
          </ProjectTrackProviders>
        ) : (
          children
        )}
      </PortOverrides>
    </ApiProvider>
  );
  return { ...daw, notify, ...renderHook(() => useRecordControl({ chapterId: 'c1', notify }), { wrapper }) };
}

describe('Record follows the DAW through every way the heartbeat can go wrong', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  it('the heartbeat arrives as an event: Record enables', async () => {
    const daw = mount(refused('standalone'));
    await waitFor(() => expect(daw.result.current.disabled).toBe(true));
    act(() => daw.emit(CONNECTED));
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
  });

  it('the event is dropped: the next timed read still enables Record', async () => {
    const daw = mount(refused('standalone'));
    await waitFor(() => expect(daw.result.current.disabled).toBe(true));
    daw.set(CONNECTED);
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
  });

  it('the event is dropped and the window is focused again: Record enables without waiting for the timer', async () => {
    const daw = mount(refused('not_running'));
    await waitFor(() => expect(daw.result.current.disabled).toBe(true));
    daw.set(CONNECTED);
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
  });

  it('Check again forces a fresh read and says when it last looked', async () => {
    const daw = mount(refused('standalone'));
    await waitFor(() => expect(daw.result.current.checkedAt).not.toBeNull());
    const before = daw.reads.count;
    daw.set(CONNECTED);
    act(() => daw.result.current.checkAgain());
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    expect(daw.reads.count).toBeGreaterThan(before);
  });

  it('a read that started before an event and answers after it does not undo the event', async () => {
    let release: () => void = () => {};
    const daw = mount(refused('standalone'));
    await waitFor(() => expect(daw.result.current.disabled).toBe(true));
    daw.reads.hold = new Promise<void>((resolve) => (release = resolve));
    act(() => daw.result.current.checkAgain());
    act(() => daw.emit(CONNECTED));
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    release();
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(daw.result.current.disabled).toBe(false);
  });

  it('the same event twice changes nothing', async () => {
    const daw = mount(refused('standalone'));
    act(() => daw.emit(CONNECTED));
    act(() => daw.emit(CONNECTED));
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    expect(daw.result.current.reason).toBe('');
  });

  it('the DAW goes quiet after it was ready: Record turns off and says why, and comes back on the next heartbeat', async () => {
    const daw = mount(CONNECTED);
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    act(() => daw.emit(refused('not_running')));
    await waitFor(() => expect(daw.result.current.disabled).toBe(true));
    expect(daw.result.current.reason).toMatch(/not_running/);
    act(() => daw.emit(CONNECTED));
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
  });

  it('the first read fails: Record is not silently on, and the narrator is told it cannot tell', async () => {
    const daw = mount('fail');
    await waitFor(() => expect(daw.result.current.readFailed).toBe(true));
    expect(daw.result.current.disabled).toBe(true);
    expect(daw.result.current.reason).toMatch(/can.t tell/i);
    expect(daw.result.current.reason).toMatch(/Check again/);
  });

  it('a later read fails: the last answer is kept but is no longer given as fact', async () => {
    const daw = mount(CONNECTED);
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    daw.set('fail');
    act(() => daw.result.current.checkAgain());
    await waitFor(() => expect(daw.result.current.readFailed).toBe(true));
    expect(daw.result.current.reason).toMatch(/can.t tell.*last heard \d+ s ago/i);
    daw.set(CONNECTED);
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    await waitFor(() => expect(daw.result.current.readFailed).toBe(false));
    expect(daw.result.current.reason).toBe('');
  });

  it('a Record press the host fails on is shown, not swallowed', async () => {
    const daw = mount(CONNECTED);
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => daw.result.current.toggle());
    expect(daw.result.current.recording).toBe(false);
    expect(daw.result.current.reason).toMatch(/host went away/);
  });

  it('asks on a slow timer once Record is available: not every few seconds, but another project can be opened with no event to say so', async () => {
    const daw = mount(CONNECTED);
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    // Let the effects that follow the render run (the timer of the unready state is cleared in one of them) before counting: on a busy machine
    // the state is seen before they have, and the first tick could fire in between.
    await act(async () => {});
    const settled = daw.reads.count;
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3));
    expect(daw.reads.count).toBe(settled);
    await act(() => vi.advanceTimersByTimeAsync(READY_POLL_MS - POLL_MS * 3 + 50));
    expect(daw.reads.count).toBe(settled + 1);
  });
});

describe('Record against the project the DAW has open', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  const link = async (facts: { dawFileLinked: boolean; dawReachable: boolean; dawProjectMatches: boolean }) => ({
    ...(await createMockApi().bootstrap()),
    ...facts,
  });
  const apiWith = (facts: Parameters<typeof link>[0] | 'fail') =>
    createMockApi({ bootstrap: async () => (facts === 'fail' ? Promise.reject(new Error('no answer')) : link(facts)) } as Partial<NarrationApi>);

  it('a different project open in the DAW than the linked one: Record is off and says so, naming the way out', async () => {
    const daw = mount(CONNECTED, apiWith({ dawFileLinked: true, dawReachable: true, dawProjectMatches: false }));
    await waitFor(() => expect(daw.result.current.disabled).toBe(true));
    expect(daw.result.current.reason).toMatch(/different project/i);
    expect(daw.result.current.reason).toMatch(/link|open/i);
  });

  it('the linked project is the open one: Record is on', async () => {
    const daw = mount(CONNECTED, apiWith({ dawFileLinked: true, dawReachable: true, dawProjectMatches: true }));
    await waitFor(() => expect(daw.result.current.facts.dawFileLinked).toBe(true));
    expect(daw.result.current.disabled).toBe(false);
  });

  it('nothing is linked or the DAW is not heard yet: "does not match" is unknown, not a refusal', async () => {
    for (const facts of [
      { dawFileLinked: false, dawReachable: true, dawProjectMatches: false },
      { dawFileLinked: true, dawReachable: false, dawProjectMatches: false },
    ]) {
      const daw = mount(CONNECTED, apiWith(facts));
      await waitFor(() => expect(daw.result.current.capabilities).not.toBeNull());
      await act(() => vi.advanceTimersByTimeAsync(20));
      expect(daw.result.current.disabled).toBe(false);
      daw.unmount();
    }
  });

  it('the link state cannot be read: Record is not refused for it, and the failure is exposed', async () => {
    const daw = mount(CONNECTED, apiWith('fail'));
    await waitFor(() => expect(daw.result.current.factsFailed).toBe(true));
    expect(daw.result.current.disabled).toBe(false);
  });

  it('the narrator opens the right project: the next read lifts the refusal', async () => {
    let matches = false;
    const api = createMockApi({
      bootstrap: async () => link({ dawFileLinked: true, dawReachable: true, dawProjectMatches: matches }),
    } as Partial<NarrationApi>);
    const daw = mount(CONNECTED, api);
    await waitFor(() => expect(daw.result.current.disabled).toBe(true));
    matches = true;
    act(() => daw.result.current.checkAgain());
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
  });
});

describe('a lost transport event does not leave the REC pill wrong', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  it('the DAW says recording, then stopped, with no event: the take ends here with the stopped-in-DAW sentence', async () => {
    let state: 'recording' | 'stopped' = 'recording';
    const daw = mount(CONNECTED);
    daw.client.recordStart = async () => ({ ok: true, changed: false, message: '', undoSteps: 0 });
    daw.client.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: state, playPosition: 3 });
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => daw.result.current.toggle());
    expect(daw.result.current.recording).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    expect(daw.result.current.recording).toBe(true);
    state = 'stopped';
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 2 + 50));
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    expect(daw.notify).toHaveBeenCalledWith(expect.stringMatching(/stopped recording/), TAKE_TOPIC);
  });

  it('a take end that only the poll finds opens no stop window: it is found seconds late, so a press now is not the echo of that stop (#4261)', async () => {
    let state: 'recording' | 'stopped' = 'recording';
    const daw = mount(CONNECTED);
    daw.client.recordStart = async () => ({ ok: true, changed: false, message: '', undoSteps: 0 });
    daw.client.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: state, playPosition: 3 });
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => daw.result.current.toggle());
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    state = 'stopped';
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 2 + 50));
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    expect(daw.result.current.echoesStop()).toBe(false);
    expect(daw.result.current.resting).toBe(false);
  });

  it('one false stopped read between recording reads keeps the take, and the next press stops it instead of starting another (#4266)', async () => {
    let state: 'recording' | 'stopped' = 'recording';
    const daw = mount(CONNECTED);
    const recordStart = vi.fn(async () => ({ ok: true, changed: false, message: '', undoSteps: 0 }));
    const recordStop = vi.fn(async () => ({ ok: true, changed: false, message: '', undoSteps: 0 }));
    daw.client.recordStart = recordStart;
    daw.client.recordStop = recordStop;
    daw.client.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: state, playPosition: 3 });
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => daw.result.current.toggle());
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    // Twice over, apart: the count of stopped reads starts again at each recording one.
    for (let n = 0; n < 2; n += 1) {
      state = 'stopped';
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
      state = 'recording';
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    }
    expect(daw.result.current.recording).toBe(true);
    expect(daw.result.current.startedByApp).toBe(true);
    expect(daw.notify).not.toHaveBeenCalledWith(expect.anything(), TAKE_TOPIC);
    skipStartGuard();
    await act(() => daw.result.current.toggle());
    expect(recordStart).toHaveBeenCalledTimes(1);
    expect(recordStop).toHaveBeenCalledTimes(1);
  });

  it('a take whose start and stop were both missed (never heard recording) ends after three quiet reads, not at the first', async () => {
    const daw = mount(CONNECTED);
    daw.client.recordStart = async () => ({ ok: true, changed: false, message: '', undoSteps: 0 });
    daw.client.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: 'stopped', playPosition: 0 });
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => daw.result.current.toggle());
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    expect(daw.result.current.recording).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 2 + 100));
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
  });

  it('a failed project-state read changes nothing: the take stays', async () => {
    const daw = mount(CONNECTED);
    daw.client.recordStart = async () => ({ ok: true, changed: false, message: '', undoSteps: 0 });
    daw.client.projectState = async () => {
      throw new Error('no answer');
    };
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => daw.result.current.toggle());
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 5));
    expect(daw.result.current.recording).toBe(true);
    // Said once, after three failures in a row, not at every tick.
    const said = daw.notify.mock.calls.filter(([sentence]) => /Can't tell whether REAPER is still recording/.test(sentence));
    expect(said).toHaveLength(1);
  });
});

describe('a DAW that went quiet is not said to have ended the take', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  /** A running take, with the project's play state and the transport under the test's control. */
  async function running() {
    const state = { play: 'recording' as 'recording' | 'stopped' };
    const daw = mount(CONNECTED);
    let emitTransport: (t: { playing: boolean; recording: boolean }) => void = () => {};
    daw.client.subscribeTransport = (listener) => ((emitTransport = listener), () => {});
    daw.client.recordStart = async () => ({ ok: true, changed: false, message: '', undoSteps: 0 });
    daw.client.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: state.play, playPosition: 3 });
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => daw.result.current.toggle());
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    expect(daw.result.current.recording).toBe(true);
    return { daw, state, transport: (t: { playing: boolean; recording: boolean }) => act(() => emitTransport(t)) };
  }

  it('a take the DAW ends by itself (the transport event) opens the stop window (#4261)', async () => {
    const { daw, transport } = await running();
    expect(daw.result.current.echoesStop()).toBe(false);
    transport({ playing: false, recording: false });
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    expect(daw.result.current.echoesStop()).toBe(true);
    expect(daw.result.current.resting).toBe(true);
  });

  it('the DAW stops answering and its play state reads stopped: the Booth says it cannot tell, and what to do', async () => {
    const { daw, state } = await running();
    daw.set(refused('not_running'));
    daw.emit(refused('not_running'));
    state.play = 'stopped';
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    const said = daw.notify.mock.calls.map(([sentence]) => sentence as string);
    expect(said).toContain("REAPER stopped answering, so the Booth can't tell if the take still runs. Check REAPER.");
    expect(said.some((sentence) => /The take ended there/.test(sentence))).toBe(false);
  });

  it('the same through the transport event: a stop pushed after the heartbeat went is not the DAW saying it stopped', async () => {
    const { daw, transport } = await running();
    daw.set(refused('not_running'));
    daw.emit(refused('not_running'));
    transport({ playing: false, recording: false });
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    const said = daw.notify.mock.calls.map(([sentence]) => sentence as string);
    expect(said.some((sentence) => /can't tell if the take still runs/.test(sentence))).toBe(true);
    expect(said.some((sentence) => /The take ended there/.test(sentence))).toBe(false);
  });

  // #3349 QA break 1: the DAW goes quiet and its last push is a stopped transport, before any heartbeat was missed. The end is believed only after a read
  // says the DAW answers; `endConfirmed` is what the Booth's leave guard asks.
  it('a stopped transport pushed before any heartbeat was missed, from a DAW that no longer answers, is not a confirmed end', async () => {
    const { daw, transport } = await running();
    daw.set(refused('not_running'));
    transport({ playing: false, recording: false });
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    await expect(daw.result.current.endConfirmed()).resolves.toBe(false);
  });

  it('a read that fails after the stopped transport is not a confirmed end either', async () => {
    const { daw, transport } = await running();
    daw.set('fail');
    transport({ playing: false, recording: false });
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    await expect(daw.result.current.endConfirmed()).resolves.toBe(false);
  });

  it('a stopped transport from a DAW that answers is a confirmed end', async () => {
    const { daw, transport } = await running();
    transport({ playing: false, recording: false });
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    await expect(daw.result.current.endConfirmed()).resolves.toBe(true);
  });

  // The leave guard allows an exit silently only while `endUnconfirmed()` is false: true from the push of the stop until a read says the DAW answers.
  it('endUnconfirmed is true at once after a take ends, and stays true when the DAW does not answer', async () => {
    const { daw, transport } = await running();
    daw.set(refused('not_running'));
    transport({ playing: false, recording: false });
    expect(daw.result.current.endUnconfirmed()).toBe(true);
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    await act(() => daw.result.current.endConfirmed());
    expect(daw.result.current.endUnconfirmed()).toBe(true);
  });

  // #3840: a quiet DAW whose play state still read recording was taken as holding a take and then not, in turn, and each turn asked the DAW again, for as long
  // as it stayed quiet. The stop and what follows run inside act, where no batching ends the turns by chance (the order that hung the test above on a busy
  // machine). A DAW asked more than the budget stops answering, so that loop fails here on the count, not as a test that never ends.
  it('a quiet DAW whose play state still reads recording is not asked again and again', async () => {
    const { daw, transport } = await running();
    const budget = 20;
    let asked = 0;
    daw.client.projectState = async () => {
      asked += 1;
      if (asked > budget) throw new Error('asked again and again');
      return { savedAt: null, unsavedChanges: false, playState: 'recording', playPosition: 3 };
    };
    daw.set(refused('not_running'));
    transport({ playing: false, recording: false });
    await act(() => daw.result.current.endConfirmed());
    expect(asked).toBeLessThan(budget);
    // Nor is the play state kept from before the quiet shown as a take the DAW holds.
    expect(daw.result.current.facts.dawRecording).toBeUndefined();
    const settled = asked;
    await act(async () => {});
    expect(asked).toBe(settled);
  });

  // QA B-E: the DAW went quiet and came back with nothing recording; the end was never read as answering, but nothing is left to stop.
  it('endUnconfirmed clears when a later picture says the DAW answers and no take runs', async () => {
    const { daw, transport } = await running();
    daw.set(refused('not_running'));
    transport({ playing: false, recording: false });
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    await act(() => daw.result.current.endConfirmed());
    expect(daw.result.current.endUnconfirmed()).toBe(true);
    daw.set(CONNECTED);
    act(() => daw.emit(CONNECTED));
    expect(daw.result.current.endUnconfirmed()).toBe(false);
    await expect(daw.result.current.endConfirmed()).resolves.toBe(true);
  });

  it('endUnconfirmed goes false once the DAW answers after the end, and a new take starts clean', async () => {
    const { daw, transport } = await running();
    transport({ playing: false, recording: false });
    expect(daw.result.current.endUnconfirmed()).toBe(true);
    await act(() => daw.result.current.endConfirmed());
    expect(daw.result.current.endUnconfirmed()).toBe(false);
  });

  it('when the DAW answers again, the narrator is told once what became of the take: this window ended it, and the DAW is where to check', async () => {
    const { daw, transport } = await running();
    daw.set(refused('not_running'));
    daw.emit(refused('not_running'));
    transport({ playing: false, recording: false });
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    daw.set(CONNECTED);
    act(() => daw.emit(CONNECTED));
    const said = () => daw.notify.mock.calls.map(([sentence]) => sentence as string).filter((sentence) => /answers again/.test(sentence));
    await waitFor(() => expect(said()).toEqual(['REAPER answers again. This window ended the take when it went quiet; check that REAPER kept it.']));
    act(() => daw.emit(CONNECTED));
    expect(said()).toHaveLength(1);
  });

  it('a DAW that never went quiet during a take says nothing when it answers', async () => {
    const { daw, transport } = await running();
    transport({ playing: false, recording: false });
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    act(() => daw.emit(CONNECTED));
    expect(daw.notify.mock.calls.some(([sentence]) => /answers again/.test(sentence as string))).toBe(false);
  });

  it('a DAW that is heard and says it stopped still ends the take with the stopped sentence', async () => {
    const { daw, transport } = await running();
    transport({ playing: false, recording: false });
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    expect(daw.notify).toHaveBeenCalledWith(expect.stringMatching(/stopped recording\. The take ended there/), TAKE_TOPIC);
  });
});

describe('another project opened in the DAW while Record is ready or a take runs', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  /** The host's link facts, with whether the DAW's open project is the linked one under the test's control. */
  function withOpenProject() {
    const open = { matches: true };
    const base = createMockApi();
    const api = createMockApi({
      bootstrap: async () => ({ ...(await base.bootstrap()), dawFileLinked: true, dawReachable: true, dawProjectMatches: open.matches }),
    } as Partial<NarrationApi>);
    return { open, daw: mount(CONNECTED, api) };
  }

  it('Record is ready, the DAW opens another project, and no event says so: the next slow read does', async () => {
    const { open, daw } = withOpenProject();
    // The capability read and the link-facts read are separate: Record is on before the open project is known ('unknown' claims nothing).
    await waitFor(() => expect(daw.result.current.facts.openProject).toBe('same'));
    expect(daw.result.current.disabled).toBe(false);
    open.matches = false;
    await act(() => vi.advanceTimersByTimeAsync(READY_POLL_MS + 50));
    await waitFor(() => expect(daw.result.current.facts.openProject).toBe('different'));
    expect(daw.result.current.disabled).toBe(true);
    expect(daw.result.current.reason).toMatch(/different project open/);
  });

  // #3880: what the DAW says while Record is idle is read at once, and the slow timer is only the backstop for what has no event.
  /** An api whose track list event the test sends by hand, and whose link read (`bootstrap`) it counts. */
  function eventApi() {
    const heard = { list: () => {}, bootstraps: 0, offList: vi.fn() };
    const base = createMockApi();
    const api = createMockApi({
      bootstrap: async () => {
        heard.bootstraps += 1;
        return base.bootstrap();
      },
      subscribeTracksChanged: (on) => {
        heard.list = () => on({ revision: '' });
        return heard.offList;
      },
    });
    return { api, heard };
  }

  it('a track list change in the DAW (another project, a track added or removed) is read on the next second, not at the slow read', async () => {
    const { api, heard } = eventApi();
    const daw = mount(CONNECTED, api);
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => vi.advanceTimersByTimeAsync(500));
    const before = heard.bootstraps;
    await act(async () => heard.list());
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(heard.bootstraps).toBeGreaterThan(before);
  });

  it('a change heard during a take is read once the take ends, not lost', async () => {
    const { api, heard } = eventApi();
    const daw = mount(CONNECTED, api);
    let emitTransport: (t: { playing: boolean; recording: boolean }) => void = () => {};
    daw.client.subscribeTransport = (listener) => ((emitTransport = listener), () => {});
    daw.client.recordStart = async () => ({ ok: true, changed: false, message: '', undoSteps: 0 });
    daw.client.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: 'recording', playPosition: 3 });
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => daw.result.current.toggle());
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    expect(daw.result.current.recording).toBe(true);
    await act(async () => heard.list());
    // The take's own 4 s timer reads on: look just after the change, before the next of those.
    await act(() => vi.advanceTimersByTimeAsync(1100));
    const during = heard.bootstraps;
    daw.client.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: 'stopped', playPosition: 3 });
    await act(async () => emitTransport({ playing: false, recording: false }));
    await waitFor(() => expect(daw.result.current.recording).toBe(false));
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(heard.bootstraps).toBeGreaterThan(during);
  });

  it('the Booth stops hearing the event when it is left', async () => {
    const { api, heard } = eventApi();
    const daw = mount(CONNECTED, api);
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    daw.unmount();
    expect(heard.offList).toHaveBeenCalled();
  });

  it('with the DAW following its track list the idle timer is the slow one; without, it is the old one', async () => {
    const following = mount(CONNECTED, createMockApi(), { follow: true });
    await waitFor(() => expect(following.result.current.disabled).toBe(false));
    // The shared track state has read once and holds a revision.
    await act(() => vi.advanceTimersByTimeAsync(1000));
    const settled = following.reads.count;
    await act(() => vi.advanceTimersByTimeAsync(READY_POLL_MS + 50));
    expect(following.reads.count).toBe(settled);
    await act(() => vi.advanceTimersByTimeAsync(READY_FOLLOWING_POLL_MS - READY_POLL_MS));
    expect(following.reads.count).toBeGreaterThan(settled);
    cleanup();
    const plain = mount(CONNECTED);
    await waitFor(() => expect(plain.result.current.disabled).toBe(false));
    const first = plain.reads.count;
    await act(() => vi.advanceTimersByTimeAsync(READY_POLL_MS + 50));
    expect(plain.reads.count).toBeGreaterThan(first);
  });

  it('the narrator opens the linked project again: the refusal goes by itself', async () => {
    const { open, daw } = withOpenProject();
    open.matches = false;
    await act(() => vi.advanceTimersByTimeAsync(READY_POLL_MS + 50));
    await waitFor(() => expect(daw.result.current.disabled).toBe(true));
    open.matches = true;
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
  });

  it('a take is running when another project is opened: the take goes on and the footer says what changed', async () => {
    const { open, daw } = withOpenProject();
    daw.client.recordStart = async () => ({ ok: true, changed: false, message: '', undoSteps: 0 });
    daw.client.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: 'recording', playPosition: 3 });
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => daw.result.current.toggle());
    open.matches = false;
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    await waitFor(() => expect(daw.result.current.facts.openProject).toBe('different'));
    expect(daw.result.current.recording).toBe(true);
    expect(daw.result.current.reason).toMatch(/different project open/);
  });

  it('Space between two reads, with another project just opened: the press asks first, starts nothing and says why', async () => {
    const { open, daw } = withOpenProject();
    const started = vi.fn(async () => ({ ok: true, changed: false, message: '', undoSteps: 0 }));
    daw.client.recordStart = started;
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    open.matches = false;
    await act(() => daw.result.current.toggle());
    expect(started).not.toHaveBeenCalled();
    expect(daw.result.current.recording).toBe(false);
    expect(daw.notify).toHaveBeenCalledWith(expect.stringMatching(/different project open than the one linked here/));
    await waitFor(() => expect(daw.result.current.facts.openProject).toBe('different'));
  });

  it('a press while the open project is the linked one starts the take as before', async () => {
    const { daw } = withOpenProject();
    const started = vi.fn(async () => ({ ok: true, changed: false, message: '', undoSteps: 0 }));
    daw.client.recordStart = started;
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => daw.result.current.toggle());
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('a press when the project facts cannot be read starts the take: a failed read claims nothing', async () => {
    const base = createMockApi();
    let fail = false;
    const api = createMockApi({
      bootstrap: async () => {
        if (fail) throw new Error('no answer');
        return { ...(await base.bootstrap()), dawFileLinked: true, dawReachable: true, dawProjectMatches: true };
      },
    } as Partial<NarrationApi>);
    const daw = mount(CONNECTED, api);
    const started = vi.fn(async () => ({ ok: true, changed: false, message: '', undoSteps: 0 }));
    daw.client.recordStart = started;
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    fail = true;
    await act(() => daw.result.current.toggle());
    expect(started).toHaveBeenCalledTimes(1);
  });
});

// #3647: on a slow DAW link the chapter's lane read answers after the timer (or a focus) has asked again.
describe('the lane read on a slow DAW link', () => {
  type Answer = Awaited<ReturnType<NarrationApi['readAloudReaperState']>>;
  const state = (status: 'ready' | 'several_armed' | 'unavailable', message: string): Answer => ({ status, message, playing: false, recording: false });
  const NOT_HERE = state('several_armed', 'Two tracks are armed.');
  const READY = state('ready', 'Ready.');

  async function slowReads() {
    const pending: Array<{ resolve: (answer: Answer) => void; reject: (reason: Error) => void }> = [];
    const api = createMockApi({
      readAloudReaperState: () => new Promise<Answer>((resolve, reject) => pending.push({ resolve, reject })),
    } as Partial<NarrationApi>);
    const daw = mount(CONNECTED, api);
    await waitFor(() => expect(pending.length).toBe(1));
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(pending.length).toBe(2));
    const answer = (index: number, value: Answer | Error) =>
      act(async () => (value instanceof Error ? pending[index]?.reject(value) : pending[index]?.resolve(value)));
    return { daw, answer, shownStatus: () => daw.result.current.dawStatus };
  }

  it('shows an answer although a newer read is already out', async () => {
    const { answer, shownStatus } = await slowReads();
    await answer(0, NOT_HERE);
    expect(shownStatus()).toBe('several_armed');
  });

  it('never lets an older answer, or an older failure, replace a newer one', async () => {
    const { answer, shownStatus } = await slowReads();
    await answer(1, READY);
    expect(shownStatus()).toBe('ready');
    await answer(0, NOT_HERE);
    expect(shownStatus()).toBe('ready');
  });

  it.each([
    ['fails', new Error('the host did not answer')],
    ['is given up on', state('unavailable', 'REAPER is not answering.')],
  ])('keeps what is shown when an older read %s after the DAW has answered another since it was asked', async (_, end) => {
    const { daw, answer, shownStatus } = await slowReads();
    act(() => void window.dispatchEvent(new Event('focus')));
    await answer(0, READY);
    await answer(1, end);
    expect(shownStatus()).toBe('ready');
    expect(daw.notify).not.toHaveBeenCalled();
  });

  it('drops a read asked before a take that answers after it started (#4365)', async () => {
    const { daw, answer, shownStatus } = await slowReads();
    daw.client.recordStart = async () => ({ ok: true, changed: false, message: '', undoSteps: 0 });
    await answer(1, READY);
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    act(() => void window.dispatchEvent(new Event('focus')));
    await act(() => daw.result.current.toggle());
    expect(daw.result.current.recording).toBe(true);
    await answer(2, NOT_HERE);
    expect(shownStatus()).toBe('ready');
  });

  // The timer asks again long before the host gives up, so a give-up is never the newest read's.
  it('says the DAW is quiet when a read is given up on and nothing has answered since it was asked, although a newer read is out', async () => {
    const { answer, shownStatus } = await slowReads();
    await answer(0, state('unavailable', 'REAPER is not answering.'));
    expect(shownStatus()).toBe('unavailable');
  });
});

describe('a take left running with no Booth open: its claim and what was held for it go only when the DAW is known idle (#3770, #3452)', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  type State = 'recording' | 'stopped';
  async function leftRunning() {
    const truth = { state: 'recording' as State };
    // The claim's watch and the hook both listen, so this fake keeps every listener.
    const transports = new Set<(next: { playing: boolean; recording: boolean }) => void>();
    const pictures = new Set<(next: DawCapabilities) => void>();
    const daw = mount(CONNECTED, undefined, {
      client: {
        subscribeTransport: (listener) => (transports.add(listener), () => void transports.delete(listener)),
        subscribeCapabilities: (listener) => (pictures.add(listener), () => void pictures.delete(listener)),
      },
    });
    const say = (picture: DawCapabilities) => act(async () => pictures.forEach((listener) => listener(picture)));
    daw.client.recordStart = async () => ({ ok: true, changed: false, message: '', undoSteps: 0 });
    daw.client.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: truth.state, playPosition: 3 });
    await waitFor(() => expect(daw.result.current.disabled).toBe(false));
    await act(() => daw.result.current.toggle());
    const letGo = vi.fn();
    daw.unmount();
    holdLeftTake(letGo);
    const wait = () => act(() => vi.advanceTimersByTimeAsync(POLL_MS * 2 + 100));
    const stopEvent = () => act(async () => transports.forEach((listener) => listener({ playing: false, recording: false })));
    return { daw, truth, letGo, wait, say, stopEvent };
  }
  const over = (letGo: ReturnType<typeof vi.fn>) => {
    expect(letGo).toHaveBeenCalledTimes(1);
    expect(appTakeChapter()).toBeUndefined();
  };
  const held = (letGo: ReturnType<typeof vi.fn>) => {
    expect(letGo).not.toHaveBeenCalled();
    expect(appTakeChapter()).toBe('c1');
  };

  it('the stop event: the claim at once, what was held on the second idle answer', async () => {
    const left = await leftRunning();
    left.truth.state = 'stopped';
    await left.stopEvent();
    expect(appTakeChapter()).toBeUndefined();
    expect(left.letGo).not.toHaveBeenCalled();
    await left.wait();
    over(left.letGo);
  });

  it('ends while another Booth is open: what was held waits until that one is left too', async () => {
    const left = await leftRunning();
    const next = mount(CONNECTED);
    left.truth.state = 'stopped';
    await left.wait();
    expect(left.letGo).not.toHaveBeenCalled();
    next.unmount();
    await left.wait();
    expect(left.letGo).toHaveBeenCalledTimes(1);
  });

  it('the stop event lost: on the second idle answer', async () => {
    const left = await leftRunning();
    left.truth.state = 'stopped';
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 100));
    held(left.letGo);
    await left.wait();
    over(left.letGo);
  });

  it('quiet, then answering idle: kept while quiet, over once it answers', async () => {
    const left = await leftRunning();
    left.daw.set(refused('not_running'));
    await left.say(refused('not_running'));
    left.truth.state = 'stopped';
    await left.stopEvent();
    await left.wait();
    held(left.letGo);
    left.daw.set(CONNECTED);
    await left.say(CONNECTED);
    expect(appTakeChapter()).toBeUndefined();
    await left.wait();
    over(left.letGo);
  });

  it('quiet, then answering still recording: kept', async () => {
    const left = await leftRunning();
    left.daw.set(refused('not_running'));
    await left.say(refused('not_running'));
    await left.wait();
    left.daw.set(CONNECTED);
    await left.say(CONNECTED);
    await left.wait();
    held(left.letGo);
  });

  it('a newer take pressed while the DAW was being asked: that answer is not about it', async () => {
    const left = await leftRunning();
    let release: () => void = () => {};
    left.daw.reads.hold = new Promise<void>((resolve) => (release = resolve));
    left.truth.state = 'stopped';
    await left.stopEvent();
    left.daw.reads.hold = null;
    const next = mount(CONNECTED);
    next.client.recordStart = async () => ({ ok: true, changed: false, message: '', undoSteps: 0 });
    next.client.projectState = async () => ({ savedAt: null, unsavedChanges: false, playState: 'recording', playPosition: 3 });
    await waitFor(() => expect(next.result.current.disabled).toBe(false));
    await act(() => next.result.current.toggle());
    next.unmount();
    await act(async () => release());
    expect(appTakeChapter()).toBe('c1');
  });

  it('one false idle answer between recording ones: kept', async () => {
    const left = await leftRunning();
    for (let n = 0; n < 2; n += 1) {
      left.truth.state = 'stopped';
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
      left.truth.state = 'recording';
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    }
    held(left.letGo);
  });
});
