// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { chaptersOf } from '../../../api/chaptersOf';
import { createMockApi } from '../../../api/mockApi';
import { createJournal } from '../../../studio/journal/createJournal';
import { StudioProvider } from '../../../studio/StudioProvider';
import * as shared from '../../../studio/useChapters';
import { useRecordedThrough } from './useRecordedThrough';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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

  it('drops an answer for a chapter it has since left', async () => {
    const { chapters } = await createMockApi().manuscriptChapters();
    const [first, second] = chapters;
    const list = [
      { ...first!, recordedSeconds: 10 },
      { ...second!, recordedSeconds: 25 },
    ];
    // The shared read, held so the test answers each call when it chooses.
    const answers: ((list: typeof chapters) => void)[] = [];
    const read = () => new Promise<typeof chapters>((resolve) => void answers.push(resolve));
    let listChanged = () => {};
    vi.spyOn(shared, 'useReadChapters').mockReturnValue(read);
    vi.spyOn(shared, 'useOnChapterListChange').mockImplementation((onChange) => void (listChanged = onChange));
    function Probe({ id }: { id: string }) {
      return <p>{useRecordedThrough(id, false).chapter?.recordedSeconds ?? 'none'}</p>;
    }
    const view = render(<Probe id={first!.id} />);
    await act(async () => answers[0]!(list));
    act(() => listChanged());
    view.rerender(<Probe id={second!.id} />);
    await act(async () => answers[2]!(list));
    // The follow read of the first chapter answers last.
    await act(async () => answers[1]!(list));
    expect(screen.getByText('25')).toBeTruthy();
  });
});
