// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import type { NarrationApi, ChapterTrackLink, ChapterTrackSummary } from '../../types';
import { withoutCredits } from '../../chapterKinds';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { ChapterTrackPanel } from './ChapterTrackPanel';

// Confirms the first chapter to the first track (mirroring wireContracts.test.ts's own chapterTrackSet fixtures),
// so the panel has a definite trackGuid to play and select, whatever the default demo's own link mix is.
async function confirmedFixture(api: NarrationApi): Promise<{ link: ChapterTrackLink; track: ChapterTrackSummary }> {
  const [chapter] = withoutCredits((await api.manuscriptChapters()).chapters);
  const project = await api.tracksList();
  const [track] = project.tracks;
  await api.chapterTrackSet(chapter.id, track.guid);
  const links = await api.chapterTrackLinks();
  const link = links.chapters.find((candidate) => candidate.chapterId === chapter.id);
  if (!link || !link.track) throw new Error('chapterTrackSet did not produce a confirmed link');
  const summary = links.tracks.find((candidate) => candidate.guid === link.track!.trackGuid);
  if (!summary) throw new Error('the linked track is missing from the mock tracks list');
  return { link, track: summary };
}

function renderPanel(
  api: NarrationApi,
  link: ChapterTrackLink,
  track: ChapterTrackSummary,
  onChanged: () => Promise<void> = vi.fn().mockResolvedValue(undefined),
) {
  const notify = vi.fn();
  render(
    <ApiProvider api={api}>
      <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
        <ChapterTrackPanel
          open
          chapterId={link.chapterId}
          chapterTitle={link.chapterTitle}
          link={link}
          trackSummary={track}
          savedAt="2026-09-24T10:00:00Z"
          notify={notify}
          onClose={vi.fn()}
          onChanged={onChanged}
          onRemoveFromRecording={vi.fn().mockResolvedValue(undefined)}
        />
      </ChapterTrackStateProvider>
    </ApiProvider>,
  );
  return { notify };
}

describe('ChapterTrackPanel playback and Select in REAPER', () => {
  beforeEach(() => {
    vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  });

  it('shows playback controls once the linked track resolves in the tracks list, and toggles Play to Pause', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    renderPanel(api, link, track);

    const playButton = await screen.findByRole('button', { name: 'Play' });
    await userEvent.click(playButton);
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeTruthy();
  });

  it('sends Show in REAPER with the linked track and shows a toast on success', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const { notify } = renderPanel(api, link, track);

    const button = await screen.findByRole('button', { name: 'Show in REAPER' });
    await userEvent.click(button);

    await waitFor(() => expect(notify).toHaveBeenCalledWith('Selected in REAPER.'));
  });

  it("shows REAPER's own refusal message as an error toast, and changes nothing", async () => {
    const linkedApi = createMockApi();
    const { link, track } = await confirmedFixture(linkedApi);
    const standaloneApi = createMockApi({}, { reaperState: 'unavailable' });
    const { notify } = renderPanel(standaloneApi, link, track);

    const button = await screen.findByRole('button', { name: 'Show in REAPER' });
    await userEvent.click(button);

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        'REAPER is not connected to this app. To select a track in REAPER, open REAPER; the app connects to it by itself.',
        'error',
      ),
    );
  });
});

describe('ChapterTrackPanel states (alignment audit)', () => {
  it('a missing track offers no playback or Select in REAPER and labels its figures as last known (R3PR1-1)', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    renderPanel(api, { ...link, warnings: [...link.warnings, 'confirmed-track-missing'] }, track);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show in REAPER' })).toBeNull();
    expect(screen.getByRole('heading', { name: /^Last known, as of save/ })).toBeTruthy();
  });

  it('a suggested, not confirmed track offers no Show in REAPER, like the row menu (#3168)', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    renderPanel(api, { ...link, status: 'matched' }, track);
    await screen.findByText(/Not linked yet/);
    expect((await screen.findByRole('button', { name: /Show in REAPER/ })).getAttribute('aria-disabled')).toBe('true');
  });

  it("lists REAPER's tracks as they are now, a renamed one by its new name and a deleted one not at all (#3269)", async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const live = await api.tracksLive();
    const [first, second] = live.project.tracks;
    vi.spyOn(api, 'tracksLive').mockResolvedValue({ ...live, project: { ...live.project, tracks: [{ ...first, name: 'Renamed Lead' }] } });
    renderPanel(api, { ...link, status: 'matched' }, track);
    const picker = (await screen.findByRole('combobox', { name: /^Track for/ })) as HTMLSelectElement;
    await waitFor(() => expect([...picker.options].map((option) => option.text).join('|')).toContain('Renamed Lead'));
    expect([...picker.options].some((option) => option.text.includes(second.name))).toBe(false);
  });

  // #3415: the saved per-chapter read says which track the chapter is linked to; the shared state's tracks say whether it is still there and what
  // it is called, so the panel says what the Engine row says.
  it('says a confirmed link whose track the live list no longer has is missing, as the Engine row does', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const live = await api.tracksLive();
    vi.spyOn(api, 'tracksLive').mockResolvedValue({
      ...live,
      project: { ...live.project, tracks: live.project.tracks.filter((t) => t.guid !== link.track!.trackGuid) },
    });
    renderPanel(api, link, track);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/is not in the project now/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
  });

  // #3416: a track the app just created in a project that is not saved is linked, not missing, even when the links were read from the saved file.
  it('says Linked, Not saved yet for a track REAPER has and the saved file does not', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const live = await api.tracksLive();
    vi.spyOn(api, 'tracksLive').mockResolvedValue({
      ...live,
      project: { ...live.project, tracks: live.project.tracks.map((t) => (t.guid === link.track!.trackGuid ? { ...t, notSaved: true } : t)) },
    });
    renderPanel(api, { ...link, status: 'none', track: null, warnings: ['confirmed-track-missing'] }, track);
    expect(await screen.findByText(/^Track \d+ · Not saved yet$/)).toBeTruthy();
    // The header's state word and the Linked fact.
    expect(screen.getAllByText('Linked')).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/As of last save/)).toBeNull();
  });

  it('says Can’t tell, not Track missing, while REAPER did not answer and the saved file lacks the linked track (#3416)', async () => {
    const api = createMockApi({}, { liveTracks: 'saved' });
    const { link, track } = await confirmedFixture(api);
    const live = await api.tracksLive();
    vi.spyOn(api, 'tracksLive').mockResolvedValue({
      ...live,
      project: { ...live.project, tracks: live.project.tracks.filter((t) => t.guid !== link.track!.trackGuid) },
    });
    renderPanel(api, link, track);
    expect(await screen.findByText(/whether the linked track .* is still there: REAPER did not answer/)).toBeTruthy();
    expect(screen.queryByText(/is not in the project now/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  // #3363: a chapter with several confirmed links is "Several tracks", as the Engine row says, and Show in REAPER says why it is off.
  it('says a chapter linked to several tracks is that, and why Show in REAPER is off', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const second = { ...link.links[0], trackGuid: '{SECOND}' };
    const several: ChapterTrackLink = {
      ...link,
      status: 'ambiguous',
      links: [...link.links, second],
      warnings: [...link.warnings, 'confirmed-links-conflict'],
    };
    renderPanel(api, several, track);
    expect(await screen.findByText('Several tracks')).toBeTruthy();
    expect(screen.queryByText('Ambiguous')).toBeNull();
    const show = await screen.findByRole('button', { name: /^Show in / });
    expect(show.getAttribute('aria-disabled')).toBe('true');
    await userEvent.hover(show);
    expect(await screen.findByText(/linked to more than one track: keep one first/)).toBeTruthy();
    // The body shows what the header says: the Keep-this-one list of its links.
    expect(screen.getAllByRole('button', { name: /Keep this one/ }).length).toBeGreaterThan(0);
  });

  // #3363 (ux-review): two confirmed links where one track is gone stay `confirmed` after followLiveTracks, yet the header says Several tracks:
  // the body must offer the Keep-this-one rows, not the single-link picker.
  it('offers Keep this one for a confirmed chapter with several links, as its header says', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const second = { ...link.links[0], trackGuid: '{SECOND}' };
    const several: ChapterTrackLink = { ...link, status: 'confirmed', links: [...link.links, second], warnings: ['confirmed-links-conflict'] };
    renderPanel(api, several, track);
    expect(await screen.findByText('Several tracks')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Keep this one/ }).length).toBe(2);
  });

  // #3363 (ux-review): the saved read of two confirmed links with one track gone is `confirmed` + the missing warning; before the live list is read
  // the header must not say Missing over the Keep-this-one rows.
  it('calls two confirmed links with one track gone Several tracks before the live list is read', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const second = { ...link.links[0], trackGuid: '{GONE}' };
    const saved: ChapterTrackLink = { ...link, status: 'confirmed', links: [...link.links, second], warnings: ['confirmed-track-missing'] };
    vi.spyOn(api, 'tracksLive').mockRejectedValue(new Error('REAPER is not answering'));
    renderPanel(api, saved, track);
    expect(await screen.findByText('Several tracks')).toBeTruthy();
    expect(screen.queryByText('Track missing')).toBeNull();
    expect(screen.getAllByRole('button', { name: /Keep this one/ }).length).toBe(2);
  });

  it('shows a linked track under the name it has now', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const live = await api.tracksLive();
    vi.spyOn(api, 'tracksLive').mockResolvedValue({
      ...live,
      project: { ...live.project, tracks: live.project.tracks.map((t) => (t.guid === link.track!.trackGuid ? { ...t, name: 'Renamed In REAPER' } : t)) },
    });
    renderPanel(api, link, track);
    // The header's name (the uppercase one), not only the picker's, which always listed the live names.
    await waitFor(() => expect(screen.getAllByText('Renamed In REAPER').some((element) => element.className.includes('uppercase'))).toBe(true));
  });

  it('reads the tracks again from the status icon, and the list-failed line has no "Error:" prefix', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    let reads = 0;
    vi.spyOn(api, 'tracksLive').mockImplementation(async () => {
      reads += 1;
      throw new Error('REAPER did not answer');
    });
    renderPanel(api, link, track);
    const line = await screen.findByText(/could not be listed/);
    // The bare message: no "Error: " prefix from the error's string form.
    expect(line.textContent).toContain('could not be listed: REAPER did not answer');
    expect(line.textContent).not.toMatch(/Error:/);
    const before = reads;
    await userEvent.click(screen.getByRole('button', { name: 'Read the tracks from REAPER again' }));
    await waitFor(() => expect(reads).toBeGreaterThan(before));
  });

  // The narrator walkthrough of #3418: the panel's picker named no holder, so a track taken from another chapter showed only in the toast afterwards.
  it('labels a track another chapter holds "(linked to X)" in the picker, as the Engine panel\'s does', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const links = await api.chapterTrackLinks();
    const other = links.chapters.find((chapter) => chapter.chapterId !== link.chapterId)!;
    const free = links.tracks.find(
      (candidate) => candidate.guid !== track.guid && !links.chapters.some((chapter) => chapter.track?.trackGuid === candidate.guid),
    );
    expect(free).toBeTruthy();
    await api.chapterTrackSet(other.chapterId, free!.guid);
    renderPanel(api, { ...link, status: 'matched' }, track);
    const picker = (await screen.findByRole('combobox', { name: /^Track for/ })) as HTMLSelectElement;
    await waitFor(() => expect([...picker.options].some((option) => /\(linked to /.test(option.text))).toBe(true));
  });

  it('offers no Unlink for a track that is only suggested, and Unlink for a confirmed one (#3231)', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    renderPanel(api, { ...link, status: 'matched' }, track);
    await screen.findByText(/Not linked yet/);
    expect(screen.queryByRole('button', { name: 'Unlink' })).toBeNull();
    // The picker opens on the suggestion, so one Confirm links it.
    expect((screen.getByRole('combobox', { name: /^Track for/ }) as HTMLSelectElement).value).toBe(link.track!.trackGuid);
    cleanup();
    renderPanel(api, link, track);
    expect(await screen.findByRole('button', { name: 'Unlink' })).toBeTruthy();
  });

  it('says which chapter lost the track when linking takes it from another chapter (#3053)', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    vi.spyOn(api, 'chapterTrackSet').mockResolvedValue({
      documentId: 'doc',
      link: { trackGuid: track.guid, chapterId: link.chapterId, chapterTitle: link.chapterTitle, confirmedAt: '2026-01-01T00:00:00Z' },
      displaced: { chapterId: 'other', chapterTitle: 'Chapter 9', trackGuid: track.guid, confirmedAt: '2026-01-01T00:00:00Z' },
      mappings: [],
    });
    const { notify } = renderPanel(api, { ...link, status: 'matched' }, track);
    await screen.findByText(/Not linked yet/);
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Track linked. Chapter 9 was linked to that track and is now not linked.'));
  });

  // #3272: the re-read of ChapterTrackLinks parses the whole saved project; the panel must not wait for it to show the chapter unlinked.
  it('shows the chapter unlinked as soon as Unlink answers, before the links are read again', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const reread = vi.fn(() => new Promise<void>(() => {}));
    renderPanel(api, link, track, reread);

    await userEvent.click(await screen.findByRole('button', { name: 'Unlink' }));

    expect(await screen.findByRole('button', { name: 'Confirm' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Unlink' })).toBeNull();
    expect(reread).toHaveBeenCalledTimes(1);
    expect((await api.chapterTrackLinks()).chapters.find((c) => c.chapterId === link.chapterId)?.links).toEqual([]);
  });

  // Link has no optimistic state (the linked facts come from the re-read), so its order is fixed: the host writes, the toast says so, then the links are read again once.
  it('links in order: the host call, the toast, then one re-read of the links', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const order: string[] = [];
    const spied = {
      ...api,
      chapterTrackSet: async (chapterId: string, trackGuid: string) => {
        order.push('set');
        return api.chapterTrackSet(chapterId, trackGuid);
      },
    } as NarrationApi;
    const reread = vi.fn(async () => {
      order.push('reread');
    });
    const { notify } = renderPanel(spied, { ...link, status: 'matched' }, track, reread);
    notify.mockImplementation(() => order.push('toast'));

    await userEvent.click(await screen.findByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(order).toEqual(['set', 'toast', 'reread']));
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('keeps a link that Unlink failed to clear', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const failing = { ...api, chapterTrackUnlink: () => Promise.reject(new Error('the project is read only')) } as NarrationApi;
    const { notify } = renderPanel(failing, link, track);

    await userEvent.click(await screen.findByRole('button', { name: 'Unlink' }));

    await waitFor(() => expect(notify).toHaveBeenCalledWith('The link could not be removed: the project is read only', 'error'));
    expect(screen.getByRole('button', { name: 'Unlink' })).toBeTruthy();
  });

  // #3365 (qa-breaker): an Unlink that worked and whose re-read failed said both "unlinked" and "could not be removed".
  it('tells an Unlink that worked but whose re-read failed as a change that was made', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const { notify } = renderPanel(api, link, track, vi.fn().mockRejectedValue(new Error('list unreadable')));

    await userEvent.click(await screen.findByRole('button', { name: 'Unlink' }));

    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('The change was made, but the list could not be read again'), 'error'));
    expect(notify).not.toHaveBeenCalledWith(expect.stringContaining('could not be removed'), 'error');
  });

  it('names a plain phrase when the chapter that lost the track has no stored title (#3053)', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    vi.spyOn(api, 'chapterTrackSet').mockResolvedValue({
      documentId: 'doc',
      link: { trackGuid: track.guid, chapterId: link.chapterId, chapterTitle: link.chapterTitle, confirmedAt: '2026-01-01T00:00:00Z' },
      displaced: { chapterId: 'gone', chapterTitle: '', trackGuid: track.guid, confirmedAt: '2026-01-01T00:00:00Z' },
      mappings: [],
    });
    const { notify } = renderPanel(api, { ...link, status: 'matched' }, track);
    await screen.findByText(/Not linked yet/);
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith('Track linked. A chapter no longer in the manuscript was linked to that track and is now not linked.'),
    );
  });

  it('two links to choose between offer the Keep this one rows and no second Link picker (R3PR1-6)', async () => {
    const api = createMockApi();
    const { link, track } = await confirmedFixture(api);
    const second = { ...link.links[0], trackGuid: `${link.links[0].trackGuid}-2` };
    renderPanel(api, { ...link, status: 'ambiguous', links: [link.links[0], second] }, track);
    expect(await screen.findAllByRole('button', { name: 'Keep this one' })).toHaveLength(2);
    expect(screen.queryByRole('heading', { name: 'Link' })).toBeNull();
  });
});
