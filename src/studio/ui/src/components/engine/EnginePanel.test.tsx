// @vitest-environment jsdom
import { StudioProvider } from '../../studio/StudioProvider';
import { failTwiceMore, fakeClock, clearToasts, findToast, toastTexts } from '../../fixtures/toasts';
import { QUIET_MS } from '../../quietWindow';
import { TRACKS_READ_TOPIC } from './useLiveTracks';
import { ChapterTrackStateProvider, useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { overlay } from '../../overlay/overlayService';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnginePanel, type EngineLinkState } from './EnginePanel';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_CHAPTERS, WIRE_TRACKS_PROJECT, wireLink } from '../../api/mockFixtures';
import { SEEDED_DOCUMENT_ID, seedTrackCopy } from '../chapterTracks/seedTrackCopy';
import { UNPLAYABLE } from './ChapterLinksTable';
import type { NarrationApi } from '../../types';
import type { Track, TracksLive } from '../../api/contracts/tracks';
import { chaptersOf } from '../../api/chaptersOf';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const LINKED: EngineLinkState = {
  dawFileLinked: true,
  dawReachable: false,
  dawProjectMatches: false,
  checkedAt: null,
  onCheckAgain: () => {},
  onLinkDawFile: () => {},
  linkingDawFile: false,
};

function renderPanel(
  overrides: Partial<NarrationApi> = {},
  initial: Parameters<typeof createMockApi>[1] = {},
  link: Partial<EngineLinkState> = {},
  onOpenRecordingSettings: () => void = () => {},
) {
  const api = createMockApi(overrides, initial);
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        {/* The app's store, as App mounts it: the chapter list is its slot, read again on a job end and when the window is used again. */}
        <StudioProvider>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
            <EnginePanel open onClose={() => {}} notify={() => {}} link={{ ...LINKED, ...link }} onOpenRecordingSettings={onOpenRecordingSettings} />
          </ChapterTrackStateProvider>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
  return api;
}

// The one list of tracks: Chapter links, each chapter with the track it is linked to. There is no separate read-only Tracks card.
const trackTable = () => screen.findByRole('table', { name: 'Chapter links' });

// What the Tracks page held that is about REAPER, in a slide-over.
describe('EnginePanel', () => {
  it('is a named slide-over holding the linked project, the REAPER tools and the chapter links', async () => {
    renderPanel();
    const panel = await screen.findByRole('dialog', { name: 'Audio engine' });
    expect(await within(panel).findByText('Alice.rpp')).toBeTruthy();
    expect(within(panel).getByRole('region', { name: 'REAPER project' })).toBeTruthy();
    const tools = await within(panel).findByRole('toolbar', { name: 'REAPER tools' });
    expect(
      within(tools)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Link chapters to tracks', 'Prepare the chapter render', 'Create chapter regions', 'Open the cleanup tools']);
    expect(await within(panel).findByRole('table', { name: 'Chapter links' })).toBeTruthy();
    // No player: a chapter is heard in its Proof chapter view.
    expect(within(panel).queryByRole('button', { name: 'Play' })).toBeNull();
  });

  // The owner's decision on #3272: a link change reads the chapter it changes, not the book. The chapter list is the measured one (every chapter),
  // and a link moves no chapter, so neither the write's re-read nor the panel's own refresh key may ask for it again.
  it('reads the chapter list once, through the shared store, after each Unlink or Link, and the panel reads none of its own', async () => {
    const user = userEvent.setup();
    const api = renderPanel();
    const chapters = vi.spyOn(api, 'manuscriptChapters');
    const unlinks = vi.spyOn(api, 'chapterTrackUnlink');
    const table = await trackTable();
    const use = await within(table).findByRole('button', { name: 'Use this track for Chapter 1' });
    const row = use.closest('tr');
    if (!row) throw new Error('the Use this track button is not in a row');
    const chaptersBefore = chapters.mock.calls.length;
    // The write's own answer redraws the row; then wait out the window in which the row ignores a press (Clear appears where Use this track was),
    // which also lets the refresh key's re-read, if one is coming, arrive. This used to wait for the links to be read again, which the 5 s
    // track timer did while the Clear press was still being ignored: the unlink half never ran.
    const cleared = () => within(table).queryByRole('button', { name: 'Clear the link for Chapter 1' }) === null;
    const settle = async (linked: boolean) => {
      await waitFor(() => expect(cleared()).toBe(!linked));
      await new Promise((resolve) => setTimeout(resolve, QUIET_MS + 50));
    };

    const picker = within(row).getByRole('combobox') as HTMLSelectElement;
    await user.selectOptions(picker, picker.options[1]!.value);
    await user.click(use);
    await settle(true);
    // The write announces `chapters:written`, which the store answers with one read for every page; the panel adds none (#3272).
    expect(chapters.mock.calls.length).toBe(chaptersBefore + 1);

    await user.click(within(table).getByRole('button', { name: 'Clear the link for Chapter 1' }));
    await settle(false);
    expect(unlinks).toHaveBeenCalledTimes(1);
    expect(chapters.mock.calls.length).toBe(chaptersBefore + 2);
  });

  it('shows a chapter renamed in the manuscript when the window regains focus, without a link press reading the book', async () => {
    let title = 'Chapter 1';
    const base = createMockApi();
    const original = base.manuscriptChapters.bind(base);
    const api = renderPanel({
      manuscriptChapters: async () => chaptersOf((await original()).chapters.map((chapter, index) => (index === 0 ? { ...chapter, title } : chapter))),
    });
    void api;
    const table = await trackTable();
    await within(table).findAllByRole('button', { name: 'Use this track for Chapter 1' });
    title = 'Renamed One';
    window.dispatchEvent(new Event('focus'));
    expect((await within(table).findAllByRole('button', { name: 'Use this track for Renamed One' })).length).toBeGreaterThan(0);
  });

  it('offers Recording settings, where the engine is chosen, since every DAW chip leads here', async () => {
    const open = vi.fn();
    renderPanel({}, {}, {}, open);
    const panel = await screen.findByRole('dialog', { name: 'Audio engine' });
    await userEvent.click(within(panel).getByRole('button', { name: 'Recording settings' }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('opens what the recording tools can do from the panel, over it, and puts focus back on its button', async () => {
    renderPanel();
    const panel = await screen.findByRole('dialog', { name: 'Audio engine' });
    const opener = within(panel).getByRole('button', { name: 'Show what each recording tool can do' });
    await userEvent.click(opener);
    const reference = await screen.findByRole('dialog', { name: /^What .* can do$/ });
    expect(within(reference).getByRole('table', { name: 'What the recording tools can do' })).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^What .* can do$/ })).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it('says REAPER is not running, with when it last checked and Check again, when the linked DAW is quiet', async () => {
    const onCheckAgain = vi.fn();
    renderPanel({}, {}, { dawReachable: false, dawProjectMatches: false, onCheckAgain });
    const panel = await screen.findByRole('dialog', { name: 'Audio engine' });
    expect(await within(panel).findByText(/REAPER is not running\./)).toBeTruthy();
    await userEvent.click(within(panel).getByRole('button', { name: 'Check again' }));
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
  });

  it('lists the tracks once, in Chapter links, and draws no separate Tracks card', async () => {
    renderPanel({}, { chapterSync: 'activity' });
    const table = await trackTable();
    expect(screen.queryByRole('table', { name: 'Tracks' })).toBeNull();
    expect(screen.queryByRole('treegrid', { name: 'Tracks' })).toBeNull();
    // The chapters the seed links show their track here; the rest have a picker.
    await waitFor(() => expect(within(table).getAllByRole('img', { name: 'Linked' }).length).toBeGreaterThanOrEqual(2));
    expect(within(table).getAllByText(WIRE_TRACKS_PROJECT.tracks[0].name).length).toBeGreaterThan(0);
    expect(within(table).getAllByRole('combobox').length).toBeGreaterThan(0);
  });

  // Alignment audit R3EN1-7: a link made in Chapter links must show at once in the one track list.
  it('shows a link at once when it is confirmed in Chapter links', async () => {
    const user = userEvent.setup();
    renderPanel();
    const links = await trackTable();
    const secondRow = within(links)
      .getAllByRole('row')
      .find((row) => within(row).queryByRole('combobox', { name: `Track for ${WIRE_CHAPTERS[1].title}` }));
    if (!secondRow) throw new Error('no Chapter links row with a picker for the second chapter');
    await user.selectOptions(within(secondRow).getByRole('combobox'), WIRE_TRACKS_PROJECT.tracks[1].guid);
    await user.click(within(secondRow).getByRole('button', { name: /^Use this (track|folder) for/ }));
    await waitFor(() => expect(within(secondRow).getByRole('button', { name: /^Change the track for/ })).toBeTruthy());
    expect(within(secondRow).getByText(WIRE_TRACKS_PROJECT.tracks[1].name)).toBeTruthy();
  });

  it('opens a REAPER tool’s dialog from the toolbar', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Open the cleanup tools' }));
    expect(await screen.findByRole('dialog', { name: 'Cleanup tools' })).toBeTruthy();
  });

  it('hints when a chapter’s stage suggestion is waiting on its track link, and pluralizes it', async () => {
    const blocked = (chapterId: string, cause: 'unmapped_track' | 'unconfirmed_mapping') => ({
      chapterId,
      title: chapterId,
      from: 'recording' as const,
      target: 'editing' as const,
      verdict: 'unknown' as const,
      signals: [],
      causes: [cause],
    });
    renderPanel({ stageRecommendations: async () => ({ chapters: [blocked('c1', 'unmapped_track')] }) });
    expect(await screen.findByText('One chapter can’t get a stage suggestion until its track link is confirmed below.')).toBeTruthy();
    cleanup();
    renderPanel({ stageRecommendations: async () => ({ chapters: [blocked('c1', 'unmapped_track'), blocked('c2', 'unconfirmed_mapping')] }) });
    expect(await screen.findByText('2 chapters can’t get a stage suggestion until their track links are confirmed below.')).toBeTruthy();
    cleanup();
    renderPanel({ stageRecommendations: async () => ({ chapters: [] }) });
    await trackTable();
    expect(screen.queryByText(/can.t get a stage suggestion/)).toBeNull();
  });

  it('asks which .rpp to read when there are several, then lists that one’s tracks', async () => {
    const user = userEvent.setup();
    const api = renderPanel({}, { tracksCandidates: ['C:/Book/Draft.rpp', 'C:/Book/Final.rpp'] });
    const files = await screen.findByRole('list', { name: 'REAPER project files' });
    expect(screen.queryByRole('table', { name: 'Tracks' })).toBeNull();
    // R3EN2-5: each row leads with the file name; the folder is the second line. The header's link action is left out while the list asks.
    expect(
      within(files)
        .getAllByRole('button')
        .map((row) => row.firstElementChild?.firstElementChild?.textContent),
    ).toEqual(['Draft.rpp', 'Final.rpp']);
    expect(screen.queryByRole('button', { name: /^(Change|Link) file…$/ })).toBeNull();
    await user.click(within(files).getByRole('button', { name: /Final\.rpp/ }));
    await trackTable();
    await expect(api.tracksDiscover()).resolves.toEqual({ candidates: ['C:/Book/Draft.rpp', 'C:/Book/Final.rpp'], selected: 'C:/Book/Final.rpp' });
  });

  it('explains when the project folder has no .rpp file, and when the project has no tracks', async () => {
    renderPanel({}, { tracksCandidates: [] });
    expect(await screen.findByText('No REAPER project file found.')).toBeTruthy();
    expect(screen.queryByRole('toolbar', { name: 'REAPER tools' })).toBeNull();
    cleanup();
    renderPanel({
      tracksLive: async () => ({
        source: 'live',
        reason: '',
        message: '',
        readAt: '2026-11-03T12:00:00Z',
        revision: '',
        project: { path: 'C:/Book/Empty.rpp', tracks: [] },
      }),
    });
    expect(await screen.findByText('This REAPER project has no tracks yet.')).toBeTruthy();
  });

  it('says the project file could not be read, not that it is still looking, and keeps a Retry until it is (#3850)', async () => {
    let fail = true;
    const base = createMockApi();
    const tracksDiscover = vi.fn(async () => (fail ? Promise.reject(new Error('open a project before viewing tracks')) : base.tracksDiscover()));
    const onLinkDawFile = vi.fn();
    fakeClock();
    renderPanel({ tracksDiscover }, {}, { onLinkDawFile });
    const card = await screen.findByRole('region', { name: 'REAPER project' });
    const retry = await within(card).findByRole('button', { name: 'Read the project again' });
    expect(within(card).getByText('The project file was not read.')).toBeTruthy();
    expect(within(card).queryByText('Looking for the REAPER project file…')).toBeNull();
    const said = () => overlay.getSnapshot().toasts.map((toast) => toast.text);
    await failTwiceMore();
    await waitFor(() =>
      expect(said()).toEqual(['The REAPER project file could not be read. The app keeps trying. Reason: open a project before viewing tracks']),
    );
    const before = tracksDiscover.mock.calls.length;
    retry.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(tracksDiscover).toHaveBeenCalledTimes(before + 1));
    await waitFor(() => expect(retry.getAttribute('aria-busy')).not.toBe('true'));
    expect(document.activeElement).toBe(retry);
    fail = false;
    await userEvent.keyboard('{Enter}');
    expect(await within(card).findByText('Alice.rpp')).toBeTruthy();
    expect(said()).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(within(card).getByRole('group', { name: 'REAPER project' })));
    await userEvent.keyboard('{Enter}');
    expect(onLinkDawFile).not.toHaveBeenCalled();
  });

  it('offers the shared DAW-link binding, worded for whether a file is already linked', async () => {
    const onLinkDawFile = vi.fn();
    renderPanel({}, {}, { dawFileLinked: false, onLinkDawFile });
    (await screen.findByRole('button', { name: 'Link a project file' })).click();
    expect(onLinkDawFile).toHaveBeenCalledTimes(1);
    cleanup();
    renderPanel();
    expect(await screen.findByRole('button', { name: 'Change the linked file' })).toBeTruthy();
  });

  it('says when REAPER has a different project open than the linked one', async () => {
    const onLinkDawFile = vi.fn();
    const onCheckAgain = vi.fn();
    renderPanel({}, {}, { dawReachable: true, dawProjectMatches: false, onLinkDawFile, onCheckAgain });
    const notice = await screen.findByText(/REAPER has a different project open than the one linked here/);
    // R3EN2-4: a callout with both ways out as buttons beside the sentence, not coloured body text.
    const callout = notice.closest('div')!;
    await userEvent.click(within(callout).getByRole('button', { name: 'Link the open project' }));
    await userEvent.click(within(callout).getByRole('button', { name: 'Check again' }));
    expect(onLinkDawFile).toHaveBeenCalledTimes(1);
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
  });

  // ENX-9 asked for equal edges; the tools are now equal icon squares (icon-button audit, #2836) that wrap on a 8 px gap.
  it('draws the REAPER tools as equal icon buttons', async () => {
    renderPanel();
    const tools = await screen.findByRole('toolbar', { name: 'REAPER tools' });
    expect(tools.className).toMatch(/flex-wrap/);
    expect(tools.className).toMatch(/gap-2/);
    for (const button of within(tools).getAllByRole('button')) {
      expect(button.className).toContain('size-[var(--button-height)]');
      expect(button.textContent).toBe('');
    }
  });

  it('the wrong-project notice says when it last checked and has a Check again that reads again', async () => {
    const onCheckAgain = vi.fn();
    renderPanel({}, {}, { dawReachable: true, dawProjectMatches: false, checkedAt: Date.now() - 4000, onCheckAgain });
    const card = await screen.findByRole('region', { name: 'REAPER project' });
    await within(card).findByText(/REAPER has a different project open/);
    expect(within(card).getByText(/^Last checked [4-5] s ago\.$/)).toBeTruthy();
    within(card).getByRole('button', { name: 'Check again' }).click();
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
  });

  it('says "Not checked yet" before the first read, and shows no Check again when nothing is wrong', async () => {
    renderPanel({}, {}, { dawReachable: true, dawProjectMatches: false, checkedAt: null });
    expect(await screen.findByText('Not checked yet.')).toBeTruthy();
    cleanup();
    renderPanel({}, {}, { dawReachable: true, dawProjectMatches: true });
    await screen.findByText('Alice.rpp');
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
  });

  it('is not in the page while closed', () => {
    render(
      <ApiProvider api={createMockApi()}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <EnginePanel open={false} onClose={() => {}} notify={() => {}} link={LINKED} onOpenRecordingSettings={() => {}} />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// #4303: a relaunch on a link where the host's tracks read has not answered paints the panel from the copy of the last run: the tools, the list with its links, the
// warning of a link to a track that cannot play (from its counts) and the voices, and the read of the items that the page does not need is not asked for.
describe('EnginePanel on a relaunch whose tracks read has not answered', () => {
  it('lists the tracks and links from the copy, with the tools and the unplayable warning', async () => {
    window.localStorage.clear();
    const chapter = WIRE_CHAPTERS[0];
    const seed = { chapterTrackMappings: [wireLink(WIRE_TRACKS_PROJECT.tracks[2].guid, chapter.id)] };
    await seedTrackCopy('C:/Projects/Alice', seed);
    const api = createMockApi({}, { ...seed, heldTracksMs: Infinity });
    const read = vi.spyOn(api, 'tracksLive');
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <StudioProvider>
            <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}} documentId={SEEDED_DOCUMENT_ID}>
              <EnginePanel open onClose={() => {}} notify={() => {}} link={LINKED} onOpenRecordingSettings={() => {}} />
            </ChapterTrackStateProvider>
          </StudioProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    const panel = await screen.findByRole('dialog', { name: 'Audio engine' });
    expect(await within(panel).findByRole('toolbar', { name: 'REAPER tools' })).toBeTruthy();
    const table = await within(panel).findByRole('table', { name: 'Chapter links' });
    expect(within(table).getByRole('img', { name: UNPLAYABLE })).toBeTruthy();
    expect(within(table).getAllByRole('img', { name: 'Linked' }).length).toBeGreaterThan(0);
    // The items of the tracks are not what this page paints from, so the stamp that says nothing changed is enough.
    expect(read).not.toHaveBeenCalled();
    window.localStorage.clear();
  });
});

describe('EnginePanel for an Audacity project', () => {
  it('tracks that could not be read are said and keep a Retry in the project card (#3850)', async () => {
    let fail = true;
    const base = createMockApi();
    renderPanel(
      { tracksList: async () => (fail ? Promise.reject(new Error('the snapshot is locked')) : base.tracksList()) },
      { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', running: true, pipe: 'answering', openProject: 'linked', linkedFile: 'Book One.aup3' } },
    );
    const retry = await screen.findByRole('button', { name: 'Read the project again' });
    expect(screen.getByText('Tracks not read')).toBeTruthy();
    fail = false;
    await userEvent.click(retry);
    await waitFor(() => expect(screen.queryByText('Tracks not read')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Read the project again' })).toBeNull();
  });

  it('shows the Audacity card in place of the REAPER project and tools, and keeps the tracks and chapter links', async () => {
    renderPanel(
      {},
      { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', running: true, pipe: 'answering', openProject: 'linked', linkedFile: 'Book One.aup3' } },
    );
    const panel = await screen.findByRole('dialog', { name: 'Audio engine' });
    expect(await within(panel).findByRole('group', { name: 'Audacity connection' })).toBeTruthy();
    expect(within(panel).getByRole('region', { name: 'Audacity project' })).toBeTruthy();
    expect(within(panel).queryByRole('region', { name: 'REAPER project' })).toBeNull();
    expect(within(panel).queryByRole('toolbar', { name: 'REAPER tools' })).toBeNull();
    expect(await within(panel).findByRole('table', { name: 'Chapter links' })).toBeTruthy();
    expect(within(panel).queryByText('Link a REAPER project file')).toBeNull();
  });

  // The mock's chapter sync reports Alice.rpp as the host does when discovery finds one; an Audacity project's card must not name it.
  it('says Chapter sync read the Audacity project, never a REAPER file', async () => {
    renderPanel(
      {},
      {
        daw: { daw: 'Audacity' },
        chapterSync: 'background',
        audacityLink: { module: 'on', running: true, pipe: 'answering', openProject: 'linked', linkedFile: 'Book One.aup3' },
      },
    );
    const panel = await screen.findByRole('dialog', { name: 'Audio engine' });
    expect(await within(panel).findByText(/, from Book One\.aup3 in Audacity$/)).toBeTruthy();
    expect(within(panel).getByText('Waiting: Audacity is recording.')).toBeTruthy();
    expect(within(panel).queryByText(/\.rpp|REAPER/)).toBeNull();
  });

  it("keeps REAPER's panel for a project that records elsewhere", async () => {
    renderPanel({}, { audacityLink: { module: 'on' } });
    const panel = await screen.findByRole('dialog', { name: 'Audio engine' });
    expect(await within(panel).findByRole('region', { name: 'REAPER project' })).toBeTruthy();
    expect(within(panel).queryByRole('group', { name: 'Audacity connection' })).toBeNull();
  });

  it('says no tracks have been read when the host has no snapshot yet', async () => {
    renderPanel(
      { tracksDiscover: async () => ({ candidates: [], selected: '' }) },
      { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', running: true, pipe: 'answering' } },
    );
    const panel = await screen.findByRole('dialog', { name: 'Audio engine' });
    expect(await within(panel).findByText(/No tracks have been read from Audacity yet/)).toBeTruthy();
  });
});

// #2840: a chapter folder or track added in REAPER showed nowhere until the project was saved. The panel reads REAPER's tracks live
// (useLiveTracks.test.tsx holds the reader's state matrix); these are the surfaces that draw them.
describe("EnginePanel's live track list", () => {
  const ADDED: Track = {
    ...WIRE_TRACKS_PROJECT.tracks[0],
    guid: '{ADDED000-0000-4000-8000-000000000001}',
    index: WIRE_TRACKS_PROJECT.tracks.length,
    name: 'Chapter 9 – הים 🌊',
    items: [],
  };
  const live = (tracks: Track[], over: Partial<TracksLive> = {}): TracksLive => ({
    source: 'live',
    reason: '',
    message: '',
    readAt: '2026-11-03T12:00:00Z',
    revision: '',
    project: { ...WIRE_TRACKS_PROJECT, tracks },
    ...over,
  });

  const named = (name: string) => (accessible: string) => accessible.includes(name);
  // The Chapter links card once the tracks are read: before that a card of the same name holds only the status and Refresh.
  const linksCard = async () => {
    const section = (await screen.findByRole('table', { name: 'Chapter links' })).closest('section');
    if (!section) throw new Error('the Chapter links table is not in its card');
    return section;
  };

  it('a track added in REAPER after the panel opened appears in the Chapter links pickers and Link chapters on Refresh', async () => {
    const user = userEvent.setup();
    let tracks: Track[] = WIRE_TRACKS_PROJECT.tracks;
    const tracksLive = vi.fn(async () => live(tracks));
    renderPanel({ tracksLive });
    const links = await linksCard();
    expect(await within(links).findByText(/^REAPER now · read \d+ s ago$/)).toBeTruthy();
    expect(within(links).getByText('REAPER’s tracks now, saved or not.')).toBeTruthy();
    expect(within(await trackTable()).queryByText(ADDED.name)).toBeNull();

    tracks = [...WIRE_TRACKS_PROJECT.tracks, ADDED];
    await user.click(within(links).getByRole('button', { name: 'Read the tracks from REAPER again' }));
    const picker = within(links).getByRole('combobox', { name: `Track for ${WIRE_CHAPTERS[1].title}` });
    await waitFor(() => expect(within(picker).getByRole('option', { name: named(ADDED.name) })).toBeTruthy());

    const calls = tracksLive.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Link chapters to tracks' }));
    const dialog = await screen.findByRole('dialog', { name: 'Link chapters to REAPER' });
    await waitFor(() => expect(tracksLive.mock.calls.length).toBe(calls + 1));
    expect(within(dialog).getByText('REAPER’s tracks now, saved or not.')).toBeTruthy();
    expect(within(dialog).getAllByRole('option', { name: named(ADDED.name) }).length).toBeGreaterThan(0);
    expect(within(dialog).getByRole('button', { name: 'Read the tracks from REAPER again' })).toBeTruthy();
  });

  // Breaker 8: the dialog's own read on open came on top of the panel's.
  it('opening Link chapters while the panel is reading shares that read', async () => {
    const user = userEvent.setup();
    let hold: ((value: TracksLive) => void) | undefined;
    let calls = 0;
    const tracksLive = vi.fn(() => {
      calls += 1;
      if (calls === 1) return Promise.resolve(live(WIRE_TRACKS_PROJECT.tracks));
      return new Promise<TracksLive>((resolve) => (hold = resolve));
    });
    renderPanel({ tracksLive });
    const links = await linksCard();
    await within(links).findByText('REAPER’s tracks now, saved or not.');
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(tracksLive).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole('button', { name: 'Link chapters to tracks' }));
    await screen.findByRole('dialog', { name: 'Link chapters to REAPER' });
    expect(tracksLive).toHaveBeenCalledTimes(2);
    hold?.(live(WIRE_TRACKS_PROJECT.tracks));
  });

  it('says the tracks are the saved project’s, and why, when REAPER cannot list them', async () => {
    const message = 'REAPER is not answering, so these are the tracks as of the last save.';
    renderPanel({ tracksLive: async () => live(WIRE_TRACKS_PROJECT.tracks, { source: 'saved', reason: 'not_running', message }) });
    const links = await linksCard();
    expect(await within(links).findByText(message)).toBeTruthy();
    expect(within(links).getByText(/^Saved project · read \d+ s ago$/)).toBeTruthy();
  });

  it('marks the tracks "can’t tell" with the reason, and says so with no button, when a read fails after a good one', async () => {
    const user = userEvent.setup();
    const notify = vi.fn();
    let fail = false;
    const api = createMockApi({
      tracksLive: async () => {
        if (fail) throw new Error('REAPER did not answer in time.');
        return live(WIRE_TRACKS_PROJECT.tracks);
      },
    });
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
            <EnginePanel open onClose={() => {}} notify={notify} link={LINKED} onOpenRecordingSettings={() => {}} />
          </ChapterTrackStateProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    const links = await linksCard();
    await within(links).findByText('REAPER’s tracks now, saved or not.');
    fail = true;
    await user.click(within(links).getByRole('button', { name: 'Read the tracks from REAPER again' }));
    expect(await within(links).findByText(/^Can’t tell whether these are REAPER’s tracks now: .*REAPER did not answer in time\.$/)).toBeTruthy();
    expect(within(links).getByText(/^REAPER did not answer · last read \d+ s ago$/)).toBeTruthy();
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('REAPER did not answer'), 'error', undefined, undefined, undefined, TRACKS_READ_TOPIC);
    // The tracks are still listed, and no alert is pushed into the page.
    expect(within(await trackTable()).getAllByText(WIRE_TRACKS_PROJECT.tracks[0].name).length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  // #4303 round 2 (ux-reviewer): the panel's Refresh pressed while the failure's toast was up, on a slow link, drew "Refreshing the tracks…" beside the live failure for the whole read.
  it('the Refresh pressed while the failure toast is up takes the toast away and shows one state while the slow read is out', async () => {
    const user = userEvent.setup();
    overlay.dismissTopic(TRACKS_READ_TOPIC);
    const notify = (text: string, tone?: 'info' | 'error', action?: never, icon?: never, durationMs?: number, topic?: string) =>
      overlay.toast(text, { tone, topic, durationMs });
    let mode: 'good' | 'fail' | 'slow' = 'good';
    let release: () => void = () => {};
    const api = createMockApi({
      tracksLive: async () => {
        if (mode === 'fail') throw new Error('REAPER did not answer in time.');
        if (mode === 'slow') await new Promise<void>((resolve) => (release = resolve));
        return live(WIRE_TRACKS_PROJECT.tracks);
      },
    });
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify as never}>
            <EnginePanel open onClose={() => {}} notify={notify as never} link={LINKED} onOpenRecordingSettings={() => {}} />
          </ChapterTrackStateProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    const links = await linksCard();
    await within(links).findByText('REAPER’s tracks now, saved or not.');
    mode = 'fail';
    await user.click(within(links).getByRole('button', { name: 'Read the tracks from REAPER again' }));
    expect(await within(links).findByText(/^REAPER did not answer · last read \d+ s ago$/)).toBeTruthy();
    const toasts = () => overlay.getSnapshot().toasts.filter((toast) => toast.topic === TRACKS_READ_TOPIC);
    expect(toasts()).toHaveLength(1);
    mode = 'slow';
    await user.click(within(links).getByRole('button', { name: 'Read the tracks from REAPER again' }));
    // The read is out: the panel says it is refreshing, and the failure's toast is not standing beside it.
    expect(await within(links).findByText(/^Refreshing the tracks… · last read \d+ s ago$/)).toBeTruthy();
    expect(toasts()).toHaveLength(0);
    release();
    await within(links).findByText(/^REAPER now · read \d+ s ago$/);
    expect(within(links).queryByText(/Refreshing the tracks/)).toBeNull();
    overlay.dismissTopic(TRACKS_READ_TOPIC);
  });

  // The tracks can answer before the links do (two reads, each answering when the host does): rows then would all say "Not linked" for chapters whose link is only not read yet.
  it('draws no chapter rows while the links have not answered, only the header with its status and Refresh, then the rows', async () => {
    let release: () => void = () => {};
    const real = createMockApi({}, { chapterSync: 'activity' });
    renderPanel({ chapterTrackMapList: () => new Promise((resolve) => (release = () => resolve(real.chapterTrackMapList()))) }, { chapterSync: 'activity' });
    const header = await screen.findByRole('region', { name: 'Chapter links' });
    expect(within(header).getByRole('button', { name: 'Read the tracks from REAPER again' })).toBeTruthy();
    await waitFor(() => expect(within(header).getByText(/^REAPER now · read \d+ s ago$/)).toBeTruthy());
    expect(screen.queryByRole('table', { name: 'Chapter links' })).toBeNull();
    expect(screen.queryByRole('img', { name: 'Not linked' })).toBeNull();
    release();
    const table = await trackTable();
    await waitFor(() => expect(within(table).getAllByRole('img', { name: 'Linked' }).length).toBeGreaterThanOrEqual(2));
  });

  // #4327: a first launch draws the panel from the saved project; nothing there may write against tracks REAPER has not confirmed.
  it('draws the tools at once on a first launch, off until the live read answers', async () => {
    let answer: () => void = () => {};
    const api = createMockApi({ tracksLive: () => new Promise((resolve) => (answer = () => resolve(live(WIRE_TRACKS_PROJECT.tracks)))) });
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={vi.fn()}>
            <EnginePanel open onClose={() => {}} notify={vi.fn()} link={LINKED} onOpenRecordingSettings={() => {}} />
          </ChapterTrackStateProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    const tools = await screen.findByRole('region', { name: 'REAPER tools' });
    const link = within(tools).getByRole('button', { name: /Link chapters/ });
    expect(link.getAttribute('aria-disabled')).toBe('true');
    await act(async () => answer());
    await waitFor(() =>
      expect(
        within(tools)
          .getByRole('button', { name: /Link chapters/ })
          .getAttribute('aria-disabled'),
      ).not.toBe('true'),
    );
  });

  // UX rule 7 / breaker B1: a first read that failed was an alert pushed into the page, and with no tracks there was no table, no Refresh
  // and no Link chapters until a timer read answered.
  it('a first live read that fails is said with no button, and the panel’s own read button reads again', async () => {
    fakeClock();
    clearToasts();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const notify = vi.fn();
    let fail = true;
    const tracksLive = vi.fn(async () => {
      if (fail) throw new Error('REAPER did not answer in time.');
      return live(WIRE_TRACKS_PROJECT.tracks);
    });
    const api = createMockApi({ tracksLive });
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
            <EnginePanel open onClose={() => {}} notify={notify} link={LINKED} onOpenRecordingSettings={() => {}} />
          </ChapterTrackStateProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText('Tracks not read yet')).toBeTruthy();
    expect((await screen.findAllByText(/^The tracks could not be read: .*REAPER did not answer in time\.$/)).length).toBeGreaterThan(0);
    const links = screen.getByRole('region', { name: 'Chapter links' });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(toastTexts()).toEqual([]);
    await failTwiceMore();
    const said = await findToast('The tracks could not be read. The app keeps trying. Reason: REAPER did not answer in time.');
    expect(said.action).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
    fail = false;
    await user.click(within(links).getByRole('button', { name: 'Read the tracks from REAPER again' }));
    expect(await screen.findByRole('table', { name: 'Chapter links' })).toBeTruthy();
    expect(await trackTable()).toBeTruthy();
    await waitFor(() => expect(toastTexts().filter((text) => text.includes('could not be read'))).toEqual([]));
    vi.useRealTimers();
  });

  it('the Refresh button shows its hint on focus', async () => {
    renderPanel({ tracksLive: async () => live(WIRE_TRACKS_PROJECT.tracks) });
    const links = await linksCard();
    const refresh = await within(links).findByRole('button', { name: 'Read the tracks from REAPER again' });
    refresh.focus();
    expect((await screen.findByRole('tooltip')).textContent).toBe('Read the tracks from REAPER again');
  });

  // Breaker 7: a right-to-left override in a track name reversed what followed it.
  it('isolates a track name with a direction override where the panel draws it', async () => {
    // Chapter 1 boots linked to the first track, so that is the name the link column draws.
    const tricky: Track = { ...WIRE_TRACKS_PROJECT.tracks[0], name: 'Chapter ‮evil' };
    renderPanel({ tracksLive: async () => live([tricky, ...WIRE_TRACKS_PROJECT.tracks.slice(1)]) }, { chapterSync: 'activity' });
    const table = await trackTable();
    const cell = await waitFor(() => {
      const hit = within(table)
        .getAllByText(tricky.name)
        .find((node) => node.closest('bdi'));
      if (!hit) throw new Error('not drawn yet');
      return hit;
    });
    expect(cell.closest('bdi')).not.toBeNull();
  });

  it('an Audacity project whose link read failed does not read or show REAPER’s tracks', async () => {
    const tracksLive = vi.fn(async () => live([]));
    renderPanel(
      {
        tracksLive,
        audacityLink: async () => {
          throw new Error('Audacity did not answer');
        },
      },
      { daw: { daw: 'Audacity' } },
    );
    expect(await screen.findByText(/How Audacity is doing could not be read/)).toBeTruthy();
    expect(screen.queryByText('REAPER tools')).toBeNull();
    expect(screen.queryByText('Alice.rpp')).toBeNull();
    expect(tracksLive).not.toHaveBeenCalled();
  });

  it('a REAPER project whose project-choice read and Audacity link read both fail still has its live track list read', async () => {
    const tracksLive = vi.fn(async () => live([]));
    renderPanel(
      {
        tracksLive,
        dawChoice: async () => {
          throw new Error('no answer');
        },
        audacityLink: async () => {
          throw new Error('Audacity did not answer');
        },
      },
      { daw: { daw: 'REAPER' } },
    );
    // Neither answer can tell the tool, but both have ended: the panel does not wait for them for ever, it reads the REAPER file it was given.
    await waitFor(() => expect(tracksLive).toHaveBeenCalled());
  });

  it('reads no REAPER tracks while neither the project’s choice nor the Audacity link has answered, and reads them once the choice says REAPER', async () => {
    const tracksLive = vi.fn(async () => live([]));
    const base = createMockApi();
    let answerChoice: (choice: Awaited<ReturnType<typeof base.dawChoice>>) => void = () => {};
    renderPanel(
      {
        tracksLive,
        dawChoice: () => new Promise((resolve) => (answerChoice = resolve)),
        audacityLink: () => new Promise(() => {}),
      },
      { daw: { daw: 'REAPER' } },
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(tracksLive).not.toHaveBeenCalled();
    answerChoice({ ...(await base.dawChoice()), daw: 'REAPER', hasProject: true });
    await waitFor(() => expect(tracksLive).toHaveBeenCalled());
  });

  it('never reads REAPER’s tracks for an Audacity project', async () => {
    const tracksLive = vi.fn(async () => live([]));
    renderPanel(
      { tracksLive },
      { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', running: true, pipe: 'answering', openProject: 'linked', linkedFile: 'Book One.aup3' } },
    );
    expect(await screen.findByRole('table', { name: 'Chapter links' })).toBeTruthy();
    expect(tracksLive).not.toHaveBeenCalled();
  });

  it('reads REAPER’s tracks again when the panel opens, though the link answers after it is open and another screen already watches them', async () => {
    const tracksLive = vi.fn(async () => live([]));
    const base = createMockApi();
    // Neither the project's choice nor the link has answered when the panel opens: the tool is not known yet.
    // Both answers are released by hand once the first reading is counted, so no timer decides the order.
    let answerLink: () => void = () => {};
    let answerChoice: () => void = () => {};
    const lateLink = new Promise<Awaited<ReturnType<typeof base.audacityLink>>>((resolve) => (answerLink = async () => resolve(await base.audacityLink())));
    const lateChoice = new Promise<Awaited<ReturnType<typeof base.dawChoice>>>((resolve) => (answerChoice = async () => resolve(await base.dawChoice())));
    const api = createMockApi({ tracksLive, audacityLink: () => lateLink, dawChoice: () => lateChoice }, { daw: { daw: 'REAPER' } });
    // The Production board's reader: it keeps the reading on, so the panel's own `enabled` turning true does not start one by itself.
    function Elsewhere() {
      useChapterTrackState({ enabled: true });
      return null;
    }
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <StudioProvider>
            <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
              <Elsewhere />
              <EnginePanel open onClose={() => {}} notify={() => {}} link={LINKED} onOpenRecordingSettings={() => {}} />
            </ChapterTrackStateProvider>
          </StudioProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(tracksLive).toHaveBeenCalled());
    const beforeAnswer = tracksLive.mock.calls.length;
    // The answers arrive: the panel knows it is a REAPER project and asks for a fresh reading at once, not the one taken when the app loaded and not
    // the next timed one (every 5 s), which is why the wait is short.
    answerLink();
    answerChoice();
    await waitFor(() => expect(tracksLive.mock.calls.length).toBeGreaterThan(beforeAnswer), { timeout: 2000 });
  });
});

describe("EnginePanel's Open this book's project (#5053)", () => {
  it('opens it from the callout and reads the project again', async () => {
    const onCheckAgain = vi.fn();
    const dawOpenProject = vi.fn(async () => ({ ok: true, changed: false, message: 'Opened Alice.rpp in REAPER.', undoSteps: 0 }));
    renderPanel({ dawOpenProject }, {}, { dawReachable: true, dawProjectMatches: false, onCheckAgain });
    await userEvent.click(await screen.findByRole('button', { name: "Open this book's project" }));
    await waitFor(() => expect(onCheckAgain).toHaveBeenCalledTimes(1));
    expect(dawOpenProject).toHaveBeenCalledTimes(1);
  });

  it('offers to find the file when the linked one is gone', async () => {
    const reason = 'Alice.rpp is not where it was: D:/Books/Alice.';
    const dawOpenProject = async () => ({ ok: false, changed: false, message: reason, refused: reason, undoSteps: 0, code: 'file_missing' as const });
    renderPanel({ dawOpenProject }, {}, { dawReachable: true, dawProjectMatches: false });
    await userEvent.click(await screen.findByRole('button', { name: "Open this book's project" }));
    expect(await screen.findByRole('button', { name: 'Find the file…' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Open this book's project" })).toBeNull();
  });
});

describe("EnginePanel's Open this book's project keeps the keyboard on the main button (#5053)", () => {
  it.each([
    ['did not answer', 'no_answer', 'Retry'],
    ['the file is gone', 'file_missing', 'Find the file…'],
    ['has not confirmed', 'unconfirmed', "Open this book's project"],
  ] as const)('after "%s"', async (_name, code, label) => {
    const dawOpenProject = async () => ({ ok: false, changed: false, message: 'No.', refused: 'No.', undoSteps: 0, code });
    renderPanel({ dawOpenProject }, {}, { dawReachable: true, dawProjectMatches: false });
    const button = await screen.findByRole('button', { name: "Open this book's project" });
    button.focus();
    await userEvent.keyboard('{Enter}');
    await screen.findByText('No.');
    await act(() => new Promise((done) => setTimeout(done, 200)));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: label }));
    expect(screen.getByRole('button', { name: label })).toBe(button);
  });
});

describe("EnginePanel's Open this book's project: the ways on from an answer (#5053)", () => {
  const refusal = (code: 'file_missing' | 'no_answer') => async () => ({ ok: false, changed: false, message: 'No.', refused: 'No.', undoSteps: 0, code });
  const mismatch = { dawReachable: true, dawProjectMatches: false };
  const open = () => screen.findByRole('button', { name: "Open this book's project" });

  it.each([['Find the file…'], ['Check again']])("%s forgets a missing file, so Open this book's project comes back", async (name) => {
    const onLinkDawFile = vi.fn();
    renderPanel({ dawOpenProject: refusal('file_missing') }, {}, { ...mismatch, onLinkDawFile });
    await userEvent.click(await open());
    const said = await screen.findByText('No.');
    await userEvent.click(within(said.closest('[role="status"]')!.parentElement!).getByRole('button', { name }));
    expect(await open()).toBeTruthy();
    expect(screen.queryByText('No.')).toBeNull();
    expect(onLinkDawFile).toHaveBeenCalledTimes(name === 'Check again' ? 0 : 1);
  });

  it('says why in its box and offers Retry, which sends it again', async () => {
    const dawOpenProject = vi.fn(refusal('no_answer'));
    renderPanel({ dawOpenProject }, {}, mismatch);
    await userEvent.click(await open());
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(screen.getByText('No.')).toBeTruthy();
    expect(dawOpenProject).toHaveBeenCalledTimes(2);
  });

  it('says it has not opened yet after ten seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPanel({ dawOpenProject: () => new Promise<never>(() => {}) }, {}, mismatch);
      await userEvent.click(await open());
      await act(async () => vi.advanceTimersByTime(11_000));
      expect(screen.getByText(/REAPER has not opened it yet\./)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("EnginePanel's Open this book's project while the link facts move (#5053)", () => {
  const panel = (dawOpenProject: NarrationApi['dawOpenProject']) => {
    const api = createMockApi({ dawOpenProject });
    const tree = (link: Partial<EngineLinkState>) => (
      <MemoryRouter>
        <ApiProvider api={api}>
          <StudioProvider>
            <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
              <EnginePanel open onClose={() => {}} notify={() => {}} link={{ ...LINKED, ...link }} onOpenRecordingSettings={() => {}} />
            </ChapterTrackStateProvider>
          </StudioProvider>
        </ApiProvider>
      </MemoryRouter>
    );
    const view = render(tree({ dawReachable: true, dawProjectMatches: false }));
    return (link: Partial<EngineLinkState>) => view.rerender(tree(link));
  };
  const open = () => screen.findByRole('button', { name: "Open this book's project" });

  it('keeps its box up while REAPER is silent during a press, as a question on its screen makes it', async () => {
    const to = panel(() => new Promise<never>(() => {}));
    await userEvent.click(await open());
    to({ dawReachable: false, dawProjectMatches: false });
    expect((await open()).getAttribute('aria-busy')).toBe('true');
  });

  it('forgets the last answer once the right project is open', async () => {
    const to = panel(async () => ({ ok: false, changed: false, message: 'No.', refused: 'No.', undoSteps: 0 }));
    await userEvent.click(await open());
    await screen.findByText('No.');
    to({ dawReachable: true, dawProjectMatches: true });
    await act(async () => {});
    to({ dawReachable: true, dawProjectMatches: false });
    expect(await open()).toBeTruthy();
    expect(screen.queryByText('No.')).toBeNull();
  });
});
