// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChapterTrackCreateResult, ChapterTrackMatch } from '../../../api/contracts/chapterTrackMap';
import type { ReadAloudReaperState } from '../../../api/contracts/teleprompter';
import { createOverlayService } from '../../../overlay/overlayService';
import { PortOverrides } from '../../../ports/usePort';
import type { NarrationApi } from '../../../types';
import { ChapterTrackStateProvider } from '../../chapterTracks/ChapterTrackState';
import { forgetMatches } from '../../connection/chapterMatchCache';
import { resetOpenOnce } from '../../connection/useOpenOnce';
import { VoiceLayoutContext } from '../../engine/voiceLayout';
import { forgetAppTake } from '../record/useRecordControl';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

beforeEach(() => {
  forgetAppTake();
  resetOpenOnce();
  forgetMatches();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const UNLINKED: ReadAloudReaperState = {
  status: 'no_link',
  reason: 'unlinked',
  message: '"Chapter 1" has no linked track. Link it to its REAPER track in the audio engine panel.',
  playing: false,
  recording: false,
};
const READY: ReadAloudReaperState = { status: 'ready', message: '', playing: false, recording: false };
const EMPTY_PROJECT: ChapterTrackMatch = {
  chapterId: 'c1',
  chapterTitle: 'Chapter 1',
  projectFile: 'C:/Book/Book.rpp',
  savedAt: '2026-10-23T09:00:00Z',
  status: 'none',
  track: null,
  candidates: [],
  warnings: [],
  tracks: [],
  recordedEnd: null,
};

/** A Booth on an unlinked chapter whose host links it once a track is created (or chosen), as the real host's link store does. */
function renderUnlinked(over: Partial<NarrationApi> = {}, layout: 'flat' | 'folders' = 'flat', dawOver: Record<string, unknown> = {}) {
  let linked = false;
  const chapterTrackCreate = vi.fn(async (chapterId: string): Promise<ChapterTrackCreateResult> => {
    linked = true;
    const link = { trackGuid: '{NEW}', chapterId, chapterTitle: 'Chapter 1', confirmedAt: '2026-10-23T10:00:00Z', origin: 'manual' as const, match: null };
    return {
      outcome: 'created',
      documentId: 'doc',
      link,
      displaced: null,
      mappings: [link],
      track: { guid: '{NEW}', name: 'Chapter 1', index: 0 },
      ...(layout === 'folders' ? { voice: { guid: '{NARRATOR}', name: 'Narrator', index: 1 } } : {}),
    };
  });
  const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
  const api = pageApi({
    readAloudReaperState: async () => (linked ? READY : UNLINKED),
    chapterTrackMatch: async () => EMPTY_PROJECT,
    chapterTrackCreate,
    teleprompterStart,
    ...over,
  } as Partial<NarrationApi>);
  const base = dawFor('reaper');
  const daw = { ...base, recordStart: vi.fn(base.recordStart), ...dawOver };
  const overlay = createOverlayService();
  render(
    <BoothHost api={api} daw={daw} journal={newJournal()} overlay={overlay}>
      <PortOverrides clients={{ daw }}>
        <VoiceLayoutContext.Provider value={layout}>
          <ChapterTrackStateProvider projectFolder="C:/Book" enabled notify={() => {}}>
            <BoothNextPage hasManuscript navigate={vi.fn()} />
          </ChapterTrackStateProvider>
        </VoiceLayoutContext.Provider>
      </PortOverrides>
    </BoothHost>,
  );
  return { daw, overlay, chapterTrackCreate, teleprompterStart };
}

const recordButton = () => screen.getByRole('button', { name: /^Record$/, hidden: true });

describe('an unlinked chapter in the Booth', () => {
  it('opens the link dialog by itself once, and again at once on every press of Record, starting nothing', async () => {
    const { daw, teleprompterStart } = renderUnlinked();
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(recordButton().getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: 'Not linked to a track. Show details' })).toBeTruthy();
    await userEvent.click(recordButton());
    expect(await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' })).toBeTruthy();
    // Nothing ran before the dialog: no listening session, no take.
    expect(teleprompterStart).not.toHaveBeenCalled();
    expect(daw.recordStart).not.toHaveBeenCalled();
  });

  it('the chip is in the top bar, so nothing under the text comes or goes with it', async () => {
    renderUnlinked();
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
    const chip = await screen.findByRole('button', { name: 'Not linked to a track. Show details' });
    expect(chip.closest('[data-booth-tools]')).not.toBeNull();
  });

  // #3669: the tracks are read as the Booth opens, before the link check says the chapter is unlinked, so the dialog is not a spinner.
  it('opens its dialog with the tracks to choose from and Link ready, because they were read before the link check answered', async () => {
    const slowLinkCheck = new Promise<ReadAloudReaperState>((resolve) => setTimeout(() => resolve(UNLINKED), 400));
    const withTracks: ChapterTrackMatch = {
      ...EMPTY_PROJECT,
      status: 'matched',
      tracks: [{ guid: '{T-1}', name: 'Chapter 1', index: 0, depth: 0, isFolder: false, hasAudio: true }],
      candidates: [{ trackGuid: '{T-1}', trackName: 'Chapter 1', trackIndex: 0, score: 1, source: 'track-name', region: null }],
    };
    // The host takes its time over the tracks: only a read started before the dialog opened is done by the time it does.
    const chapterTrackMatch = vi.fn(() => new Promise<ChapterTrackMatch>((resolve) => setTimeout(() => resolve(withTracks), 100)));
    renderUnlinked({ readAloudReaperState: () => slowLinkCheck, chapterTrackMatch });
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' });
    // No waiting for the dialog's own read: the choices are there on the first look.
    expect(within(dialog).queryByText(/Reading tracks/)).toBeNull();
    expect(within(dialog).getByRole('combobox')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Link track' }).getAttribute('aria-disabled')).not.toBe('true');
    expect(chapterTrackMatch.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  // The owner's reported order: the link check answers first, the tracks come a moment later. The dialog waits for them instead of opening on nothing to pick.
  it('does not open its dialog on an empty list when the link check answers before the tracks: the chip shows, then the dialog opens with the picker ready', async () => {
    const withTracks: ChapterTrackMatch = {
      ...EMPTY_PROJECT,
      status: 'matched',
      tracks: [{ guid: '{T-1}', name: 'Chapter 1', index: 0, depth: 0, isFolder: false, hasAudio: true }],
      candidates: [{ trackGuid: '{T-1}', trackName: 'Chapter 1', trackIndex: 0, score: 1, source: 'track-name', region: null }],
    };
    renderUnlinked({ chapterTrackMatch: () => new Promise<ChapterTrackMatch>((resolve) => setTimeout(() => resolve(withTracks), 500)) });
    // While the tracks are being read the chip says so, and no dialog is up.
    expect(await screen.findByRole('button', { name: /Reading tracks…/ })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' }, { timeout: 4000 });
    expect(within(dialog).queryByText(/Reading tracks/)).toBeNull();
    expect(within(dialog).getByRole('combobox')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Link track' }).getAttribute('aria-disabled')).not.toBe('true');
  });

  it('opens the dialog anyway, reading for itself, when the host never answers the tracks', async () => {
    renderUnlinked({ chapterTrackMatch: () => new Promise<ChapterTrackMatch>(() => undefined), tracksLive: () => new Promise(() => undefined) });
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' }, { timeout: 5000 });
    expect(within(dialog).getByText(/Reading tracks/)).toBeTruthy();
  }, 15000);

  // #4303: tracks the page already has (the shared state's outline) are what the dialog offers while its own match is out.
  it('offers the tracks the page already read while the dialog’s own match is out', async () => {
    renderUnlinked({ chapterTrackMatch: () => new Promise<ChapterTrackMatch>(() => undefined) });
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' }, { timeout: 5000 });
    await waitFor(() => expect(within(dialog).queryByText(/Reading tracks/)).toBeNull());
    expect(within(dialog).getByRole('combobox', { name: /Track for/ })).toBeTruthy();
  }, 15000);

  it('the top-bar setup chip warns while the chapter has no track, and is plain again once a track is linked', async () => {
    renderUnlinked();
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' });
    expect(screen.getByRole('button', { name: 'Recording setup: REAPER, no track', hidden: true })).toBeTruthy();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Create a new track' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Recording setup: REAPER', hidden: true })).toBeTruthy());
  });

  it.each([
    ['unavailable', 'Recording setup: REAPER, not connected'],
    ['not_armed', 'Recording setup: REAPER, not armed'],
    ['recording_elsewhere', 'Recording setup: REAPER, recording elsewhere'],
    ['other_armed', 'Recording setup: REAPER'],
    ['several_armed', 'Recording setup: REAPER'],
    ['ready', 'Recording setup: REAPER'],
  ] as const)('with REAPER saying %s the top-bar setup chip reads %j', async (status, name) => {
    // A DAW that says it records is one whose transport says so too (a read of the lane made during a take is not kept once the transport stopped).
    const recording = status === 'recording_elsewhere';
    const base = dawFor('reaper');
    renderUnlinked({ readAloudReaperState: async () => ({ status, message: 'REAPER says so.', playing: recording, recording }) }, 'flat', {
      projectState: async () => ({ ...(await base.projectState()), playState: recording ? 'recording' : 'stopped' }),
    });
    expect(await screen.findByRole('button', { name, hidden: true })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the top-bar setup chip drops what REAPER last said about the chapter once the DAW stops answering', async () => {
    const base = dawFor('reaper');
    let gone = false;
    const notAnswering = { level: 'experimental' as const, available: false, message: 'REAPER is not answering.' };
    const daw = {
      ...base,
      capabilities: async () => {
        const capabilities = await base.capabilities();
        return gone
          ? { ...capabilities, reachable: false, capabilities: { ...capabilities.capabilities, track_state: notAnswering, record: notAnswering } }
          : capabilities;
      },
    };
    const api = pageApi({
      readAloudReaperState: async () => ({ status: 'not_armed' as const, message: 'No track is armed in REAPER.', playing: false, recording: false }),
    } as Partial<NarrationApi>);
    render(
      <BoothHost api={api} daw={daw} journal={newJournal()} overlay={createOverlayService()}>
        <PortOverrides clients={{ daw }}>
          <BoothNextPage hasManuscript navigate={vi.fn()} />
        </PortOverrides>
      </BoothHost>,
    );
    expect(await screen.findByRole('button', { name: 'Recording setup: REAPER, not armed', hidden: true })).toBeTruthy();
    gone = true;
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /not armed/, hidden: true })).toBeNull());
  });

  // #3748: the create dialog of a Voice folders project lists the voices and Extras to make with the folder; what is ticked at the press is what is made.
  const foldersOptions = {
    folders: true,
    narrator: 'Narrator',
    voices: [
      { name: 'Mara', checked: true },
      { name: 'Dragon 🐉', checked: false },
    ],
    extras: { name: 'Extras', checked: true },
  };

  it('a Voice folders create dialog lists the voices and Extras, and Create sends exactly what is ticked', async () => {
    const { chapterTrackCreate } = renderUnlinked({ chapterCreateOptions: async () => foldersOptions } as Partial<NarrationApi>, 'folders');
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a folder' });
    const group = await within(dialog).findByRole('group', { name: 'Tracks in the new folder' });
    expect(within(group).getByText('Narrator (always)')).toBeTruthy();
    expect(within(group).getByRole('checkbox', { name: 'Mara' }).getAttribute('aria-checked')).toBe('true');
    expect(within(group).getByRole('checkbox', { name: 'Dragon 🐉' }).getAttribute('aria-checked')).toBe('false');
    await userEvent.click(within(group).getByRole('checkbox', { name: 'Dragon 🐉' }));
    await userEvent.click(within(group).getByRole('checkbox', { name: 'Extras' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create a new folder' }));
    expect(chapterTrackCreate).toHaveBeenCalledExactlyOnceWith('c1', { voices: ['Mara', 'Dragon 🐉'], skipped: [], extras: false });
  });

  it('a create that was partly done says what is left in the toast that says it was made (#3748)', async () => {
    const message = 'REAPER added 1 of the 3 tracks asked for. Add the rest in REAPER.';
    const made = (guid: string, name: string, index: number) => ({ guid, name, index, notVoice: false });
    const link = {
      trackGuid: '{NEW}',
      chapterId: 'c1',
      chapterTitle: 'Chapter 1',
      confirmedAt: '2026-10-23T10:00:00Z',
      origin: 'manual' as const,
      match: null,
    };
    const { overlay } = renderUnlinked(
      {
        chapterCreateOptions: async () => foldersOptions,
        chapterTrackCreate: async () => ({
          outcome: 'created' as const,
          documentId: 'doc',
          link,
          displaced: null,
          mappings: [link],
          track: { guid: '{NEW}', name: 'Chapter 1', index: 0 },
          voice: { guid: '{N}', name: 'Narrator', index: 1 },
          children: [made('{N}', 'Narrator', 1)],
          message,
        }),
      } as Partial<NarrationApi>,
      'folders',
    );
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a folder' });
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Create a new folder' }));
    await waitFor(() =>
      expect(
        overlay
          .getSnapshot()
          .toasts.map((t) => t.text)
          .join(' '),
      ).toContain(`created and linked. ${message}`),
    );
  });

  // qa-breaker B1: a Create pressed before the list is there would make tracks the dialog never showed, so it waits for the list.
  it('Create waits for the list of what the folder is made with, and says so on its tooltip', async () => {
    let answer: (options: typeof foldersOptions) => void = () => {};
    const { chapterTrackCreate } = renderUnlinked(
      { chapterCreateOptions: () => new Promise<typeof foldersOptions>((resolve) => (answer = resolve)) } as Partial<NarrationApi>,
      'folders',
    );
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a folder' });
    const create = await within(dialog).findByRole('button', { name: 'Create a new folder' });
    expect(create.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(create);
    expect(chapterTrackCreate).not.toHaveBeenCalled();
    answer(foldersOptions);
    await within(dialog).findByRole('group', { name: 'Tracks in the new folder' });
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Create a new folder' }).getAttribute('aria-disabled')).not.toBe('true'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create a new folder' }));
    expect(chapterTrackCreate).toHaveBeenCalledTimes(1);
  });

  // qa-breaker B2: Check again, and the window regaining focus, read what the folder is made with again, keeping the ticks already made.
  it('Check again reads the list again', async () => {
    const read = vi.fn(async () => foldersOptions);
    renderUnlinked({ chapterCreateOptions: read } as Partial<NarrationApi>, 'folders');
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a folder' });
    await within(dialog).findByRole('group', { name: 'Tracks in the new folder' });
    const before = read.mock.calls.length;
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(before));
  });

  it('the window regaining focus reads the list again, keeps the ticks made, and Create sends the new voice too', async () => {
    let options = foldersOptions;
    const read = vi.fn(async () => options);
    const { chapterTrackCreate } = renderUnlinked({ chapterCreateOptions: read } as Partial<NarrationApi>, 'folders');
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a folder' });
    const group = await within(dialog).findByRole('group', { name: 'Tracks in the new folder' });
    await userEvent.click(within(group).getByRole('checkbox', { name: 'Mara' }));
    const before = read.mock.calls.length;
    options = { ...foldersOptions, voices: [...foldersOptions.voices, { name: 'King', checked: true }] };
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(before));
    await within(group).findByRole('checkbox', { name: 'King' });
    expect(within(group).getByRole('checkbox', { name: 'Mara' }).getAttribute('aria-checked')).toBe('false');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create a new folder' }));
    expect(chapterTrackCreate).toHaveBeenCalledExactlyOnceWith('c1', { voices: ['King'], skipped: ['Mara', 'Dragon 🐉'], extras: true });
  });

  // qa-breaker B8: a dialog closed while a create is out and opened again shows it busy and sends no second create.
  it('a dialog reopened while a create is out shows it busy and sends no second create', async () => {
    let finish: () => void = () => {};
    const link = {
      trackGuid: '{NEW}',
      chapterId: 'c1',
      chapterTitle: 'Chapter 1',
      confirmedAt: '2026-10-23T10:00:00Z',
      origin: 'manual' as const,
      match: null,
    };
    const slow = vi.fn(
      () =>
        new Promise<ChapterTrackCreateResult>((resolve) => {
          finish = () =>
            resolve({ outcome: 'created', documentId: 'doc', link, displaced: null, mappings: [link], track: { guid: '{NEW}', name: 'Chapter 1', index: 0 } });
        }),
    );
    renderUnlinked({ chapterCreateOptions: async () => foldersOptions, chapterTrackCreate: slow } as Partial<NarrationApi>, 'folders');
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a folder' });
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Create a new folder' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Not linked to a folder. Show details', hidden: true }));
    const again = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a folder' });
    const create = await within(again).findByRole('button', { name: 'Create a new folder' });
    await userEvent.click(create);
    expect(slow).toHaveBeenCalledTimes(1);
    act(() => finish());
  });

  it('a create dialog whose list cannot be read still creates, with the last pick the host remembers', async () => {
    const { chapterTrackCreate, overlay } = renderUnlinked(
      {
        chapterCreateOptions: async () => {
          throw new Error('host down');
        },
      } as Partial<NarrationApi>,
      'folders',
    );
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a folder' });
    // A list that cannot be read is said once, as a toast, not as a line in the dialog.
    await waitFor(() =>
      expect(overlay.getSnapshot().toasts.map((t) => t.text)).toContain(
        'The tracks a new folder is made with could not be read, so Create uses the last choice.',
      ),
    );
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Create a new folder' }));
    expect(within(dialog).queryByRole('group', { name: 'Tracks in the new folder' })).toBeNull();
    expect(chapterTrackCreate).toHaveBeenCalledExactlyOnceWith('c1');
  });

  it('a flat project has no list to choose from and Create sends no choice', async () => {
    const { chapterTrackCreate } = renderUnlinked({ chapterCreateOptions: async () => foldersOptions } as Partial<NarrationApi>);
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' });
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Create a new track' }));
    expect(within(dialog).queryByRole('group', { name: 'Tracks in the new folder' })).toBeNull();
    expect(chapterTrackCreate).toHaveBeenCalledExactlyOnceWith('c1');
  });

  // #3271: the layout is a project setting, so a Voice folders project is never told that a chapter records on a track.
  it('in a Voice folders project the prompt, the chip, the footer and the toast after Create a new folder all say folder', async () => {
    const { overlay, chapterTrackCreate } = renderUnlinked({}, 'folders');
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a folder' });
    expect(within(dialog).getByText("Record can't start until Chapter One has a folder of voice tracks to record on.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not linked to a folder. Show details', hidden: true })).toBeTruthy();
    expect(screen.getByText('Chapter One has no folder to record on. Press Record to link one.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Recording setup: REAPER, no folder', hidden: true })).toBeTruthy();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Create a new folder' }));
    expect(chapterTrackCreate).toHaveBeenCalledWith('c1');
    await waitFor(() =>
      expect(
        overlay
          .getSnapshot()
          .toasts.map((t) => t.text)
          .join(' '),
      ).toBe('Folder created in REAPER and linked. Save the REAPER project to keep it.'),
    );
  });

  it('creates a track for the chapter, links it, says so, and Record then starts a take', async () => {
    const { daw, overlay, chapterTrackCreate } = renderUnlinked();
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' });
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Create a new track' }));
    expect(chapterTrackCreate).toHaveBeenCalledWith('c1');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      expect(
        overlay
          .getSnapshot()
          .toasts.map((t) => t.text)
          .join(' '),
      ).toMatch(/Track created in REAPER and linked/),
    );
    await waitFor(() => expect(recordButton().getAttribute('aria-disabled')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Not linked to a track. Show details' })).toBeNull();
    await userEvent.click(recordButton());
    await waitFor(() => expect(daw.recordStart).toHaveBeenCalledTimes(1));
  });

  // #3670: the entry arm found no track for the unlinked chapter; the track just created is armed and monitored now, without a second press.
  it('asks the DAW to arm the voice of the track it just created', async () => {
    const dawArmBoothVoice = vi.fn(async (_chapterId: string) => ({ ok: true, message: '', changed: true, undoSteps: 0 }));
    renderUnlinked({ dawArmBoothVoice } as Partial<NarrationApi>);
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' });
    const before = dawArmBoothVoice.mock.calls.length;
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Create a new track' }));
    await waitFor(() => expect(dawArmBoothVoice.mock.calls.length).toBeGreaterThan(before));
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(dawArmBoothVoice.mock.calls.length).toBe(before + 1);
    expect(dawArmBoothVoice).toHaveBeenLastCalledWith('c1');
  });

  // #3670: the chapter's track made by another screen (the Engine panel, Chapter links) while the Booth is on that chapter is armed once it is linked.
  it('asks the DAW to arm the chapter once its track appears from another screen, once', async () => {
    const dawArmBoothVoice = vi.fn(async (_chapterId: string) => ({ ok: true, message: '', changed: true, undoSteps: 0 }));
    let appeared = false;
    renderUnlinked({ dawArmBoothVoice, readAloudReaperState: async () => (appeared ? READY : UNLINKED) } as Partial<NarrationApi>);
    await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' });
    const before = dawArmBoothVoice.mock.calls.length;
    appeared = true;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(dawArmBoothVoice.mock.calls.length).toBe(before + 1));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await act(async () => new Promise((r) => setTimeout(r, 60)));
    expect(dawArmBoothVoice.mock.calls.length).toBe(before + 1);
    expect(dawArmBoothVoice).toHaveBeenLastCalledWith('c1');
  });

  // qa-breaker: "unlinked" is remembered until the DAW answers with a track, so a read that fails or a DAW that is recording by itself between the two is not
  // taken for the track appearing, and does not make the arm be lost either.
  it.each([
    ['a failed read', { status: 'unavailable', reason: 'failed', message: 'x', playing: false, recording: false } as ReadAloudReaperState],
    ['a DAW that is not running', { status: 'unavailable', reason: 'not_running', message: 'x', playing: false, recording: false } as ReadAloudReaperState],
    ['a DAW recording by itself', { status: 'recording_elsewhere', message: 'x', playing: false, recording: false } as ReadAloudReaperState],
  ])('arms once, at the link, when %s comes between the missing track and the appearing one', async (_name, between) => {
    const dawArmBoothVoice = vi.fn(async (_chapterId: string) => ({ ok: true, message: '', changed: true, undoSteps: 0 }));
    let answer: ReadAloudReaperState = UNLINKED;
    renderUnlinked({ dawArmBoothVoice, readAloudReaperState: async () => answer } as Partial<NarrationApi>);
    await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' });
    const before = dawArmBoothVoice.mock.calls.length;
    const refocus = async () => {
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await act(async () => new Promise((r) => setTimeout(r, 40)));
    };
    answer = between;
    await refocus();
    expect(dawArmBoothVoice.mock.calls.length).toBe(before);
    answer = READY;
    await refocus();
    await waitFor(() => expect(dawArmBoothVoice.mock.calls.length).toBe(before + 1));
    await refocus();
    expect(dawArmBoothVoice.mock.calls.length).toBe(before + 1);
  });

  it('a chapter that stays unlinked asks nothing however the DAW comes and goes', async () => {
    const dawArmBoothVoice = vi.fn(async (_chapterId: string) => ({ ok: true, message: '', changed: true, undoSteps: 0 }));
    let answer: ReadAloudReaperState = UNLINKED;
    renderUnlinked({ dawArmBoothVoice, readAloudReaperState: async () => answer } as Partial<NarrationApi>);
    await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' });
    const before = dawArmBoothVoice.mock.calls.length;
    for (const next of [{ ...UNLINKED, status: 'unavailable', reason: 'not_running' } as ReadAloudReaperState, UNLINKED, UNLINKED]) {
      answer = next;
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await act(async () => new Promise((r) => setTimeout(r, 40)));
    }
    expect(dawArmBoothVoice.mock.calls.length).toBe(before);
  });

  it("keeps the chip and says the DAW's refusal as a toast when the track cannot be added", async () => {
    const message = 'REAPER is not connected to this app, so no track can be added. Start REAPER, then try again.';
    const { overlay } = renderUnlinked({ chapterTrackCreate: async () => ({ outcome: 'refused', reason: 'standalone', message }) } as Partial<NarrationApi>);
    const dialog = await screen.findByRole('dialog', { name: 'Chapter One is not linked to a track' });
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Create a new track' }));
    await waitFor(() => expect(overlay.getSnapshot().toasts.map((t) => t.text)).toContain(message));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(recordButton().getAttribute('aria-disabled')).toBe('true');
  });

  it('a chapter linked to several tracks says so and offers to keep one', async () => {
    renderUnlinked({
      readAloudReaperState: async () => ({ ...UNLINKED, reason: 'several_links', message: '"Chapter 1" is linked to 2 tracks.' }),
    } as Partial<NarrationApi>);
    expect(await screen.findByRole('dialog', { name: 'Chapter One is linked to more than one track' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Linked to several tracks. Show details', hidden: true })).toBeTruthy();
  });

  // #3368: the Engine says "Track missing" for a link to a track the project no longer has; the Booth said "Not linked to a track".
  it('a chapter whose linked track is gone says so, not that it is not linked', async () => {
    renderUnlinked({
      readAloudReaperState: async () => ({
        ...UNLINKED,
        reason: 'track_missing',
        message: 'The track linked to "Chapter 1" is no longer in the REAPER project.',
      }),
    } as Partial<NarrationApi>);
    expect(await screen.findByRole('dialog', { name: /’s track is not in the project$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Track missing. Show details', hidden: true })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Not linked to a track. Show details', hidden: true })).toBeNull();
  });

  it.each([
    ['flat', 'track', 'Track missing'],
    ['folders', 'folder', 'Folder missing'],
  ] as const)(
    'a missing link in a %s project: footer says the %s is not in the project, never that there is none, and the chips say what the Engine says',
    async (layout, noun, chip) => {
      renderUnlinked({ readAloudReaperState: async () => ({ ...UNLINKED, reason: 'track_missing', message: 'gone' }) } as Partial<NarrationApi>, layout);
      await screen.findByRole('dialog');
      const why = document.getElementById('brec-why')?.textContent ?? '';
      expect(why).toContain(`${noun} is not in the project`);
      expect(why).not.toContain(`has no ${noun}`);
      expect(screen.getByRole('button', { name: `${chip}. Show details`, hidden: true })).toBeTruthy();
      expect(screen.getByRole('button', { name: `Recording setup: REAPER, ${chip.toLowerCase()}`, hidden: true })).toBeTruthy();
    },
  );
});

describe('a check that ends in the link notice (#4045)', () => {
  it('leaves it to the notice: no message stays beside it', async () => {
    let link = READY;
    let quiet = false;
    const base = dawFor('reaper');
    const capabilities = vi.fn(async () => {
      if (quiet) throw new Error('gone');
      return base.capabilities();
    });
    const { overlay } = renderUnlinked({ readAloudReaperState: async () => link } as Partial<NarrationApi>, 'flat', { capabilities });
    await waitFor(() => expect(recordButton().getAttribute('aria-disabled')).toBeNull());
    quiet = true;
    await act(async () => void window.dispatchEvent(new Event('focus')));
    const texts = () => overlay.getSnapshot().toasts.map((toast) => toast.text);
    await waitFor(() => expect(texts().join(' ')).toContain("Can't tell whether REAPER is ready"));
    const check = document.querySelector('[data-record-why] button')!;
    // The DAW answers again, and the chapter now has no track: the chip and its dialog say so.
    quiet = false;
    link = UNLINKED;
    await act(async () => void fireEvent.click(check));
    await screen.findByRole('dialog');
    await waitFor(() => expect(texts()).toEqual([]));
  });
});

describe('every other press that cannot start a take is said in front of the narrator', () => {
  /** A Booth whose first press is refused; the DAW's reads can then be held so that a check never answers. */
  async function refusedPress() {
    const sentence = 'REAPER did not confirm within 3 seconds. Nothing started.';
    const base = dawFor('reaper');
    const daw = {
      ...base,
      recordStart: vi.fn(async () => ({ ok: false, changed: false, message: sentence, undoSteps: 0, refused: sentence })),
    };
    const overlay = createOverlayService();
    render(
      <BoothHost api={pageApi()} daw={daw} journal={newJournal()} overlay={overlay}>
        <PortOverrides clients={{ daw }}>
          <BoothNextPage hasManuscript navigate={vi.fn()} />
        </PortOverrides>
      </BoothHost>,
    );
    await waitFor(() => expect(recordButton().getAttribute('aria-disabled')).toBeNull());
    await userEvent.click(recordButton());
    await waitFor(() => expect(overlay.getSnapshot().toasts.some((t) => t.text === sentence)).toBe(true));
    const toast = overlay.getSnapshot().toasts.find((t) => t.text === sentence)!;
    const takeStarts = () => daw.recordStart.mockImplementation((...args: never[]) => (base.recordStart as (...a: never[]) => never)(...args));
    const texts = () => overlay.getSnapshot().toasts.map((t) => t.text);
    return { toast, takeStarts, texts, sentence };
  }

  // Changed (#5046): the message has no button, the app keeps checking; the next press asks the DAW afresh.
  it('a refusal at the press is a message with no button, and it goes when a take starts', async () => {
    const { toast, takeStarts, texts, sentence } = await refusedPress();
    expect(toast.tone).toBe('error');
    expect(toast.action).toBeUndefined();
    takeStarts();
    await userEvent.click(recordButton());
    await waitFor(() => expect(texts()).not.toContain(sentence));
  });

  it('a check from the footer that was never answered says so, and that goes when Record works again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const base = dawFor('reaper');
      let link: 'up' | 'gone' | 'held' = 'up';
      const daw = {
        ...base,
        capabilities: vi.fn(() => (link === 'up' ? base.capabilities() : link === 'gone' ? Promise.reject(new Error('gone')) : new Promise<never>(() => {}))),
      };
      const overlay = createOverlayService();
      render(
        <BoothHost api={pageApi()} daw={daw} journal={newJournal()} overlay={overlay}>
          <PortOverrides clients={{ daw }}>
            <BoothNextPage hasManuscript navigate={vi.fn()} />
          </PortOverrides>
        </BoothHost>,
      );
      const texts = () => overlay.getSnapshot().toasts.map((t) => t.text);
      await waitFor(() => expect(recordButton().getAttribute('aria-disabled')).toBeNull());
      link = 'gone';
      await act(async () => void window.dispatchEvent(new Event('focus')));
      await waitFor(() => expect(texts().join(' ')).toContain("Can't tell whether REAPER is ready"));
      link = 'held';
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Check again' })));
      await act(async () => void (await vi.advanceTimersByTimeAsync(21_000)));
      await waitFor(() => expect(texts().join(' ')).toContain('has not answered yet.'));
      link = 'up';
      await act(async () => void window.dispatchEvent(new Event('focus')));
      await waitFor(() => expect(texts().join(' ')).not.toContain('has not answered yet.'));
    } finally {
      vi.useRealTimers();
    }
  });
});
