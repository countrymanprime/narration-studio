// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { projectStorageKey } from '../../projectFolder';
import { useVoiceLayout, useVoiceSetup, VOICE_LAYOUT_KEY, VoiceSetupProvider, type ShownLayout } from './voiceLayout';

const FOLDER = 'C:/Projects/Alice';
const KEY = projectStorageKey(VOICE_LAYOUT_KEY, FOLDER);

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

/** Every layout and held flag a screen was drawn with, in order. */
function mount(api: ReturnType<typeof createMockApi>, notify = vi.fn()) {
  const seen: Array<{ layout: ShownLayout; held: boolean }> = [];
  function Screen() {
    const layout = useVoiceLayout();
    const { held } = useVoiceSetup();
    seen.push({ layout, held });
    return null;
  }
  render(
    <ApiProvider api={api}>
      <VoiceSetupProvider projectFolder={FOLDER} notify={notify}>
        <Screen />
      </VoiceSetupProvider>
    </ApiProvider>,
  );
  return { seen, notify, last: () => seen.at(-1)! };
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

  it('is unknown and not held when the read fails, remembered or not, with one toast that offers Retry', async () => {
    window.localStorage.setItem(KEY, 'folders');
    const api = host();
    api.voiceTracksGet = async () => {
      throw new Error('the file is unreadable');
    };
    const run = mount(api);
    await waitFor(() => expect(run.last()).toEqual({ layout: 'unknown', held: false }));
    expect(run.notify.mock.calls.map(([message]) => message)).toEqual(['The project’s voice setup could not be read: the file is unreadable.']);
    expect(run.notify.mock.calls[0]![2]).toMatchObject({ label: 'Retry' });
  });
});
