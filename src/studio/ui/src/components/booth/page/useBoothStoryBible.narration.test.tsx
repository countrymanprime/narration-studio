// @vitest-environment jsdom
// The toast of a plain line set to narration comes once the cues are read again, so the chip is gone when the keyboard is placed (#4257).
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { NARRATION_PICK } from '../../../api/contracts/storyBible';
import { createMockApi } from '../../../api/mockApi';
import { overlay } from '../../../overlay/overlayService';
import { useBoothStoryBible } from './useBoothStoryBible';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('setting a plain line to narration in the Booth', () => {
  it('offers its Undo only after the slow read of the cues has answered', async () => {
    const api = createMockApi();
    const offered = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { result } = renderHook(() => useBoothStoryBible(), { wrapper: ({ children }) => <ApiProvider api={api}>{children}</ApiProvider> });
    await waitFor(() => expect(result.current.cues).toBeDefined());
    const real = api.guideDialogueCues.bind(api);
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    vi.spyOn(api, 'guideDialogueCues').mockImplementation(async () => {
      await held;
      return real();
    });
    let done!: Promise<void>;
    act(() => void (done = result.current.correctCue('cue-1', NARRATION_PICK)));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(offered).not.toHaveBeenCalled();
    await act(async () => {
      answer();
      await done;
    });
    expect(offered).toHaveBeenCalledWith('Set to narration.', expect.any(Function), expect.anything());
  });
});
