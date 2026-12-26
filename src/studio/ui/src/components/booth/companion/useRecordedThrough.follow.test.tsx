// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { chaptersOf } from '../../../api/chaptersOf';
import { createMockApi } from '../../../api/mockApi';
import { createJournal } from '../../../studio/journal/createJournal';
import { StudioProvider } from '../../../studio/StudioProvider';
import { useRecordedThrough } from './useRecordedThrough';

afterEach(cleanup);

// #3848: audio saved or deleted while the Companion sits open shows when the window gains the focus.
describe('the Companion follows the shared chapter list', () => {
  it('shows the new recorded length without a take ending', async () => {
    const api = createMockApi();
    const { chapters } = await api.manuscriptChapters();
    const at = (seconds: number) => chaptersOf(chapters.map((c, i) => (i === 0 ? { ...c, recordedSeconds: seconds } : c)));
    const list = vi.spyOn(api, 'manuscriptChapters').mockResolvedValue(at(10));
    function Probe() {
      return <p>{useRecordedThrough(chapters[0]!.id, false).chapter?.recordedSeconds ?? 'none'}</p>;
    }
    render(
      <ApiProvider api={api}>
        <StudioProvider journal={createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' })}>
          <Probe />
        </StudioProvider>
      </ApiProvider>,
    );
    expect(await screen.findByText('10')).toBeTruthy();
    list.mockResolvedValue(at(25));
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(screen.getByText('25')).toBeTruthy());
  });
});
