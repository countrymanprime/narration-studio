// @vitest-environment jsdom
// What each surface does while the project's voice setup is not read (#3295): the shared chapter state says nothing about links, Chapter links
// waits or keeps Create off, and a layout changed here is the one the next launch remembers.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { mockDocumentId } from '../../api/mockHost/state';
import { WIRE_CHAPTERS, WIRE_TRACKS_PROJECT } from '../../api/mockFixtures';
import { summarizeTracks } from '../../api/chapterTrackSummary';
import { projectStorageKey } from '../../projectFolder';
import { chapterName } from '../../chapterName';
import { StudioProvider } from '../../studio/StudioProvider';
import { ProjectTrackProviders, useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { ChapterLinksTable } from './ChapterLinksTable';
import { CREATE_OFF_UNREAD, READING_TRACKS } from './destination';
import { EnginePanel, type EngineLinkState } from './EnginePanel';
import { resetChapterTrackCreateGuard, useChapterLinks } from './useChapterLinks';
import { useVoiceLayout, useVoiceSetup, VOICE_LAYOUT_KEY, VoiceSetupProvider } from './voiceLayout';
import type { ReactNode } from 'react';

const FOLDER = 'C:/Projects/Alice';
const KEY = projectStorageKey(VOICE_LAYOUT_KEY, FOLDER);

const LINKED: EngineLinkState = {
  dawFileLinked: true,
  dawReachable: false,
  dawProjectMatches: false,
  checkedAt: null,
  onCheckAgain: () => {},
  onLinkDawFile: () => {},
  linkingDawFile: false,
};

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  resetChapterTrackCreateGuard();
});

const host = () => createMockApi({}, { voiceFolders: true });

const inProject = (api: ReturnType<typeof createMockApi>, children: ReactNode) =>
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <StudioProvider>
          <ProjectTrackProviders projectFolder={FOLDER} enabled notify={vi.fn()} documentId={mockDocumentId}>
            {children}
          </ProjectTrackProviders>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );

/** A host whose first voice setup read answers when the test says. */
function heldRead() {
  const api = host();
  const read = api.voiceTracksGet.bind(api);
  let release: () => void = () => {};
  const out = new Promise<void>((resolve) => (release = resolve));
  api.voiceTracksGet = async () => {
    await out;
    return read();
  };
  return { api, release: () => release() };
}

describe('the chapter state while a project never seen reads its voice setup', () => {
  it('says nothing about links, then says them in the project’s noun', async () => {
    const { api, release } = heldRead();
    await api.chapterTrackSet(WIRE_CHAPTERS[0]!.id, WIRE_TRACKS_PROJECT.tracks[0]!.guid);
    const links = vi.spyOn(api, 'chapterTrackMapList');
    const seen = { mappings: 0, readAt: null as number | null, layout: '' };
    function Screen() {
      const state = useChapterTrackState({ items: false });
      seen.mappings = state.mappings.length;
      seen.readAt = state.linksReadAt;
      seen.layout = useVoiceLayout();
      return null;
    }
    inProject(api, <Screen />);
    await waitFor(() => expect(links).toHaveBeenCalled());
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(seen).toEqual({ mappings: 0, readAt: null, layout: 'unknown' });
    release();
    await waitFor(() => expect(seen.layout).toBe('folders'));
    await waitFor(() => expect(seen.mappings).toBeGreaterThan(0));
  });
});

function Table() {
  const links = useChapterLinks(summarizeTracks(WIRE_TRACKS_PROJECT.tracks), 0, () => {}, null);
  return <ChapterLinksTable links={links} notify={vi.fn()} />;
}

const createButton = () => screen.findByRole('button', { name: new RegExp(`^Create a .+ for ${chapterName(WIRE_CHAPTERS[0]!, 'short')}$`) });

async function expectOff(api: ReturnType<typeof createMockApi>, why: string) {
  const create = vi.spyOn(api, 'chapterTrackCreate');
  const button = await createButton();
  await waitFor(() => expect(button.getAttribute('aria-disabled')).toBe('true'));
  await userEvent.click(button);
  // The reason is the button's description, as a screen reader gets it.
  await waitFor(() => expect(button.getAttribute('aria-description')).toBe(why));
  expect(create).not.toHaveBeenCalled();
}

describe('Create on a Chapter links row', () => {
  it('is off, and makes nothing, while the read is out with a remembered layout', async () => {
    window.localStorage.setItem(KEY, 'folders');
    const { api } = heldRead();
    inProject(api, <Table />);
    await expectOff(api, READING_TRACKS);
  });

  it('is off, and makes nothing, after the read failed', async () => {
    const api = host();
    api.voiceTracksGet = async () => Promise.reject(new Error('unreadable'));
    inProject(api, <Table />);
    await expectOff(api, CREATE_OFF_UNREAD);
  });
});

describe('a layout changed here', () => {
  it('is the one remembered at the next launch, even when a newer save is out', async () => {
    const api = createMockApi();
    let setup!: ReturnType<typeof useVoiceSetup>;
    function Probe() {
      setup = useVoiceSetup();
      return null;
    }
    render(
      <ApiProvider api={api}>
        <VoiceSetupProvider projectFolder={FOLDER}>
          <Probe />
        </VoiceSetupProvider>
      </ApiProvider>,
    );
    await waitFor(() => expect(window.localStorage.getItem(KEY)).toBe('flat'));
    const saved = setup.beginSave();
    setup.beginSave();
    act(() => saved.confirm({ ...setup.setup, layout: 'folders' }));
    expect(window.localStorage.getItem(KEY)).toBe('folders');
  });
});

describe('the Chapter links card while the first read is out', () => {
  it('says it is reading rather than stand empty', async () => {
    const { api } = heldRead();
    inProject(api, <EnginePanel open onClose={() => {}} notify={() => {}} link={LINKED} onOpenRecordingSettings={() => {}} />);
    const card = (await screen.findByRole('heading', { name: 'Chapter links' })).closest('section') as HTMLElement;
    expect(await within(card).findByText(READING_TRACKS)).toBeTruthy();
  });
});
