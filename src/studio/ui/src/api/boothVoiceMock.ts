// The mock of the Booth's voice choice (src/studio/desktop/bindings_booth_voice.go), over the mock's own answers: the voice setup,
// the chapter links and the saved project's tracks. In a Voice folders project a chapter linked to a folder records on one of its
// direct children: the one chosen, else the first named Narrator, else the first. A take this app started switches voice live.
import type { NarrationApi } from '../types';
import type { BoothPunch, BoothVoice, BoothVoiceAdded, BoothVoiceTrack } from './contracts/voiceTracks';
import type { Track } from './contracts/tracks';

type Deps = Pick<
  NarrationApi,
  | 'voiceTracksGet'
  | 'voiceTracksSetCharacters'
  | 'chapterTrackMapList'
  | 'tracksLive'
  | 'readAloudRecordStart'
  | 'readAloudRecordStartAt'
  | 'readAloudRecordStartAtEnd'
  | 'readAloudRecordStop'
  | 'readAloudRecordStopDawTake'
  | 'readAloudReaperState'
>;

import { LINK_GONE } from '../components/engine/destination';

const FLAT = 'This chapter records on one track. Voice keys choose a voice for a chapter linked to a folder of voices (the audio engine panel).';
const NOT_A_VOICE = "That track is not a voice of this chapter's folder. Its tracks may have changed in the DAW.";

const refused = (reason: NonNullable<BoothVoice['reason']>, message: string): BoothVoice => ({ outcome: 'refused', reason, message });

/** The direct children of the folder `guid` names, in REAPER's order; null when it is not a folder of the project. */
function childrenOf(tracks: readonly Track[], guid: string): Track[] | null {
  const at = tracks.findIndex((track) => track.guid === guid);
  const folder = tracks[at];
  if (!folder?.isFolder) return null;
  const children: Track[] = [];
  for (const track of tracks.slice(at + 1)) {
    if (track.depth <= folder.depth) break;
    if (track.depth === folder.depth + 1) children.push(track);
  }
  return children;
}

/** The refusal for a folder with no voice tracks, naming the fix that works: turn one back on when every track is marked, else add a track. */
const noVoicesMessage = (allMarked: boolean, flat = false) =>
  allMarked
    ? `This chapter is linked to a folder with no voice tracks in it. Every track in it is turned off as not a voice. Turn one back on in the Voices card, or ${
        flat ? 'link the chapter to a track of its own.' : 'add a track inside the folder in REAPER, and save.'
      }`
    : 'This chapter is linked to a folder with no voice tracks in it. Add a track inside the folder in REAPER, and save.';

function voiceFor(voices: readonly Track[], chosen: string): string {
  return (
    voices.find((voice) => chosen !== '' && voice.guid.toLowerCase() === chosen.toLowerCase())?.guid ??
    voices.find((voice) => voice.name.trim().toLowerCase() === 'narrator')?.guid ??
    voices[0].guid
  );
}

export function createBoothVoiceMock(api: Deps, isChapterStart: (chapterId: string, paragraphId: string) => boolean = () => false) {
  // The voice chosen in each chapter this session, as the host keeps it (Host.boothVoices).
  const chosen = new Map<string, string>();
  // The voices BoothVoiceAdd added, by folder GUID (upper case): REAPER has them, the saved project does not until the narrator saves.
  const added = new Map<string, BoothVoiceTrack[]>();
  let addedCount = 0;
  let recording: { chapterId: string; since: number; from: number } | undefined;

  /** The chapter's one link and, when that link is a folder holding voices (as the host decides), its voices. */
  const voicesOf = async (chapterId: string) => {
    const [setup, map, project] = await Promise.all([api.voiceTracksGet(), api.chapterTrackMapList(), api.tracksLive().then((answer) => answer.project)]);
    const links = map.mappings.filter((mapping) => mapping.chapterId === chapterId).map((mapping) => mapping.trackGuid);
    // As the host decides (chapterVoicesIn): the linked folder's own children, whatever the layout says, less any track some chapter is linked
    // to (that chapter's own) and any the narrator marked as not a voice; an empty folder is a voice folder only with Voice folders switched on.
    const own = (links.length === 1 ? childrenOf(project.tracks, links[0]) : null)?.filter(
      (child) =>
        !map.mappings.some((mapping) => mapping.trackGuid.toLowerCase() === child.guid.toLowerCase()) &&
        !setup.notVoiceGuids.includes(child.guid.toLowerCase()),
    );
    const children = own ?? null;
    // As the host says it (markedChildren): the folder has children and every one is marked, so the fix is to turn one back on.
    const folderChildren = ((links.length === 1 ? childrenOf(project.tracks, links[0]) : null) ?? []).filter(
      (child) => !map.mappings.some((mapping) => mapping.trackGuid.toLowerCase() === child.guid.toLowerCase()),
    );
    const allMarked = folderChildren.length > 0 && folderChildren.every((child) => setup.notVoiceGuids.includes(child.guid.toLowerCase()));
    // A Flat folder whose every child is marked is refused like a Voice folders one, not recorded on itself (#3828, the owner's answer).
    const saved = children && (children.length > 0 || setup.layout === 'folders' || allMarked) ? children : null;
    const unsaved = saved ? (added.get(links[0].toUpperCase()) ?? []).filter((voice) => !project.tracks.some((track) => track.guid === voice.guid)) : [];
    const folder = saved ? project.tracks.find((track) => track.guid === links[0]) : undefined;
    const extra: Track[] = unsaved.map((voice, at) => ({
      guid: voice.guid,
      name: voice.name,
      index: project.tracks.length + at,
      color: '',
      muted: false,
      soloed: false,
      items: [],
      depth: (folder?.depth ?? 0) + 1,
      isFolder: false,
    }));
    const voices = saved ? [...saved, ...extra] : null;
    // A link to a track the project does not hold (deleted in the DAW), unless this session made it: the host's `track_missing`.
    const gone =
      links.length === 1 && !project.tracks.some((track) => track.guid.toLowerCase() === links[0].toLowerCase()) && !added.has(links[0].toUpperCase());
    return { links, voices, unsaved, gone, allMarked, flat: setup.layout !== 'folders' };
  };
  const chosenFor = (chapterId: string) => chosen.get(chapterId) ?? '';

  const startedOn = async (chapterId: string, start: () => ReturnType<Deps['readAloudRecordStart']>) => {
    const { voices, allMarked, flat } = await voicesOf(chapterId);
    if (voices?.length === 0)
      return {
        outcome: 'refused' as const,
        reason: 'no_voices' as const,
        message: noVoicesMessage(allMarked, flat),
      };
    const result = await start();
    if (result.outcome !== 'started') return result;
    recording = { chapterId, since: Date.now(), from: result.position ?? 0 };
    return voices ? { ...result, trackGuid: voiceFor(voices, chosenFor(chapterId)) } : result;
  };

  /** The refusal a chapter with no single link gets, as readAloudTrackGUID gives it; undefined when it has one. */
  const linkRefusal = (links: readonly string[]): BoothVoice | undefined => {
    if (links.length === 0) return refused('unlinked', 'This chapter has no linked track. Link it to its REAPER track in the audio engine panel.');
    if (links.length > 1)
      return refused('several_links', `This chapter is linked to ${links.length} tracks. Keep the one to record on, in the audio engine panel.`);
    return undefined;
  };

  return {
    // The mock has no recording check to read a passage from: nothing of it was heard, so a start from here continues (the host's
    // answer for a passage no word of which was heard). The chapter's first word is the exception, as the host's: the start of its audio (#5039).
    async boothPunchTarget(chapterId: string, paragraphId: string, fromWord: number, _toWord: number): Promise<BoothPunch> {
      // A chapter with several voices has no one first audio: the host looks the word up in the check instead, which the mock has not.
      if (fromWord === 0 && isChapterStart(chapterId, paragraphId) && !(await voicesOf(chapterId)).voices)
        return { outcome: 'found', reason: 'chapter_start', start: 0, end: 1 };
      return { outcome: 'never_recorded' };
    },
    async boothVoiceGet(chapterId: string): Promise<BoothVoice> {
      const { links, voices, gone, allMarked, flat } = await voicesOf(chapterId);
      const notOne = linkRefusal(links);
      if (notOne) return notOne;
      if (gone) return refused('track_missing', LINK_GONE);
      if (!voices) return refused('flat', 'This chapter records on one track.');
      if (voices.length === 0) return refused('no_voices', noVoicesMessage(allMarked, flat));
      const { unsaved } = await voicesOf(chapterId);
      return { outcome: 'selected', trackGuid: voiceFor(voices, chosenFor(chapterId)), ...(unsaved.length ? { added: unsaved } : {}) };
    },
    // As BoothVoiceAdd does (src/studio/desktop/boothvoiceadd.go): a child at the end of the chapter's folder, its characters added
    // to its name's, and chosen (the host also arms and monitors it; the mock's DAW answers as armed). Refused during this app's take, for a blank name or one a voice of the folder has.
    async boothVoiceAdd(chapterId: string, name: string, characterIds: string[]): Promise<BoothVoiceAdded> {
      const { links, voices } = await voicesOf(chapterId);
      const notOne = linkRefusal(links);
      if (notOne) return { ...notOne, outcome: 'refused' };
      if (!voices) return { outcome: 'refused', reason: 'flat', message: FLAT };
      const clean = name.split(/\s+/).filter(Boolean).join(' ');
      if (!clean) return { outcome: 'refused', reason: 'no_name', message: 'The new track needs a name.' };
      if ([...clean].length > 120)
        return {
          outcome: 'refused',
          reason: 'invalid',
          message: 'That track name or list of characters is too long (at most 120 characters in a name and 200 characters on a track).',
        };
      const taken = voices.find((voice) => voice.name.split(/\s+/).filter(Boolean).join(' ').toLowerCase() === clean.toLowerCase());
      if (taken)
        return {
          outcome: 'refused',
          reason: 'name_taken',
          message: `This chapter already has a track named “${taken.name.trim()}”. Choose it, or give the new track another name.`,
        };
      if (recording) return { outcome: 'refused', reason: 'recording', message: 'REAPER is recording. Stop the take, then add the track.' };
      const chosenBefore = chosenFor(chapterId);
      addedCount += 1;
      const voice = { guid: `{ADDED000-0000-4000-8000-${String(addedCount).padStart(12, '0')}}`, name: clean };
      const key = links[0].toUpperCase();
      added.set(key, [...(added.get(key) ?? []), voice]);
      if (characterIds.length) {
        const had = (await api.voiceTracksGet()).tracks.find((entry) => entry.track === clean)?.characters ?? [];
        await api.voiceTracksSetCharacters(clean, [...had, ...characterIds.filter((id) => !had.includes(id))]);
      }
      // As the host: a voice chosen while the add waited keeps its place.
      if (chosenFor(chapterId) === chosenBefore) chosen.set(chapterId, voice.guid);
      return { outcome: 'added', trackGuid: voice.guid, name: clean };
    },
    async boothVoiceSet(chapterId: string, trackGuid: string): Promise<BoothVoice> {
      const { links, voices, gone, allMarked, flat } = await voicesOf(chapterId);
      const notOne = linkRefusal(links);
      if (notOne) return notOne;
      if (gone) return refused('track_missing', LINK_GONE);
      if (!voices) return refused('flat', FLAT);
      // As the host: a folder with no voice to choose from says why (the record start's sentence), not that the track is not a voice.
      if (voices.length === 0) return refused('no_voices', noVoicesMessage(allMarked, flat));
      const target = voices.find((voice) => voice.guid.toLowerCase() === trackGuid.toLowerCase());
      if (!target) return refused('not_a_voice', NOT_A_VOICE);
      chosen.set(chapterId, target.guid);
      // The mock's DAW arms the chosen lane at once, as REAPER's arm_lane does while no take runs.
      if (recording?.chapterId !== chapterId) return { outcome: 'selected', trackGuid: target.guid, armed: true };
      return { outcome: 'switched', trackGuid: target.guid, at: recording.from + (Date.now() - recording.since) / 1000 };
    },
    // As ReadAloudReaperState does for a chapter linked to a folder of voices: the arms read are its voice's, never the folder's.
    async readAloudReaperState(chapterId: string) {
      const state = await api.readAloudReaperState(chapterId);
      const { voices } = await voicesOf(chapterId);
      return voices?.length ? { ...state, trackGuid: voiceFor(voices, chosenFor(chapterId)) } : state;
    },
    readAloudRecordStart: (chapterId: string) => startedOn(chapterId, () => api.readAloudRecordStart(chapterId)),
    readAloudRecordStartAtEnd: (chapterId: string) => startedOn(chapterId, () => api.readAloudRecordStartAtEnd(chapterId)),
    readAloudRecordStartAt: (chapterId: string, at: number) => startedOn(chapterId, () => api.readAloudRecordStartAt(chapterId, at)),
    async readAloudRecordStop() {
      const result = await api.readAloudRecordStop();
      if (result.outcome === 'stopped') recording = undefined;
      return result;
    },
    async readAloudRecordStopDawTake() {
      const result = await api.readAloudRecordStopDawTake();
      if (result.outcome === 'stopped') recording = undefined;
      return result;
    },
  };
}
