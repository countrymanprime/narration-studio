// @vitest-environment jsdom
// Issue #4045, the Editing page's failures: each is one toast and nothing added to the page; where a control or a list has nothing to show
// it says why on itself, and a press that fails again is answered.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_CHAPTERS } from '../../api/mockFixtures';
import { overlay } from '../../overlay/overlayService';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { TooltipProvider } from '../primitives/Tooltip';
import { BackupsInspector } from './backups/BackupsInspector';
import { useBackupSettings } from './backups/useBackupSettings';
import { EditingCheckPanel } from './EditingCheckPanel';

let toast: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  toast = vi.spyOn(overlay, 'toast');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The app's own two reads again (2 s, then 10 s), after which a failure is said. */
const readTwiceMore = async () => {
  for (const wait of [2000, 10_000]) await act(() => vi.advanceTimersByTimeAsync(wait));
};
const said = (text: string) => toast.mock.calls.filter((call: unknown[]) => String(call[0]).includes(text));

describe('the backup settings', () => {
  it('that cannot be read keep both boxes on the page, off, and are read again by the app, which says so with no button', async () => {
    let fail = true;
    const real = createMockApi();
    function Host() {
      const settings = useBackupSettings();
      return <BackupsInspector settings={settings} gate={{ ok: true }} backup={null} chapterName="One" total={60} onRestore={() => {}} />;
    }
    render(
      <ApiProvider
        api={{
          ...real,
          settingsForScope: async (scope) => {
            if (fail) throw new Error('The settings file cannot be opened.');
            return real.settingsForScope(scope);
          },
        }}
      >
        <TooltipProvider>
          <Host />
        </TooltipProvider>
      </ApiProvider>,
    );
    const boxes = () => screen.getAllByRole('textbox') as HTMLInputElement[];
    expect(boxes()).toHaveLength(2);
    await act(async () => {});
    expect(boxes().every((box) => box.disabled && box.value === '')).toBe(true);
    await readTwiceMore();
    expect(said('cannot be opened')).toHaveLength(1);
    expect(said('cannot be opened')[0]![1]).not.toHaveProperty('action');
    fail = false;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    await waitFor(() => expect(boxes().every((box) => !box.disabled && box.value !== '')).toBe(true));
  });
});

describe('the editing check’s last result', () => {
  it('that cannot be read is a line with Retry, whose failed press is said at once, never an empty result', async () => {
    let fail = true;
    const real = createMockApi();
    const api = {
      ...real,
      stageRecommendations: async () => ({ ...(await real.stageRecommendations()), chapters: [] }),
      editingCandidates: async (chapterId: string) => {
        if (fail) throw new Error('The findings file is locked.');
        return real.editingCandidates(chapterId);
      },
    };
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
            <TooltipProvider>
              <EditingCheckPanel chapter={WIRE_CHAPTERS[6]!} notify={vi.fn()} close={() => {}} />
            </TooltipProvider>
          </ChapterTrackStateProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText('The last check could not be read.')).toBeTruthy();
    expect(screen.queryByText('No candidates from the last scan.')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    const retry = screen.getByRole('button', { name: 'Retry' });
    retry.focus();
    fireEvent.click(retry);
    // Failed again: said, and the button is still there with the keyboard.
    await waitFor(() => expect(said('The findings file is locked.')).toHaveLength(1));
    expect(said('The findings file is locked.')[0]![1]).not.toHaveProperty('action');
    expect(document.activeElement).toBe(retry);
    fail = false;
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByText('The last check could not be read.')).toBeNull());
  });
});
