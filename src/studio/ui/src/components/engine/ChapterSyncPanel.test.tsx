// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fakeClock } from '../../fixtures/toasts';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChapterSyncPreview } from '../../api/contracts/chapterSync';
import { overlay } from '../../overlay/overlayService';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { ChapterSyncPanel } from './ChapterSyncPanel';
import { chapterSyncSummaryFacts } from './chapterSyncText';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { WIRE_CHAPTERS, WIRE_TRACKS_PROJECT, wireLink } from '../../api/mockFixtures';
import { headingName } from '../../chapterHeading';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

// The default fixture's tracks (Chapter 1, Chapter 2, Click Track) never land in Needs you, so the Needs-you tests
// below override chapterSyncPreview directly to construct the ambiguous case the mockup depicts (chapterTrackSet is
// stubbed too, since 'g5a' names no real track in the fixture's tracks list).
const needsYouPreview = (): ChapterSyncPreview => ({
  project: 'ready',
  message: '',
  projectFile: 'Alice.rpp',
  savedAt: '2026-09-24T09:00:00Z',
  kept: [],
  autoLink: [],
  needsYou: [
    {
      chapterId: 'c5',
      chapterTitle: 'Chapter 5',
      reason: 'ambiguous',
      best: null,
      candidates: [
        { trackGuid: 'g5a', trackName: 'Chapter 5 part 1', trackIndex: 0, score: 1, source: 'track-name', region: null },
        { trackGuid: 'g5b', trackName: 'Chapter 5 part 2', trackIndex: 1, score: 1, source: 'track-name', region: null },
      ],
    },
  ],
  noTrack: [],
  unmatched: [],
  pickupTracks: [],
  new: [],
  changed: [],
  renamed: [],
  missing: [],
});

describe('ChapterSyncPanel', () => {
  it('renders nothing before consent is decided', async () => {
    const api = createMockApi({}, { chapterSync: 'ask' });
    const { container } = render(<ApiProvider api={api}>{<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />}</ApiProvider>);
    await waitFor(() => expect(container.textContent).toBe(''));
  });

  it('draws the project layout as its Layout row, on or off, and says so; before consent it draws nothing and says that', async () => {
    for (const chapterSync of ['off', undefined, 'ask'] as const) {
      const shown = vi.fn();
      const api = createMockApi({}, chapterSync ? { chapterSync } : {});
      render(
        <ApiProvider api={api}>
          <ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} layout={<span>the switch</span>} onLayoutShown={shown} />
        </ApiProvider>,
      );
      if (chapterSync === 'ask') {
        await waitFor(() => expect(shown).toHaveBeenLastCalledWith(false));
        expect(screen.queryByText('the switch')).toBeNull();
      } else {
        await screen.findByText('the switch');
        expect(screen.getByText('Layout')).toBeTruthy();
        // The report is an effect after the commit that draws the row, so wait for it.
        await waitFor(() => expect(shown).toHaveBeenLastCalledWith(true));
      }
      cleanup();
    }
  });

  it('offers Turn on when sync is off, and calls chapterSyncSetEnabled(true)', async () => {
    const api = createMockApi({}, { chapterSync: 'off' });
    const onChanged = vi.fn();
    render(<ApiProvider api={api}>{<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={onChanged} />}</ApiProvider>);
    await screen.findByText('Chapter sync is off.');
    fireEvent.click(screen.getByRole('button', { name: 'Turn on chapter sync' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    await screen.findByText('Last synced');
  });

  it('keeps the keyboard on the on/off button when it is turned off and on', async () => {
    render(<ApiProvider api={createMockApi({}, {})}>{<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />}</ApiProvider>);
    const button = await screen.findByRole('button', { name: 'Turn off chapter sync' });
    button.focus();
    for (const name of ['Turn on chapter sync', 'Turn off chapter sync']) {
      await userEvent.keyboard('{Enter}');
      expect(await screen.findByRole('button', { name })).toBe(button);
      expect(document.activeElement).toBe(button);
      await waitFor(() => expect(button.getAttribute('aria-busy')).not.toBe('true'));
    }
  });

  it('shows the on summary and calls Turn off', async () => {
    const api = createMockApi({}, {});
    const onChanged = vi.fn();
    render(<ApiProvider api={api}>{<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={onChanged} />}</ApiProvider>);
    await screen.findByText('Last synced');
    fireEvent.click(screen.getByRole('button', { name: 'Turn off chapter sync' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    await screen.findByText('Chapter sync is off.');
  });

  it('says which chapter lost the track when Link takes one another chapter holds (#3053)', async () => {
    const displaced = { chapterId: 'c1', chapterTitle: 'Chapter 1', trackGuid: 't1' };
    const chapterTrackSet = vi.fn().mockResolvedValue({ documentId: 'doc', link: {}, displaced, mappings: [] });
    const api = createMockApi({ chapterSyncPreview: async () => needsYouPreview(), chapterTrackSet }, {});
    const notify = vi.fn();
    render(<ApiProvider api={api}>{<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={notify} onChanged={() => {}} />}</ApiProvider>);
    await screen.findByText('Needs you (1)');
    fireEvent.click(screen.getByRole('button', { name: /^Link/ }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Track linked. Chapter 1 was linked to that track and is now not linked.'));
  });

  it('names a plain phrase when the chapter that lost the track has no stored title (#3053)', async () => {
    const displaced = { chapterId: 'gone', chapterTitle: '  ', trackGuid: 't1' };
    const chapterTrackSet = vi.fn().mockResolvedValue({ documentId: 'doc', link: {}, displaced, mappings: [] });
    const api = createMockApi({ chapterSyncPreview: async () => needsYouPreview(), chapterTrackSet }, {});
    const notify = vi.fn();
    render(<ApiProvider api={api}>{<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={notify} onChanged={() => {}} />}</ApiProvider>);
    await screen.findByText('Needs you (1)');
    fireEvent.click(screen.getByRole('button', { name: /^Link/ }));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith('Track linked. A chapter no longer in the manuscript was linked to that track and is now not linked.'),
    );
  });

  it('shows a Needs-you list with the reason and a preselected candidate, and Link calls chapterTrackSet', async () => {
    const chapterTrackSet = vi.fn().mockResolvedValue({ documentId: 'doc', link: {}, displaced: null, mappings: [] });
    const api = createMockApi({ chapterSyncPreview: async () => needsYouPreview(), chapterTrackSet }, {});
    const notify = vi.fn();
    render(<ApiProvider api={api}>{<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={notify} onChanged={() => {}} />}</ApiProvider>);
    await screen.findByText('Needs you (1)');
    // The panel's own wording, not the consent dialog's.
    expect(screen.getByText('Two tracks match: “Chapter 5 part 1” and “Chapter 5 part 2”. A chapter is checked from one track.')).toBeTruthy();
    const select = screen.getByLabelText('Track for Chapter 5') as HTMLSelectElement;
    expect(select.value).toBe('g5a');
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(chapterTrackSet).toHaveBeenCalledWith('c5', 'g5a'));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Track linked.'));
  });

  // #3365: a rejected link is the shared sentence, as an error toast, and the panel keeps its list.
  it('says a rejected Link with the shared sentence as an error', async () => {
    const chapterTrackSet = vi.fn().mockRejectedValue(new Error('the bridge timed out'));
    const api = createMockApi({ chapterSyncPreview: async () => needsYouPreview(), chapterTrackSet }, {});
    const notify = vi.fn();
    render(<ApiProvider api={api}>{<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={notify} onChanged={() => {}} />}</ApiProvider>);
    await screen.findByText('Needs you (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('The link could not be made: the bridge timed out', 'error'));
    expect(screen.getByText('Needs you (1)')).toBeTruthy();
  });

  // Owner answer 2 on #3398: the sync panel's picker offers every track of the project, with the chapter holding each, as the other pickers do.
  it('offers every track of the project, labelling the ones another chapter holds, and the sync’s candidate stays the pick', async () => {
    const [held, free] = WIRE_TRACKS_PROJECT.tracks;
    const holder = WIRE_CHAPTERS[0];
    const api = createMockApi(
      { chapterSyncPreview: async () => JSON.parse(JSON.stringify(needsYouPreview()).replaceAll('g5a', free.guid)) },
      { chapterTrackMappings: [wireLink(held.guid, holder.id)] },
    );
    render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    await screen.findByText('Needs you (1)');
    const select = screen.getByLabelText('Track for Chapter 5') as HTMLSelectElement;
    await waitFor(() => expect(Array.from(select.options).map((option) => option.textContent)).toContain(`${held.name} (linked to ${headingName(holder)})`));
    const labels = Array.from(select.options).map((option) => option.textContent ?? '');
    expect(labels).toContain(free.name);
    // The sync's own candidates head the list and the best one stays selected.
    expect(select.value).toBe(free.guid);
  });

  it('links a track the sync did not suggest, taken from another chapter, and says who lost it by the current heading', async () => {
    const [held, free] = WIRE_TRACKS_PROJECT.tracks;
    const holder = WIRE_CHAPTERS[0];
    const heldLink = { ...wireLink(held.guid, holder.id), chapterTitle: 'Kept long ago' };
    const chapterTrackSet = vi.fn(async (_chapterId: string, trackGuid: string) => ({
      documentId: 'doc',
      link: {},
      displaced: { ...heldLink, trackGuid },
      mappings: [],
    }));
    const notify = vi.fn();
    const api = createMockApi(
      { chapterSyncPreview: async () => JSON.parse(JSON.stringify(needsYouPreview()).replaceAll('g5a', free.guid)), chapterTrackSet } as never,
      { chapterTrackMappings: [heldLink] },
    );
    render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={notify} onChanged={() => {}} />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    await screen.findByText('Needs you (1)');
    const select = screen.getByLabelText('Track for Chapter 5') as HTMLSelectElement;
    await waitFor(() => expect(Array.from(select.options).some((option) => option.textContent?.includes('(linked to'))).toBe(true));
    fireEvent.change(select, { target: { value: held.guid } });
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(chapterTrackSet).toHaveBeenCalledWith('c5', held.guid));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(`Track linked. ${headingName(holder)} was linked to that track and is now not linked.`));
  });

  it('shows "Choose a track" and keeps Link off when the suggested track is not in the project', async () => {
    const api = createMockApi({ chapterSyncPreview: async () => needsYouPreview() }, {});
    render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    await screen.findByText('Needs you (1)');
    const select = screen.getByLabelText('Track for Chapter 5') as HTMLSelectElement;
    // 'g5a' is not one of the project's tracks: once the tracks are read the pick is empty and Link waits.
    await waitFor(() => expect(select.selectedOptions[0]?.textContent).toBe('Choose a track'));
    expect(screen.getByRole('button', { name: 'Link' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('names the saved file and splits automatic links from the narrator’s in the summary', async () => {
    render(
      <ApiProvider api={createMockApi({}, { chapterSync: 'activity' })}>
        {<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />}
      </ApiProvider>,
    );
    await screen.findByText(/^.+, from the saved Alice\.rpp$/);
    expect(screen.getByText('1 chapter linked automatically, 1 by you')).toBeTruthy();
  });

  it('does not list the Sync activity: the log is kept in the project folder, not drawn anywhere (#3671)', async () => {
    render(
      <ApiProvider api={createMockApi({}, { chapterSync: 'activity' })}>
        {<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />}
      </ApiProvider>,
    );
    await screen.findByText('Last synced');
    expect(screen.queryByText('Sync activity')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Undo:/ })).toBeNull();
  });

  it('counts the tracks that are not chapters and says when REAPER holds unsaved changes', async () => {
    const preview = { ...needsYouPreview(), needsYou: [], unmatched: [{ guid: 'g1', name: 'Room tone', index: 5, marker: '' as const }] };
    render(
      <ApiProvider api={createMockApi({ chapterSyncPreview: async () => preview }, { chapterSync: 'unsaved' })}>
        {<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />}
      </ApiProvider>,
    );
    await screen.findByText('Not chapters (1)');
    expect(screen.getByText('Room tone')).toBeTruthy();
    expect(screen.getByText(/REAPER has changes that aren’t saved yet/)).toBeTruthy();
  });

  // Only REAPER's heartbeat sets unsavedEdits, but the line names REAPER, so an Audacity project's card never shows it.
  it('never says REAPER has unsaved changes for an Audacity project', async () => {
    render(
      <ApiProvider api={createMockApi({}, { chapterSync: 'unsaved' })}>
        {<ChapterSyncPanel daw={{ daw: 'Audacity', linkedFile: 'Book One.aup3' }} notify={() => {}} onChanged={() => {}} />}
      </ApiProvider>,
    );
    await screen.findByText('Last synced');
    expect(screen.queryByText(/REAPER|\.rpp/)).toBeNull();
  });

  // The card header is the row that holds the card's heading.
  const inHeader = (button: HTMLElement) => Boolean(button.closest('section')?.firstElementChild?.contains(button));

  // Alignment audit ENX-8 and R3EN2-3: the toggle moved between the header and the body, and the status was one grey run-on line.
  it('keeps the toggle in the header and shows each fact as a labelled row', async () => {
    render(
      <ApiProvider api={createMockApi({}, { chapterSync: 'activity' })}>
        {<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />}
      </ApiProvider>,
    );
    const card = await screen.findByRole('region', { name: 'Chapter sync' });
    await within(card).findByText('Last synced');
    expect(inHeader(within(card).getByRole('button', { name: 'Turn off chapter sync' }))).toBe(true);
    expect(
      within(card)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(expect.arrayContaining(['Status', 'Last synced', 'Links']));
    expect(within(card).queryByText(/ · /)).toBeNull();
  });

  it('keeps Turn on in the header while sync is off', async () => {
    render(
      <ApiProvider api={createMockApi({}, { chapterSync: 'off' })}>
        {<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />}
      </ApiProvider>,
    );
    const card = await screen.findByRole('region', { name: 'Chapter sync' });
    await within(card).findByText('Chapter sync is off.');
    expect(inHeader(within(card).getByRole('button', { name: 'Turn on chapter sync' }))).toBe(true);
  });

  it('says why background checks wait, when they are on and something is blocking them', async () => {
    const base = await createMockApi({}, {}).chapterSyncState();
    const api = createMockApi(
      {
        chapterSyncState: async () => ({ ...base, background: { enabled: true, wait: 'recording', queued: 0, firstPassModel: 'tiny', recheckModel: 'small' } }),
      },
      {},
    );
    render(<ApiProvider api={api}>{<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />}</ApiProvider>);
    await screen.findByText(/REAPER is recording/);
  });

  it('says nothing about background checks when there is nothing to wait on', async () => {
    render(<ApiProvider api={createMockApi({}, {})}>{<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />}</ApiProvider>);
    await screen.findByText('Last synced');
    expect(screen.queryByText(/Background checks/)).toBeNull();
  });
});

// Issue #3850: a failed read is said in a message, and the card keeps a Retry until it works.
describe('a failed read of the sync preview', () => {
  const RETRY = 'Read what chapter sync found again';
  const said = () => overlay.getSnapshot().toasts.map((toast) => toast.text);
  const draw = (chapterSyncPreview: () => Promise<ChapterSyncPreview>) => {
    const api = createMockApi({ chapterSyncPreview }, {});
    render(
      <ApiProvider api={api}>
        <main tabIndex={-1}>
          <ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />
        </main>
      </ApiProvider>,
    );
    return api;
  };

  it('never says nobody is needed: it says the list was not read and keeps a Retry, with the keyboard, until it is', async () => {
    let answer!: { resolve: (preview: ChapterSyncPreview) => void; reject: (reason: Error) => void };
    const chapterSyncPreview = vi.fn(() => new Promise<ChapterSyncPreview>((resolve, reject) => (answer = { resolve, reject })));
    fakeClock();
    draw(chapterSyncPreview);
    await waitFor(() => expect(chapterSyncPreview).toHaveBeenCalledTimes(1));
    await act(async () => answer.reject(new Error('the DAW did not answer')));
    const retry = await screen.findByRole('button', { name: RETRY });
    expect(screen.getByText('Needs you').nextSibling?.textContent).toBe('Could not be read');
    expect(said()).toEqual([]);
    // The app reads again by itself; only when that fails twice is it said, with no button.
    for (const wait of [2000, 10_000]) {
      await act(async () => void (await vi.advanceTimersByTimeAsync(wait)));
      await act(async () => answer.reject(new Error('the DAW did not answer')));
    }
    await waitFor(() => expect(said()).toEqual(['What chapter sync found could not be read. The app keeps trying. Reason: the DAW did not answer']));
    expect(overlay.getSnapshot().toasts[0].action).toBeUndefined();
    // The message goes; the Retry stays.
    act(() => overlay.dismissToast(overlay.getSnapshot().toasts[0].id));
    retry.focus();
    fireEvent.click(retry);
    expect(retry.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(retry);
    expect(chapterSyncPreview).toHaveBeenCalledTimes(4);
    await act(async () => answer.reject(new Error('the DAW did not answer')));
    expect(document.activeElement).toBe(retry);
    expect(retry.getAttribute('aria-busy')).not.toBe('true');
    fireEvent.click(retry);
    expect(chapterSyncPreview).toHaveBeenCalledTimes(5);
    expect(retry.getAttribute('aria-busy')).toBe('true');
    await act(async () => answer.resolve(needsYouPreview()));
    await screen.findByText('Needs you (1)');
    expect(screen.queryByRole('button', { name: RETRY })).toBeNull();
    expect(said()).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Track for Chapter 5')));
  });

  it.each([
    ['nothing needs the narrator', []],
    ['no track is suggested', [{ ...needsYouPreview().needsYou[0], candidates: [] }]],
  ])('gives the keyboard to the card, not to a button a second Enter would press, when %s', async (_, needsYou) => {
    const chapterSyncPreview = vi
      .fn()
      .mockRejectedValueOnce(new Error('no'))
      .mockResolvedValue({ ...needsYouPreview(), needsYou });
    const api = draw(chapterSyncPreview);
    const set = vi.spyOn(api, 'chapterSyncSetEnabled');
    const retry = await screen.findByRole('button', { name: RETRY });
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('group', { name: 'What chapter sync found' })));
    await userEvent.keyboard('{Enter}');
    expect(set).not.toHaveBeenCalled();
  });

  it('keeps the keyboard on the card when its layout row comes in later', async () => {
    const chapterSyncPreview = vi
      .fn()
      .mockRejectedValueOnce(new Error('no'))
      .mockResolvedValue({ ...needsYouPreview(), needsYou: [] });
    const api = createMockApi({ chapterSyncPreview }, {});
    const at = (layout?: string) => (
      <ApiProvider api={api}>
        <ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} layout={layout && <button type="button">{layout}</button>} />
      </ApiProvider>
    );
    const view = render(at());
    const retry = await screen.findByRole('button', { name: RETRY });
    retry.focus();
    fireEvent.click(retry);
    const card = screen.getByRole('group', { name: 'What chapter sync found' });
    await waitFor(() => expect(document.activeElement).toBe(card));
    view.rerender(at('Flat'));
    expect(screen.getByRole('button', { name: 'Flat' })).toBeTruthy();
    expect(card.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(card);
  });

  it('a failure from before chapter sync was turned off is not told again when it is turned on, while the new read is out', async () => {
    const chapterSyncPreview = vi
      .fn()
      .mockRejectedValueOnce(new Error('old'))
      .mockReturnValue(new Promise(() => {}));
    draw(chapterSyncPreview);
    await screen.findByRole('button', { name: RETRY });
    fireEvent.click(screen.getByRole('button', { name: 'Turn off chapter sync' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on chapter sync' }));
    await screen.findByRole('button', { name: 'Turn off chapter sync' });
    await waitFor(() => expect(chapterSyncPreview).toHaveBeenCalledTimes(2));
    expect(said()).toEqual([]);
    expect(screen.queryByRole('button', { name: RETRY })).toBeNull();
  });

  it('keeps the list and the pick of the last read when a later one fails', async () => {
    const chapterSyncPreview = vi.fn().mockResolvedValueOnce(needsYouPreview()).mockRejectedValue(new Error('no'));
    const chapterTrackSet = vi.fn().mockResolvedValue({ documentId: 'doc', link: {}, displaced: null, mappings: [] });
    const api = draw(chapterSyncPreview);
    api.chapterTrackSet = chapterTrackSet;
    const select = (await screen.findByLabelText('Track for Chapter 5')) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'g5b' } });
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    await screen.findByRole('button', { name: RETRY });
    expect(screen.getByText('Needs you (1)')).toBeTruthy();
    expect((screen.getByLabelText('Track for Chapter 5') as HTMLSelectElement).value).toBe('g5b');
    expect(screen.queryByText('Could not be read')).toBeNull();
  });

  it('says nothing once the panel has gone', async () => {
    let fail!: (reason: Error) => void;
    const chapterSyncPreview = vi.fn(() => new Promise<ChapterSyncPreview>((_, reject) => (fail = reject)));
    draw(chapterSyncPreview);
    await waitFor(() => expect(chapterSyncPreview).toHaveBeenCalled());
    cleanup();
    await act(async () => fail(new Error('late')));
    expect(said()).toEqual([]);
  });
});

// #3416 item 2: a link made, changed or cleared anywhere moves what chapter sync says (the host sends chaptersync:state after every link path), so the Links row never keeps
// the count the panel opened with. Each case reads the row's text again and compares it with what a fresh read of the state says it should be.
describe('the Links row follows a link made or cleared while the panel is open', () => {
  const mount = async () => {
    const api = createMockApi({}, { chapterSync: 'activity' });
    render(<ApiProvider api={api}>{<ChapterSyncPanel daw={{ daw: 'REAPER' }} notify={() => {}} onChanged={() => {}} />}</ApiProvider>);
    const card = await screen.findByRole('region', { name: 'Chapter sync' });
    await within(card).findByText('Links');
    const shown = () => within(card).getByText('Links').closest('div')!.textContent!;
    const expected = async () => {
      const state = await api.chapterSyncState();
      return chapterSyncSummaryFacts({
        lastSync: state.lastSync,
        projectFile: state.projectFile,
        chapters: state.chapters,
        linked: state.counts.linked,
        daw: { daw: 'REAPER' },
      }).links;
    };
    return { api, shown, expected };
  };

  it('after a link is cleared', async () => {
    const { api, shown, expected } = await mount();
    const before = shown();
    const linked = (await api.chapterSyncState()).chapters.find((chapter) => Boolean(chapter.origin));
    expect(linked, 'the seed has a linked chapter').toBeTruthy();
    await api.chapterTrackUnlink(linked!.chapterId);
    await waitFor(async () => expect(shown()).toContain(await expected()));
    expect(shown()).not.toBe(before);
  });

  it('after a track is made for a chapter that had none', async () => {
    const { api, shown, expected } = await mount();
    const before = shown();
    const bare = (await api.chapterSyncState()).chapters.find((chapter) => !chapter.origin);
    expect(bare, 'the seed has a chapter with no link').toBeTruthy();
    const made = await api.chapterTrackCreate(bare!.chapterId);
    expect(made.outcome).toBe('created');
    await waitFor(async () => expect(shown()).toContain(await expected()));
    expect(shown()).not.toBe(before);
  });
});
