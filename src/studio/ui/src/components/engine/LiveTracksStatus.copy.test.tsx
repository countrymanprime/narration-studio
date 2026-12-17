// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { mockDocumentId } from '../../api/mockHost/state';
import { TooltipProvider } from '../primitives/Tooltip';
import { ProjectTrackProviders, useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { seedTrackCopy } from '../chapterTracks/seedTrackCopy';
import { LiveTracksStatus } from './LiveTracksStatus';

vi.mock('../../hooks/useToasts', () => ({ useToasts: () => ({ notify: vi.fn() }) }));

const FOLDER = 'C:/Projects/Alice';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

function Line() {
  const state = useChapterTrackState({ items: false });
  return <LiveTracksStatus live={state.live} />;
}

function relaunch(api: ReturnType<typeof createMockApi>) {
  return render(
    <ApiProvider api={api}>
      <TooltipProvider>
        <ProjectTrackProviders projectFolder={FOLDER} enabled notify={() => {}} documentId={mockDocumentId}>
          <Line />
        </ProjectTrackProviders>
      </TooltipProvider>
    </ApiProvider>,
  );
}

// The line the narrator reads on a relaunch with the host's tracks read not answered (#4303).
describe('the status line on a relaunch from the copy', () => {
  it('says "Last read … · refreshing" while the tracks read is held and the stamp says the tracks changed, never REAPER now', async () => {
    await seedTrackCopy(FOLDER);
    const api = createMockApi({}, { heldTracksMs: Infinity });
    const real = api.tracksStamp.bind(api);
    api.tracksStamp = async () => ({ ...(await real()), saved: 'moved-on' });
    relaunch(api);
    await waitFor(() => expect(screen.getByText(/^Last read .* · refreshing$/)).toBeTruthy());
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.getByText(/^Last read .* · refreshing$/)).toBeTruthy();
    expect(screen.queryByText(/^REAPER now/)).toBeNull();
  });

  it('says "Unchanged since the last read <age>" (or the saved project) once the stamp proved both parts unchanged, never REAPER now', async () => {
    await seedTrackCopy(FOLDER);
    const api = createMockApi({}, { heldTracksMs: Infinity });
    relaunch(api);
    await waitFor(() => expect(screen.getByText(/^(Unchanged since the last read|Saved project · read) /)).toBeTruthy());
    // The copy was read a moment ago in this test, so the age is small, and it is the read's, whatever the check's own time is.
    expect(screen.getByText(/^(Unchanged since the last read|Saved project · read) \d+ s ago$/)).toBeTruthy();
    expect(screen.queryByText(/^REAPER now/)).toBeNull();
  });
});
