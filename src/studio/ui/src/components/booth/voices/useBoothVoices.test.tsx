// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { WIRE_CHAPTERS } from '../../../api/mockFixtures';
import { VoiceSetupProvider } from '../../engine/voiceLayout';
import { destinationFor } from '../../engine/destination';
import { LIVE_TRACKS_ABANDON_MS } from '../../engine/useLiveTracks';
import { ChapterTrackStateProvider } from '../../chapterTracks/ChapterTrackState';
import { SEEDED_DOCUMENT_ID, seedTrackCopy } from '../../chapterTracks/seedTrackCopy';
import { pageTookFocusFrom } from '../../primitives/focusReturn';
import { useMemo } from 'react';
import { isCharacter } from '../../../storyBibleTypes.selectors';
import { useBoothStoryBible } from '../page/useBoothStoryBible';
import { useBoothVoices, type BoothVoices } from './useBoothVoices';
import { START_CALLED_OFF_SENT, VOICE_KEY_START_OUT } from '../toastSentences';
import { createOverlayService, overlay } from '../../../overlay/overlayService';
import type { DawClient } from '../../../ports/daw';
import { callOffSentStart, endCalledOff } from '../record/calledOffStart';
import { PRESS_NOTE_TOPIC } from '../record/pressLimits';
import { START_GUARD_MS } from '../record/useRecordControl';
import { clearToasts, failTwiceMore, fakeClock, toasts, toastTexts } from '../../../fixtures/toasts';

afterEach(() => {
  cleanup();
  clearToasts();
  vi.useRealTimers();
});

const TRACKS_SAID = 'The tracks could not be read. The app keeps trying. Reason: The tracks are locked.';

/** What is said of the read of the voice the host records on, which goes with the page and so is not `notify`'s. */
const voiceUnread = () => overlay.getSnapshot().toasts.filter((toast) => toast.text.startsWith('The voice this chapter records on could not be read.'));

const chapterId = WIRE_CHAPTERS[0].id;

/** The voices with the page's one copy of the Story Bible, as the Booth page wires them. */
function useVoicesOfPage(options: Omit<Parameters<typeof useBoothVoices>[0], 'characters' | 'readCharacters'>) {
  const { entities, types, readNames } = useBoothStoryBible();
  const characters = useMemo(() => (entities ?? []).filter((entity) => isCharacter(types ?? [], entity.category)), [entities, types]);
  return useBoothVoices({ ...options, characters, readCharacters: readNames });
}

type Extra = {
  coldRead?: boolean;
  hush?: boolean;
  stopTake?: () => Promise<boolean>;
  startTake?: () => Promise<unknown>;
  onNoTrack?: (key: number) => void;
  asking?: boolean;
  heldInDaw?: string;
  startOut?: () => boolean;
  punchStarting?: () => boolean;
  echoesStop?: () => boolean;
};

async function mount(seed: Parameters<typeof createMockApi>[1], recording = false, given?: ReturnType<typeof createMockApi>, extra: Extra = {}) {
  const api = given ?? createMockApi({}, seed);
  const notify = vi.fn();
  const hook: { current?: BoothVoices } = {};
  const props: Extra & { recording: boolean } = { recording, ...extra };
  function Probe() {
    hook.current = useVoicesOfPage({ chapterId, notify, ...props });
    return null;
  }
  const tree = () => (
    <ApiProvider api={api}>
      <VoiceSetupProvider projectFolder="C:/Projects/Alice">
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
          <Probe />
        </ChapterTrackStateProvider>
      </VoiceSetupProvider>
    </ApiProvider>
  );
  const view = render(tree());
  const rerender = (next: Extra) => act(async () => view.rerender((Object.assign(props, next), tree())));
  for (let i = 0; i < 10 && (hook.current?.voices.length ?? 0) === 0; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
  return { api, notify, rerender, hook: hook as { current: BoothVoices } };
}

describe("the Booth's voices", () => {
  // #4303: a relaunch on a link where the host's tracks read is out for good still lists the voices of the last run, from the copy.
  it('lists the voices from the copy of the last run while the tracks read has not answered', async () => {
    window.localStorage.clear();
    await seedTrackCopy('C:/Projects/Alice', { voiceFolders: true });
    const api = createMockApi({}, { voiceFolders: true, heldTracksMs: Infinity });
    const notify = vi.fn();
    const hook: { current?: BoothVoices } = {};
    function Probe() {
      hook.current = useVoicesOfPage({ chapterId, notify, recording: false });
      return null;
    }
    render(
      <ApiProvider api={api}>
        <VoiceSetupProvider projectFolder="C:/Projects/Alice">
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify} documentId={SEEDED_DOCUMENT_ID}>
            <Probe />
          </ChapterTrackStateProvider>
        </VoiceSetupProvider>
      </ApiProvider>,
    );
    await waitFor(() => expect(hook.current?.voices.map((voice) => voice.name)).toEqual(['Narrator', 'White Rabbit', 'Extras']));
    expect(hook.current?.linkKind).not.toBe('unread');
    expect(notify).not.toHaveBeenCalled();
    window.localStorage.clear();
  });

  it('says the link is unread, not that the chapter has none, when the links read failed', async () => {
    const api = createMockApi(
      {
        chapterTrackMapList: async () => {
          throw new Error('the links file is locked');
        },
      },
      { voiceFolders: true },
    );
    const { hook } = await mount({ voiceFolders: true }, false, api);
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(hook.current.linkKind).toBe('unread');
  });

  it('a voice folder lists its tracks with their keys and starts on the Narrator voice', async () => {
    const { hook } = await mount({ voiceFolders: true });
    expect(hook.current.voices.map((voice) => [voice.key, voice.name])).toEqual([
      ['0', 'Narrator'],
      ['1', 'White Rabbit'],
      ['2', 'Extras'],
    ]);
    expect(hook.current.current?.name).toBe('Narrator');
  });

  it("reads the DAW's arms once for a voice switch, after the host's answer and not while the host arms the lane (#3647)", async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const { hook } = await mount({ voiceFolders: true }, false, api);
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    const answer = api.boothVoiceSet.bind(api);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    api.boothVoiceSet = async (...args: Parameters<typeof api.boothVoiceSet>) => {
      await held;
      return answer(...args);
    };
    const read = vi.spyOn(api, 'readAloudReaperState');

    await act(async () => {
      hook.current.byKey(1);
    });
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(read).not.toHaveBeenCalled();

    release();
    await act(async () => new Promise((r) => setTimeout(r, 60)));
    expect(read).toHaveBeenCalledTimes(1);
    expect(hook.current.current?.name).toBe('White Rabbit');
  });

  it('a refused voice choice reads the arms once after the answer, not during it', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const { hook } = await mount({ voiceFolders: true }, false, api);
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    api.boothVoiceSet = async () => {
      await held;
      return { outcome: 'refused', message: 'No.', reason: 'not_armed' } as never;
    };
    const read = vi.spyOn(api, 'readAloudReaperState');
    await act(async () => {
      hook.current.byKey(1);
    });
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(read).not.toHaveBeenCalled();
    release();
    await act(async () => new Promise((r) => setTimeout(r, 60)));
    expect(read).toHaveBeenCalledTimes(1);
    expect(hook.current.current?.name).toBe('Narrator');
  });

  it('a cold read turned off during a choice reads the arms once the choice ends', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const { hook } = await mount({ voiceFolders: true }, false, api);
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    const answer = api.boothVoiceSet.bind(api);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    api.boothVoiceSet = async (...args: Parameters<typeof api.boothVoiceSet>) => {
      await held;
      return answer(...args);
    };
    await act(async () => {
      hook.current.byKey(1);
    });
    release();
    await act(async () => new Promise((r) => setTimeout(r, 60)));
    expect(hook.current.arm.state).not.toBe('unknown');
  });

  it('a voice key chooses that voice through the host, and the next take records on it', async () => {
    const { api, hook } = await mount({ voiceFolders: true });
    await act(async () => hook.current.byKey(2));
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(hook.current.current?.name).toBe('Extras');
    expect((await api.readAloudRecordStart(chapterId)).trackGuid).toBe('{V01CE-EXTRAS}');
  });

  it('a track for a character still in Needs Review names that character, as it does for any other', async () => {
    const { hook } = await mount({ voiceFolders: true });
    await act(async () => void (await hook.current.add('March Hare', [])));
    await waitFor(() => expect(hook.current.voices.some((voice) => voice.name === 'March Hare')).toBe(true));
    const track = hook.current.voices.find((voice) => voice.name === 'March Hare');
    expect(track?.characters.map((character) => character.name)).toEqual(['March Hare']);
  });

  it('making the missing tracks leaves the voice the take records on as it was (#4228)', async () => {
    const { hook } = await mount({ voiceFolders: true });
    expect(hook.current.current?.name).toBe('Narrator');
    let made = false;
    await act(async () => {
      made = await hook.current.createMissing([{ id: 'alice', name: 'Alice' }]);
    });
    await waitFor(() => expect(hook.current.voices.some((voice) => voice.name === 'Alice')).toBe(true));
    expect(made).toBe(true);
    await waitFor(() => expect(hook.current.current?.name).toBe('Narrator'));
  });

  it("the control shows the host's voice: a choice made before the Booth was left is still the one shown", async () => {
    const first = await mount({ voiceFolders: true });
    await act(async () => first.hook.current.byKey(1));
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    cleanup();
    const again = await mount({}, false, first.api);
    for (let i = 0; i < 10 && again.hook.current.current?.name !== 'White Rabbit'; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(again.hook.current.current?.name).toBe('White Rabbit');
    expect((await first.api.readAloudRecordStart(chapterId)).trackGuid).toBe('{V01CE-RABB1T}');
  });

  it("a failed read of the host's voice is read again and then said, and the voices are still listed", async () => {
    fakeClock();
    const api = createMockApi({}, { voiceFolders: true });
    api.boothVoiceGet = async () => {
      throw new Error('The host did not answer.');
    };
    const { notify, hook } = await mount({}, false, api);
    expect(hook.current.voices.map((voice) => voice.name)).toEqual(['Narrator', 'White Rabbit', 'Extras']);
    expect(notify).not.toHaveBeenCalled();
    expect(voiceUnread()).toHaveLength(0);
    await failTwiceMore();
    expect(voiceUnread()).toMatchObject([{ text: expect.stringContaining('The host did not answer.'), tone: 'error' }]);
    expect(voiceUnread()[0].action).toBeUndefined();
    // The Narrator is only what stands in for it: the control names no voice.
    expect(hook.current.unread).toBe(true);
  });

  it('a number past nine (Shift+1 is 11) asks who is in it when the folder has no such voice, and chooses nothing', async () => {
    const onNoTrack = vi.fn();
    const { hook } = await mount({ voiceFolders: true }, false, undefined, { onNoTrack });
    await act(async () => hook.current.byKey(11));
    expect(onNoTrack).toHaveBeenCalledWith(11);
    expect(hook.current.current?.name).toBe('Narrator');
  });

  it('a key with no track, while stopped, asks who is in it and changes nothing else', async () => {
    const onNoTrack = vi.fn();
    const stopTake = vi.fn(async () => true);
    const { notify, hook } = await mount({ voiceFolders: true }, false, undefined, { onNoTrack, stopTake });
    await act(async () => hook.current.byKey(7));
    expect(onNoTrack).toHaveBeenCalledWith(7);
    expect(stopTake).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(hook.current.current?.name).toBe('Narrator');
  });

  it('next and previous wrap around the voices in REAPER order', async () => {
    const { hook } = await mount({ voiceFolders: true });
    await act(async () => hook.current.step(-1));
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(hook.current.current?.name).toBe('Extras');
    await act(async () => hook.current.step(1));
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(hook.current.current?.name).toBe('Narrator');
  });

  it('a flat project has no voices, and its voice keys say why they do nothing', async () => {
    const { notify, hook } = await mount({});
    expect(hook.current.voices).toEqual([]);
    await act(async () => hook.current.byKey(1));
    await act(async () => hook.current.step(1));
    expect(notify).toHaveBeenCalledWith(destinationFor('flat').noVoiceKeys('none'), 'info');
  });

  // #3271: in a Voice folders project the voice keys never say a chapter records on one track; what they say follows what the chapter is linked to.
  it.each([
    ['a folder the saved project does not hold yet (just made)', [], 'unknown', []],
    ['a plain track', [{ guid: '{LINKED}', name: 'Chapter', isFolder: false, depth: 0 }], 'track', []],
    ['a folder with no voices', [{ guid: '{LINKED}', name: 'Chapter', isFolder: true, depth: 0 }], 'empty', []],
    // #3828 finding 5: the fix for a folder whose every track is marked is to turn one back on, not to add a track.
    [
      'a folder whose every track is marked as not a voice',
      [
        { guid: '{LINKED}', name: 'Chapter', isFolder: true, depth: 0 },
        { guid: '{BED}', name: 'Music bed', isFolder: false, depth: 1 },
      ],
      'marked',
      ['{bed}'],
    ],
    // The host leaves out a child another chapter owns, so a folder of one marked bed and one owned track is still all marked.
    [
      'a folder of a marked track and a track another chapter owns',
      [
        { guid: '{LINKED}', name: 'Chapter', isFolder: true, depth: 0 },
        { guid: '{BED}', name: 'Music bed', isFolder: false, depth: 1 },
        { guid: '{OWNED}', name: 'Chapter 2', isFolder: false, depth: 1 },
      ],
      'marked',
      ['{bed}'],
      ['{OWNED}'],
    ],
  ] as const)(
    'in a Voice folders project a voice key on a chapter linked to %s says so',
    async (_what, tracks, kind, marked: readonly string[] = [], owned: readonly string[] = []) => {
      const api = createMockApi({
        voiceTracksGet: async () => ({ layout: 'folders', narratorCharacter: '', narratorGuids: [], notVoiceGuids: [...marked], tracks: [] }),
        chapterTrackMapList: async () => ({
          documentId: 'd',
          mappings: [
            { trackGuid: '{LINKED}', chapterId, chapterTitle: 'Chapter', confirmedAt: '', origin: 'manual' as const, match: null },
            ...owned.map((trackGuid) => ({
              trackGuid,
              chapterId: 'other-chapter',
              chapterTitle: 'Other',
              confirmedAt: '',
              origin: 'manual' as const,
              match: null,
            })),
          ],
        }),
        // The page reads REAPER's live list (#3269), so the stub answers tracksLive.
        tracksLive: async () => ({
          source: 'live' as const,
          reason: '' as const,
          message: '',
          readAt: '2026-11-10T00:00:00Z',
          revision: '',
          project: {
            path: 'a.rpp',
            tracks: tracks.map((track, index) => ({ ...track, index, color: '', muted: false, soloed: false, items: [] })),
          },
        }),
      });
      const { notify, hook } = await mount({}, false, api);
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      await act(async () => hook.current.byKey(1));
      expect(hook.current.linkKind).toBe(kind);
      // The control is drawn in every one of these link states (#4228): the layout says so, whatever the link holds.
      expect(hook.current.folders).toBe(true);
      expect(notify).toHaveBeenCalledWith(destinationFor('folders').noVoiceKeys(kind), 'info');
      if (kind === 'marked') expect(destinationFor('folders').noVoiceKeys(kind)).toContain('Turn one on in the Voices card');
      expect(notify).not.toHaveBeenCalledWith(expect.stringContaining('records on one track'), 'info');
    },
  );

  it('a voice key with no take running starts the take once the host has accepted the voice; a pick from the list does not (#3430)', async () => {
    const startTake = vi.fn(() => Promise.resolve());
    const { hook } = await mount({ voiceFolders: true }, false, undefined, { startTake });
    await act(async () => hook.current.byKey(1));
    await waitFor(() => expect(startTake).toHaveBeenCalledTimes(1));
    expect(hook.current.current?.name).toBe('White Rabbit');
    await act(async () => hook.current.choose(hook.current.voices[2]));
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(startTake).toHaveBeenCalledTimes(1);
  });

  // #4255: the take starts only once the host answers, when the press's time is gone, so the stop guard is asked at the key.
  it('a voice key pressed inside the stop guard chooses the voice and starts no take, however late the host answers', async () => {
    const startTake = vi.fn(() => Promise.resolve());
    let echo = true;
    const api = createMockApi({}, { voiceFolders: true });
    const answer = api.boothVoiceSet.bind(api);
    let release: () => void = () => undefined;
    api.boothVoiceSet = async (...args: Parameters<typeof api.boothVoiceSet>) => {
      await new Promise<void>((resolve) => (release = resolve));
      return answer(...args);
    };
    const { hook } = await mount({ voiceFolders: true }, false, api, { startTake, echoesStop: () => echo });
    act(() => hook.current.byKey(2));
    expect(hook.current.takeQueued).toBe(false);
    echo = false; // The guard's window has passed by the time the host answers.
    await act(async () => release());
    await waitFor(() => expect(hook.current.current?.name).toBe('Extras'));
    expect(startTake).not.toHaveBeenCalled();
  });

  it('a voice key starts its take when the host refuses the voice (#5055), and none while a take runs', async () => {
    const startTake = vi.fn(() => Promise.resolve());
    const refused = await mount({ voiceFolders: true }, false, undefined, { startTake });
    refused.api.boothVoiceSet = async () => ({ outcome: 'refused', reason: 'not_a_voice', message: 'No.' });
    await act(async () => refused.hook.current.byKey(1));
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(startTake).toHaveBeenCalledTimes(1);
    startTake.mockClear();
    cleanup();
    const recording = await mount({ voiceFolders: true }, true, undefined, { startTake });
    await act(async () => recording.hook.current.byKey(1));
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(startTake).not.toHaveBeenCalled();
  });

  // #4125: a voice key that acts tells a popup still leaving (Escape on Record options a moment ago) the page has focus, so it does not give focus back to its trigger after the key.
  // A key the Booth refuses with a notice does not act and takes nothing from the popup: its hand-back stands. Each refusal below leaves it unmarked, each acting key marks it.
  describe('a popup that is still leaving', () => {
    const leavingPopup = () => {
      const popup = document.createElement('div');
      popup.setAttribute('role', 'menu');
      popup.setAttribute('data-ending-style', '');
      document.body.append(popup);
      return popup;
    };
    afterEach(() => document.querySelectorAll('[role="menu"][data-ending-style]').forEach((popup) => popup.remove()));
    const keys: Array<[string, (voices: BoothVoices) => void]> = [
      ['a voice key', (voices) => voices.byKey(1)],
      ['Num +', (voices) => voices.step(1)],
      ['Num -', (voices) => voices.step(-1)],
    ];

    it.each(keys)('keeps its hand-back from %s in Cold read mode (refused: a cold read needs no voice)', async (_name, press) => {
      const { hook } = await mount({ voiceFolders: true }, false, undefined, { coldRead: true });
      const popup = leavingPopup();
      await act(async () => press(hook.current));
      expect(pageTookFocusFrom(popup)).toBe(false);
    });

    it.each(keys)('keeps its hand-back from %s while the DAW holds a take (refused with the DAW notice)', async (_name, press) => {
      const { hook, notify } = await mount({ voiceFolders: true }, true, undefined, { heldInDaw: 'REAPER started this take, so change the voice in REAPER.' });
      const popup = leavingPopup();
      await act(async () => press(hook.current));
      expect(notify).toHaveBeenCalledWith('REAPER started this take, so change the voice in REAPER.', 'info', undefined, expect.anything());
      expect(pageTookFocusFrom(popup)).toBe(false);
    });

    it.each(keys)('keeps its hand-back from %s when the chapter has no voices (refused: the keys say why they do nothing)', async (_name, press) => {
      const { hook } = await mount({});
      const popup = leavingPopup();
      await act(async () => press(hook.current));
      expect(pageTookFocusFrom(popup)).toBe(false);
    });

    it.each(keys)('is told the page has focus by %s once it acts', async (_name, press) => {
      const { hook } = await mount({ voiceFolders: true });
      const popup = leavingPopup();
      await act(async () => press(hook.current));
      expect(pageTookFocusFrom(popup)).toBe(true);
    });
  });

  // Owner, 2026-11-16 (#3430): a cold read records nothing and needs no lane, so in Cold read mode the voices make no host call (no lane choice, no arm read).
  describe('in Cold read mode', () => {
    it('a voice key, a pick from the list and Num + / Num - choose nothing at the host, and say why', async () => {
      const startTake = vi.fn(() => Promise.resolve());
      const { api, notify, hook } = await mount({ voiceFolders: true }, false, undefined, { coldRead: true, startTake });
      const set = vi.spyOn(api, 'boothVoiceSet');
      await act(async () => hook.current.byKey(1));
      await act(async () => hook.current.choose(hook.current.voices[2]));
      await act(async () => hook.current.step(1));
      await act(async () => hook.current.step(-1));
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      expect(set).not.toHaveBeenCalled();
      expect(startTake).not.toHaveBeenCalled();
      expect(hook.current.current?.name).toBe('Narrator');
      expect(notify).toHaveBeenCalledWith('A cold read needs no voice. Choose Record to pick one.', 'info');
    });

    it('a chapter with no voices gets the reason alone, not a pointer to Record', async () => {
      const { notify, hook } = await mount({}, false, undefined, { coldRead: true });
      await act(async () => hook.current.byKey(1));
      expect(notify).toHaveBeenCalledWith('A cold read needs no voice.', 'info');
    });

    it('a key with no track does not ask who is in it', async () => {
      const onNoTrack = vi.fn();
      const { hook } = await mount({ voiceFolders: true }, false, undefined, { coldRead: true, onNoTrack });
      await act(async () => hook.current.byKey(7));
      expect(onNoTrack).not.toHaveBeenCalled();
    });

    it('adding a track and putting a character on a voice make no host call', async () => {
      const { api, notify, hook } = await mount({ voiceFolders: true }, false, undefined, { coldRead: true });
      const add = vi.spyOn(api, 'boothVoiceAdd');
      const setCharacters = vi.spyOn(api, 'voiceTracksSetCharacters');
      let added: boolean | undefined;
      let used: boolean | undefined;
      await act(async () => {
        added = await hook.current.add('Alice', []);
        used = await hook.current.use(hook.current.voices[1], ['c1']);
      });
      expect([added, used]).toEqual([false, false]);
      expect(add).not.toHaveBeenCalled();
      expect(setCharacters).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledWith('A cold read needs no voice. Choose Record to pick one.', 'info');
    });

    it('reads no arm state from the DAW, so the control shows none', async () => {
      const api = createMockApi({}, { voiceFolders: true });
      const read = vi.spyOn(api, 'readAloudReaperState');
      const { hook } = await mount({ voiceFolders: true }, false, api, { coldRead: true });
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      expect(read).not.toHaveBeenCalled();
      expect(hook.current.arm.state).toBe('unknown');
    });

    it('back in Record mode the keys choose and start again', async () => {
      const startTake = vi.fn(() => Promise.resolve());
      const { api, hook } = await mount({ voiceFolders: true }, false, undefined, { coldRead: false, startTake });
      const set = vi.spyOn(api, 'boothVoiceSet');
      await act(async () => hook.current.byKey(1));
      await waitFor(() => expect(startTake).toHaveBeenCalledTimes(1));
      expect(set).toHaveBeenCalledTimes(1);
    });
  });

  describe('a take a voice key asked for, on a slow DAW link (#4355)', () => {
    /** A host that answers the choice only when the test says, with `more` on top of its own answer. */
    const held = async (more: object = {}, options: { startTake: () => Promise<unknown> }) => {
      const api = createMockApi({}, { voiceFolders: true });
      const set = api.boothVoiceSet.bind(api);
      let release: () => void = () => {};
      api.boothVoiceSet = async (chapter, guid) => {
        await new Promise<void>((resolve) => (release = resolve));
        return { ...(await set(chapter, guid)), ...more };
      };
      const view = await mount({ voiceFolders: true }, false, api, options);
      await act(async () => view.hook.current.byKey(1));
      const answer = () =>
        act(async () => {
          release();
          await new Promise((r) => setTimeout(r, 20));
        });
      return { ...view, answer };
    };

    // #5055 replaces #4355's "no take": a voice the DAW never confirmed is still the voice chosen, and the key is a press that starts a take.
    it('is started on a voice the DAW never confirmed', async () => {
      const startTake = vi.fn(() => Promise.resolve());
      const { hook, answer } = await held({ armed: undefined, reason: 'timeout', message: 'REAPER did not confirm in time.' }, { startTake });
      expect(hook.current.takeQueued).toBe(true);
      await answer();
      expect(startTake).toHaveBeenCalledTimes(1);
      expect(hook.current.takeQueued).toBe(false);
    });

    // The one second a press waits for a voice is the double-tap guard too: after it the key's take is starting, and the take key calls off a start.
    it('ignores a double tap, then starts without the voice after one second', async () => {
      const startTake = vi.fn(() => Promise.resolve());
      const { hook, answer } = await held({}, { startTake });
      expect(hook.current.dropOwedTake()).toBe('ignored');
      await act(async () => new Promise((r) => setTimeout(r, START_GUARD_MS + 100)));
      expect(startTake).toHaveBeenCalledTimes(1);
      expect(hook.current.dropOwedTake()).toBe('none');
      await answer();
      expect(startTake).toHaveBeenCalledTimes(1);
    });

    it('ignores a double tap a busy page handles past the second, before the wait has run (#5196)', async () => {
      const { hook, answer } = await held({}, { startTake: vi.fn(() => Promise.resolve()) });
      const late = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + START_GUARD_MS + 100);
      const key = new KeyboardEvent('keydown', { code: 'Space' });
      Object.defineProperty(key, 'timeStamp', { value: performance.now() - START_GUARD_MS });
      window.dispatchEvent(key);
      expect(hook.current.dropOwedTake()).toBe('ignored');
      late.mockRestore();
      await answer();
    });
  });

  // #4355: while a take is starting, a voice key calls nothing off and starts nothing, and says it was not taken up.
  it('a voice key and Num + while a take is starting choose nothing, and say so', async () => {
    const startTake = vi.fn(() => Promise.resolve());
    const api = createMockApi({}, { voiceFolders: true });
    const set = vi.spyOn(api, 'boothVoiceSet');
    const { notify, hook } = await mount({ voiceFolders: true }, false, api, { startTake, startOut: () => true });
    await act(async () => hook.current.byKey(1));
    await act(async () => hook.current.step(1));
    await act(async () => hook.current.byKey(7));
    expect(set).not.toHaveBeenCalled();
    expect(startTake).not.toHaveBeenCalled();
    expect(hook.current.takeQueued).toBe(false);
    expect(hook.current.dropOwedTake()).toBe('none');
    expect(notify.mock.calls.filter(([text]) => text === VOICE_KEY_START_OUT)).toHaveLength(3);
    // One topic with everything else said about the start, so the newest answer is the one shown.
    expect(notify).toHaveBeenCalledWith(VOICE_KEY_START_OUT, 'info', undefined, PRESS_NOTE_TOPIC);
  });

  // #4355: a called-off start looks like a starting one, so no other note takes its message's place.
  it('a voice key while a called-off start is out leaves its message up', async () => {
    const overlay = createOverlayService();
    const daw = { projectState: async () => ({ playState: 'stopped' }) } as unknown as DawClient;
    callOffSentStart(overlay, daw, 'REAPER');
    const { notify, hook } = await mount({ voiceFolders: true }, false, createMockApi({}, { voiceFolders: true }), {
      startTake: vi.fn(),
      startOut: () => true,
    });
    await act(async () => hook.current.byKey(1));
    expect(notify).not.toHaveBeenCalled();
    expect(overlay.getSnapshot().toasts.map((toast) => toast.text)).toEqual([START_CALLED_OFF_SENT('REAPER')]);
    endCalledOff();
  });

  // #3657: on a slow DAW link a choice waits the whole delay before the host answers.
  describe('a voice chosen on a slow link', () => {
    /** The mount of a voice folder whose choices answer only when released, in the order sent. */
    async function held(extra: Extra = {}) {
      const api = createMockApi({}, { voiceFolders: true });
      const set = api.boothVoiceSet.bind(api);
      const waiting: Array<() => void> = [];
      api.boothVoiceSet = async (chapter, guid) => {
        await new Promise<void>((resolve) => waiting.push(resolve));
        return set(chapter, guid);
      };
      const mounted = await mount({ voiceFolders: true }, false, api, extra);
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      const release = () => act(async () => new Promise<void>((r) => (waiting.shift()?.(), setTimeout(r, 20))));
      return { ...mounted, release };
    }

    it('is shown at once, with no arm state claimed until the host answers', async () => {
      const { hook, release } = await held();
      await act(async () => hook.current.byKey(1));
      expect(hook.current.current?.name).toBe('White Rabbit');
      expect(hook.current.arm.state).toBe('unknown');
      // What arms the DAW still reads the host's voice, so a refused choice is never a change of voice to it.
      expect(hook.current.confirmed?.name).toBe('Narrator');
      await release();
      expect(hook.current.confirmed?.name).toBe('White Rabbit');
      expect(hook.current.current?.name).toBe('White Rabbit');
      expect(hook.current.arm.state).toBe('armed');
    });

    // #5055: a press waits one second, then starts its take without the choice; the late answer changes nothing of that take.
    it('a choice a press gave up on is not waited for again, and a voice pressed behind it is not sent later', async () => {
      const { api, hook, release } = await held();
      const sent = vi.spyOn(api, 'boothVoiceSet');
      await act(async () => hook.current.byKey(1));
      await act(async () => hook.current.byKey(2));
      act(() => hook.current.giveUp());
      expect(hook.current.whenChosen()).toBeNull();
      await release();
      await release();
      expect(sent).toHaveBeenCalledTimes(1);
    });

    it('a voice pressed after a choice was given up goes out at once', async () => {
      const { api, hook } = await held();
      const sent = vi.spyOn(api, 'boothVoiceSet');
      await act(async () => hook.current.byKey(1));
      act(() => hook.current.giveUp());
      await act(async () => hook.current.byKey(2));
      expect(sent).toHaveBeenCalledTimes(2);
    });

    it('says nothing more of a given-up choice that is refused late, and shows the voice the take is on', async () => {
      const api = createMockApi({}, { voiceFolders: true });
      let answer = () => {};
      api.boothVoiceSet = () => new Promise((resolve) => (answer = () => resolve({ outcome: 'refused', reason: 'starting', message: 'Late.' })));
      const { notify, hook } = await mount({ voiceFolders: true }, false, api);
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      await act(async () => hook.current.byKey(1));
      const narrator = hook.current.confirmed!;
      act(() => hook.current.giveUp());
      act(() => hook.current.tookOn(narrator.guid));
      expect(hook.current.current?.name).toBe('Narrator');
      await act(async () => answer());
      expect(hook.current.current?.name).toBe('Narrator');
      expect(notify.mock.calls.map(([text]) => text)).not.toContain('Late.');
    });

    // The key is a press like Record (#5055): one second, then the take starts and the press it makes waits no longer.
    it.each([
      ['not answered in one second', false],
      ['refused', true],
    ])('a key starts its take on a voice %s, and the press is told not to wait', async (_name, refused) => {
      const api = createMockApi({}, { voiceFolders: true });
      let answer = () => {};
      api.boothVoiceSet = () => new Promise((resolve) => (answer = () => resolve({ outcome: 'refused', message: 'No.' })));
      const taken: boolean[] = [];
      const hookRef: { current?: { whenChosen: () => Promise<boolean> | null } } = {};
      const startTake = vi.fn(async () => void hookRef.current!.whenChosen()?.then((accepted) => taken.push(accepted)));
      const mounted = await mount({ voiceFolders: true }, false, api, { startTake });
      const { notify, hook } = mounted;
      Object.defineProperty(hookRef, 'current', { get: () => hook.current });
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      await act(async () => hook.current.byKey(1));
      expect(startTake).not.toHaveBeenCalled();
      if (refused) await act(async () => answer());
      await waitFor(() => expect(startTake).toHaveBeenCalledTimes(1), { timeout: 2000 });
      await act(async () => new Promise((r) => setTimeout(r, 0)));
      expect(taken).toEqual([false]);
      expect(hook.current.takeQueued).toBe(false);
      expect(notify.mock.calls.map(([text]) => text)).not.toContain('No.');
    });

    it('a refusal a press waits for is the press’s to say, not a second message', async () => {
      const api = createMockApi({}, { voiceFolders: true });
      let answer = () => {};
      api.boothVoiceSet = () => new Promise((resolve) => (answer = () => resolve({ outcome: 'refused', message: 'No.' })));
      const { notify, hook } = await mount({ voiceFolders: true }, false, api);
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      await act(async () => hook.current.byKey(1));
      const taken: boolean[] = [];
      void hook.current.whenChosen()?.then((accepted) => taken.push(accepted));
      await act(async () => answer());
      expect(taken).toEqual([false]);
      expect(notify.mock.calls.map(([text]) => text)).not.toContain('No.');
    });

    it('a voice the DAW never confirmed is still the one a waiting press records on', async () => {
      const api = createMockApi({}, { voiceFolders: true });
      let answer = () => {};
      api.boothVoiceSet = (_chapter, guid) =>
        new Promise((resolve) => (answer = () => resolve({ outcome: 'selected', trackGuid: guid, reason: 'timeout', message: 'Not confirmed.' })));
      const { hook } = await mount({ voiceFolders: true }, false, api);
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      await act(async () => hook.current.byKey(1));
      const taken: boolean[] = [];
      void hook.current.whenChosen()?.then((accepted) => taken.push(accepted));
      await act(async () => answer());
      expect(taken).toEqual([true]);
    });

    it('starts no take once the page is left, and still sends the last voice pressed', async () => {
      const startTake = vi.fn(() => Promise.resolve());
      const { api, hook, release } = await held({ startTake });
      const sent = vi.spyOn(api, 'boothVoiceSet');
      await act(async () => hook.current.byKey(1));
      await act(async () => hook.current.byKey(2));
      cleanup();
      await release();
      await release();
      expect(startTake).not.toHaveBeenCalled();
      expect(sent).toHaveBeenCalledTimes(2);
    });

    it('starts no take once Cold read was chosen after the key', async () => {
      const startTake = vi.fn(() => Promise.resolve());
      const extra: Extra = { startTake };
      const { hook, release, rerender } = await held(extra);
      await act(async () => hook.current.byKey(1));
      await rerender({ coldRead: true });
      await release();
      expect(startTake).not.toHaveBeenCalled();
    });

    it('leaves the take to a Record press already waiting when a key follows it', async () => {
      const startTake = vi.fn(() => Promise.resolve());
      const { hook, release } = await held({ startTake });
      await act(async () => hook.current.choose(hook.current.voices[1]));
      void hook.current.whenChosen();
      await act(async () => hook.current.byKey(2));
      expect(hook.current.takeQueued).toBe(false);
      await release();
      await release();
      expect(startTake).not.toHaveBeenCalled();
    });

    it('says from the key press that a take is coming, and not for a pick from the list', async () => {
      const { hook, release } = await held({ startTake: () => Promise.resolve() });
      await act(async () => hook.current.choose(hook.current.voices[1]));
      expect(hook.current.takeQueued).toBe(false);
      await release();
      await act(async () => hook.current.byKey(2));
      expect(hook.current.takeQueued).toBe(true);
      await release();
      expect(hook.current.takeQueued).toBe(false);
    });

    it('goes back to the voice the host records on when the choice is refused', async () => {
      const { api, hook } = await mount({ voiceFolders: true });
      let answer: () => void = () => undefined;
      api.boothVoiceSet = () => new Promise((resolve) => (answer = () => resolve({ outcome: 'refused', reason: 'not_a_voice', message: 'No.' })));
      await act(async () => hook.current.byKey(1));
      expect(hook.current.current?.name).toBe('White Rabbit');
      await act(async () => answer());
      expect(hook.current.current?.name).toBe('Narrator');
    });

    it("makes a take wait for the last choice pressed, which then records instead of the key's own start", async () => {
      const startTake = vi.fn(() => Promise.resolve());
      const { hook, release } = await held({ startTake });
      expect(hook.current.whenChosen()).toBeNull();
      await act(async () => hook.current.byKey(1));
      await act(async () => hook.current.byKey(2));
      const taken: boolean[] = [];
      void hook.current.whenChosen()?.then((accepted) => taken.push(accepted));
      await release();
      expect(taken).toEqual([]);
      await release();
      expect(taken).toEqual([true]);
      expect(hook.current.current?.name).toBe('Extras');
      expect(startTake).not.toHaveBeenCalled();
      expect(hook.current.whenChosen()).toBeNull();
    });
  });

  // #4380: a key while a punch was setting the passage's voice moved the punch to the key's track after the page had named the passage's.
  it('chooses no voice while a punch is starting on the passage voice', async () => {
    let starting = true;
    const { api, notify, hook } = await mount({ voiceFolders: true }, false, undefined, { punchStarting: () => starting });
    const sent = vi.spyOn(api, 'boothVoiceSet');
    await act(async () => hook.current.byKey(1));
    await act(async () => hook.current.step(1));
    expect(sent).not.toHaveBeenCalled();
    expect(hook.current.current?.name).toBe('Narrator');
    expect(notify).toHaveBeenCalledWith(VOICE_KEY_START_OUT, 'info', undefined, PRESS_NOTE_TOPIC);
    const add = vi.spyOn(api, 'boothVoiceAdd');
    await act(async () => void (await hook.current.add('Alice', [])));
    expect(add).not.toHaveBeenCalled();
    starting = false;
    await act(async () => hook.current.byKey(1));
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('switches the recording voice once the punch records, although its press has not ended', async () => {
    const { api, hook } = await mount({ voiceFolders: true }, true, undefined, { punchStarting: () => true });
    const sent = vi.spyOn(api, 'boothVoiceSet');
    await act(async () => hook.current.byKey(1));
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('a refused choice is a toast and keeps the voice', async () => {
    const { api, notify, hook } = await mount({ voiceFolders: true });
    api.boothVoiceSet = async () => ({ outcome: 'refused', reason: 'not_a_voice', message: 'That track is not a voice of this chapter.' });
    await act(async () => hook.current.byKey(1));
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(notify).toHaveBeenCalledWith('That track is not a voice of this chapter.', 'error');
    expect(hook.current.current?.name).toBe('Narrator');
  });

  it("a voice the DAW would not arm is still chosen, and the DAW's refusal is a toast (#3429)", async () => {
    const { api, notify, hook } = await mount({ voiceFolders: true });
    const set = api.boothVoiceSet.bind(api);
    api.boothVoiceSet = async (chapter, guid) => ({
      ...(await set(chapter, guid)),
      armed: undefined,
      reason: 'already_recording',
      message: 'REAPER is already recording. The Booth will record on this voice, but the armed track in REAPER did not change.',
    });
    await act(async () => hook.current.byKey(1));
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('did not change'), 'error');
    expect(hook.current.current?.key).toBe('1');
  });

  it('a voice the DAW armed is chosen with no toast (#3429)', async () => {
    const { api, notify, hook } = await mount({ voiceFolders: true });
    const answers: unknown[] = [];
    const set = api.boothVoiceSet.bind(api);
    api.boothVoiceSet = async (chapter, guid) => {
      const answer = await set(chapter, guid);
      answers.push(answer);
      return answer;
    };
    await act(async () => hook.current.byKey(1));
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(answers).toEqual([expect.objectContaining({ outcome: 'selected', armed: true })]);
    expect(notify).not.toHaveBeenCalledWith(expect.anything(), 'error');
  });

  it('a second key pressed while the host answers the first is sent after it: the last key wins', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const set = api.boothVoiceSet.bind(api);
    const sent: string[] = [];
    api.boothVoiceSet = async (chapter, guid) => {
      sent.push(guid);
      await new Promise((r) => setTimeout(r, 30));
      return set(chapter, guid);
    };
    const { hook } = await mount({}, true, api);
    await act(async () => hook.current.byKey(1));
    await act(async () => hook.current.byKey(0));
    await act(async () => hook.current.byKey(2));
    await act(async () => new Promise((r) => setTimeout(r, 120)));
    expect(hook.current.current?.name).toBe('Extras');
    // The key between them is dropped, not sent: only the voice the narrator ended on goes after the first.
    expect(sent).toEqual(['{V01CE-RABB1T}', '{V01CE-EXTRAS}']);
  });

  it('Num + pressed twice while the host answers steps twice', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const set = api.boothVoiceSet.bind(api);
    api.boothVoiceSet = async (chapter, guid) => {
      await new Promise((r) => setTimeout(r, 30));
      return set(chapter, guid);
    };
    const { hook } = await mount({}, false, api);
    await act(async () => hook.current.step(1));
    await act(async () => hook.current.step(1));
    await act(async () => new Promise((r) => setTimeout(r, 120)));
    expect(hook.current.current?.name).toBe('Extras');
  });

  it("the arm state is REAPER's report on the voice the host records on", async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const answer = { status: 'ready' as const, message: '', trackGuid: '{V01CE-RABB1T}', armedCount: 1, playing: false, recording: false };
    api.readAloudReaperState = async () => answer;
    const { hook } = await mount({}, false, api);
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    // The Narrator is the voice; REAPER has White Rabbit armed: the Narrator is not armed.
    expect(hook.current.arm.state).toBe('not_armed');
    await act(async () => hook.current.byKey(1));
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(hook.current.arm.state).toBe('armed');
    api.readAloudReaperState = async () => ({ ...answer, status: 'several_armed', armedCount: 3 });
    await act(async () => hook.current.reload());
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(hook.current.arm).toEqual({ state: 'several', count: 3 });
    api.readAloudReaperState = async () => {
      throw new Error('no answer');
    };
    await act(async () => hook.current.reload());
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(hook.current.arm.state).toBe('unknown');
  });

  it('a refusal because the tracks changed reads the voices again', async () => {
    const { api, hook } = await mount({ voiceFolders: true });
    const reads = vi.spyOn(api, 'tracksLive');
    api.boothVoiceSet = async () => ({ outcome: 'refused', reason: 'not_a_voice', message: 'That track is not a voice of this chapter.' });
    await act(async () => hook.current.byKey(1));
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(reads).toHaveBeenCalled();
  });

  // Issue #2919: reading the voices changes nothing, so the page's Retry may read them again at any time.
  it('Retry on the failed read of the host voice reads the voices again', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.boothVoiceGet.bind(api);
    let reads = 0;
    api.boothVoiceGet = async (...args: Parameters<typeof real>) => {
      reads += 1;
      if (reads === 1) throw new Error('The host did not answer.');
      return real(...args);
    };
    const { hook } = await mount({}, false, api);
    await act(async () => hook.current.again[0].run());
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(reads).toBe(2);
    expect(hook.current.unread).toBe(false);
    expect(voiceUnread()).toHaveLength(0);
  });

  it('a failed read of the tracks is said with no button, and coming back to the window reads them again', async () => {
    fakeClock();
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.tracksLive.bind(api);
    let fail = true;
    let reads = 0;
    api.tracksLive = async () => {
      reads += 1;
      if (fail) throw new Error('The tracks are locked.');
      return real();
    };
    const { hook } = await mount({}, false, api);
    expect(toastTexts()).toEqual([]);
    await failTwiceMore();
    await waitFor(() => expect(toastTexts()).toContain(TRACKS_SAID));
    expect(toasts().find((toast) => toast.text === TRACKS_SAID)!.action).toBeUndefined();
    fail = false;
    const before = reads;
    await act(async () => void window.dispatchEvent(new Event('focus')));
    for (let i = 0; i < 10 && hook.current.voices.length === 0; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(reads).toBe(before + 1);
    expect(hook.current.voices.length).toBeGreaterThan(0);
    await waitFor(() => expect(toastTexts()).toEqual([]));
  });

  // #3269: the owner's folder of two voices with the layout toggle still Flat. The Booth followed the toggle, the Engine page the folder.
  it("lists the linked folder's voices whatever the layout toggle says", async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await api.voiceTracksSetLayout('flat');
    const { hook } = await mount({}, false, api);
    await waitFor(() => expect(hook.current.voices.length).toBeGreaterThan(0));
    expect(hook.current.voices.some((voice) => voice.name === 'Narrator')).toBe(true);
  });

  // The host's rule (chapterVoicesIn): a track another chapter is linked to is that chapter's own, never a voice of this one, in either layout,
  // so the page must not draw a voice key the host refuses (qa-breaker N3 on #3290: chapter 1 armed chapter 2's track).
  it('leaves out a track another chapter is linked to, under Flat and under Voice folders', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await api.chapterTrackSet(WIRE_CHAPTERS[1].id, '{V01CE-RABB1T}');
    for (const layout of ['flat', 'folders'] as const) {
      await api.voiceTracksSetLayout(layout);
      const { hook } = await mount({}, false, api);
      await waitFor(() => expect(hook.current.voices.length).toBeGreaterThan(0));
      expect(hook.current.voices.map((voice) => voice.guid)).not.toContain('{V01CE-RABB1T}');
      cleanup();
    }
  });

  // #3331: a child the narrator marked as not a voice (a music bed) is not listed, in either layout, and listed again once unmarked.
  it('leaves out a child marked as not a voice, and lists it again when unmarked', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const first = await mount({}, false, api);
    await waitFor(() => expect(first.hook.current.voices.length).toBeGreaterThan(1));
    const target = first.hook.current.voices.find((voice) => !voice.narrator)!;
    cleanup();
    const marking = (guids: string[]) => ({ ...api, voiceTracksGet: async () => ({ ...(await api.voiceTracksGet()), notVoiceGuids: guids }) });
    for (const layout of ['flat', 'folders'] as const) {
      await api.voiceTracksSetLayout(layout);
      const { hook } = await mount({}, false, marking([target.guid.toLowerCase()]));
      await waitFor(() => expect(hook.current.voices.length).toBeGreaterThan(0));
      expect(hook.current.voices.map((voice) => voice.guid)).not.toContain(target.guid);
      cleanup();
      const again = await mount({}, false, marking([]));
      await waitFor(() => expect(again.hook.current.voices.map((voice) => voice.guid)).toContain(target.guid));
      cleanup();
    }
  });

  // #3828 finding 5: with every track marked the refusal names the fix that works (turn one back on), not "add a track", which does not help.
  it('says to turn a track back on when every track of the folder is marked, and to add one when the folder is empty', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const first = await mount({}, false, api);
    await waitFor(() => expect(first.hook.current.voices.length).toBeGreaterThan(1));
    const everyone = first.hook.current.voices.map((voice) => voice.guid);
    cleanup();
    expect((await api.boothVoiceGet(chapterId)).outcome).toBe('selected');
    for (const guid of everyone) await api.voiceTracksSetNotAVoice(guid, true);
    const marked = await api.boothVoiceGet(chapterId);
    expect(marked).toMatchObject({ outcome: 'refused', reason: 'no_voices' });
    expect(marked.outcome === 'refused' && marked.message).toContain('Turn one back on in the Voices card');
    const started = await api.readAloudRecordStart(chapterId);
    expect(started).toMatchObject({ outcome: 'refused', reason: 'no_voices' });
    expect(started.outcome === 'refused' && started.message).toContain('turned off as not a voice');
  });

  // #3828 blocker 1 (the owner's answer): a Flat chapter whose folder has every child marked is refused, naming the switch, like Voice folders.
  it('refuses a Flat chapter whose every child of the folder is marked, naming the switch', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await api.voiceTracksSetLayout('flat');
    const first = await mount({}, false, api);
    await waitFor(() => expect(first.hook.current.voices.length).toBeGreaterThan(1));
    const everyone = first.hook.current.voices.map((voice) => voice.guid);
    cleanup();
    for (const guid of everyone) await api.voiceTracksSetNotAVoice(guid, true);
    const refused = await api.readAloudRecordStart(chapterId);
    expect(refused).toMatchObject({ outcome: 'refused', reason: 'no_voices' });
    expect(refused.outcome === 'refused' && refused.message).toContain('link the chapter to a track of its own');
    // A punch over a passage recorded before chooses its voice first: it gets the same sentence, not "that track is not a voice".
    const chosen = await api.boothVoiceSet(chapterId, everyone[0]);
    expect(chosen).toMatchObject({ outcome: 'refused', reason: 'no_voices' });
    const { hook, notify } = await mount({}, false, api);
    await waitFor(() => expect(hook.current.linkKind).toBe('marked'));
    await act(async () => hook.current.byKey(1));
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('Turn one on in the Voices card'), 'info');
  });

  // A chapter with no one link has no folder, so it lists no voices and the control names no link. Whether the DAW is read at all belongs to
  // the shared state (a project with no linked DAW file is never read: ChapterTrackStateProvider's `enabled`).
  it('lists no voices for a chapter that is not linked', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await api.chapterTrackUnlink(chapterId);
    const { hook } = await mount({}, false, api);
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(hook.current.voices).toHaveLength(0);
    expect(hook.current.linkKind).toBe('none');
  });

  // While the shared tracks have not answered (or their read failed) the chapter is not known to be unlinked: the key says the tracks are
  // still being read, and the failed read's toast says why.
  it('a voice key before the tracks are read says they are still being read, not that the chapter is not linked', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    api.tracksLive = () => new Promise(() => {});
    const onNoTrack = vi.fn();
    const { hook, notify } = await mount({}, false, api, { onNoTrack });
    await act(async () => hook.current.byKey(1));
    const infos = notify.mock.calls.filter((call) => call[1] === 'info').map((call) => String(call[0]));
    expect(infos.join(' ')).toContain('still being read');
    expect(infos.join(' ')).not.toContain('not linked');
  });

  // The poll re-reads every few seconds: a read that keeps failing is one toast, not one per tick.
  it('toasts a run of failed reads once', async () => {
    fakeClock();
    const api = createMockApi({}, { voiceFolders: true });
    api.tracksLive = async () => {
      throw new Error('The tracks are locked.');
    };
    const { notify, hook } = await mount({}, false, api);
    await failTwiceMore();
    act(() => void window.dispatchEvent(new Event('focus')));
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(hook.current.voices).toHaveLength(0);
    expect(toastTexts().filter((text) => text === TRACKS_SAID)).toHaveLength(1);
    expect(notify.mock.calls.filter((call) => call[1] === 'error')).toHaveLength(0);
  });

  // The poll re-reads every few seconds: a voice read that keeps failing while the tracks read succeeds is one toast, not one per tick.
  it('toasts a failing voice read once while the tracks read succeeds', async () => {
    fakeClock();
    const api = createMockApi({}, { voiceFolders: true });
    api.boothVoiceGet = async () => {
      throw new Error('The host did not answer.');
    };
    const raised = vi.spyOn(overlay, 'toast');
    await mount({}, false, api);
    await failTwiceMore();
    for (let i = 0; i < 3; i++) {
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await act(async () => new Promise((r) => setTimeout(r, 30)));
    }
    expect(raised).toHaveBeenCalledTimes(1);
    raised.mockRestore();
  });

  // A press of the toast's Retry always answers: when the read fails again, it toasts again.
  it('a focus event during a read of the tracks starts no second one, and the failure is said once', async () => {
    fakeClock();
    const api = createMockApi({}, { voiceFolders: true });
    let reads = 0;
    api.tracksLive = async () => {
      reads += 1;
      await new Promise((r) => setTimeout(r, 60));
      throw new Error('The tracks are locked.');
    };
    const { notify } = await mount({}, false, api);
    await act(async () => new Promise((r) => setTimeout(r, 120)));
    const before = reads;
    act(() => void window.dispatchEvent(new Event('focus')));
    act(() => void window.dispatchEvent(new Event('focus')));
    await act(async () => new Promise((r) => setTimeout(r, 200)));
    expect(reads).toBe(before + 1);
    await failTwiceMore();
    await act(async () => new Promise((r) => setTimeout(r, 200)));
    await waitFor(() => expect(toastTexts().filter((text) => text === TRACKS_SAID)).toHaveLength(1));
    expect(notify.mock.calls.filter((call) => call[1] === 'error')).toHaveLength(0);
  });

  // A read that never answers must not hold every later read back: after the long bound it is given up without a word, and the next poll reads again.
  // (A fake clock passes the bound, 60 s.)
  it('gives up a read that never answers without a toast, and reads again after it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = createMockApi({}, { voiceFolders: true });
      const real = api.tracksLive.bind(api);
      let calls = 0;
      api.tracksLive = async () => {
        calls += 1;
        if (calls === 1) return new Promise(() => {});
        return real();
      };
      const { notify, hook } = await mount({}, false, api);
      expect(notify.mock.calls.filter((call) => call[1] === 'error')).toHaveLength(0);
      await act(() => vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 500));
      expect(notify.mock.calls.filter((call) => call[1] === 'error')).toHaveLength(0);
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await waitFor(() => expect(hook.current.voices.length).toBeGreaterThan(0));
      expect(calls).toBeGreaterThan(1);
    } finally {
      vi.useRealTimers();
    }
  });

  // #4303: the booth's own reads (the characters, the voice the host records on) are slow-not-failed too: a hung one waits, and one the long bound gives up is silent.
  it.each(['guideEntities', 'guideTypes', 'boothVoiceGet'] as const)(
    'a hung %s read raises no toast at the old 10 s limit nor when the long bound gives it up',
    async (name) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const api = createMockApi({}, { voiceFolders: true });
        api[name] = (() => new Promise(() => {})) as never;
        const { notify, hook } = await mount({}, false, api);
        await act(() => vi.advanceTimersByTimeAsync(12_000));
        expect(notify.mock.calls.filter((call) => call[1] === 'error')).toHaveLength(0);
        await act(() => vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 500));
        expect(notify.mock.calls.filter((call) => call[1] === 'error')).toHaveLength(0);
        expect(voiceUnread()).toHaveLength(0);
        // The tracks answered, so the voices are listed all the while.
        expect(hook.current.voices.length).toBeGreaterThan(0);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  // A run where both reads fail reports one failure, not two toasts.
  it('reports one failure for a run where both reads fail', async () => {
    fakeClock();
    const api = createMockApi({}, { voiceFolders: true });
    api.tracksLive = async () => {
      throw new Error('The tracks are locked.');
    };
    api.boothVoiceGet = async () => {
      throw new Error('The host did not answer.');
    };
    const { notify } = await mount({}, false, api);
    await failTwiceMore();
    await act(async () => new Promise((r) => setTimeout(r, 60)));
    // Both reads are named in the app's one message.
    await waitFor(() => expect(toasts().filter((toast) => toast.tone === 'error')).toHaveLength(1));
    expect(toastTexts().join(' ')).toContain('The tracks');
    expect(notify.mock.calls.filter((call) => call[1] === 'error')).toHaveLength(0);
  });

  // #3269: a voice renamed or deleted in the DAW while the Booth stays open is read again on window focus, so its keys never go stale.
  it('reads the voices again when the window gets focus', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const reads = vi.spyOn(api, 'tracksLive');
    const { hook } = await mount({}, false, api);
    await waitFor(() => expect(hook.current.voices.length).toBeGreaterThan(0));
    const before = reads.mock.calls.length;
    // The voice was changed in the DAW and saved: the files the host reads are not what they were, which is what a returning window's stamp check finds.
    api.tracksStamp = async () => ({ saved: 'ffffffffffffffff', live: 'absent', revision: '' });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(reads.mock.calls.length).toBeGreaterThan(before));
  });

  // #3269: a voice renamed in REAPER and not saved is the name the Booth lists (it reads REAPER's live list, as the Engine page does).
  it('lists a voice under the name REAPER has now', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.tracksLive.bind(api);
    api.tracksLive = async () => {
      const answer = await real();
      return {
        ...answer,
        project: {
          ...answer.project,
          tracks: answer.project.tracks.map((track) => (track.name === 'White Rabbit' ? { ...track, name: 'Rabbit (renamed in REAPER)' } : track)),
        },
      };
    };
    const { hook } = await mount({}, false, api);
    await waitFor(() => expect(hook.current.voices.some((voice) => voice.name === 'Rabbit (renamed in REAPER)')).toBe(true));
  });

  // #3954: the voice the control shows leaves the chapter; the Booth is then on another and says so.
  it("says so when the current voice's track leaves the list, and does not silently become another voice", async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.tracksLive.bind(api);
    let removed = false;
    api.tracksLive = async () => {
      const answer = await real();
      const tracks = removed ? answer.project.tracks.filter((track) => track.name !== 'White Rabbit') : answer.project.tracks;
      return { ...answer, project: { ...answer.project, tracks } };
    };
    const { hook, notify } = await mount({ voiceFolders: true }, false, api);
    await act(async () => hook.current.byKey(1));
    await waitFor(() => expect(hook.current.choosing).toBe(false));
    expect(notify).not.toHaveBeenCalled();
    removed = true;
    api.tracksStamp = async () => ({ saved: 'ffffffffffffffff', live: 'absent', revision: '' });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(notify).toHaveBeenCalled());
    expect(notify.mock.calls[0]).toEqual([
      '“White Rabbit” is no longer a voice of this chapter. The Booth is on “Narrator” now.',
      'error',
      undefined,
      'booth-voice-gone',
    ]);
    // The control already shows the voice the message names.
    expect(hook.current.current?.name).toBe('Narrator');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('says a voice went when none is left', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.tracksLive.bind(api);
    let removed = false;
    api.tracksLive = async () => {
      const answer = await real();
      const tracks = removed ? answer.project.tracks.filter((track) => !['Narrator', 'White Rabbit', 'Extras'].includes(track.name)) : answer.project.tracks;
      return { ...answer, project: { ...answer.project, tracks } };
    };
    const { hook, notify } = await mount({ voiceFolders: true }, false, api);
    await waitFor(() => expect(hook.current.current?.name).toBe('Narrator'));
    removed = true;
    api.tracksStamp = async () => ({ saved: 'ffffffffffffffff', live: 'absent', revision: '' });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(hook.current.voices).toEqual([]));
    expect(notify.mock.calls).toEqual([['“Narrator” is no longer a voice of this chapter.', 'error']]);
  });

  it('during a take says only that the voice went, then where the Booth is when the take ends', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.tracksLive.bind(api);
    let removed = false;
    api.tracksLive = async () => {
      const answer = await real();
      const tracks = removed ? answer.project.tracks.filter((track) => track.name !== 'White Rabbit') : answer.project.tracks;
      return { ...answer, project: { ...answer.project, tracks } };
    };
    const { hook, notify, rerender } = await mount({ voiceFolders: true }, false, api);
    await act(async () => hook.current.byKey(1));
    await waitFor(() => expect(hook.current.choosing).toBe(false));
    await rerender({ recording: true } as never);
    removed = true;
    api.tracksStamp = async () => ({ saved: 'ffffffffffffffff', live: 'absent', revision: '' });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(notify.mock.calls[0]).toEqual(['“White Rabbit” is no longer a voice of this chapter.', 'error', undefined, 'booth-voice-gone']);
    await rerender({ recording: false } as never);
    // The whole message on the same topic, so it takes the first one's place rather than wait behind it.
    expect(notify.mock.calls[1]).toEqual([
      '“White Rabbit” is no longer a voice of this chapter. The Booth is on “Narrator” now.',
      'error',
      undefined,
      'booth-voice-gone',
    ]);
  });

  it('says nothing more at take end when the deletion was undone during the take', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.tracksLive.bind(api);
    let removed = false;
    api.tracksLive = async () => {
      const answer = await real();
      const tracks = removed ? answer.project.tracks.filter((track) => track.name !== 'White Rabbit') : answer.project.tracks;
      return { ...answer, project: { ...answer.project, tracks } };
    };
    const { hook, notify, rerender } = await mount({ voiceFolders: true }, false, api);
    await act(async () => hook.current.byKey(1));
    await waitFor(() => expect(hook.current.choosing).toBe(false));
    await rerender({ recording: true } as never);
    removed = true;
    api.tracksStamp = async () => ({ saved: 'ffffffffffffffff', live: 'absent', revision: '' });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(notify.mock.calls[0]).toEqual(['“White Rabbit” is no longer a voice of this chapter.', 'error', undefined, 'booth-voice-gone']);
    removed = false;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(hook.current.voices.map((voice) => voice.name)).toContain('White Rabbit'));
    await rerender({ recording: false } as never);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('a renamed voice is the same voice: no message', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.tracksLive.bind(api);
    let renamed = false;
    api.tracksLive = async () => {
      const answer = await real();
      const tracks = answer.project.tracks.map((track) => (renamed && track.name === 'White Rabbit' ? { ...track, name: 'Rabbit' } : track));
      return { ...answer, project: { ...answer.project, tracks } };
    };
    const { hook, notify } = await mount({ voiceFolders: true }, false, api);
    await act(async () => hook.current.byKey(1));
    await waitFor(() => expect(hook.current.choosing).toBe(false));
    renamed = true;
    api.tracksStamp = async () => ({ saved: 'ffffffffffffffff', live: 'absent', revision: '' });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(hook.current.current?.name).toBe('Rabbit'));
    expect(notify).not.toHaveBeenCalled();
  });

  // A voice drops from the list for a moment without having gone: no message.
  it('says nothing when a voice just added is not in the track list yet', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.tracksLive.bind(api);
    // As the real host answers once its live list has the track: `added` no longer carries it, and the page's own track read is still behind.
    const hostVoice = api.boothVoiceGet.bind(api);
    api.boothVoiceGet = async (...args) => ({ ...(await hostVoice(...args)), added: undefined });
    let adding = false;
    api.tracksLive = async () => {
      if (!adding) return real();
      await new Promise((r) => setTimeout(r, 40));
      const answer = await real();
      const added = { ...answer.project.tracks.at(-1)!, guid: guid!, name: 'March Hare' };
      const at = answer.project.tracks.findIndex((track) => track.name === 'Extras');
      const tracks = [
        ...answer.project.tracks.slice(0, at + 1),
        { ...added, depth: answer.project.tracks[at].depth, isFolder: false },
        ...answer.project.tracks.slice(at + 1),
      ];
      return { ...answer, project: { ...answer.project, tracks } };
    };
    let guid: string | undefined;
    const add = api.boothVoiceAdd.bind(api);
    api.boothVoiceAdd = async (...args) => {
      const answer = await add(...args);
      guid = answer.trackGuid;
      adding = true;
      return answer;
    };
    const { hook, notify } = await mount({ voiceFolders: true }, false, api);
    await act(async () => void (await hook.current.add('March Hare', [])));
    await act(async () => new Promise((r) => setTimeout(r, 120)));
    expect(hook.current.current?.name).toBe('March Hare');
    expect(notify).not.toHaveBeenCalled();
  });

  it('says nothing when the saved file stands in for a DAW that does not answer', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.tracksLive.bind(api);
    let quiet = false;
    api.tracksLive = async () => {
      const answer = await real();
      if (!quiet) return answer;
      const tracks = answer.project.tracks.filter((track) => track.name !== 'White Rabbit');
      return { ...answer, source: 'saved', reason: 'not_running', project: { ...answer.project, tracks } };
    };
    const { hook, notify } = await mount({ voiceFolders: true }, false, api);
    await act(async () => hook.current.byKey(1));
    await waitFor(() => expect(hook.current.choosing).toBe(false));
    quiet = true;
    api.tracksStamp = async () => ({ saved: 'ffffffffffffffff', live: 'absent', revision: '' });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(hook.current.current?.name).toBe('Narrator'));
    expect(notify).not.toHaveBeenCalled();
  });

  it('a Narrator marked as not a voice is reported as marked, not missing', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const first = await mount({}, false, api);
    await waitFor(() => expect(first.hook.current.voices.length).toBeGreaterThan(1));
    expect(first.hook.current.narratorOff).toBe(false);
    const narrator = first.hook.current.voices.find((voice) => voice.narrator)!;
    cleanup();
    await api.voiceTracksSetNotAVoice(narrator.guid, true);
    const onNoTrack = vi.fn();
    const { hook, notify } = await mount({}, false, api, { onNoTrack });
    await waitFor(() => expect(hook.current.narratorOff).toBe(true));
    await act(async () => hook.current.byKey(0));
    expect(notify).toHaveBeenCalledWith('The Narrator track is turned off as not a voice.', 'info');
    expect(onNoTrack).not.toHaveBeenCalled();
  });

  describe('a key with no track during a take (#2839): stop first, then ask', () => {
    // A stop the test answers when it chooses, as the DAW does some time after the press.
    function heldStop() {
      let answer: (stopped: boolean) => void = () => undefined;
      const stopTake = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
      return { stopTake, answer: (stopped: boolean) => answer(stopped) };
    }

    it('stops the take, and asks only once it has stopped', async () => {
      const { stopTake, answer } = heldStop();
      const onNoTrack = vi.fn();
      const { hook } = await mount({ voiceFolders: true }, true, undefined, { stopTake, onNoTrack });
      await act(async () => hook.current.byKey(7));
      expect(stopTake).toHaveBeenCalledTimes(1);
      expect(hook.current.stopping).toBe(true);
      expect(onNoTrack).not.toHaveBeenCalled();
      await act(async () => answer(true));
      expect(onNoTrack).toHaveBeenCalledExactlyOnceWith(7);
      expect(hook.current.stopping).toBe(false);
    });

    it('a held key that repeats while the stop is answered stops once and asks once', async () => {
      const { stopTake, answer } = heldStop();
      const onNoTrack = vi.fn();
      const { hook } = await mount({ voiceFolders: true }, true, undefined, { stopTake, onNoTrack });
      await act(async () => {
        for (let i = 0; i < 12; i++) hook.current.byKey(7);
      });
      await act(async () => answer(true));
      expect(stopTake).toHaveBeenCalledTimes(1);
      expect(onNoTrack).toHaveBeenCalledExactlyOnceWith(7);
    });

    it('a second key while the stop is answered is the one acted on: a key with a track chooses it and asks nothing', async () => {
      const { stopTake, answer } = heldStop();
      const onNoTrack = vi.fn();
      const { hook } = await mount({ voiceFolders: true }, true, undefined, { stopTake, onNoTrack });
      await act(async () => hook.current.byKey(7));
      await act(async () => hook.current.byKey(1));
      await act(async () => answer(true));
      await act(async () => new Promise((r) => setTimeout(r, 5)));
      expect(onNoTrack).not.toHaveBeenCalled();
      expect(hook.current.current?.name).toBe('White Rabbit');
    });

    it('a second key with no track while the stop is answered asks for that key', async () => {
      const { stopTake, answer } = heldStop();
      const onNoTrack = vi.fn();
      const { hook } = await mount({ voiceFolders: true }, true, undefined, { stopTake, onNoTrack });
      await act(async () => hook.current.byKey(7));
      await act(async () => hook.current.byKey(5));
      await act(async () => answer(true));
      expect(onNoTrack).toHaveBeenCalledExactlyOnceWith(5);
    });

    it('Num + and Num − while the stop is answered switch nothing', async () => {
      const { stopTake, answer } = heldStop();
      const { api, hook } = await mount({ voiceFolders: true }, true, undefined, { stopTake, onNoTrack: vi.fn() });
      const set = vi.spyOn(api, 'boothVoiceSet');
      await act(async () => hook.current.byKey(7));
      await act(async () => hook.current.step(1));
      await act(async () => answer(true));
      expect(set).not.toHaveBeenCalled();
    });

    it('a stop that does not go through asks nothing, and the take goes on', async () => {
      const { stopTake, answer } = heldStop();
      const onNoTrack = vi.fn();
      const { hook } = await mount({ voiceFolders: true }, true, undefined, { stopTake, onNoTrack });
      await act(async () => hook.current.byKey(7));
      await act(async () => answer(false));
      expect(onNoTrack).not.toHaveBeenCalled();
      expect(hook.current.stopping).toBe(false);
      // The next press tries again.
      await act(async () => hook.current.byKey(7));
      expect(stopTake).toHaveBeenCalledTimes(2);
    });

    it('a stop that fails outright asks nothing and lets the next press try again', async () => {
      const stopTake = vi.fn(async () => {
        throw new Error('the host went away');
      });
      const onNoTrack = vi.fn();
      const { hook } = await mount({ voiceFolders: true }, true, undefined, { stopTake, onNoTrack });
      await act(async () => hook.current.byKey(7));
      await act(async () => new Promise((r) => setTimeout(r, 5)));
      expect(onNoTrack).not.toHaveBeenCalled();
      expect(hook.current.stopping).toBe(false);
    });

    it('while "Who is in Num N?" is open a key neither stops, asks nor switches', async () => {
      const stopTake = vi.fn(async () => true);
      const onNoTrack = vi.fn();
      const { api, hook } = await mount({ voiceFolders: true }, true, undefined, { stopTake, onNoTrack, asking: true });
      const set = vi.spyOn(api, 'boothVoiceSet');
      await act(async () => {
        hook.current.byKey(7);
        hook.current.byKey(1);
      });
      expect(stopTake).not.toHaveBeenCalled();
      expect(onNoTrack).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
    });

    it('a key with a track during a take still switches the take live, with no stop', async () => {
      const stopTake = vi.fn(async () => true);
      const { hook } = await mount({ voiceFolders: true }, true, undefined, { stopTake, onNoTrack: vi.fn() });
      await act(async () => hook.current.byKey(2));
      await act(async () => new Promise((r) => setTimeout(r, 5)));
      expect(stopTake).not.toHaveBeenCalled();
      expect(hook.current.current?.name).toBe('Extras');
    });
  });

  describe('adding and using tracks', () => {
    // Issue #2919: reading the setup back changes nothing, so the failed read-back's toast carries Retry, which reads it again.
    it('a failed read-back after adding a track offers Retry, which reads the setup again', async () => {
      const api = createMockApi({}, { voiceFolders: true });
      const real = api.voiceTracksGet.bind(api);
      let reads = 0;
      let locked = false;
      api.voiceTracksGet = async () => {
        reads += 1;
        if (locked) throw new Error('the setup is locked');
        return real();
      };
      const { notify, hook } = await mount({}, false, api);
      locked = true;
      await act(async () => {
        await hook.current.add('King of Hearts', ['king-of-hearts']);
      });
      const failed = notify.mock.calls.find((call) => String(call[0]).includes('could not be read back'));
      expect(failed?.[2]).toMatchObject({ label: 'Retry' });
      // Its own topic: another read's failure, said right after, takes this Retry away if they share one.
      const others = notify.mock.calls.filter((call) => call !== failed && call[3] !== undefined).map((call) => call[3]);
      expect(failed?.[3]).toBeTruthy();
      expect(others).not.toContain(failed?.[3]);
      locked = false;
      const before = reads;
      await act(async () => failed![2].onAction());
      expect(reads).toBeGreaterThan(before);
    });

    it('an added track is listed at once with the next free key, chosen, and its characters on it', async () => {
      const { api, hook } = await mount({ voiceFolders: true });
      let ok = false;
      await act(async () => {
        ok = await hook.current.add('King of Hearts', ['king-of-hearts']);
      });
      for (let i = 0; i < 10 && hook.current.voices.length < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
      expect(ok).toBe(true);
      expect(hook.current.voices.map((voice) => [voice.key, voice.name])).toEqual([
        ['0', 'Narrator'],
        ['1', 'White Rabbit'],
        ['2', 'Extras'],
        ['3', 'King of Hearts'],
      ]);
      expect(hook.current.current?.name).toBe('King of Hearts');
      expect(hook.current.voices[3].characters.map((character) => character.id)).toEqual(['king-of-hearts']);
      expect((await api.readAloudRecordStart(chapterId)).trackGuid).toBe(hook.current.voices[3].guid);
    });

    it('a refused add is an error toast and answers false; nothing is listed', async () => {
      const { notify, hook } = await mount({ voiceFolders: true });
      let ok = true;
      await act(async () => {
        ok = await hook.current.add('Extras', []);
      });
      expect(ok).toBe(false);
      expect(notify).toHaveBeenCalledWith(expect.stringContaining('already has a track named'), 'error');
      expect(hook.current.voices).toHaveLength(3);
    });

    it('using an existing track adds the characters to the ones it had and chooses it', async () => {
      const { api, hook } = await mount({ voiceFolders: true });
      await act(async () => {
        await hook.current.use(hook.current.voices[2], ['king-of-hearts']);
      });
      await act(async () => new Promise((r) => setTimeout(r, 5)));
      expect((await api.voiceTracksGet()).tracks.find((entry) => entry.track === 'Extras')?.characters).toEqual([
        'mad-hatter',
        'cheshire-cat',
        'king-of-hearts',
      ]);
      expect(hook.current.current?.name).toBe('Extras');
    });

    it('a new track named for a character keeps that character when others are ticked', async () => {
      const { api, hook } = await mount({ voiceFolders: true });
      await act(async () => {
        await hook.current.add('Alice', ['mad-hatter']);
      });
      expect((await api.voiceTracksGet()).tracks.find((entry) => entry.track === 'Alice')?.characters).toEqual(['alice', 'mad-hatter']);
    });

    it('using a track matched by name keeps the character its name matched (White Rabbit stays on Num 1)', async () => {
      const { api, hook } = await mount({ voiceFolders: true });
      await act(async () => {
        await hook.current.use(hook.current.voices[1], ['alice']);
      });
      await act(async () => new Promise((r) => setTimeout(r, 5)));
      expect((await api.voiceTracksGet()).tracks.find((entry) => entry.track === 'White Rabbit')?.characters).toEqual(['white-rabbit', 'alice']);
      expect(hook.current.voices[1].characters.map((character) => character.id)).toEqual(['white-rabbit', 'alice']);
    });

    it('a character with no track chosen during a take records on the Narrator voice and says so until another voice is chosen', async () => {
      const { hook } = await mount({ voiceFolders: true }, true);
      await act(async () => hook.current.byKey(1));
      await act(async () => new Promise((r) => setTimeout(r, 5)));
      await act(async () => hook.current.standInFor({ id: 'king-of-hearts', name: 'King of Hearts', lines: 12 }));
      await act(async () => new Promise((r) => setTimeout(r, 5)));
      expect(hook.current.current?.name).toBe('Narrator');
      expect(hook.current.standIn?.name).toBe('King of Hearts');
      await act(async () => hook.current.byKey(2));
      expect(hook.current.standIn).toBeUndefined();
    });
  });
});

// A lane armed in the DAW by hand is the Booth's voice too (#3429, owner answer 4 on #3430).
describe('a lane armed in the DAW', () => {
  const NARRATOR = '{V01CE-N4RRAT0R}';
  const RABBIT = '{V01CE-RABB1T}';
  const EXTRAS = '{V01CE-EXTRAS}';
  const state = (over: Record<string, unknown>) => ({
    status: 'other_armed' as const,
    message: '',
    trackGuid: NARRATOR,
    armedCount: 1,
    armedTrackGuids: [RABBIT],
    playing: false,
    recording: false,
    ...over,
  });
  const settle = () => act(async () => new Promise((r) => setTimeout(r, 15)));
  // A DAW that answers what is armed and, when the Booth chooses a voice, arms it alone (arm_lane), as REAPER does; a refusing host arms nothing.
  const fakeDaw = (api: ReturnType<typeof createMockApi>, initial: ReturnType<typeof state>, refuse = false) => {
    const answer = { current: initial };
    api.readAloudReaperState = async () => answer.current;
    if (refuse) api.boothVoiceSet = async () => ({ outcome: 'refused' as const, reason: 'not_a_voice' as const, message: 'No.' });
    else {
      const choose = api.boothVoiceSet.bind(api);
      api.boothVoiceSet = async (chapter, guid) => {
        const result = await choose(chapter, guid);
        if (result.outcome !== 'refused') answer.current = state({ status: 'ready', trackGuid: guid, armedTrackGuids: [guid] });
        return result;
      };
    }
    return answer;
  };
  const arming = async (extra: Extra = {}, recording = false, refuse = false) => {
    const api = createMockApi({}, { voiceFolders: true });
    const answer = fakeDaw(api, state({}), refuse);
    const set = vi.spyOn(api, 'boothVoiceSet');
    const mounted = await mount({}, recording, api, extra);
    await settle();
    return { ...mounted, api, answer, set };
  };

  it('becomes the Booth voice, once, and does not bounce back', async () => {
    const { hook, answer, set } = await arming();
    expect(set).toHaveBeenCalledExactlyOnceWith(chapterId, RABBIT);
    expect(hook.current.current?.name).toBe('White Rabbit');
    // The DAW now reports the voice the Booth just took as the one armed: nothing more is sent, however often it is read.
    answer.current = state({ status: 'ready', trackGuid: RABBIT, armedTrackGuids: [RABBIT] });
    for (let i = 0; i < 3; i++) {
      await act(async () => hook.current.reload());
      await settle();
    }
    expect(set).toHaveBeenCalledTimes(1);
  });

  // #3645 (the lane switch that "does not switch"): a choice whose arm the DAW did not confirm leaves the old lane armed; that is not the narrator arming it.
  it('does not put the old voice back when the DAW did not confirm the arm of the voice just chosen', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const narrator = (await api.tracksLive()).project.tracks.find((track) => track.name === 'Narrator')?.guid ?? '';
    // The DAW has the Narrator armed alone and stays so: the arm for the new voice never confirms.
    let chosenGuid = '';
    api.readAloudReaperState = async () =>
      chosenGuid === ''
        ? state({ status: 'ready', trackGuid: narrator, armedTrackGuids: [narrator] })
        : state({ status: 'other_armed', trackGuid: chosenGuid, armedTrackGuids: [narrator] });
    const real = api.boothVoiceSet.bind(api);
    api.boothVoiceSet = async (chapter, guid) => ({
      ...(await real(chapter, guid)),
      ...((chosenGuid = guid), {}),
      armed: false,
      reason: 'timeout' as never,
      message: 'REAPER did not confirm in time.',
    });
    const set = vi.spyOn(api, 'boothVoiceSet');
    const { hook } = await mount({}, false, api);
    await settle();
    await act(async () => hook.current.byKey(2));
    await settle();
    for (let i = 0; i < 3; i++) {
      await act(async () => hook.current.reload());
      await settle();
    }
    expect(set).toHaveBeenCalledTimes(1);
    expect(hook.current.current?.name).toBe('Extras');
  });

  // #3645: an add whose arm the DAW refused leaves the old lane armed: that is not the narrator arming it by hand.
  it('does not follow the DAW back to the old lane after a voice was just added and its arm refused', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const narrator = (await api.tracksLive()).project.tracks.find((track) => track.name === 'Narrator')?.guid ?? '';
    let added = '';
    api.readAloudReaperState = async () =>
      added === ''
        ? state({ status: 'ready', trackGuid: narrator, armedTrackGuids: [narrator] })
        : state({ status: 'other_armed', trackGuid: added, armedTrackGuids: [narrator] });
    const realAdd = api.boothVoiceAdd.bind(api);
    api.boothVoiceAdd = async (...args: Parameters<typeof realAdd>) => {
      const answer = await realAdd(...args);
      added = answer.trackGuid ?? '';
      return { ...answer, reason: 'recording' as const, message: 'REAPER is recording, so the armed track did not change.' };
    };
    const set = vi.spyOn(api, 'boothVoiceSet');
    const { hook } = await mount({}, false, api);
    await settle();
    await act(async () => {
      await hook.current.add('Queen of Hearts', []);
    });
    for (let i = 0; i < 3; i++) {
      await act(async () => hook.current.reload());
      await settle();
    }
    expect(set).not.toHaveBeenCalled();
    expect(hook.current.current?.name).toBe('Queen of Hearts');
  });

  it('is followed when the old lane is still armed beside the new one, as a plain arm click leaves it', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const narrator = (await api.tracksLive()).project.tracks.find((track) => track.name === 'Narrator')?.guid ?? '';
    // The Booth's voice is the Narrator, armed; the narrator arms White Rabbit and the Narrator stays armed.
    fakeDaw(api, state({ status: 'several_armed', armedCount: 2, trackGuid: narrator, armedTrackGuids: [narrator, RABBIT] }));
    const set = vi.spyOn(api, 'boothVoiceSet');
    const { hook } = await mount({}, false, api);
    await settle();
    expect(set).toHaveBeenCalledExactlyOnceWith(chapterId, RABBIT);
    expect(hook.current.current?.name).toBe('White Rabbit');
  });

  it('is not followed when two other tracks are armed, since the new lane is then a guess', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    api.readAloudReaperState = async () => state({ status: 'several_armed', armedCount: 2, armedTrackGuids: [RABBIT, EXTRAS] });
    const set = vi.spyOn(api, 'boothVoiceSet');
    await mount({}, false, api);
    await settle();
    expect(set).not.toHaveBeenCalled();
  });

  it('is asked of the host once while it keeps refusing, not on every read', async () => {
    const { hook, set } = await arming({}, false, true);
    expect(set).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i++) {
      await act(async () => hook.current.reload());
      await settle();
    }
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('is followed again when the narrator arms yet another voice by hand', async () => {
    const { hook, answer, set } = await arming();
    answer.current = state({ status: 'ready', trackGuid: RABBIT, armedTrackGuids: [RABBIT] });
    await act(async () => hook.current.reload());
    await settle();
    answer.current = state({ trackGuid: RABBIT, armedTrackGuids: [EXTRAS] });
    await act(async () => hook.current.reload());
    await settle();
    expect(set).toHaveBeenLastCalledWith(chapterId, EXTRAS);
    expect(hook.current.current?.name).toBe('Extras');
  });

  it("is not followed while this app records, in a cold read, or for a track that is not one of the chapter's voices", async () => {
    const recording = await arming({}, true);
    expect(recording.set).not.toHaveBeenCalled();
    cleanup();
    const cold = await arming({ coldRead: true });
    expect(cold.set).not.toHaveBeenCalled();
    cleanup();
    const api = createMockApi({}, { voiceFolders: true });
    api.readAloudReaperState = async () => state({ armedTrackGuids: ['{SOME-OTHER-TRACK}'] });
    const set = vi.spyOn(api, 'boothVoiceSet');
    await mount({}, false, api);
    await settle();
    expect(set).not.toHaveBeenCalled();
  });

  it('is not followed from no named track, an unreadable DAW or an older script', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const answer = { current: state({ status: 'several_armed', armedCount: 3, armedTrackGuids: undefined }) as ReturnType<typeof state> };
    api.readAloudReaperState = async () => answer.current;
    const set = vi.spyOn(api, 'boothVoiceSet');
    const { hook } = await mount({}, false, api);
    await settle();
    expect(set).not.toHaveBeenCalled();
    api.readAloudReaperState = async () => {
      throw new Error('no answer');
    };
    await act(async () => hook.current.reload());
    await settle();
    expect(set).not.toHaveBeenCalled();
  });

  it("a read begun before the Booth's choice and answered during it does not flip the choice", async () => {
    const api = createMockApi({}, { voiceFolders: true });
    let release: (value: ReturnType<typeof state>) => void = () => undefined;
    let reads = 0;
    api.readAloudReaperState = () => {
      reads += 1;
      if (reads === 1) return new Promise((resolve) => (release = resolve));
      return Promise.reject(new Error('no answer'));
    };
    const set = vi.spyOn(api, 'boothVoiceSet');
    const { hook } = await mount({}, false, api);
    // The first read (the Narrator is the Booth's voice) is still out when the narrator presses Num 2.
    await act(async () => hook.current.byKey(2));
    release(state({ armedTrackGuids: [RABBIT] }));
    await settle();
    await settle();
    expect(set).toHaveBeenCalledExactlyOnceWith(chapterId, EXTRAS);
    expect(hook.current.current?.name).toBe('Extras');
  });

  it('a read begun before a choice of the voice the Booth already has does not flip it', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    // Every read stays out until the test answers it.
    const held: ((value: ReturnType<typeof state>) => void)[] = [];
    api.readAloudReaperState = () => new Promise((resolve) => held.push(resolve));
    const set = vi.spyOn(api, 'boothVoiceSet');
    const { hook } = await mount({}, false, api);
    await settle();
    const narrator = hook.current.current?.guid ?? '';
    const last = held.length - 1;
    // The latest read was begun under the Narrator; the narrator presses Num 0, the voice the Booth already has, and only then does it answer.
    await act(async () => hook.current.byKey(0));
    held[last](state({ trackGuid: narrator, armedTrackGuids: [RABBIT] }));
    await settle();
    await settle();
    expect(set.mock.calls.map((call) => call[1])).toEqual([narrator]);
    expect(hook.current.current?.guid).toBe(narrator);
  });

  it('a read held while the who-is-in dialog is open is not replayed after it picked the current voice', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const answer = fakeDaw(api, state({ armedTrackGuids: [RABBIT] }));
    const set = vi.spyOn(api, 'boothVoiceSet');
    const hook: { current?: BoothVoices } = {};
    const notify = vi.fn();
    function Probe({ asking }: { asking: boolean }) {
      hook.current = useVoicesOfPage({ chapterId, notify, recording: false, asking });
      return null;
    }
    const tree = (asking: boolean) => (
      <ApiProvider api={api}>
        <VoiceSetupProvider projectFolder="C:/Projects/Alice">
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
            <Probe asking={asking} />
          </ChapterTrackStateProvider>
        </VoiceSetupProvider>
      </ApiProvider>
    );
    // The dialog is open before any read lands, so the hand-armed Rabbit is held, not followed.
    const view = render(tree(true));
    await settle();
    expect(set).not.toHaveBeenCalled();
    const narrator = hook.current?.voices.find((voice) => voice.narrator);
    expect(narrator).toBeDefined();
    // The narrator answers the dialog with the voice the Booth has; the DAW then arms it alone and the dialog closes.
    answer.current = state({ status: 'ready', trackGuid: narrator?.guid ?? '', armedTrackGuids: [narrator?.guid ?? ''] });
    await act(async () => void hook.current?.use(narrator!, []));
    view.rerender(tree(false));
    await settle();
    await settle();
    expect(set.mock.calls.map((call) => call[1])).toEqual([narrator?.guid]);
  });

  it("is followed when the chapter's folder track is armed beside one voice", async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const tracks = (await api.tracksLive()).project.tracks;
    const folder = tracks.find((track) => track.isFolder)?.guid ?? '';
    fakeDaw(api, state({ status: 'several_armed', armedCount: 2, armedTrackGuids: [folder, RABBIT] }));
    const set = vi.spyOn(api, 'boothVoiceSet');
    await mount({}, false, api);
    await settle();
    expect(set).toHaveBeenCalledExactlyOnceWith(chapterId, RABBIT);
  });

  it('does not swap between two lanes when the DAW keeps both armed', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const narrator = (await api.tracksLive()).project.tracks.find((track) => track.name === 'Narrator')?.guid ?? '';
    api.readAloudReaperState = async () => state({ status: 'several_armed', armedCount: 2, trackGuid: narrator, armedTrackGuids: [narrator, RABBIT] });
    // The host takes the voice but the DAW still reports both lanes armed (it could not disarm the old one).
    const chosen = api.boothVoiceSet.bind(api);
    const set = vi.fn(async (chapter: string, guid: string) => ({ ...(await chosen(chapter, guid)), message: 'Could not arm.' }));
    api.boothVoiceSet = set;
    await mount({}, false, api);
    await settle();
    await settle();
    await settle();
    expect(set.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('a read that landed while the who-is-in dialog was open is not followed when it is cancelled', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const answer = fakeDaw(api, state({ armedTrackGuids: [RABBIT] }));
    const set = vi.spyOn(api, 'boothVoiceSet');
    const notify = vi.fn();
    function Probe({ asking }: { asking: boolean }) {
      useVoicesOfPage({ chapterId, notify, recording: false, asking });
      return null;
    }
    const tree = (asking: boolean) => (
      <ApiProvider api={api}>
        <VoiceSetupProvider projectFolder="C:/Projects/Alice">
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
            <Probe asking={asking} />
          </ChapterTrackStateProvider>
        </VoiceSetupProvider>
      </ApiProvider>
    );
    const view = render(tree(true));
    await settle();
    // The DAW goes back to the Narrator alone while the dialog is open, but the next read is still out when the dialog is cancelled.
    answer.current = state({ status: 'ready', armedTrackGuids: [] });
    api.readAloudReaperState = () => new Promise(() => undefined);
    view.rerender(tree(false));
    await settle();
    expect(set).not.toHaveBeenCalled();
  });

  it('follows the same armed set again after a read that failed in between', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const narrator = (await api.tracksLive()).project.tracks.find((track) => track.name === 'Narrator')?.guid ?? '';
    const both = state({ status: 'several_armed', armedCount: 2, trackGuid: narrator, armedTrackGuids: [narrator, RABBIT] });
    // The DAW keeps reporting the set as it is; the host accepts and the Booth takes White Rabbit.
    const dawState = { current: both as ReturnType<typeof state> | 'fail' };
    api.readAloudReaperState = async () => {
      if (dawState.current === 'fail') throw new Error('no answer');
      return dawState.current;
    };
    const set = vi.spyOn(api, 'boothVoiceSet');
    const { hook } = await mount({}, false, api);
    await settle();
    expect(set.mock.calls.map((call) => call[1])).toEqual([RABBIT]);
    // The DAW goes quiet, then reports the Narrator armed beside White Rabbit again: the same set, now a new arm.
    dawState.current = 'fail';
    await act(async () => hook.current.reload());
    await settle();
    dawState.current = both;
    await act(async () => hook.current.reload());
    await settle();
    expect(set.mock.calls.map((call) => call[1])).toEqual([RABBIT, narrator]);
  });

  it('a read taken while this app recorded is not followed when the take stops', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    api.readAloudReaperState = async () => state({ armedTrackGuids: [RABBIT] });
    const set = vi.spyOn(api, 'boothVoiceSet');
    const hook: { current?: BoothVoices } = {};
    const notify = vi.fn();
    function Probe({ recording }: { recording: boolean }) {
      hook.current = useVoicesOfPage({ chapterId, notify, recording });
      return null;
    }
    const tree = (recording: boolean) => (
      <ApiProvider api={api}>
        <VoiceSetupProvider projectFolder="C:/Projects/Alice">
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
            <Probe recording={recording} />
          </ChapterTrackStateProvider>
        </VoiceSetupProvider>
      </ApiProvider>
    );
    const view = render(tree(true));
    await settle();
    api.readAloudReaperState = () => new Promise(() => undefined);
    view.rerender(tree(false));
    await settle();
    expect(set).not.toHaveBeenCalled();
  });
});

describe('a voice key during a take the DAW started (#3666)', () => {
  it('chooses nothing and says where to change the voice; the DAW is not asked', async () => {
    const { api, hook, notify } = await mount({ voiceFolders: true }, true, undefined, {
      heldInDaw: 'REAPER started this take, so change the voice in REAPER.',
    });
    const set = vi.spyOn(api, 'boothVoiceSet');
    await act(async () => hook.current.byKey(2));
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(set).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('REAPER started this take, so change the voice in REAPER.', 'info', undefined, 'daw-held');
    await act(async () => hook.current.choose(hook.current.voices[1]));
    expect(set).not.toHaveBeenCalled();
    // A character with no track is no exception: the stand-in switches the take's voice to the Narrator, which REAPER's take does not allow either (UX 7).
    notify.mockClear();
    await act(async () => hook.current.standInFor({ id: 'alice', name: 'Alice' } as never));
    expect(set).not.toHaveBeenCalled();
    expect(hook.current.standIn).toBeUndefined();
    expect(notify).toHaveBeenCalledWith('REAPER started this take, so change the voice in REAPER.', 'info', undefined, 'daw-held');
  });
});

// #3645: a read of the host that began before a lane was chosen or added answers for the voice as it was. Landing late, it must neither
// put lane 1 back over the lane the narrator just chose nor drop the lane that was just added.
describe('a late read of the host after a change made here (#3645)', () => {
  /** Holds every read of the voice from `hold` until `release`: each answers with what the host had when it was asked. */
  function holdVoiceReads(api: ReturnType<typeof createMockApi>) {
    const real = api.boothVoiceGet.bind(api);
    const waiting: (() => void)[] = [];
    let holding = false;
    api.boothVoiceGet = async (id: string) => {
      const answer = await real(id);
      if (holding) await new Promise<void>((resolve) => waiting.push(resolve));
      return answer;
    };
    return {
      hold: () => (holding = true),
      release: () => {
        holding = false;
        waiting.forEach((done) => done());
      },
      isOut: () => waiting.length > 0,
    };
  }

  it('does not move the selection back to the old voice when a choice was made while the read was out', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const held = holdVoiceReads(api);
    const { hook } = await mount({ voiceFolders: true }, false, api);
    held.hold();
    act(() => hook.current.reload());
    await waitFor(() => expect(held.isOut()).toBe(true));
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    await act(async () => hook.current.byKey(2));
    await waitFor(() => expect(hook.current.current?.name).toBe('Extras'));
    held.release();
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(hook.current.current?.name).toBe('Extras');
  });

  it('keeps a lane that was just added when a read that began before the add lands after it', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const held = holdVoiceReads(api);
    const { hook } = await mount({ voiceFolders: true }, false, api);
    // Only the reads after the first: a held first read would leave the voice setup unread, a state this test is not about.
    const readBack = api.voiceTracksGet.bind(api);
    let releaseReadBack: () => void = () => {};
    api.voiceTracksGet = async () => {
      await new Promise<void>((resolve) => {
        releaseReadBack = resolve;
      });
      return readBack();
    };
    held.hold();
    act(() => hook.current.reload());
    await waitFor(() => expect(held.isOut()).toBe(true));
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    let added: Promise<boolean> = Promise.resolve(false);
    await act(async () => {
      added = hook.current.add('Queen of Hearts', ['c1']);
      await new Promise((r) => setTimeout(r, 20));
    });
    await waitFor(() => expect(hook.current.current?.name).toBe('Queen of Hearts'));
    held.release();
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(hook.current.current?.name).toBe('Queen of Hearts');
    releaseReadBack();
    await act(async () => {
      await added;
    });
    expect(hook.current.voices.map((voice) => voice.name)).toContain('Queen of Hearts');
  });
});

describe('a lane that arrives late (#3645)', () => {
  it('is listed but does not take the selection from a voice chosen while the add waited', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    // The host's add is under way (its characters are being saved) while the narrator chooses another voice.
    const realSet = api.voiceTracksSetCharacters.bind(api);
    let release: () => void = () => {};
    api.voiceTracksSetCharacters = async (...args: Parameters<typeof realSet>) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return realSet(...args);
    };
    const { hook } = await mount({ voiceFolders: true }, false, api);
    let added: Promise<boolean> = Promise.resolve(false);
    await act(async () => {
      added = hook.current.add('Queen of Hearts', ['c1']);
      await new Promise((r) => setTimeout(r, 10));
    });
    await act(async () => hook.current.byKey(2));
    await waitFor(() => expect(hook.current.current?.name).toBe('Extras'));
    release();
    await act(async () => {
      await added;
    });
    await waitFor(() => expect(hook.current.voices.map((voice) => voice.name)).toContain('Queen of Hearts'));
    expect(hook.current.current?.name).toBe('Extras');
  });
});

describe('a new lane that the DAW would not arm (#3670)', () => {
  it('is added and chosen, and the arm refusal is said', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const realAdd = api.boothVoiceAdd.bind(api);
    api.boothVoiceAdd = async (...args: Parameters<typeof realAdd>) => ({
      ...(await realAdd(...args)),
      reason: 'recording' as const,
      message: 'REAPER is recording, so the armed track did not change.',
    });
    const { hook, notify } = await mount({ voiceFolders: true }, false, api);
    await act(async () => {
      await hook.current.add('Queen of Hearts', []);
    });
    expect(notify).toHaveBeenCalledWith('REAPER is recording, so the armed track did not change.', 'error');
    await waitFor(() => expect(hook.current.current?.name).toBe('Queen of Hearts'));
  });
});

// #4365: a read on a slow link answers after the voices have been read again, which asks the DAW again.
describe('the arm read on a slow DAW link', () => {
  type Answer = Awaited<ReturnType<ReturnType<typeof createMockApi>['readAloudReaperState']>>;
  const ARMED: Answer = { status: 'ready', message: 'Ready.', playing: false, recording: false };

  async function slow() {
    const api = createMockApi({}, { voiceFolders: true });
    const held: Array<(answer: Answer) => void> = [];
    api.readAloudReaperState = () => new Promise<Answer>((resolve) => held.push(resolve));
    const booth = await mount({ voiceFolders: true }, false, api);
    await waitFor(() => expect(held.length).toBeGreaterThan(0));
    const asked = () => held.length;
    // Answered as of the voice the Booth has, so that a ready lane reads as armed.
    const answer = (index: number, value: Answer) => act(async () => held[index]?.({ ...value, trackGuid: booth.hook.current.current?.guid }));
    return { ...booth, asked, answer };
  }

  it('shows an answer although a newer read is already out', async () => {
    const { hook, rerender, asked, answer } = await slow();
    const first = asked() - 1;
    const before = hook.current.arm.state;
    // A read of the tracks again asks the DAW again.
    await act(async () => hook.current.reload());
    await waitFor(() => expect(asked()).toBeGreaterThan(first + 1));
    await rerender({});
    expect(before).toBe('unknown');
    await answer(first, ARMED);
    expect(hook.current.arm.state).toBe('armed');
  });

  it('never lets an older answer replace a newer one', async () => {
    const { hook, asked, answer } = await slow();
    const first = asked() - 1;
    await act(async () => hook.current.reload());
    await waitFor(() => expect(asked()).toBeGreaterThan(first + 1));
    await answer(asked() - 1, ARMED);
    await answer(first, { ...ARMED, status: 'several_armed', armedCount: 2 });
    expect(hook.current.arm.state).toBe('armed');
  });
});

describe('the arm read on a slow DAW link: what a late read must not do (#4365)', () => {
  type Answer = Awaited<ReturnType<ReturnType<typeof createMockApi>['readAloudReaperState']>>;
  const RABBIT = '{V01CE-RABB1T}';
  const answerOf = (over: Partial<Answer>): Answer => ({ status: 'ready', message: '', playing: false, recording: false, ...over });
  const settle = () => act(async () => new Promise((r) => setTimeout(r, 15)));

  async function slow() {
    const api = createMockApi({}, { voiceFolders: true });
    const held: Array<(answer: Answer) => void> = [];
    api.readAloudReaperState = () => new Promise<Answer>((resolve) => held.push(resolve));
    const booth = await mount({ voiceFolders: true }, false, api);
    await waitFor(() => expect(held.length).toBeGreaterThan(0));
    await settle();
    const answer = async (index: number, value: Answer) => {
      await act(async () => held[index]?.(value));
      await settle();
    };
    return { ...booth, api, held, answer, voice: () => booth.hook.current.current?.name };
  }

  it('an older give-up does not undo a choice the DAW has not confirmed', async () => {
    const { api, hook, held, answer, voice } = await slow();
    const narrator = hook.current.current?.guid ?? '';
    // The host takes the choice and cannot say the lane is armed.
    const taken = api.boothVoiceSet.bind(api);
    const set = vi.fn(async (...args: Parameters<typeof taken>) => ({ ...(await taken(...args)), armed: false, reason: 'timeout' as const }));
    api.boothVoiceSet = set;
    await act(async () => hook.current.byKey(1));
    await settle();
    const older = held.length - 1;
    await act(async () => hook.current.reload());
    await settle();
    await answer(older, answerOf({ status: 'unavailable' }));
    await answer(held.length - 1, answerOf({ status: 'other_armed', trackGuid: RABBIT, armedCount: 1, armedTrackGuids: [narrator] }));
    expect(set).toHaveBeenCalledTimes(1);
    expect(voice()).toBe('White Rabbit');
  });

  it('tries a hand arm again after the DAW went quiet, as after a failed read', async () => {
    const { api, hook, held, answer } = await slow();
    const narrator = hook.current.current?.guid ?? '';
    const set = vi.fn(async () => ({ outcome: 'refused' as const, reason: 'not_a_voice' as const, message: 'No.' }));
    api.boothVoiceSet = set;
    const handArm = answerOf({ status: 'other_armed', trackGuid: narrator, armedCount: 1, armedTrackGuids: [RABBIT] });
    const readAgain = async (value: Answer) => {
      await act(async () => hook.current.reload());
      await settle();
      await answer(held.length - 1, value);
    };
    await answer(held.length - 1, handArm);
    expect(set).toHaveBeenCalledTimes(1);
    await readAgain(answerOf({ status: 'unavailable' }));
    await readAgain(handArm);
    expect(set).toHaveBeenCalledTimes(2);
  });

  const several = answerOf({ status: 'several_armed', armedCount: 3 });
  it.each([
    [
      'a take that started and ended',
      async (booth: Awaited<ReturnType<typeof slow>>) => {
        await booth.rerender({ recording: true } as never);
        await booth.rerender({ recording: false } as never);
      },
    ],
    [
      'the question opened and closed',
      async (booth: Awaited<ReturnType<typeof slow>>) => {
        await booth.rerender({ asking: true });
        await booth.rerender({ asking: false });
      },
    ],
    [
      'a cold read and back',
      async (booth: Awaited<ReturnType<typeof slow>>) => {
        await booth.rerender({ coldRead: true });
        await booth.rerender({ coldRead: false });
      },
    ],
    [
      'a choice',
      async (booth: Awaited<ReturnType<typeof slow>>) => {
        await act(async () => booth.hook.current.byKey(0));
      },
    ],
  ])('a read asked before %s is not shown after it', async (_, change) => {
    const booth = await slow();
    const before = booth.held.length - 1;
    await change(booth);
    await settle();
    await booth.answer(before, several);
    expect(booth.hook.current.arm.state).not.toBe('several');
  });
});

// #3850: the message goes after a while, and until the read works the control must not name the Narrator as the host's voice.
describe('the voice the host records on was not read', () => {
  const down = () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.boothVoiceGet.bind(api);
    const state = { now: true };
    api.boothVoiceGet = vi.fn(async (id: string) => {
      if (state.now) throw new Error('The host did not answer.');
      return real(id);
    });
    return { api, state };
  };
  const wait = (ms = 30) => act(async () => new Promise((r) => setTimeout(r, ms)));

  it('the voice chosen since is the one in use, and nothing asks for the read again', async () => {
    const { api } = down();
    const { hook } = await mount({}, false, api);
    expect(hook.current.unread).toBe(true);
    await act(async () => hook.current.choose(hook.current.voices[1]));
    await waitFor(() => expect(hook.current.choosing).toBe(false));
    expect(hook.current.current?.name).toBe('White Rabbit');
    expect(hook.current.unread).toBe(false);
    expect(hook.current.again.some((read) => read.shown)).toBe(false);
    await waitFor(() => expect(voiceUnread()).toHaveLength(0));
  });

  it('a read that fails after a choice made meanwhile was answered is no news', async () => {
    const { api, state } = down();
    state.now = false;
    const { hook } = await mount({}, false, api);
    let refuse = () => {};
    api.boothVoiceGet = () => new Promise((_, reject) => (refuse = () => reject(new Error('The host did not answer.'))));
    act(() => hook.current.reload());
    await wait();
    await act(async () => hook.current.choose(hook.current.voices[1]));
    await waitFor(() => expect(hook.current.choosing).toBe(false));
    await act(async () => refuse());
    expect(hook.current.unread).toBe(false);
    expect(hook.current.current?.name).toBe('White Rabbit');
    await wait();
    expect(voiceUnread()).toHaveLength(0);
  });

  it('a voice read before a failure is not said to be in use after it, and a take keeps it', async () => {
    fakeClock();
    const { api, state } = down();
    state.now = false;
    await api.boothVoiceSet(chapterId, '{V01CE-RABB1T}');
    const { hook, rerender } = await mount({}, false, api);
    await waitFor(() => expect(hook.current.current?.name).toBe('White Rabbit'));
    state.now = true;
    await rerender({ hush: true });
    act(() => hook.current.reload());
    await waitFor(() => expect(hook.current.unread).toBe(true));
    await failTwiceMore();
    // Nothing is said until the take has been told, and the take does not change to the Narrator.
    expect(voiceUnread()).toHaveLength(0);
    expect(hook.current.current?.name).toBe('White Rabbit');
    await rerender({ hush: false });
    // Behind "Take saved": not an error, which would take its place.
    expect(voiceUnread().map((toast) => toast.tone)).toEqual(['info']);
  });

  /** Holds the next read of the voice; the test answers or refuses it. */
  const holdRead = (api: ReturnType<typeof createMockApi>) => {
    const real = api.boothVoiceGet.bind(api);
    const out = { answer: async () => {}, refuse: () => {} };
    api.boothVoiceGet = (id: string) => {
      api.boothVoiceGet = real;
      return new Promise((resolve, reject) => {
        out.answer = async () => resolve(await real(id));
        out.refuse = () => reject(new Error('The host did not answer.'));
      });
    };
    return out;
  };

  it('a choice the host refuses does not cost the answer of a read that was out: the host’s voice is named, not the Narrator', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await api.boothVoiceSet(chapterId, '{V01CE-EXTRAS}');
    const out = holdRead(api);
    const { hook } = await mount({}, false, api);
    let refuse = () => {};
    api.boothVoiceSet = () => new Promise((resolve) => (refuse = () => resolve({ outcome: 'refused', reason: 'busy', message: 'REAPER is busy.' } as never)));
    act(() => hook.current.choose(hook.current.voices[1]));
    await act(async () => out.answer());
    await act(async () => refuse());
    await waitFor(() => expect(hook.current.choosing).toBe(false));
    expect(hook.current.current?.name).toBe('Extras');
    expect(hook.current.unread).toBe(false);
  });

  it('a choice that was never answered has the voice read again, and is unread when that fails', async () => {
    const { api, state } = down();
    state.now = false;
    const { hook } = await mount({}, false, api);
    const set = api.boothVoiceSet.bind(api);
    // The host took it, and its answer was lost.
    api.boothVoiceSet = async (...args) => {
      await set(...args);
      throw new Error('The answer was lost.');
    };
    await act(async () => hook.current.choose(hook.current.voices[2]));
    await waitFor(() => expect(hook.current.current?.name).toBe('Extras'));
    state.now = true;
    await act(async () => hook.current.choose(hook.current.voices[1]));
    await waitFor(() => expect(hook.current.unread).toBe(true));
  });

  it('an answer that comes after the limit still names the voice', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await api.boothVoiceSet(chapterId, '{V01CE-EXTRAS}');
    const out = holdRead(api);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { hook } = await mount({}, false, api);
      expect(hook.current.current?.name).toBe('Narrator');
      await act(() => vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 500));
      await act(async () => out.answer());
      await waitFor(() => expect(hook.current.current?.name).toBe('Extras'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('a read that fails after a choice settled an earlier failure is said again', async () => {
    fakeClock();
    const { api } = down();
    const { hook } = await mount({}, false, api);
    await act(async () => hook.current.choose(hook.current.voices[1]));
    await waitFor(() => expect(hook.current.unread).toBe(false));
    act(() => hook.current.reload());
    await waitFor(() => expect(hook.current.unread).toBe(true));
    await failTwiceMore();
    expect(voiceUnread()).toHaveLength(1);
  });

  it('an added track with a choice refused meanwhile leaves the voice not read', async () => {
    const { api } = down();
    const { hook } = await mount({}, false, api);
    const add = api.boothVoiceAdd.bind(api);
    let land = () => {};
    api.boothVoiceAdd = async (...args) => {
      await new Promise<void>((resolve) => (land = resolve));
      return add(...args);
    };
    api.boothVoiceSet = async () => ({ outcome: 'refused', reason: 'busy', message: 'REAPER is busy.' }) as never;
    // The reads after an add wait for this one.
    const setup = api.voiceTracksGet.bind(api);
    let readBack = () => {};
    let added: Promise<boolean> | undefined;
    act(() => void (added = hook.current.add('Dormouse', [])));
    await act(async () => hook.current.choose(hook.current.voices[1]));
    api.voiceTracksGet = async () => {
      await new Promise<void>((resolve) => (readBack = resolve));
      return setup();
    };
    await act(async () => land());
    await waitFor(() => expect(hook.current.voices.map((voice) => voice.name)).toContain('Dormouse'));
    await wait();
    expect(hook.current.unread).toBe(true);
    await act(async () => {
      readBack();
      await added;
    });
    await wait();
    expect(hook.current.unread).toBe(true);
  });

  it('making the missing tracks does not put back a Narrator that only stands in for a voice not read', async () => {
    const { api } = down();
    const { hook } = await mount({}, false, api);
    const set = vi.spyOn(api, 'boothVoiceSet');
    await act(async () => void (await hook.current.createMissing([{ id: 'dormouse', name: 'Dormouse' }])));
    await wait();
    expect(set).not.toHaveBeenCalled();
    expect(hook.current.current?.name).toBe('Dormouse');
  });

  it('a Retry of a host that never answers ends, and still says the voice is not read', async () => {
    const { api } = down();
    const { hook } = await mount({}, false, api);
    api.boothVoiceGet = () => new Promise(() => {});
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      act(() => hook.current.again[0].run());
      expect(hook.current.again[0].busy).toBe(true);
      await act(() => vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 500));
      expect(hook.current.again[0].busy).toBe(false);
      expect(hook.current.unread).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('links that were not read are asked for by the same Retry', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    let locked = true;
    api.chapterTrackMapList = async () => {
      if (locked) throw new Error('the links file is locked');
      return real();
    };
    const { hook } = await mount({}, false, api);
    await wait();
    expect(hook.current).toMatchObject({ linkKind: 'unread', unread: true });
    locked = false;
    act(() => hook.current.again.filter((read) => read.shown).forEach((read) => read.run()));
    await waitFor(() => expect(hook.current.voices.length).toBeGreaterThan(0));
    expect(hook.current.unread).toBe(false);
    expect(hook.current.again.some((read) => read.shown)).toBe(false);
  });
});
