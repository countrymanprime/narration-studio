// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/ApiContext';
import { createMockApi } from '../api/mockApi';
import { createJournal } from './journal/createJournal';
import { StudioProvider } from './StudioProvider';
import { useChapters, useOnChapterListChange } from './useChapters';

afterEach(cleanup);

describe('useOnChapterListChange (#4720, #3848)', () => {
  it('runs when the shared list is read again, and not for the list it was mounted on', async () => {
    const api = createMockApi();
    const onChange = vi.fn();
    let renders = 0;
    function Follower() {
      renders += 1;
      useOnChapterListChange(onChange);
      return null;
    }
    function Reader() {
      return <p>{useChapters().chapters?.length ?? 'none'}</p>;
    }
    const view = render(
      <ApiProvider api={api}>
        <StudioProvider journal={createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' })}>
          <Reader />
          <Follower />
        </StudioProvider>
      </ApiProvider>,
    );
    await waitFor(() => expect(view.container.textContent).not.toBe('none'));
    const before = { calls: onChange.mock.calls.length, renders };
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(onChange.mock.calls.length).toBeGreaterThan(before.calls));
    // The page that follows draws nothing of its own for it.
    expect(renders).toBe(before.renders);
  });
});
