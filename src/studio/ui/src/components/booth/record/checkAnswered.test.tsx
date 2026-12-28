// @vitest-environment jsdom
// #4045: a Check again is answered only once every read a reason for Record can come from has answered, however long one takes.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import type { DawProjectState } from '../../../api/contracts/daw';
import type { DawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { OverlayProvider } from '../../../overlay/OverlayProvider';
import { createOverlayService } from '../../../overlay/overlayService';
import { dawClientFor } from './fixtures';
import { CHECK_ANSWER_MS, type CheckOutcome, forgetAppTake, POLL_MS, useRecordControl } from './useRecordControl';

vi.mock('../../../api/uiLog', () => ({ logUi: vi.fn() }));

beforeEach(() => {
  forgetAppTake();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wait = <T,>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

async function mount() {
  // The DAW records a take this app did not start, so Record says so; `delay` slows one of the reads.
  const world = { playState: 'recording' as DawProjectState['playState'], project: 0, capabilities: 0, projectFails: false, linkFails: false };
  const daw = dawClientFor('reaper');
  const client: DawClient = {
    ...daw,
    capabilities: () => daw.capabilities().then((c) => wait(world.capabilities, c)),
    projectState: () =>
      wait(world.project, { savedAt: null, unsavedChanges: false, playState: world.playState, playPosition: 3 }).then((state) => {
        if (world.projectFails) throw new Error('the DAW did not answer');
        return state;
      }),
  };
  const api = createMockApi({
    bootstrap: async () => {
      if (world.linkFails) throw new Error('the host did not answer');
      return createMockApi().bootstrap();
    },
    // As the host answers: a DAW that records says so to the lane read too.
    readAloudReaperState: async () => {
      const on = world.playState === 'recording';
      return { status: on ? 'recording_elsewhere' : 'not_armed', message: '', trackGuid: '{T}', armedCount: 1, playing: on, recording: on };
    },
  });
  const overlay = createOverlayService();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api}>
      <PortOverrides clients={{ daw: client }}>
        <OverlayProvider service={overlay}>{children}</OverlayProvider>
      </PortOverrides>
    </ApiProvider>
  );
  const view = renderHook(() => useRecordControl({ chapterId: 'c1', notify: vi.fn(), onBlocked: vi.fn(), onStopped: vi.fn() }), { wrapper });
  await waitFor(() => expect(view.result.current.reason).toContain('already recording'));
  const check = () => {
    const out: { answered?: CheckOutcome } = {};
    act(() => void view.result.current.checkAnswered().then((answered) => (out.answered = answered)));
    return out;
  };
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  return { view, world, check, pass };
}

describe('a Check again', () => {
  it('waits for a slow project read, so the reason it answers with is the DAW’s word now', async () => {
    const { view, world, check, pass } = await mount();
    world.playState = 'stopped';
    world.project = 3_000;
    const out = check();
    await pass(1_000);
    expect(out.answered).toBeUndefined();
    await pass(2_500);
    expect(out.answered).toBe('read');
    expect(view.result.current.reason).toBe('');
  });

  it('is answered when a read takes longer than the pace the timer reads at', async () => {
    const { view, world, check, pass } = await mount();
    world.playState = 'stopped';
    world.capabilities = POLL_MS * 2;
    const out = check();
    await pass(POLL_MS * 2 + 1_000);
    expect(out.answered).toBe('read');
    expect(view.result.current.reason).toBe('');
  });

  it('says it has no answer after a while, and can be asked again', async () => {
    const { world, check, pass } = await mount();
    world.project = CHECK_ANSWER_MS * 3;
    const out = check();
    await pass(CHECK_ANSWER_MS + 500);
    expect(out.answered).toBe('late');
    world.project = 0;
    const again = check();
    await pass(500);
    expect(again.answered).toBe('read');
  });

  it('says it failed when the project could not be read', async () => {
    const { world, check, pass } = await mount();
    world.projectFails = true;
    world.project = 3_000;
    const out = check();
    await pass(1_000);
    expect(out.answered).toBeUndefined();
    await pass(2_500);
    expect(out.answered).toBe('failed');
  });

  it('says it failed when the link facts could not be read', async () => {
    const { world, check, pass } = await mount();
    world.linkFails = true;
    const out = check();
    await pass(500);
    expect(out.answered).toBe('failed');
  });
});
