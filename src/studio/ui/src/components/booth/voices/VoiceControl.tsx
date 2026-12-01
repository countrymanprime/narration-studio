import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Voice } from '../../engine/voices';
import { Button } from '../../primitives/Button';
import { Icon } from '../../primitives/Icon';
import type { ListboxOption } from '../../primitives/Listbox';
import { Popover } from '../../primitives/Popover';
import { SearchList } from '../../primitives/SearchList';
import { IconButton } from '../../primitives/IconButton';
import { TooltipTarget } from '../../primitives/Tooltip';
import { SpeakerTag } from '../../primitives/SpeakerTag';
import { VOICE_CONTROL_ID, type BoothVoices } from './useBoothVoices';
import { plural } from '../../../plural';
import { CharacterBadge } from './CharacterBadge';
import { chordText, voiceChord, voiceName, type Cast, type WhoCharacter } from './whoIsIn';

/** A "No track" row's option id: a character, never a track GUID. */
const CHARACTER = 'character:';
/** The empty search's "add a track" row: no number to type, so the narrator need not know which lanes exist. */
const ADD_LANE = 'add-lane';
/** The prompt row that creates the tracks the chapter's characters lack. */
const CREATE_TRACKS = 'create-tracks';

const keyLabel = (voice: Voice) => chordText(voiceChord(voice));
/** The number-pad key as the number alone ("2"); a screen reader still hears which key it is ("Num 2"). */
function KeyNumber({ voice }: { voice: Voice }) {
  // Past nineteen a voice has no key at all, and says so; the Narrator always has one.
  if (voice.notVoice) return null;
  const shifted = !voice.key && voice.shift !== undefined;
  const keyless = !voice.key && !shifted;
  return (
    <span className="flex-none font-mono font-semibold whitespace-nowrap text-[var(--text)]">
      {/* A screen reader hears the whole chord ("Shift + Num 1"), not the digit drawn after it. */}
      <span className="sr-only">{keyless ? '' : shifted ? chordText(voiceChord(voice)) : 'Num '}</span>
      {keyless ? (
        <span className="font-normal text-[var(--text-muted)]">No key</span>
      ) : shifted ? (
        <span aria-hidden="true">{`Shift ${voice.shift}`}</span>
      ) : (
        voice.key
      )}
      <span className="sr-only">, </span>
    </span>
  );
}

/** The mock's arm dot: drawn only when REAPER reports the voice armed. */
function ArmDot() {
  return <span role="img" aria-label="Armed in REAPER" className="inline-block size-[9px] flex-none rounded-full border-2 border-[var(--danger)]" />;
}

/** The characters a voice records, as speaker tags; a voice with none, the Narrator's among them, shows none. */
function Who({ voice }: { voice: Voice }) {
  if (voice.characters.length === 0) return null;
  return (
    <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1">
      {voice.characters.map((character) => (
        <SpeakerTag key={character.id} label={character.name} speakerId={character.id} />
      ))}
    </span>
  );
}

/** A voice matches a search by its key ("2" or "Num 2"), its track's name or the name of a character it records. */
function matches(voice: Voice, needle: string): boolean {
  if (!needle) return true;
  if (voice.key && (needle === voice.key || needle === `num ${voice.key}`)) return true;
  return voiceName(voice).toLocaleLowerCase().includes(needle) || voice.characters.some((character) => character.name.toLocaleLowerCase().includes(needle));
}

/** "Alice, Hatter and White Rabbit" for a few characters, "5 characters" for more: what the create action names. */
function whoFor(names: readonly string[]): string {
  if (names.length === 0) return '';
  if (names.length > 3) return plural(names.length, 'character');
  return names.length === 1 ? (names[0] as string) : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Why a chapter of a Voice folders project has no voice to show, and the way on, said beside the button that takes it. */
const NO_VOICES_WHY: Record<BoothVoices['linkKind'], string> = {
  none: 'This chapter is not linked to a folder of voices yet.',
  track: 'This chapter is linked to one track, not to a folder of voices.',
  empty: 'This chapter’s folder has no voice tracks yet.',
  marked: 'Every track in this chapter’s folder is turned off as not a voice. Turn one on in the Voices card, or create tracks here.',
  unknown: 'The track this chapter was linked to is not in the project any more.',
  unread: 'The project’s tracks have not been read yet.',
};

/** The face of the voice button: an icon or a voice, then the caret that says it opens a list. */
function TriggerFace({ children }: { children: ReactNode }) {
  return (
    <span className="flex max-w-[18rem] min-w-0 items-center gap-2 normal-case">
      {children}
      <span className="flex-none text-[var(--text-muted)]">
        <Icon name="openMenu" />
      </span>
    </span>
  );
}

/**
 * The voice control of a project that records on a folder of voices when the chapter has none to show yet: a folder linked with no children, a plain
 * track, no link, every track turned off. It says why and offers the one next step, so the lane dropdown is never missing (#4228).
 */
function NoVoices({
  linkKind,
  missing,
  creating,
  onCreateTracks,
}: {
  linkKind: BoothVoices['linkKind'];
  /** The names of the chapter's characters with no track. */
  missing: readonly string[];
  creating: boolean;
  onCreateTracks?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const why = NO_VOICES_WHY[linkKind];
  // A folder to create them in (linked, empty or all off): the tracks are made there; any other link state links or creates the folder first.
  const hasFolder = linkKind === 'empty' || linkKind === 'marked';
  const action = !hasFolder ? 'Link or create the chapter’s folder' : missing.length > 0 ? `Create tracks for ${whoFor(missing)}` : 'Create a Narrator track';
  return (
    <Popover
      label="Voices"
      side="top"
      align="start"
      fitToWindow
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button id={VOICE_CONTROL_ID} variant="secondary" pending={creating} title={why}>
          <TriggerFace>
            <span className="flex-none text-[var(--warn-text)]">
              <Icon name="problem" />
            </span>
            <span className="min-w-0 truncate">No voice tracks</span>
          </TriggerFace>
        </Button>
      }
    >
      <div className="flex max-w-[20rem] min-w-[16rem] flex-col gap-3">
        <p className="text-base">{why}</p>
        {onCreateTracks ? (
          <Button
            variant="primary"
            pending={creating}
            onClick={() => {
              setOpen(false);
              onCreateTracks();
            }}
          >
            {action}
          </Button>
        ) : null}
      </div>
    </Popover>
  );
}

/**
 * The Booth's voice control on the record bar, left of the Record button (docs/research/mockups/booth-voices/, decision A; booth-record-bar for its place): the voice the take
 * records on, its number-pad key as a plain number, the voice as a speaker tag and REAPER's arm state, opening the chapter's voices in REAPER's order,
 * searchable by key, track or character. A pick, or the voice's key, chooses one; during a take it switches the recording live.
 * Drawn only for a chapter linked to a folder of voices.
 */
export function VoiceControl({
  voices,
  current,
  choosing,
  arm,
  onChoose,
  open,
  onOpenChange,
  noTrack = [],
  cast,
  onAddLane,
  onPickCharacter,
  standIn,
  recording = false,
  onAddFor,
  onUseFor,
  folders = false,
  linkKind = 'none',
  onCreateTracks,
  creating = false,
}: {
  voices: readonly Voice[];
  current?: Voice;
  choosing: boolean;
  arm: BoothVoices['arm'];
  onChoose: (voice: Voice) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The chapter's speakers no voice records: the list's "No track" rows (the mock's #list). */
  noTrack?: readonly WhoCharacter[];
  /** Everyone a search reaches: this chapter's characters first, then the rest of the story (#3970). */
  cast?: Pick<Cast, 'inChapter' | 'elsewhere'>;
  /** The "add a track" row of a search that matches nothing: asks who the next new track is for. */
  onAddLane?: (name: string) => void;
  /** A "No track" row picked: while stopped the page asks who records it; during a take the Narrator voice records it (`standIn`). */
  onPickCharacter?: (character: WhoCharacter) => void;
  /** The character with no track the Narrator voice records (decision 5): the control shows "King → Narrator" as a warning. */
  standIn?: WhoCharacter;
  recording?: boolean;
  /** After the take, the stand-in's two other answers (the mock's #notice): a track of its own, or one the chapter has. */
  onAddFor?: (character: WhoCharacter) => void;
  onUseFor?: (character: WhoCharacter) => void;
  /** The project records on a folder of voices: the control is then drawn in every link state, even with no voice to show (#4228). */
  folders?: boolean;
  /** What the chapter's link points at, which says why there is no voice. */
  linkKind?: BoothVoices['linkKind'];
  /** Creates the tracks the chapter's characters lack, or opens the link dialog when there is no folder to create them in. Offered whenever a character of the chapter has no track. */
  onCreateTracks?: () => void;
  /** The tracks are being made. */
  creating?: boolean;
}) {
  const [query, setQuery] = useState('');
  // Set by a voice pick, read as the list closes (`focusPageOnClose`): a character pick opens a dialog, which takes focus itself.
  const picked = useRef(false);
  const needle = query.trim().toLocaleLowerCase();
  // A search reaches every character (the chapter's first, then the story's), so a wrong attribution never blocks a pick; with nothing typed
  // the list shows only the chapter's speakers with no track.
  const missing = useMemo(() => {
    const named = (list: readonly WhoCharacter[]) => list.filter((character) => !needle || character.name.toLocaleLowerCase().includes(needle));
    if (!needle || !cast) {
      // Nothing typed: the speakers with no track, then the chapter's characters only named (no line to speak) with none, so "Mara said" is offered too.
      const named0 = cast ? cast.inChapter.filter((character) => character.key === undefined && !noTrack.some((each) => each.id === character.id)) : [];
      return named([...noTrack, ...named0]).map((character) => ({ character, group: 'No track' }));
    }
    return [
      ...named(cast.inChapter).map((character) => ({ character, group: 'In this chapter' })),
      ...named(cast.elsewhere).map((character) => ({ character, group: 'Everyone else' })),
    ];
  }, [noTrack, cast, needle]);
  const grouped = noTrack.length > 0 || (needle !== '' && missing.length > 0);
  // Every character of the chapter with no track, whatever is typed: the prompt to create their tracks shows while there is one.
  const withoutNames = useMemo(
    () =>
      cast ? cast.inChapter.filter((character) => character.key === undefined).map((character) => character.name) : noTrack.map((character) => character.name),
    [cast, noTrack],
  );
  const without = withoutNames.length;
  const options = useMemo<ListboxOption[]>(() => {
    const rows: ListboxOption[] = [
      ...voices
        .filter((voice) => matches(voice, needle))
        .map((voice) => ({
          group: grouped ? 'Tracks' : undefined,
          id: voice.guid,
          leading: (
            <span className="inline-flex min-w-6 flex-none justify-center">
              <KeyNumber voice={voice} />
            </span>
          ),
          label: (
            <span className="inline-flex min-w-0 items-center gap-2">
              <span className="truncate" title={voiceName(voice)}>
                <bdi>{voiceName(voice)}</bdi>
              </span>
              {voice.guid === current?.guid && arm.state === 'armed' ? <ArmDot /> : null}
            </span>
          ),
          // The characters on the row's second line: beside the name they crowd it out of a narrow window.
          description: voice.characters.length ? <Who voice={voice} /> : undefined,
        })),
      // The prompt to make the missing tracks comes after the tracks, so Enter on opening is never the one that creates them.
      ...(without > 0 && onCreateTracks && !needle
        ? [
            {
              id: CREATE_TRACKS,
              leading: (
                <span className="inline-flex min-w-6 flex-none justify-center text-[var(--text-muted)]">
                  <Icon name="add" />
                </span>
              ),
              label: `Create tracks for ${whoFor(withoutNames)}`,
            },
          ]
        : []),
      // The chapter's speakers with no track: a pick asks who records them (the mock's "No track" section).
      ...missing.map(({ character, group }) => ({
        id: `${CHARACTER}${character.id}`,
        group,
        leading: <span className="inline-flex min-w-14 flex-none text-[var(--text-muted)]">{character.key === undefined ? <Icon name="add" /> : null}</span>,
        label: (
          <span className="truncate" title={character.name}>
            <bdi>{character.name}</bdi>
          </span>
        ),
        // The same badge as the dialog's (the mock's `pill n`), so a line count is drawn one way.
        trailing: <CharacterBadge character={character} />,
      })),
    ];
    // Nothing matches: the list offers to add a track, so no number has to be typed.
    if (needle && rows.length === 0 && onAddLane)
      rows.push({
        id: ADD_LANE,
        leading: (
          <span className="inline-flex min-w-6 flex-none justify-center text-[var(--text-muted)]">
            <Icon name="add" />
          </span>
        ),
        label: 'Add a track',
      });
    return rows;
  }, [voices, needle, current, arm.state, missing, grouped, onAddLane, without, withoutNames, onCreateTracks]);
  if (!current) return folders ? <NoVoices linkKind={linkKind} missing={withoutNames} creating={creating} onCreateTracks={onCreateTracks} /> : null;

  const several = arm.state === 'several';
  const standingIn = standIn && current.narrator ? standIn : undefined;
  // The tooltip names the key that opens the list and, when REAPER has several tracks armed, what Record will do about it; for a character
  // with no track, who records it instead.
  const tip = standingIn
    ? `${standingIn.name} has no track · ${recording ? 'recording' : 'armed'} on ${voiceName(current)}${keyLabel(current) ? ` (${keyLabel(current)})` : ''}`
    : several
      ? `${arm.count ?? 'Several'} tracks armed in REAPER · Record arms only this one`
      : 'Choose the voice to record (Num .)';
  const changeOpen = (next: boolean) => {
    if (!next) setQuery('');
    onOpenChange(next);
  };
  // A pick hands focus to the page, not back to this button: Enter or Space after a pick is Record's key, and on this button it would open the list again.
  const pick = (guid: string) => {
    if (guid === CREATE_TRACKS) {
      picked.current = true;
      changeOpen(false);
      onCreateTracks?.();
      return;
    }
    if (guid === ADD_LANE) {
      // The dialog it opens takes focus, so the list does not hand it back to this button (Enter there would reopen the list over the dialog).
      picked.current = true;
      changeOpen(false);
      onAddLane?.(query.trim());
      return;
    }
    if (guid.startsWith(CHARACTER)) {
      const character = [...noTrack, ...(cast?.inChapter ?? []), ...(cast?.elsewhere ?? [])].find((each) => `${CHARACTER}${each.id}` === guid);
      picked.current = true;
      changeOpen(false);
      // A character a track already records is chosen by that track; the others are asked who records them.
      const own = character && voices.find((voice) => voice.characters.some((each) => each.id === character.id));
      if (own) {
        picked.current = true;
        onChoose(own);
      } else if (character) onPickCharacter?.(character);
      return;
    }
    const voice = voices.find((each) => each.guid === guid);
    picked.current = true;
    if (voice) onChoose(voice);
    changeOpen(false);
  };

  const control = (
    <Popover
      label="Voices"
      side="top"
      align="start"
      fitToWindow
      focusPageOnClose={() => {
        const was = picked.current;
        picked.current = false;
        return was;
      }}
      open={open}
      onOpenChange={changeOpen}
      trigger={
        <Button id={VOICE_CONTROL_ID} variant="secondary" pending={choosing} title={tip}>
          <TriggerFace>
            {/* The name a screen reader says holds what is drawn ("Voice: Num 0 Narrator Armed in REAPER"), so a spoken command finds it. */}
            <span className="sr-only">Voice: </span>
            {standingIn ? (
              <>
                <span className="flex-none text-[var(--warn-text)]">
                  <Icon name="problem" />
                </span>
                <span className="min-w-0 truncate">
                  <SpeakerTag label={standingIn.name} speakerId={standingIn.id} />
                </span>
                <span className="flex-none text-[var(--text-muted)]" aria-hidden="true">
                  →
                </span>
                <span className="sr-only">has no track, recording on</span>
              </>
            ) : null}
            {standingIn ? null : <KeyNumber voice={current} />}
            <span className="min-w-0 truncate">
              <SpeakerTag label={voiceName(current)} speakerId={current.characters[0]?.id ?? (current.narrator ? 'narrator' : current.guid)} />
            </span>
            {arm.state === 'armed' ? <ArmDot /> : null}
            {several ? (
              <span className="flex-none text-[var(--warn-text)]">
                <Icon name="problem" />
                <span className="sr-only">{tip}</span>
              </span>
            ) : null}
          </TriggerFace>
        </Button>
      }
    >
      <div className="max-h-[min(50vh,24rem)] min-w-[18rem] overflow-auto">
        <SearchList
          id="booth-voices"
          label="Voices of this chapter"
          searchLabel="Search voices"
          query={query}
          onQueryChange={setQuery}
          options={options}
          selectedId={current.guid}
          onPick={pick}
          empty="No voice matches."
        />
      </div>
    </Popover>
  );
  if (!standingIn || recording) return control;
  // After the take: the stand-in's other two answers, as icon buttons beside the control (the mock's "after the stop").
  return (
    <span className="inline-flex flex-none items-center gap-1">
      {control}
      <TooltipTarget text={`Add a track for ${standingIn.name}`}>
        <IconButton action="add" label={`Add a track for ${standingIn.name}`} onClick={() => onAddFor?.(standingIn)} />
      </TooltipTarget>
      <TooltipTarget text={`Record ${standingIn.name} on an existing track`}>
        <IconButton action="useExistingTrack" label={`Record ${standingIn.name} on an existing track`} onClick={() => onUseFor?.(standingIn)} />
      </TooltipTarget>
    </span>
  );
}
