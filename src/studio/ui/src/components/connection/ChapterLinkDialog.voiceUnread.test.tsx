// @vitest-environment jsdom
// The link dialog while the project's voice setup is not known (#3295): it names neither a track nor a folder, Create is off with why, linking
// stays possible, and Retry reads the setup again, after which the project's own noun comes back.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { mockDocumentId } from '../../api/mockHost/state';
import { WIRE_CHAPTERS } from '../../api/mockFixtures';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import { ProjectTrackProviders } from '../chapterTracks/ChapterTrackState';
import { CREATE_OFF_UNREAD } from '../engine/destination';
import { ChapterLinkDialog } from './ChapterLinkDialog';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

const open = (api: ReturnType<typeof createMockApi>) =>
  render(
    <ApiProvider api={api}>
      <OverlayProvider>
        <ProjectTrackProviders projectFolder="C:/Projects/Alice" enabled notify={vi.fn()} documentId={mockDocumentId}>
          <ChapterLinkDialog
            chapterId={WIRE_CHAPTERS[0]!.id}
            chapterName="Chapter 1"
            sentence="No audio yet."
            dawName="REAPER"
            onLinked={vi.fn()}
            onClose={vi.fn()}
          />
        </ProjectTrackProviders>
      </OverlayProvider>
    </ApiProvider>,
  );

describe('the link dialog with an unread voice setup', () => {
  it('does not open until the layout is known, so its words never change under the narrator', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const read = api.voiceTracksGet.bind(api);
    let answer: () => void = () => {};
    api.voiceTracksGet = () => new Promise((resolve) => (answer = () => void read().then(resolve)));
    open(api);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('dialog')).toBeNull();
    answer();
    await screen.findByRole('dialog', { name: 'Chapter 1 is not linked to a folder' });
  });

  it('turns Create off with why, offers Retry, and takes the project’s noun once the read answers', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const read = api.voiceTracksGet.bind(api);
    let fail = true;
    api.voiceTracksGet = async () => {
      if (fail) throw new Error('the file is unreadable');
      return read();
    };
    const create = vi.spyOn(api, 'chapterTrackCreate');
    open(api);
    await screen.findByText('The voice setup could not be read.');
    expect(screen.getByRole('dialog', { name: 'Chapter 1 is not linked yet' })).toBeTruthy();
    const off = await screen.findByRole('button', { name: 'Create a new track or folder' });
    expect(off.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(off);
    expect(create).not.toHaveBeenCalled();
    await userEvent.hover(off);
    expect((await screen.findAllByText(CREATE_OFF_UNREAD)).length).toBeGreaterThan(0);

    fail = false;
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Retry' }));
    await screen.findByRole('dialog', { name: 'Chapter 1 is not linked to a folder' });
    // The keyboard is on the picker, not left on the dialog.
    await waitFor(() => expect(document.activeElement?.closest('[role="dialog"] [data-unread-line]')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Folder for Chapter 1/ })));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create a new folder' }).getAttribute('aria-disabled')).not.toBe('true'));
    expect(screen.queryByText('The voice setup could not be read.')).toBeNull();
  });
});
