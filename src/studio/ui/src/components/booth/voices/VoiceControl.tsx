import { useMemo, useRef, useState, type ReactNode } from 'react';
import { hasVisibleText } from '../../../visibleText';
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
import { searchOrder, searchRank } from '../../../nameSearch.selectors';
import { nameList } from '../../../plural';
import { destinationFor, READING_TRACKS, READING_TRACKS_WHY } from '../../engine/destination';
import { CharacterBadge } from './CharacterBadge';
import { chordText, EVERYONE_ELSE, hasVoiceFolder, IN_CHAPTER, madeTracks, voiceChord, voiceName, withoutTrack, type Cast, type WhoCharacter } from './whoIsIn';

/** A character row's option id, never a track GUID. */
const CHARACTER = 'character:';
/** The empty search's "add a track" row: no number to type, so the narrator need not know which lanes exist. */
const ADD_LANE = 'add-lane';
/** The prompt row that creates the tracks the chapter's characters lack. */
const CREATE_TRACKS = 'create-tracks';

/** The leading cell of every row, a track's key or a character's mark, so the names start in one column. */
const LEADING = 'inline-flex min-w-6 flex-none justify-center';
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

const ARM_DOT = 'inline-block size-[9px] flex-none rounded-full';

/** The mock's arm dot: red when REAPER reports the voice armed. */
function ArmDot() {
  return <span role="img" aria-label="Armed in REAPER" className={`${ARM_DOT} border-2 border-[var(--danger)]`} />;
}

/** The dot's place while REAPER does not report the voice armed: the button keeps one width when the arm state arrives (#4379). */
function NoArmDot() {
  return <span aria-hidden="true" data-arm-off="" className={`${ARM_DOT} border border-[var(--text-muted)]`} />;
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
  return voiceName(voice).toLocaleLowerCase().includes(needle) || voice.characters.some((character) => searchRank(needle, character.name) !== null);
}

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

/** Why the control names no voice after a failed read; the page's Retry is in the top bar. */
const VOICES_NOT_READ_WHY = 'The chapter’s track link could not be read, so its voices are not known.';
const VOICE_NOT_READ_WHY = 'Which voice this chapter records on could not be read. Choose the voice to record (Num .)';

/** The face of the button when what it would name could not be read. */
function NotReadFace({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center gap-2 normal-case">
      <span className="flex-none text-[var(--warn-text)]">
        <Icon name="problem" />
      </span>
      <span className="whitespace-nowrap">{children}</span>
    </span>
  );
}

/**
 * The voice control of a project that records on a folder of voices when the chapter has none to show yet: a folder linked with no children, a plain
 * track, no link, every track turned off. It says why and offers the one next step, so the lane dropdown is never missing (#4228).
 */
function NoVoices({
  linkKind,
  unread,
  unchecked,
  missing,
  creating,
  onCreateTracks,
  open,
  onOpenChange,
  openedByKey,
}: {
  linkKind: BoothVoices['linkKind'];
  /** The link could not be read: busy with nothing would be a wait that does not end. */
  unread: boolean;
  unchecked: BoothVoices['unchecked'];
  /** The names of the chapter's characters with no track. */
  missing: readonly string[];
  creating: boolean;
  onCreateTracks?: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  openedByKey?: () => boolean;
}) {
  // The one sentence the voice keys say too (`destinationFor`), so the popup and a key never disagree about why.
  const why = destinationFor('folders').noVoiceKeys(linkKind, unchecked);
  // The tracks are still being read: nothing is missing yet, so the face is the busy button with the Engine panel's word for it, no warning, no list to open and so no
  // caret (#4303). Its reason is the hint every gated control carries (`TooltipTarget`), on hover and on focus.
  if (linkKind === 'unread' && unread)
    return (
      <Button id={VOICE_CONTROL_ID} variant="secondary" disabledReason={VOICES_NOT_READ_WHY}>
        <NotReadFace>Voices not read</NotReadFace>
      </Button>
    );
  if (linkKind === 'unread')
    return (
      <TooltipTarget text={READING_TRACKS_WHY}>
        <Button id={VOICE_CONTROL_ID} variant="secondary" pending>
          <span className="flex max-w-[18rem] min-w-0 items-center gap-2 normal-case">
            <span className="min-w-0 truncate">{READING_TRACKS}</span>
          </span>
        </Button>
      </TooltipTarget>
    );
  // A folder to create them in (linked, empty or all off): the tracks are made there; any other link state links or creates the folder first.
  const folder = hasVoiceFolder(linkKind);
  const adds = `Adds ${madeTracks(missing, true)}.`;
  return (
    <Popover
      label="Voices"
      side="top"
      align="start"
      fitToWindow
      open={open}
      onOpenChange={onOpenChange}
      // Focus is the prompt, not its button: Num . then Enter must not make tracks nobody asked for.
      focusPopup
      focusPageOnClose={openedByKey}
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
        {onCreateTracks && folder ? <p className="text-base text-[var(--text-muted)]">{adds}</p> : null}
        {onCreateTracks ? (
          <Button
            variant="primary"
            pending={creating}
            onClick={() => {
              onOpenChange(false);
              onCreateTracks();
            }}
          >
            {folder ? 'Create tracks' : 'Link or create a folder'}
          </Button>
        ) : null}
      </div>
    </Popover>
  );
}

/**
 * The Booth's voice control on the record bar, after the Record button and the timer (docs/research/mockups/booth-voices/, decision A; booth-record-bar for its place): the voice the take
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
  cast,
  onAddLane,
  onPickCharacter,
  standIn,
  recording = false,
  onAddFor,
  onUseFor,
  folders = false,
  linkKind = 'none',
  unread = false,
  unchecked = null,
  onCreateTracks,
  creating = false,
  openedByKey,
}: {
  voices: readonly Voice[];
  current?: Voice;
  choosing: boolean;
  arm: BoothVoices['arm'];
  onChoose: (voice: Voice) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Every character, one list: those known to be in this chapter first, then the rest of the story (#3970). Each row names the track that records it, or asks who does. */
  cast?: Pick<Cast, 'inChapter' | 'elsewhere'>;
  /** The "add a track" row of a search that matches nothing: asks who the next new track is for. */
  onAddLane?: (name: string) => void;
  /** A character with no track picked: while stopped the page asks who records it; during a take the Narrator voice records it (`standIn`). */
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
  /** What the host records on, or the chapter's link, could not be read: no voice is named as the one in use. */
  unread?: boolean;
  unchecked?: BoothVoices['unchecked'];
  /** Creates the tracks the chapter's characters lack, or opens the link dialog when there is no folder to create them in. Offered whenever a character of the chapter has no track. */
  onCreateTracks?: () => void;
  /** The tracks are being made. */
  creating?: boolean;
  /** The list was opened by its key while focus was elsewhere. */
  openedByKey?: () => boolean;
}) {
  const [query, setQuery] = useState('');
  // Set by a voice pick, read as the list closes (`focusPageOnClose`): a character pick opens a dialog, which takes focus itself.
  const picked = useRef(false);
  const needle = query.trim().toLocaleLowerCase();
  // Every character is a row, the chapter's first and the rest of the story after, so a wrong attribution or a gap in "In this chapter" never blocks a pick;
  // typing narrows the same list by name.
  const characters = useMemo(() => {
    // A character with no name is no row: there is nothing to read or to ask "Who records …?" about.
    const named = (list: readonly WhoCharacter[]) =>
      searchOrder(
        list.filter((character) => hasVisibleText(character.name)),
        needle,
        (character) => character.name,
        (character) => character.aliases ?? [],
      );
    return [
      ...named(cast?.inChapter ?? []).map((character) => ({ character, group: IN_CHAPTER })),
      ...named(cast?.elsewhere ?? []).map((character) => ({ character, group: EVERYONE_ELSE })),
    ];
  }, [cast, needle]);
  const grouped = characters.length > 0;
  // Every character of the chapter with no track, whatever is typed: the prompt to create their tracks shows while there is one.
  const withoutNames = useMemo(() => (cast ? withoutTrack(cast.inChapter) : []).map((character) => character.name), [cast]);
  const without = withoutNames.length;
  const options = useMemo<ListboxOption[]>(() => {
    const rows: ListboxOption[] = [
      ...voices
        .filter((voice) => matches(voice, needle))
        .map((voice) => ({
          group: grouped ? 'Tracks' : undefined,
          id: voice.guid,
          leading: (
            <span className={LEADING}>
              <KeyNumber voice={voice} />
            </span>
          ),
          label: (
            <span className="inline-flex max-w-full min-w-0 items-center gap-2">
              <span className="truncate" title={voiceName(voice)}>
                <bdi>{voiceName(voice)}</bdi>
              </span>
              {voice.guid === current?.guid && !unread && arm.state === 'armed' ? <ArmDot /> : null}
            </span>
          ),
          // The characters on the row's second line: beside the name they crowd it out of a narrow window.
          description: voice.characters.length ? <Who voice={voice} /> : undefined,
        })),
      // The prompt to make the missing tracks comes after the tracks, so Enter on opening is never the one that creates them. It is the bulk route: with one
      // character missing a track, that character's own "No track" row below is the way to make it (one route, not two).
      ...(without > 1 && onCreateTracks && !needle
        ? [
            {
              id: CREATE_TRACKS,
              leading: (
                <span className="inline-flex min-w-6 flex-none justify-center text-[var(--text-muted)]">
                  <Icon name="add" />
                </span>
              ),
              label: `Create tracks for ${nameList(withoutNames)}`,
            },
          ]
        : []),
      // The characters: a pick chooses the track that records one, or asks who records it.
      ...characters.map(({ character, group }) => ({
        id: `${CHARACTER}${character.id}`,
        group,
        leading: <span className={`${LEADING} text-[var(--text-muted)]`}>{character.key === undefined ? <Icon name="add" /> : null}</span>,
        label: (
          <span className="block truncate" title={character.name}>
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
          <span className={`${LEADING} text-[var(--text-muted)]`}>
            <Icon name="add" />
          </span>
        ),
        label: 'Add a track',
      });
    return rows;
  }, [voices, needle, current, unread, arm.state, characters, grouped, onAddLane, without, withoutNames, onCreateTracks]);
  if (!current)
    return folders ? (
      <NoVoices
        linkKind={linkKind}
        unread={unread}
        unchecked={unchecked}
        missing={withoutNames}
        creating={creating}
        onCreateTracks={onCreateTracks}
        open={open}
        onOpenChange={onOpenChange}
        openedByKey={openedByKey}
      />
    ) : null;

  const several = arm.state === 'several';
  const standingIn = standIn && current.narrator ? standIn : undefined;
  // A voice just pressed is named at once, whatever was not read before it.
  const unknown = unread && !choosing && !standingIn;
  // The tooltip names the key that opens the list and, when REAPER has several tracks armed, what Record will do about it; for a character
  // with no track, who records it instead.
  const tip = standingIn
    ? `${standingIn.name} has no track · ${recording ? 'recording' : 'armed'} on ${voiceName(current)}${keyLabel(current) ? ` (${keyLabel(current)})` : ''}`
    : several
      ? `${arm.count ?? 'Several'} tracks armed in REAPER · Record arms only this one`
      : unknown
        ? VOICE_NOT_READ_WHY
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
      const character = [...(cast?.inChapter ?? []), ...(cast?.elsewhere ?? [])].find((each) => `${CHARACTER}${each.id}` === guid);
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
        // A list a key opened from elsewhere hands the page its focus, not a button the narrator never went to (#4339).
        return was || (openedByKey?.() ?? false);
      }}
      open={open}
      onOpenChange={changeOpen}
      trigger={
        // The voice pressed is shown at once. Only during a take does the button also read busy, until the recording has switched to it.
        <Button id={VOICE_CONTROL_ID} variant="secondary" className="max-w-full min-w-0" pending={choosing && recording} title={tip}>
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
            {standingIn || unknown ? null : <KeyNumber voice={current} />}
            {unknown ? (
              <NotReadFace>Voice not read</NotReadFace>
            ) : (
              <span className="min-w-0 truncate">
                <SpeakerTag
                  label={voiceName(current)}
                  speakerId={current.characters[0]?.id ?? (current.narrator ? 'narrator' : current.guid)}
                  // A title of its own would cover the button's hint; only a name long enough to be cut needs it.
                  nameTip={voiceName(current).length > 20}
                />
              </span>
            )}
            {arm.state === 'armed' && !unknown ? <ArmDot /> : <NoArmDot />}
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
      <div className="min-w-[min(18rem,100%)]">
        <SearchList
          id="booth-voices"
          label="Voices of this chapter"
          searchLabel="Search voices"
          query={query}
          onQueryChange={setQuery}
          options={options}
          selectedId={unknown ? undefined : current.guid}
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
