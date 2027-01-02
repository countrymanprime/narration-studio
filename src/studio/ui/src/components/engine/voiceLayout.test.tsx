// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { failTwiceMore, fakeClock } from '../../fixtures/toasts';
import { overlay } from '../../overlay/overlayService';
import { projectStorageKey } from '../../projectFolder';
import { LayoutToggle } from './VoicesCard';
import { useVoiceLayout, useVoiceSetup, VOICE_LAYOUT_KEY, VoiceSetupProvider, type ShownLayout } from './voiceLayout';

const FOLDER = 'C:/Projects/Alice';
const KEY = projectStorageKey(VOICE_LAYOUT_KEY, FOLDER);

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

/** Every layout and held flag a screen was drawn with, in order. */
function mount(api: ReturnType<typeof createMockApi>) {
  const toast = vi.spyOn(overlay, 'toast');
  const dismiss = vi.spyOn(overlay, 'dismissTopic');
  const seen: Array<{ layout: ShownLayout; held: boolean }> = [];
  function Screen() {
    const layout = useVoiceLayout();
    const { held } = useVoiceSetup();
    seen.push({ layout, held });
    return null;
  }
  render(
    <ApiProvider api={api}>
      <VoiceSetupProvider projectFolder={FOLDER}>
        <Screen />
      </VoiceSetupProvider>
    </ApiProvider>,
  );
  return { seen, toast, dismiss, last: () => seen.at(-1)! };
}

const host = () => createMockApi({}, { voiceFolders: true });

describe('the layout before the host answers (#3295)', () => {
  it('is unknown and held while a project never seen is read, then is what the host said and is remembered', async () => {
    const run = mount(host());
    expect(run.seen[0]).toEqual({ layout: 'unknown', held: true });
    await waitFor(() => expect(run.last()).toEqual({ layout: 'folders', held: false }));
    expect(run.seen.map((draw) => draw.layout)).not.toContain('flat');
    expect(window.localStorage.getItem(KEY)).toBe('folders');
  });

  it('is what the project last answered with while it is read', () => {
    window.localStorage.setItem(KEY, 'folders');
    const api = host();
    api.voiceTracksGet = () => new Promise(() => {});
    expect(mount(api).last()).toEqual({ layout: 'folders', held: false });
  });

  it('ignores a stored value that names no layout', () => {
    window.localStorage.setItem(KEY, 'sideways');
    const api = host();
    api.voiceTracksGet = () => new Promise(() => {});
    expect(mount(api).last()).toEqual({ layout: 'unknown', held: true });
  });

  it('is unknown and not held when the read fails, remembered or not, read again by itself and said with no button if it keeps failing', async () => {
    window.localStorage.setItem(KEY, 'folders');
    const api = host();
    const read = api.voiceTracksGet.bind(api);
    let fail = true;
    api.voiceTracksGet = async () => {
      if (fail) throw new Error('the file is unreadable');
      return read();
    };
    fakeClock();
    const run = mount(api);
    await waitFor(() => expect(run.last()).toEqual({ layout: 'unknown', held: false }));
    expect(run.toast).not.toHaveBeenCalled();
    await failTwiceMore();
    expect(run.toast.mock.calls.map(([message]) => message)).toEqual([
      'The voice setup could not be read. The app keeps trying. Reason: the file is unreadable',
    ]);
    const [, options] = run.toast.mock.calls[0]!;
    expect(options).toMatchObject({ tone: 'error' });
    expect(options!.action).toBeUndefined();
    // The next read of its own works and takes the message down.
    fail = false;
    run.dismiss.mockClear();
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    await waitFor(() => expect(run.last()).toEqual({ layout: 'folders', held: false }));
    expect(run.dismiss).toHaveBeenCalledWith(options!.topic);
  });
});

describe('the Layout switch before the host answers (#3295)', () => {
  const draw = (api: ReturnType<typeof createMockApi>, onLayout = vi.fn()) => {
    render(
      <ApiProvider api={api}>
        <VoiceSetupProvider projectFolder={FOLDER}>
          <LayoutToggle layout="flat" onLayout={onLayout} help={false} />
        </VoiceSetupProvider>
      </ApiProvider>,
    );
    return onLayout;
  };
  const chosen = () => screen.queryAllByRole('button', { pressed: true });

  it('shows neither layout as chosen and saves nothing, even with a remembered layout, until the read answers', async () => {
    window.localStorage.setItem(KEY, 'folders');
    const api = host();
    api.voiceTracksGet = () => new Promise(() => {});
    const onLayout = draw(api);
    expect(chosen()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Voice folders' }));
    expect(onLayout).not.toHaveBeenCalled();
  });

  it('shows the layout once the read answered', async () => {
    draw(host());
    await waitFor(() => expect(chosen()).toHaveLength(1));
  });
});
