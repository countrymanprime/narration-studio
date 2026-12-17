// @vitest-environment jsdom
// The host kept answering the links for another document (three refusals in a row): the links are unknown, which is not "none linked" (#4303).
// One state, `ChapterLinks.unreadable` with LINKS_UNREADABLE as its error, and every screen reads it from there.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { summarizeTracks } from '../../api/chapterTrackSummary';
import { createMockApi } from '../../api/mockApi';
import { WIRE_TRACKS_PROJECT } from '../../api/mockFixtures';
import type { createMockApi as MockApiFactory } from '../../api/mockApi';
import { LINKS_UNREADABLE } from '../chapterTracks/chapterLink';
import { ProjectTrackProviders } from '../chapterTracks/ChapterTrackState';
import { ChapterLinksTable } from './ChapterLinksTable';
import { DawToolsMenu } from './DawToolsMenu';
import { LinkChaptersDialog } from './LinkChaptersDialog';
import { LINKS_UNREAD, READING_TRACKS } from './destination';
import { dawToolGate, DAW_TOOLS } from './dawTools';
import { useChapterLinks, type ChapterLinks } from './useChapterLinks';
import { useDawToolsSource, type DawToolsSource } from './useDawToolsSource';

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function refusingApi() {
  const api = createMockApi({}, { voiceFolders: true });
  const real = api.chapterTrackMapList.bind(api);
  const host = { id: 'doc-OLD' };
  api.chapterTrackMapList = async () => ({ ...(await real()), documentId: host.id });
  return { api, host };
}

function mount(api: ReturnType<typeof MockApiFactory>, children: React.ReactNode) {
  return render(
    <ApiProvider api={api}>
      <ProjectTrackProviders projectFolder="C:/Projects/Alice" enabled notify={() => {}} documentId="doc-NEW">
        <MemoryRouter>{children}</MemoryRouter>
      </ProjectTrackProviders>
    </ApiProvider>,
  );
}

const refuse = () => act(async () => vi.advanceTimersByTimeAsync(120_000));

describe('links the host refused to answer', () => {
  it('useChapterLinks exposes them as unreadable with the shared sentence, and an accepted answer clears it', async () => {
    const { api, host } = refusingApi();
    const seen: { current?: ChapterLinks } = {};
    function Probe() {
      seen.current = useChapterLinks(summarizeTracks(WIRE_TRACKS_PROJECT.tracks), 0, () => {});
      return null;
    }
    mount(api, <Probe />);
    await refuse();
    expect(seen.current?.pending).toBe(false);
    expect(seen.current?.unreadable).toBe(true);
    expect(seen.current?.error).toBe(LINKS_UNREADABLE);
    host.id = 'doc-NEW';
    await refuse();
    expect(seen.current?.unreadable).toBe(false);
    expect(seen.current?.error).toBe('');
  });

  it('the DAW tools source says so, with no prefix, and counts no linked chapters', async () => {
    const { api } = refusingApi();
    const seen: { current?: DawToolsSource } = {};
    function Probe() {
      seen.current = useDawToolsSource(1);
      return null;
    }
    mount(api, <Probe />);
    await refuse();
    expect(seen.current?.dawOff).toBe(LINKS_UNREADABLE);
    const tool = DAW_TOOLS.find((candidate) => candidate.group === 'structure')!;
    const gate = dawToolGate(tool, {
      forAudacity: false,
      trackCount: 3,
      chapterCount: 2,
      dawOff: seen.current!.dawOff,
      wrongProject: seen.current!.wrongProject,
      linkedChapterCount: seen.current!.linkedChapterCount,
      linksPending: seen.current!.links.pending,
    });
    expect(gate.available).toBe(false);
    expect(gate.message).toBe(LINKS_UNREADABLE);
    expect(gate.message).not.toContain('No chapter is linked');
  });

  it('the Chapter links table draws no row as unlinked and offers no create, and says the links could not be read', async () => {
    const { api } = refusingApi();
    function Table() {
      const links = useChapterLinks(summarizeTracks(WIRE_TRACKS_PROJECT.tracks), 0, () => {});
      return <ChapterLinksTable links={links} notify={() => {}} />;
    }
    mount(api, <Table />);
    await refuse();
    expect(screen.getByRole('alert').textContent).toBe(LINKS_UNREADABLE);
    expect(screen.queryByText('Choose a track')).toBeNull();
    expect(screen.queryByText('Choose a folder')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Create a (track|folder) for/ })).toBeNull();
    expect(screen.queryByText('No chapters to link yet.')).toBeNull();
    await waitFor(() => expect(screen.queryAllByRole('row')).toHaveLength(1));
  });

  it('the grid layout gates every link-dependent tool with the unreadable sentence, as the menu does', async () => {
    const { api } = refusingApi();
    function Grid() {
      const links = useChapterLinks(summarizeTracks(WIRE_TRACKS_PROJECT.tracks), 0, () => {});
      return <DawToolsMenu label="REAPER tools" groups={['map', 'structure']} links={links} forAudacity={false} layout="grid" />;
    }
    mount(api, <Grid />);
    await refuse();
    for (const id of ['link-chapters', 'render-config', 'create-regions']) {
      const button = document.querySelector<HTMLButtonElement>(`[data-daw-tool="${id}"]`)!;
      expect(button, id).toBeTruthy();
      expect(button.getAttribute('aria-disabled') === 'true' || button.disabled, id).toBe(true);
      expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent, id).toBe(LINKS_UNREADABLE);
    }
  });

  it('the Link chapters pickers give the unreadable reason, not the waiting placeholder', async () => {
    const { api } = refusingApi();
    function Dialog() {
      const links = useChapterLinks(summarizeTracks(WIRE_TRACKS_PROJECT.tracks), 0, () => {});
      return <LinkChaptersDialog links={links} onClose={() => {}} />;
    }
    mount(api, <Dialog />);
    await refuse();
    const pickers = screen.getAllByRole('combobox');
    expect(pickers.length).toBeGreaterThan(0);
    for (const picker of pickers) {
      expect(picker.getAttribute('title')).toBe(LINKS_UNREAD);
      expect(picker.getAttribute('title')).not.toBe(READING_TRACKS);
      // The picker column is 13rem (MAPPING_COLUMNS). Measured in the visual review at 960 and 1100 px, it shows 21 characters of the 36-character sentence
      // ("The chapter links co…"): the placeholder has to fit that, and the sentence itself stays in the Failed line above the list.
      expect(picker.getAttribute('title')?.length).toBeLessThanOrEqual(21);
    }
    expect(screen.getByText(LINKS_UNREADABLE)).toBeTruthy();
  });
});
