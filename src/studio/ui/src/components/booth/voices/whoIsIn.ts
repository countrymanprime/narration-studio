// What "Who is in Num N?" and the voice list's character rows show (docs/prds/booth-voice-tracks.prd.md, phase 5): the chapter's
// characters, those with lines first, each with the key of the voice that records it; the rest of the book; and the key and name a
// new track gets. The voice list and the dialog read this one list.
import type { BoothVoiceTrack } from '../../../api/contracts/voiceTracks';
import type { TrackHead } from '../../../api/contracts/tracks';
import { shiftDigitOfPlace, type Voice } from '../../engine/voices';
import { nameList, plural } from '../../../plural';
import { hasVisibleText, stripBidi } from '../../../visibleText';
import { trackName } from '../../tracks/trackName';

/** A number-pad key as the Booth names it ("Num 3"). */
export const keyName = (key: string) => `Num ${key}`;
/** A track REAPER holds with a blank name is still a voice: it is named so a row and the control say something. */
// Bidi controls are dropped: an override in a name draws it reversed, which `<bdi>` does not stop (#2878).
export const voiceName = (voice: Pick<Voice, 'name'>) => trackName(stripBidi(voice.name));
/** How many lines a character speaks in the chapter ("1 line", "12 lines"). */
export const lineCount = (lines: number) => `${plural(lines, 'line')}`;

/** The keys that choose a voice: Num N, Shift and Num N past nine, none past nineteen (the key hint draws them, `Kbd`). */
export const voiceChord = (voice: Pick<Voice, 'key' | 'shift'>): string[] =>
  voice.key ? [keyName(voice.key)] : voice.shift !== undefined ? ['Shift', keyName(voice.shift)] : [];

/** A chord as text, the way `Kbd` names it to a screen reader ("Shift + Num 1"): the one spelling the badge, the track list and the voice control use. */
export const chordText = (chord: readonly string[]): string => chord.join(' + ');

/** The two groups of the one list of characters, wherever it is drawn (the voice list, the speaker picker, the Who-is-in dialog). */
export const IN_CHAPTER = 'In this chapter';
export const EVERYONE_ELSE = 'Everyone else';

export type WhoCharacter = {
  id: string;
  name: string;
  /** Other names of the character, found by typing in a search. */
  aliases?: readonly string[];
  /** The lines the character speaks in this chapter. */
  lines: number;
  /** The key of the voice that records the character, when one does ("" for a voice past nine). */
  key?: string;
  /** The keys of that voice (`voiceChord`): empty for a voice with none. */
  chord?: string[];
};

export type Cast = {
  /** Who the chapter names or gives a line to: those with lines first, most lines first, then the ones only named. */
  inChapter: WhoCharacter[];
  /** The book's other characters, by name. */
  elsewhere: WhoCharacter[];
  /** The chapter's speakers no voice records, most lines first: the dialog ticks them for a new track. */
  noTrack: WhoCharacter[];
};

type Named = { id: string; name: string; /** Other names, found by typing. */ aliases?: readonly string[] };

const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

export function castOf({
  inThisChapter,
  characters,
  lines,
  voices,
}: {
  inThisChapter: readonly Named[];
  characters: readonly Named[];
  lines: ReadonlyMap<string, number>;
  voices: readonly Voice[];
}): Cast {
  const voiceOf = (id: string) => voices.find((voice) => voice.characters.some((character) => character.id === id));
  // What the text names or says carries no nicknames: the story's characters' own are the ones a search finds.
  const aliasesOf = new Map(characters.map((character) => [character.id, character.aliases]));
  const row = (character: Named): WhoCharacter => {
    const voice = voiceOf(character.id);
    const aliases = character.aliases ?? aliasesOf.get(character.id);
    return {
      id: character.id,
      name: character.name,
      ...(aliases?.length ? { aliases } : {}),
      lines: lines.get(character.id) ?? 0,
      key: voice?.key,
      chord: voice ? voiceChord(voice) : undefined,
    };
  };
  const named = (list: readonly Named[]) => list.filter((character) => hasVisibleText(character.name));
  const inChapter = named(inThisChapter)
    .map(row)
    .sort((a, b) => b.lines - a.lines);
  const here = new Set(inChapter.map((character) => character.id));
  const elsewhere = named(characters)
    .filter((character) => !here.has(character.id))
    .map(row)
    .sort((a, b) => a.name.localeCompare(b.name));
  const noTrack = inChapter.filter((character) => character.lines > 0 && character.key === undefined);
  return { inChapter, elsewhere, noTrack };
}

/** `items` (anything with a character `id`) in the order of the cast's chapter group: the one order the voice list, the speaker picker and the side panel all show. */
export function inCastOrder<T extends { id: string }>(items: readonly T[], cast: Pick<Cast, 'inChapter'>): T[] {
  const place = new Map(cast.inChapter.map((character, at) => [character.id, at]));
  return [...items].sort((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity));
}

/** The characters no voice records (`key` is "" for a voice past nine, so only an absent key is no track). */
export const withoutTrack = <T extends { key?: string }>(list: readonly T[]): T[] => list.filter((character) => character.key === undefined);

/** The key a track named `name` takes as the folder's last child: 0 when it is the first Narrator, else the next of 1 to 9, "" past nine. */
export function keyForNewTrack(voices: readonly Voice[], name: string): string {
  if (same(name, 'narrator') && !voices.some((voice) => voice.narrator)) return '0';
  const next = voices.filter((voice) => !voice.narrator).length + 1;
  return next <= 9 ? String(next) : '';
}

/** The keys a new track named `name` gets (`keyForNewTrack`, then Shift and a digit for the 10th to the 19th): empty past nineteen. */
export function chordForNewTrack(voices: readonly Voice[], name: string): string[] {
  const place = voices.filter((voice) => !voice.narrator).length + 1;
  return voiceChord({ key: keyForNewTrack(voices, name), shift: shiftDigitOfPlace(place) });
}

/** A new track's name: the character's when one is ticked, else "Extras" (the mock's shared track), numbered past the names the chapter's
 * voices have ("Extras 2"), so the default is never a name the folder already has. */
export function defaultTrackName(ticked: readonly Named[], voices: readonly Pick<Voice, 'name'>[] = []): string {
  const base = ticked.length === 1 && ticked[0].name.trim() !== '' ? ticked[0].name.trim() : 'Extras';
  const taken = (name: string) => voices.some((voice) => same(voice.name, name));
  if (!taken(base)) return base;
  let n = 2;
  while (taken(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

/**
 * `tracks` with the voices the Booth added to the folder `folderGuid` this session that the saved project does not hold yet (BoothVoiceGet's
 * `added`), each a direct child after the folder's last descendant, as REAPER put it. A voice already in `tracks` is not added again.
 */
export function withAddedVoices<T extends TrackHead>(tracks: readonly T[], folderGuid: string, added: readonly BoothVoiceTrack[]): readonly (T | TrackHead)[] {
  const at = tracks.findIndex((track) => track.guid === folderGuid);
  const missing = added.filter((voice) => !tracks.some((track) => track.guid.toLowerCase() === voice.guid.toLowerCase()));
  if (missing.length === 0) return tracks;
  // A folder the app made this session (the "Create a new folder" of a Voice folders chapter) is not in the saved project either: it is
  // listed after the saved tracks with its voices, so the Booth shows the Narrator it will record on before the narrator saves (#3271).
  const folder = tracks[at] ?? { ...blank(folderGuid, ''), depth: 0, isFolder: true };
  const children = missing.map<TrackHead>((voice) => ({ ...blank(voice.guid, voice.name), depth: folder.depth + 1 }));
  if (at < 0) return [...tracks, folder, ...children];
  let end = at + 1;
  while (end < tracks.length && tracks[end].depth > folder.depth) end += 1;
  return [...tracks.slice(0, end), ...children, ...tracks.slice(end)];
}

/** A track the saved project does not hold: no colour, an index of -1, as REAPER has not written it yet. */
const blank = (guid: string, name: string): TrackHead => ({ guid, name, index: -1, color: '', muted: false, soloed: false, depth: 0, isFolder: false });

/** What creating the missing tracks makes, said once for the prompt ("Adds …") and the toast ("Added …"): "a Narrator track and 3 tracks for Alice, Hatter and Mara"; empty when nothing is made. */
export function madeTracks(people: readonly string[], narrator: boolean): string {
  const who = people.length === 0 ? '' : `${plural(people.length, 'track')} for ${nameList(people)}`;
  return [narrator ? 'a Narrator track' : '', who].filter(Boolean).join(' and ');
}

/** Whether a chapter with no voice to show still has a folder to make tracks in (empty or every track off); any other link state links or creates one first. */
export const hasVoiceFolder = (linkKind: string): boolean => linkKind === 'empty' || linkKind === 'marked';
