// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { failTwiceMore, fakeClock } from '../../fixtures/toasts';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '../../overlay/overlayService';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_CHAPTERS } from '../../api/mockFixtures';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { Table, TableBody } from '../primitives/Table';
import { NoTrackRow } from './NoTrackRow';
import { VoiceSetupProvider } from './voiceLayout';
import type { Voice } from './voices';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const chapterId = WIRE_CHAPTERS[0].id;
const voice = (name: string, key: string): Voice => ({ guid: `{${name}}`, name, key, narrator: key === '0', notVoice: false, characters: [] });
const VOICES = [voice('Narrator', '0'), voice('Extras', '1')];

function show(props: Partial<Parameters<typeof NoTrackRow>[0]> = {}, arrange: (api: ReturnType<typeof createMockApi>) => void = () => {}) {
  const api = createMockApi({}, { voiceFolders: true });
  arrange(api);
  const given = { notify: vi.fn(), onAdded: vi.fn(), onAssigned: vi.fn() };
  render(
    <ApiProvider api={api}>
      <VoiceSetupProvider projectFolder="C:/Projects/Alice">
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={given.notify}>
          <section>
            <div data-after-retry="">
              <button type="button">Chapter 1</button>
            </div>
            <Table label="Voices">
              <TableBody>
                <NoTrackRow
                  chapterId={chapterId}
                  voices={VOICES}
                  choices={[VOICES[1]]}
                  characters={[{}]}
                  narrow={false}
                  recording={false}
                  {...given}
                  {...props}
                />
              </TableBody>
            </Table>
          </section>
        </ChapterTrackStateProvider>
      </VoiceSetupProvider>
    </ApiProvider>,
  );
  return { api, ...given };
}

const press = async (name: RegExp) => userEvent.click(await screen.findByRole('button', { name }));
const pick = async (name: RegExp) => userEvent.click(await screen.findByRole('menuitem', { name }));

describe('the Voices card\'s "No track" row', () => {
  it('adds a track for each missing speaker, puts the voice back and says what was made', async () => {
    const { api, notify, onAdded } = show();
    const add = vi.spyOn(api, 'boothVoiceAdd');
    const back = vi.spyOn(api, 'boothVoiceSet');
    const before = await api.boothVoiceGet(chapterId);
    await press(/^Add .*track/);
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    const names = add.mock.calls.map((call) => call[1]);
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain('Narrator');
    expect(back).toHaveBeenCalledWith(chapterId, before.trackGuid);
    expect(notify.mock.calls.at(-1)![0]).toMatch(/^Added \d+ tracks? in REAPER: /);
  });

  it('puts every missing speaker on the track chosen', async () => {
    const { api, notify, onAssigned } = show();
    const set = vi.spyOn(api, 'voiceTracksSetCharacters');
    await press(/existing track$/);
    await pick(/^Extras$/);
    await waitFor(() => expect(onAssigned).toHaveBeenCalledWith('{Extras}'));
    expect(set.mock.calls[0][0]).toBe('Extras');
    expect(set.mock.calls[0][1].length).toBeGreaterThan(0);
    expect(notify.mock.calls.at(-1)![0]).toMatch(/recorded on Extras now\.$/);
  });

  it('puts the voice back and says what was not added when the host fails part way', async () => {
    const { api, notify, onAdded } = show();
    api.boothVoiceAdd = async () => {
      throw new Error('The track was added, but its characters were not saved.');
    };
    const back = vi.spyOn(api, 'boothVoiceSet');
    await press(/^Add .*track/);
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    expect(back).toHaveBeenCalled();
    expect(notify.mock.calls.at(-1)![0]).toMatch(/was not added: .*characters were not saved/);
  });

  it('says so when the voice cannot be put back', async () => {
    const { api, notify, onAdded } = show();
    api.boothVoiceSet = async () => ({ outcome: 'refused', reason: 'starting', message: 'A take is starting.' }) as never;
    await press(/^Add .*track/);
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^The chapter may now record on .+, not its earlier voice\. A take is starting\.$/), 'error');
  });

  it('adds nothing when the current voice cannot be read', async () => {
    const { api, notify } = show();
    api.boothVoiceGet = async () => {
      throw new Error('The voice could not be read.');
    };
    const add = vi.spyOn(api, 'boothVoiceAdd');
    await press(/^Add .*track/);
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('could not be read'), 'error'));
    expect(add).not.toHaveBeenCalled();
  });

  it('allows one assignment at a time', async () => {
    const { api } = show();
    api.voiceTracksSetCharacters = vi.fn(() => new Promise<never>(() => {}));
    await press(/existing track$/);
    await pick(/^Extras$/);
    await press(/existing track$/);
    expect(screen.queryByRole('menuitem', { name: /^Extras$/ })).toBeNull();
    expect(api.voiceTracksSetCharacters).toHaveBeenCalledTimes(1);
  });

  it('keeps the characters the chosen track already records', async () => {
    // No assignment is saved for this track: it records a character by its name, which an assignment would replace.
    const court = { ...voice('Court', '1'), characters: [{ id: 'kept', name: 'Kept', source: 'name' as const }] };
    const { api } = show({ choices: [court] });
    const set = vi.spyOn(api, 'voiceTracksSetCharacters');
    await press(/existing track$/);
    await pick(/^Court$/);
    await waitFor(() => expect(set).toHaveBeenCalled());
    expect(set.mock.calls[0]![1]).toContain('kept');
  });

  it('puts focus back on the button when the assignment cannot be saved', async () => {
    const { api } = show();
    api.voiceTracksSetCharacters = async () => {
      throw new Error('The file is locked.');
    };
    await press(/existing track$/);
    await pick(/^Extras$/);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /existing track$/ })));
  });

  it('holds the other button while the tracks are being added', async () => {
    const { api } = show();
    api.boothVoiceAdd = () => new Promise(() => {});
    const set = vi.spyOn(api, 'voiceTracksSetCharacters');
    await press(/^Add .*track/);
    const use = screen.getByRole('button', { name: /existing track$/ });
    expect(use.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(use);
    expect(screen.queryByRole('menuitem', { name: /^Extras$/ })).toBeNull();
    expect(set).not.toHaveBeenCalled();
  });

  it('holds Add while the assignment is saved', async () => {
    const { api } = show();
    api.voiceTracksSetCharacters = () => new Promise(() => {});
    const add = vi.spyOn(api, 'boothVoiceAdd');
    await press(/existing track$/);
    await pick(/^Extras$/);
    await press(/^Add .*track/);
    expect(add).not.toHaveBeenCalled();
  });

  it.each([
    ['all made', Infinity, /^Added 7 tracks in REAPER\.$/],
    ['the seventh refused', 6, /^Added 6 tracks in REAPER\. .+ was not added: No room\.$/],
  ])('counts more than five tracks without repeating the count (%s)', async (_, allowed, said) => {
    const many = Array.from({ length: 7 }, (_, at) => `Speaker ${at}`);
    let made = 0;
    const { notify } = show({}, (api) => {
      const entities = api.guideEntities.bind(api);
      api.guideEntities = async () => {
        const known = await entities();
        return [
          ...known,
          ...many.map((name) => ({ ...known.find((entity) => entity.canonical_name === 'Alice')!, id: name, canonical_name: name, aliases: [] })),
        ];
      };
      api.guideDialogueCues = async () => many.map((name) => ({ id: name, paragraphId: name, quote_start: 0, quote_end: 8, speaker_entity_id: name }) as never);
      api.manuscriptParagraphs = async () => many.map((name, index) => ({ id: name, index, text: '“Hello.”' }) as never);
      api.boothVoiceAdd = async (_chapter, name) =>
        ++made > allowed
          ? ({ outcome: 'refused', reason: 'daw', message: 'No room.' } as never)
          : ({ outcome: 'added', trackGuid: `{${made}}`, name } as never);
    });
    await press(/^Add /);
    await waitFor(() => expect(notify).toHaveBeenCalled());
    expect(notify.mock.calls.at(-1)![0]).toMatch(said);
  });

  it('is off with its reason during a take', async () => {
    const { api } = show({ recording: true });
    const add = vi.spyOn(api, 'boothVoiceAdd');
    await press(/^Add .*track/);
    expect(add).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^Add .*track/ }).getAttribute('aria-disabled')).toBe('true');
  });

  // Issue #3850: a speaker who may have no track is never left unsaid.
  it('says when it could not tell, with one Retry that reads all that failed and stays until it works', async () => {
    let api!: ReturnType<typeof createMockApi>;
    const run = vi.fn(() => Promise.resolve());
    const charactersAgain = { what: 'The characters', unread: true, failure: { why: 'The Story Bible is busy.', at: 0 }, busy: false, run };
    fakeClock();
    show({ charactersAgain }, (mock) => {
      api = mock;
      api.guideDialogueCues = vi.fn(async () => Promise.reject(new Error('The Story Bible is busy.')));
    });
    const retry = await screen.findByRole('button', { name: 'Read again what could not be read' });
    expect(screen.getByRole('row', { name: /No track/ }).textContent).toContain('Could not be read');
    await failTwiceMore();
    await waitFor(() =>
      expect(overlay.getSnapshot().toasts.map((toast) => toast.text)).toEqual([
        'The characters could not be read. The app keeps trying. Reason: The Story Bible is busy.',
      ]),
    );
    const before = { run: run.mock.calls.length, cues: vi.mocked(api.guideDialogueCues).mock.calls.length };
    retry.focus();
    await userEvent.keyboard('{Enter}');
    expect(run).toHaveBeenCalledTimes(before.run + 1);
    await waitFor(() => expect(api.guideDialogueCues).toHaveBeenCalledTimes(before.cues + 1));
    expect(document.activeElement).toBe(retry);
  });

  it('draws the row again once the read works, and hands the keyboard to the chapter picker', async () => {
    let fail = true;
    fakeClock();
    show({}, (api) => {
      const read = api.guideDialogueCues.bind(api);
      api.guideDialogueCues = async () => (fail ? Promise.reject(new Error('busy')) : read());
    });
    const retry = await screen.findByRole('button', { name: 'Read again what could not be read' });
    await failTwiceMore();
    await waitFor(() =>
      expect(overlay.getSnapshot().toasts.map((toast) => toast.text)).toEqual([
        'Who speaks in the chapter could not be read. The app keeps trying. Reason: busy',
      ]),
    );
    fail = false;
    retry.focus();
    await userEvent.keyboard('{Enter}');
    await screen.findByRole('button', { name: /^Add .*track/ });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Chapter 1' })));
    expect(overlay.getSnapshot().toasts).toEqual([]);
  });

  // A choice made on a setup that was not read would replace the saved one.
  it('counts an unread voice setup as unread, and its Retry reads it too', async () => {
    const run = vi.fn(() => Promise.resolve());
    show({ setupAgain: { what: 'The voice setup', unread: true, failure: { why: 'no', at: 0 }, busy: false, run } });
    await userEvent.click(await screen.findByRole('button', { name: 'Read again what could not be read' }));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('says the unread characters once, whichever chapter is chosen', async () => {
    const charactersAgain = { what: 'The characters', unread: true, failure: { why: 'busy', at: 0 }, busy: false, run: () => undefined };
    const api = createMockApi({}, { voiceFolders: true });
    api.guideDialogueCues = vi.fn(async () => Promise.reject(new Error('busy')));
    const at = (id: string) => (
      <ApiProvider api={api}>
        <table>
          <tbody>
            <NoTrackRow
              chapterId={id}
              voices={VOICES}
              choices={[]}
              characters={[]}
              charactersAgain={charactersAgain}
              narrow={false}
              recording={false}
              notify={() => {}}
              onAdded={() => {}}
              onAssigned={() => {}}
            />
          </tbody>
        </table>
      </ApiProvider>
    );
    fakeClock();
    const view = render(at(WIRE_CHAPTERS[0].id));
    const said = () => overlay.getSnapshot().toasts;
    await failTwiceMore();
    await waitFor(() => expect(said().map((toast) => toast.text)).toEqual(['The characters could not be read. The app keeps trying. Reason: busy']));
    act(() => overlay.dismissToast(said()[0].id));
    const reads = vi.mocked(api.guideDialogueCues).mock.calls.length;
    view.rerender(at(WIRE_CHAPTERS[1].id));
    await waitFor(() => expect(api.guideDialogueCues).toHaveBeenCalledTimes(reads + 1));
    await act(async () => {});
    expect(said()).toEqual([]);
  });

  it('says nothing of a chapter that is still being read, after another could not be', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    let fail!: () => void;
    api.guideDialogueCues = vi
      .fn()
      .mockRejectedValueOnce(new Error('busy'))
      .mockReturnValue(new Promise((_, reject) => (fail = () => reject(new Error('busy')))));
    const at = (id: string) => (
      <ApiProvider api={api}>
        <table>
          <tbody>
            <NoTrackRow
              chapterId={id}
              voices={VOICES}
              choices={[]}
              characters={[{}]}
              narrow={false}
              recording={false}
              notify={() => {}}
              onAdded={() => {}}
              onAssigned={() => {}}
            />
          </tbody>
        </table>
      </ApiProvider>
    );
    fakeClock();
    const view = render(at(WIRE_CHAPTERS[0].id));
    await screen.findByText('Could not be read');
    view.rerender(at(WIRE_CHAPTERS[1].id));
    expect(screen.queryByText('Could not be read')).toBeNull();
    expect(overlay.getSnapshot().toasts).toEqual([]);
    await waitFor(() => expect(api.guideDialogueCues).toHaveBeenCalledTimes(2));
    await act(async () => fail());
    expect(screen.getByText('Could not be read')).toBeTruthy();
    // Said once the app's own two reads of this chapter have failed too.
    for (const wait of [2000, 10_000]) {
      await act(async () => void (await vi.advanceTimersByTimeAsync(wait)));
      await act(async () => fail());
    }
    await waitFor(() => expect(overlay.getSnapshot().toasts).toHaveLength(1));
  });
});
