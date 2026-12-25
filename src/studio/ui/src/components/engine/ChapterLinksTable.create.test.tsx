// @vitest-environment jsdom
// The create button on a Chapter links row (#2840, part 2): the DAW adds a track (a folder with a Narrator track in Voice folders) named after
// a chapter with no link, and the chapter is linked to it.
//
// State matrix, each cell tested below unless it says why not:
// | Cell                                   | What the row does                                                                     |
// | -------------------------------------- | ------------------------------------------------------------------------------------- |
// | empty: no tracks to choose             | "No REAPER tracks to link" and the create button is the row's one action               |
// | empty: no chapters                     | no table at all (ChapterLinksTable.test.tsx, "lists every narration chapter")          |
// | one unlinked row                       | one create button, on that row                                                         |
// | many rows                              | one button per unlinked row; a linked row and a missing-track row have none           |
// | busy                                   | the button spins (aria-busy) and Confirm is off until the DAW answers                 |
// | done, flat                             | row Linked with the track's name before the track list re-reads; toast; live refresh |
// | done, Voice folders                    | folder label and tooltip; row "<title> · 1 voice"; toast names the folder and Narrator |
// | refused: recording                     | the host's sentence as an error toast; row unchanged; no live refresh                 |
// | refused: REAPER gone (standalone)      | the host's sentence as an error toast; row unchanged                                  |
// | refused: not answering                 | the host's sentence as an error toast; row unchanged                                  |
// | failed (the call rejects)              | "The track could not be added: ..." toast; row unchanged                              |
// | double press                           | one host call, one track                                                              |
// | press on another row while busy        | every other create button is off (aria-disabled) and a press does nothing (F1)        |
// | press within 600 ms of an answer       | ignored: the rows moved under the pointer (F1); a press after it goes through          |
// | remount while a create is pending      | the new mount shows the row busy and cannot press again; one host call (B2)            |
// | already linked (a second create)       | the host's already_linked sentence as an error toast (B2)                             |
// | name taken                             | the host's name_taken sentence as an error toast (F2)                                 |
// | link not saved after the DAW added it  | the host's link_failed sentence as an error toast, and the live tracks read again (B6) |
// | RTL and emoji title                    | the toast and the row keep the title exactly                                          |
// | long title                             | the row's track cell truncates with the full name as its title                        |
// | layout switched mid-press              | the host's answer decides: a flat button press that made a folder says folder         |
// | track list re-read without the track   | the row stays Linked until the list lists it (shown from the answer)                  |
// | track deleted after the list read it   | the row shows Track missing (the answer's copy is dropped once listed)                |
// | a read after the answer lacks it       | the row shows Track missing (the answer's copy is dropped, B4)                        |
// | reload mid-action, leave mid-action    | not tested: the host call is not cancellable; the link is the host's and is re-read   |
// |                                        | on the next mount (useChapterLinks reads the mapping on mount)                        |
import { summarizeTracks } from '../../api/chapterTrackSummary';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { tracksUnreadable } from '../chapterTracks/chapterLink';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isolatedIfRtl } from '../../visibleText';
import { ChapterLinksTable } from './ChapterLinksTable';
import { QUIET_MS } from '../../quietWindow';
import { resetChapterTrackCreateGuard, useChapterLinks } from './useChapterLinks';
import { VoiceLayoutContext } from './voiceLayout';
import type { LiveTracks } from './useLiveTracks';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { chaptersOf } from '../../api/chaptersOf';
import { WIRE_CHAPTERS, WIRE_TRACKS_PROJECT, wireLink } from '../../api/mockFixtures';
import type { ChapterTrackCreateResult } from '../../api/contracts/chapterTrackMap';
import { headingName } from '../../chapterHeading';
import { chapterName } from '../../chapterName';
import type { NarrationApi, Track, VoiceTracksLayout } from '../../types';

// The quiet after a create (QUIET_MS) is passed on a fake clock, not waited for.
beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetChapterTrackCreateGuard();
});

/** The name the host gives a chapter's new track: its display title, the subtitle joined on. */
const trackNameOf = (index: number) => {
  const chapter = WIRE_CHAPTERS[index];
  return chapter.subtitle ? `${chapter.title}: ${chapter.subtitle}` : chapter.title;
};

function liveStub(): LiveTracks {
  return {
    reason: '',
    message: '',
    readAt: Date.now(),
    busy: false,
    refreshing: false,
    following: false,
    stale: false,
    error: '',
    refresh: vi.fn(),
    recheck: vi.fn(async () => ({ failed: false })),
    reread: vi.fn(),
    join: vi.fn(),
  };
}

type Harness = {
  api: NarrationApi;
  notify: ReturnType<typeof vi.fn>;
  live: LiveTracks;
  setTracks: (tracks: Track[], readAt?: number | null) => void;
  unmount: () => void;
};

function renderTable({
  api = createMockApi(),
  tracks = WIRE_TRACKS_PROJECT.tracks,
  layout = 'flat',
  live = liveStub(),
}: { api?: NarrationApi; tracks?: Track[]; layout?: VoiceTracksLayout; live?: LiveTracks } = {}): Harness {
  const notify = vi.fn();
  const harness = { api, notify, live } as Harness;
  function Table() {
    const [read, setRead] = useState<{ tracks: Track[]; readAt: number | null }>({ tracks, readAt: null });
    harness.setTracks = (next, readAt = null) => setRead({ tracks: next, readAt });
    const links = useChapterLinks(summarizeTracks(read.tracks), 0, () => {}, read.readAt);
    return <ChapterLinksTable links={links} notify={notify} live={live} />;
  }
  const { unmount } = render(
    <ApiProvider api={api}>
      <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
        <MemoryRouter>
          <VoiceLayoutContext.Provider value={layout}>
            <Table />
          </VoiceLayoutContext.Provider>
        </MemoryRouter>
      </ChapterTrackStateProvider>
    </ApiProvider>,
  );
  harness.unmount = unmount;
  return harness;
}

function chapterRow(table: HTMLElement, title: string): HTMLTableRowElement {
  const row = within(table)
    .getAllByRole('row')
    .find((candidate) => within(candidate).queryByRole('cell', { name: title }));
  if (!row) throw new Error(`No row found for chapter "${title}"`);
  return row as HTMLTableRowElement;
}

const short = (index: number) => chapterName(WIRE_CHAPTERS[index], 'short');

async function firstRow() {
  const table = await screen.findByRole('table', { name: 'Chapter links' });
  await waitFor(() => chapterRow(table, headingName(WIRE_CHAPTERS[0])));
  return { table, row: chapterRow(table, headingName(WIRE_CHAPTERS[0])) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const pastQuiet = () => act(() => vi.advanceTimersByTimeAsync(QUIET_MS + 30));

describe('ChapterLinksTable: create a track for a chapter with no link', () => {
  it('puts one create button on each unlinked row, and none on a linked or missing-track row', async () => {
    const api = createMockApi({}, { chapterTrackMappings: [wireLink('{NOT-A-REAL-TRACK-GUID}', WIRE_CHAPTERS[2].id)] });
    await api.chapterTrackSet(WIRE_CHAPTERS[1].id, WIRE_TRACKS_PROJECT.tracks[1].guid);
    renderTable({ api });
    const table = await screen.findByRole('table', { name: 'Chapter links' });
    await waitFor(() => expect(within(chapterRow(table, headingName(WIRE_CHAPTERS[1]))).getByRole('img', { name: 'Linked' })).toBeTruthy());
    await waitFor(() => expect(within(chapterRow(table, headingName(WIRE_CHAPTERS[2]))).getByRole('img', { name: 'Track missing' })).toBeTruthy());
    expect(within(chapterRow(table, headingName(WIRE_CHAPTERS[0]))).getByRole('button', { name: `Create a track for ${short(0)}` })).toBeTruthy();
    expect(within(chapterRow(table, headingName(WIRE_CHAPTERS[1]))).queryByRole('button', { name: /^Create a/ })).toBeNull();
    expect(within(chapterRow(table, headingName(WIRE_CHAPTERS[2]))).queryByRole('button', { name: /^Create a/ })).toBeNull();
    const buttons = within(table).getAllByRole('button', { name: /^Create a track for/ });
    const unlinked = within(table).getAllByRole('img', { name: 'Not linked' });
    expect(buttons).toHaveLength(unlinked.length);
  });

  it('with no tracks to choose, offers the create button as the row’s action', async () => {
    renderTable({ tracks: [] });
    const { row } = await firstRow();
    expect(within(row).getByText('No REAPER tracks to link')).toBeTruthy();
    expect(within(row).queryByRole('button', { name: /^Use this (track|folder) for/ })).toBeNull();
    expect(within(row).getByRole('button', { name: `Create a track for ${short(0)}` })).toBeTruthy();
  });

  it('links the chapter to the new track at once, toasts what was made and reads the live tracks again', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const { api, notify, live } = renderTable();
    const { row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    await waitFor(() => expect(within(row).getByRole('img', { name: 'Linked' })).toBeTruthy());
    // The track list passed in has not read the new track yet: the row shows it from the host's answer.
    // The chapter cell and the track cell: the new track is named after the chapter's display title.
    expect(within(row).getAllByText(trackNameOf(0))).toHaveLength(2);
    expect(within(row).queryByRole('button', { name: /^Create a/ })).toBeNull();
    expect(live.refresh).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(`Created the track “${trackNameOf(0)}” and linked ${short(0)} to it. Save the project to keep it.`, 'info');
    const { mappings } = await api.chapterTrackMapList();
    expect(mappings.filter((mapping) => mapping.chapterId === WIRE_CHAPTERS[0].id)).toHaveLength(1);
  });

  it('in Voice folders, offers a folder and shows the new folder with its one voice', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const api = createMockApi({}, { voiceFolders: true });
    const { notify } = renderTable({ api, layout: 'folders' });
    const table = await screen.findByRole('table', { name: 'Chapter links' });
    await waitFor(() => chapterRow(table, headingName(WIRE_CHAPTERS[1])));
    const row = chapterRow(table, headingName(WIRE_CHAPTERS[1]));
    await user.click(within(row).getByRole('button', { name: `Create a folder for ${short(1)}` }));
    await waitFor(() => expect(within(row).getByText(`${trackNameOf(1)} · 2 voices`)).toBeTruthy());
    // The mock project gives characters to a track called Extras, so the folder is made with the Narrator and then Extras (#3748).
    expect(notify).toHaveBeenCalledWith(
      `Created the folder “${trackNameOf(1)}” with Narrator and Extras tracks and linked ${short(1)} to it. Save the project to keep it.`,
      'info',
    );
  });

  it('a partly done create says what is left in the same toast, and names every track the folder was made with (#3748)', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const base = createMockApi({}, { voiceFolders: true });
    const message = 'REAPER added 1 of the 3 tracks asked for. Add the rest in REAPER.';
    const api = {
      ...base,
      chapterTrackCreate: async (chapterId: string, choice?: Parameters<NarrationApi['chapterTrackCreate']>[1]) => {
        const created = await base.chapterTrackCreate(chapterId, choice);
        if (created.outcome !== 'created') return created;
        return { ...created, children: created.children?.slice(0, 1), message };
      },
    } as NarrationApi;
    const { notify } = renderTable({ api, layout: 'folders' });
    const table = await screen.findByRole('table', { name: 'Chapter links' });
    await waitFor(() => chapterRow(table, headingName(WIRE_CHAPTERS[1])));
    await user.click(within(chapterRow(table, headingName(WIRE_CHAPTERS[1]))).getByRole('button', { name: `Create a folder for ${short(1)}` }));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        `Created the folder “${trackNameOf(1)}” with a Narrator track and linked ${short(1)} to it. Save the project to keep it. ${message}`,
        'info',
      ),
    );
  });

  it('is busy while the DAW answers: the button spins, Confirm is off, and a second press adds nothing', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const base = createMockApi();
    const answer = deferred<ChapterTrackCreateResult>();
    const create = vi.fn(() => answer.promise);
    const { notify } = renderTable({ api: { ...base, chapterTrackCreate: create } });
    const { table, row } = await firstRow();
    const button = within(row).getByRole('button', { name: `Create a track for ${short(0)}` });
    await user.click(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(
      within(row)
        .getByRole('button', { name: /^Use this (track|folder) for/ })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    await user.click(button);
    // Every other row's create button is off while one runs, and a press on it does nothing (walkthrough F1).
    const others = within(table)
      .getAllByRole('button', { name: /^Create a track for/ })
      .filter((other) => other !== button);
    expect(others.length).toBeGreaterThan(0);
    for (const other of others) expect(other.getAttribute('aria-disabled')).toBe('true');
    await user.click(within(chapterRow(table, headingName(WIRE_CHAPTERS[1]))).getByRole('button', { name: `Create a track for ${short(1)}` }));
    expect(create).toHaveBeenCalledTimes(1);
    await act(async () => answer.resolve(await base.chapterTrackCreate(WIRE_CHAPTERS[0].id)));
    await waitFor(() => expect(within(row).getByRole('img', { name: 'Linked' })).toBeTruthy());
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['recording', 'REAPER is recording. Stop the take, then create the track.'],
    ['standalone', 'REAPER is not connected to this app, so no track can be added. Start REAPER, then try again.'],
    ['not_running', 'REAPER is not answering, so no track can be added. Check that REAPER is open, then try again.'],
  ] as const)('a refusal (%s) is the host’s sentence as an error toast, and the row is unchanged', async (reason, message) => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const base = createMockApi();
    const { notify, live } = renderTable({ api: { ...base, chapterTrackCreate: async () => ({ outcome: 'refused', reason, message }) } });
    const { row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(message, 'error'));
    expect(within(row).getByRole('img', { name: 'Not linked' })).toBeTruthy();
    expect(
      within(row)
        .getByRole('button', { name: `Create a track for ${short(0)}` })
        .getAttribute('aria-busy'),
    ).toBeNull();
    expect(live.refresh).not.toHaveBeenCalled();
  });

  it('a REAPER that is not connected to the mock refuses with its own sentence', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const { notify } = renderTable({ api: createMockApi({}, { reaperState: 'unavailable' }) });
    const { row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('REAPER is not connected to this app'), 'error'));
  });

  it('a failed call is an error toast that says the track could not be added', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const base = createMockApi();
    const { notify } = renderTable({ api: { ...base, chapterTrackCreate: () => Promise.reject(new Error('the host went away')) } });
    const { row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('The track could not be added: the host went away', 'error'));
    expect(within(row).getByRole('img', { name: 'Not linked' })).toBeTruthy();
  });

  it('keeps a right-to-left and emoji title exactly, and truncates a long one with its full name as the title', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const base = createMockApi();
    const rtl = 'פרק ١ \u{1F30A} البحر';
    const long = `Chapter 2: ${'A very long chapter title that goes on '.repeat(6).trim()}`;
    const chapters = async () => {
      const list = (await base.manuscriptChapters()).chapters;
      return chaptersOf(
        list.map((chapter) =>
          chapter.id === WIRE_CHAPTERS[0].id ? { ...chapter, title: rtl } : chapter.id === WIRE_CHAPTERS[1].id ? { ...chapter, title: long } : chapter,
        ),
      );
    };
    const create = async (chapterId: string): Promise<ChapterTrackCreateResult> => {
      const made = await base.chapterTrackCreate(chapterId);
      if (made.outcome !== 'created') return made;
      return { ...made, track: { ...made.track, name: chapterId === WIRE_CHAPTERS[0].id ? rtl : long } };
    };
    const { notify } = renderTable({ api: { ...base, manuscriptChapters: chapters, chapterTrackCreate: create } });
    const table = await screen.findByRole('table', { name: 'Chapter links' });
    await user.click(await within(table).findByRole('button', { name: `Create a track for ${rtl}` }));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        `Created the track “${isolatedIfRtl(rtl)}” and linked ${isolatedIfRtl(rtl)} to it. Save the project to keep it.`,
        'info',
      ),
    );
    await waitFor(() => expect(within(table).queryByRole('button', { name: `Create a track for ${rtl}` })).toBeNull());
    // Past the quiet time after an answer (tested on its own below).
    resetChapterTrackCreateGuard();
    await user.click(within(table).getByRole('button', { name: `Create a track for ${long}` }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining(`“${long}”`), 'info'));
    await waitFor(() => expect(within(table).queryByRole('button', { name: `Create a track for ${long}` })).toBeNull());
    const names = within(table).getAllByTitle(`${long} (a single track)`);
    expect(names.some((element) => element.className.includes('truncate'))).toBe(true);
    expect(
      within(table)
        .getAllByText(rtl)
        .some((element) => element.tagName === 'BDI'),
    ).toBe(true);
  });

  it('a layout switched mid-press: the host’s answer decides what the toast says was made', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const base = createMockApi();
    const answer = deferred<ChapterTrackCreateResult>();
    const { notify } = renderTable({ api: { ...base, chapterTrackCreate: () => answer.promise } });
    const { row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    await base.voiceTracksSetLayout('folders');
    await act(async () => answer.resolve(await base.chapterTrackCreate(WIRE_CHAPTERS[0].id)));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('Created the folder'), 'info'));
  });

  it('shows the new track from the answer until the list reads it, then a track deleted in the DAW shows as missing', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const harness = renderTable();
    const { row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    await waitFor(() => expect(within(row).getByRole('img', { name: 'Linked' })).toBeTruthy());
    const { mappings } = await harness.api.chapterTrackMapList();
    const guid = mappings.find((mapping) => mapping.chapterId === WIRE_CHAPTERS[0].id)?.trackGuid ?? '';
    const listed: Track = { ...WIRE_TRACKS_PROJECT.tracks[0], guid, name: trackNameOf(0), index: WIRE_TRACKS_PROJECT.tracks.length };
    act(() => harness.setTracks([...WIRE_TRACKS_PROJECT.tracks, listed]));
    expect(within(row).getByRole('img', { name: 'Linked' })).toBeTruthy();
    act(() => harness.setTracks(WIRE_TRACKS_PROJECT.tracks));
    await waitFor(() => expect(within(row).getByRole('img', { name: 'Track missing' })).toBeTruthy());
  });
  it('ignores a create press within the quiet time after an answer, and takes one after it (F1)', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const base = createMockApi();
    const create = vi.fn((chapterId: string) => base.chapterTrackCreate(chapterId));
    renderTable({ api: { ...base, chapterTrackCreate: create } });
    const { table, row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    await waitFor(() => expect(within(row).getByRole('img', { name: 'Linked' })).toBeTruthy());
    // The rows below moved up a line: a fast second click lands on the next row's button. It must not add a track.
    const next = within(chapterRow(table, headingName(WIRE_CHAPTERS[1]))).getByRole('button', { name: `Create a track for ${short(1)}` });
    await user.click(next);
    expect(create).toHaveBeenCalledTimes(1);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + QUIET_MS + 1);
    await user.click(next);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('a remount while a create is pending shows the row busy and cannot press again (B2)', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const base = createMockApi();
    const answer = deferred<ChapterTrackCreateResult>();
    const create = vi.fn(() => answer.promise);
    const api = { ...base, chapterTrackCreate: create };
    const first = renderTable({ api });
    const { row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    first.unmount();
    renderTable({ api });
    const again = await firstRow();
    const button = within(again.row).getByRole('button', { name: `Create a track for ${short(0)}` });
    expect(button.getAttribute('aria-busy')).toBe('true');
    await user.click(button);
    await user.click(within(chapterRow(again.table, headingName(WIRE_CHAPTERS[1]))).getByRole('button', { name: `Create a track for ${short(1)}` }));
    expect(create).toHaveBeenCalledTimes(1);
    await act(async () => answer.resolve(await base.chapterTrackCreate(WIRE_CHAPTERS[0].id)));
    // The new mount reads the links again once the create ends: the chapter shows its link.
    await waitFor(() => expect(within(again.row).queryByRole('button', { name: /^Create a track for/ })).toBeNull());
  });

  it.each([
    ['already_linked', 'This chapter is already linked to “Chapter 1” in REAPER. Change or clear that link instead of adding another track.'],
    ['name_taken', 'REAPER already has a track named “Chapter 1: Down the Rabbit-Hole”. Link that one with the picker instead of adding another.'],
  ] as const)('a %s refusal is an error toast and the row is unchanged (B2, F2)', async (reason, message) => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const base = createMockApi();
    const { notify, live } = renderTable({ api: { ...base, chapterTrackCreate: async () => ({ outcome: 'refused', reason, message }) } });
    const { row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(message, 'error'));
    expect(within(row).getByRole('img', { name: 'Not linked' })).toBeTruthy();
    expect(live.refresh).not.toHaveBeenCalled();
  });

  it('the mock refuses a name a track already has after the chapter was unlinked, as the host does (F2)', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const api = createMockApi();
    await api.chapterTrackCreate(WIRE_CHAPTERS[0].id);
    await api.chapterTrackUnlink(WIRE_CHAPTERS[0].id);
    const { notify } = renderTable({ api });
    const { row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining(`already has a track named “${trackNameOf(0)}”`), 'error'));
  });

  it('a link that could not be saved after the DAW added the track is an error toast, and the live tracks are read again (B6)', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const base = createMockApi();
    const message = 'REAPER added the track “Chapter 1: Down the Rabbit-Hole”, but its link could not be saved: the disk is full.';
    const { notify, live } = renderTable({ api: { ...base, chapterTrackCreate: async () => ({ outcome: 'refused', reason: 'link_failed', message }) } });
    const { row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(message, 'error'));
    expect(live.refresh).toHaveBeenCalledTimes(1);
  });

  it('drops a created track that a read answered after the create leaves out, so the row says Track missing (B4)', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const harness = renderTable();
    const { row } = await firstRow();
    await user.click(within(row).getByRole('button', { name: `Create a track for ${short(0)}` }));
    await waitFor(() => expect(within(row).getByRole('img', { name: 'Linked' })).toBeTruthy());
    // A re-read with no new answer time keeps it (the list has not read REAPER since); one that answered later does not.
    act(() => harness.setTracks([...WIRE_TRACKS_PROJECT.tracks]));
    expect(within(row).getByRole('img', { name: 'Linked' })).toBeTruthy();
    act(() => harness.setTracks([...WIRE_TRACKS_PROJECT.tracks], Date.now() + 1000));
    await waitFor(() => expect(within(row).getByRole('img', { name: 'Track missing' })).toBeTruthy());
  });
});

// #3275, intent review: the check on the track a chapter already has must always end in a message. Without a live read (an Audacity project) or
// with one a newer read replaced it still says what it found; a failed read leaves the message to its own error toast.
describe('The check on the track the chapter already has', () => {
  async function linkAndReopen(live: Harness['live'], user: ReturnType<typeof userEvent.setup>, row: HTMLElement) {
    await user.selectOptions(within(row).getByRole('combobox'), WIRE_TRACKS_PROJECT.tracks[0].guid);
    await user.click(within(row).getByRole('button', { name: /^Use this (track|folder) for/ }));
    await within(row).findByRole('button', { name: /^Change the track for/ });
    await pastQuiet();
    await user.click(within(row).getByRole('button', { name: /^Change the track for/ }));
    await pastQuiet(); // the check under a double click's second press is ignored, as Change is
    (live.recheck as ReturnType<typeof vi.fn>).mockClear();
  }

  it('says what it found when no live read applies', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const { notify, live } = renderTable();
    const { row } = await firstRow();
    await linkAndReopen(live, user, row);
    notify.mockClear();
    await user.click(within(row).getByRole('button', { name: /^Check the link for/ }));
    // No read answered with a project, so it does not claim to have found nothing new: it says what the panel holds.
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/is linked to “.*” \(a single track\)\.$/), 'info'));
    expect(notify).not.toHaveBeenCalledWith(expect.stringMatching(/Nothing changed/), 'info');
    expect(live.recheck).toHaveBeenCalledTimes(1);
  });

  it('adds no message of its own when the live read failed', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const { notify, live } = renderTable();
    const { row } = await firstRow();
    await linkAndReopen(live, user, row);
    (live.recheck as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ failed: true });
    notify.mockClear();
    await user.click(within(row).getByRole('button', { name: /^Check the link for/ }));
    await waitFor(() => expect(live.recheck).toHaveBeenCalledTimes(1));
    // The read failed and said so itself: no message of ours, and the picker stays open so the next step is still in it.
    expect(notify).not.toHaveBeenCalledWith(expect.anything(), 'info');
    await waitFor(() =>
      expect(
        within(row)
          .getByRole('button', { name: /^Check the link for/ })
          .getAttribute('aria-busy'),
      ).not.toBe('true'),
    );
    expect(within(row).queryByRole('button', { name: /^Change the track for/ })).toBeNull();
  });
  it('keeps the picker open when the track is gone, so another can be chosen', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const { notify, live } = renderTable();
    const { row } = await firstRow();
    await linkAndReopen(live, user, row);
    (live.recheck as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ project: { ...WIRE_TRACKS_PROJECT, tracks: [] }, failed: false });
    notify.mockClear();
    await user.click(within(row).getByRole('button', { name: /^Check the link for/ }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/no longer in the project/), 'info'));
    expect(within(row).queryByRole('button', { name: /^Change the track for/ })).toBeNull();
    // The track is gone, so the row is on "Choose a track" with the check off, like every row with nothing picked.
    expect((within(row).getByRole('combobox') as HTMLSelectElement).selectedOptions[0]?.textContent).toBe('Choose a track');
    await waitFor(() =>
      expect(
        within(row)
          .getByRole('button', { name: /^Use this (track|folder) for/ })
          .getAttribute('aria-disabled'),
      ).toBe('true'),
    );
  });

  it('holds Cancel while the re-read runs and keeps a pick made meanwhile', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const { live } = renderTable();
    const { row } = await firstRow();
    await linkAndReopen(live, user, row);
    let release: (value: { failed: boolean }) => void = () => {};
    (live.recheck as ReturnType<typeof vi.fn>).mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    await user.click(within(row).getByRole('button', { name: /^Check the link for/ }));
    expect(within(row).getByRole('button', { name: 'Cancel the edit' }).getAttribute('aria-disabled')).toBe('true');
    const other = WIRE_TRACKS_PROJECT.tracks[1].guid;
    await user.selectOptions(within(row).getByRole('combobox'), other);
    release({ failed: false });
    // The pick is the narrator's now: the picker stays open on it, and the check is the one that links it.
    await waitFor(() => expect(within(row).getByRole('button', { name: /^Use this (track|folder) for/ })).toBeTruthy());
    expect((within(row).getByRole('combobox') as HTMLSelectElement).value).toBe(other);
    expect(within(row).queryByRole('button', { name: /^Change the track for/ })).toBeNull();
  });
});

// qa-breaker (#3281): a pick whose track left the list is no pick, however the list got shorter.
describe('A pick whose track is gone', () => {
  it('leaves the check off, and pressing it links nothing', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const { api, setTracks } = renderTable();
    const set = vi.spyOn(api, 'chapterTrackSet');
    const { row } = await firstRow();
    const picked = WIRE_TRACKS_PROJECT.tracks[1];
    await user.selectOptions(within(row).getByRole('combobox'), picked.guid);
    expect(
      within(row)
        .getByRole('button', { name: /^Use this (track|folder) for/ })
        .getAttribute('aria-disabled'),
    ).toBeNull();
    act(() =>
      setTracks(
        WIRE_TRACKS_PROJECT.tracks.filter((track) => track.guid !== picked.guid),
        Date.now(),
      ),
    );
    await waitFor(() =>
      expect(
        within(row)
          .getByRole('button', { name: /^Use this (track|folder) for/ })
          .getAttribute('aria-disabled'),
      ).toBe('true'),
    );
    await user.click(within(row).getByRole('button', { name: /^Use this (track|folder) for/ }));
    expect(set).not.toHaveBeenCalled();
  });
});

// qa-breaker (#3281): REAPER can give a track no name; the row said its link was missing while the badge said Linked.
describe('A linked track with no name', () => {
  it('shows under the one name for a blank track, not as a missing one', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const unnamed = WIRE_TRACKS_PROJECT.tracks.map((track, index) => (index === 0 ? { ...track, name: '' } : track));
    renderTable({ tracks: unnamed });
    const { row } = await firstRow();
    await user.selectOptions(within(row).getByRole('combobox'), unnamed[0].guid);
    await user.click(within(row).getByRole('button', { name: /^Use this (track|folder) for/ }));
    await within(row).findByRole('img', { name: 'Linked' });
    expect(within(row).getByText(/^Track \d+$/)).toBeTruthy();
    expect(within(row).queryByText(/Linked track is missing/)).toBeNull();
  });
});

describe('ChapterLinksTable: create is off against a copy that is not proved current', () => {
  it('says reading and does nothing while the tracks shown are an unconfirmed copy, and is on once the copy is confirmed', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const api = createMockApi();
    const create = vi.spyOn(api, 'chapterTrackCreate');
    const live: LiveTracks = { ...liveStub(), readAt: null, copy: { at: Date.now() - 60_000, confirmedAt: null } };
    function Table({ shown }: { shown: LiveTracks }) {
      const links = useChapterLinks(summarizeTracks(WIRE_TRACKS_PROJECT.tracks), 0, () => {});
      return <ChapterLinksTable links={links} notify={vi.fn()} live={shown} />;
    }
    const tree = (shown: LiveTracks) => (
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <MemoryRouter>
            <Table shown={shown} />
          </MemoryRouter>
        </ChapterTrackStateProvider>
      </ApiProvider>
    );
    const view = render(tree(live));
    const { row } = await firstRow();
    const button = within(row).getByRole('button', { name: `Create a track for ${short(0)}` });
    expect(button.getAttribute('aria-description') ?? button.getAttribute('aria-disabled')).toBeTruthy();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-description')).toBe('Reading tracks…');
    await user.click(button);
    expect(create).not.toHaveBeenCalled();
    view.rerender(tree({ ...live, copy: { at: live.copy!.at, confirmedAt: Date.now() } }));
    expect(
      within(row)
        .getByRole('button', { name: `Create a track for ${short(0)}` })
        .getAttribute('aria-disabled'),
    ).not.toBe('true');
  });

  it('says why the tracks could not be read, not that they are being read, when the copy was never confirmed and the read failed', async () => {
    const api = createMockApi();
    const live: LiveTracks = { ...liveStub(), readAt: null, error: 'REAPER did not answer', copy: { at: Date.now() - 60_000, confirmedAt: null } };
    function Table() {
      const links = useChapterLinks(summarizeTracks(WIRE_TRACKS_PROJECT.tracks), 0, () => {});
      return <ChapterLinksTable links={links} notify={vi.fn()} live={live} />;
    }
    render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <MemoryRouter>
            <Table />
          </MemoryRouter>
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    const { row } = await firstRow();
    const button = within(row).getByRole('button', { name: `Create a track for ${short(0)}` });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-description')).toBe(tracksUnreadable({ live }));
    expect(button.getAttribute('aria-description')).not.toBe('Reading tracks…');
  });
});

it('draws Not saved yet beside a linked track the saved file does not have (#3416)', async () => {
  const [first, ...rest] = WIRE_TRACKS_PROJECT.tracks;
  const api = createMockApi({
    chapterTrackMapList: async () => ({ documentId: 'doc', mappings: [wireLink(first!.guid, WIRE_CHAPTERS[0].id)] }),
  });
  const harness = renderTable({ api, tracks: [{ ...first!, notSaved: true }, ...rest] });
  expect(await screen.findByText('Not saved yet')).toBeTruthy();
  act(() => harness.setTracks([first!, ...rest]));
  expect(screen.queryByText('Not saved yet')).toBeNull();
});

it('says Can’t tell, not missing, while REAPER did not answer and the list lacks the linked track (#3416)', async () => {
  const [first, ...rest] = WIRE_TRACKS_PROJECT.tracks;
  const api = createMockApi({
    chapterTrackMapList: async () => ({ documentId: 'doc', mappings: [wireLink(first!.guid, WIRE_CHAPTERS[0].id)] }),
  });
  renderTable({ api, tracks: rest, live: { ...liveStub(), reason: 'not_running' } });
  expect(await screen.findByText('Can’t tell: REAPER did not answer')).toBeTruthy();
  expect(screen.queryByText(/is missing from this project/)).toBeNull();
});
