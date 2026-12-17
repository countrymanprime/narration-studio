import { render, waitFor } from '@testing-library/react';
import { expect } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { mockDocumentId } from '../../api/mockHost/state';
import { ProjectTrackProviders, useChapterTrackState } from './ChapterTrackState';
import { readTrackCopy } from './trackCopy';

/**
 * The first launch of a project, for a test of the second (#4303): a provider over a mock host on a fast link reads the tracks and the links until their copy is in
 * browser storage, then closes. The test then mounts the screen it checks over a mock host whose tracks read is slow or never answers (`heldTracksMs`), which is what
 * a relaunch on a slow link is, and the page has to paint from the copy.
 */
export async function seedTrackCopy(projectFolder: string, seed: Parameters<typeof createMockApi>[1] = {}): Promise<void> {
  const api = createMockApi({}, seed);
  let done = false;
  function Screen() {
    const state = useChapterTrackState({ items: false });
    done = state.readAt !== null && state.linksReadAt !== null;
    return null;
  }
  const view = render(
    <ApiProvider api={api}>
      <ProjectTrackProviders projectFolder={projectFolder} enabled notify={() => {}} documentId={mockDocumentId}>
        <Screen />
      </ProjectTrackProviders>
    </ApiProvider>,
  );
  await waitFor(() => expect(done).toBe(true));
  // The first read of a launch waits for its stamp, so the copy is written by that read alone.
  await waitFor(() => expect(readTrackCopy(projectFolder, mockDocumentId)?.links?.stamp).toBeTruthy());
  await waitFor(() => expect(readTrackCopy(projectFolder, mockDocumentId)?.tracks?.stamp).toBeTruthy());
  // The provider's unmount writes the copy that is waiting.
  view.unmount();
  const copy = readTrackCopy(projectFolder, mockDocumentId);
  expect(copy?.tracks?.stamp).toBeTruthy();
  expect(copy?.links?.stamp).toBeTruthy();
}

/** The document id the seeded copy belongs to, for the provider of the relaunch. */
export const SEEDED_DOCUMENT_ID = mockDocumentId;
