import { useEffect, useRef, useState } from 'react';
import { describeApiError } from '../../api/errorMessage';
import type { BoothVoiceTrack } from '../../api/contracts/voiceTracks';
import { usePort } from '../../ports/usePort';
import { nameList, plural } from '../../plural';
import { focusWhatCameIn } from '../layout/focusWhatCameIn';
import { shortName } from '../../studio/drafts/draftSentence';
import { isolatedIfRtl } from '../../visibleText';
import type { WhoCharacter } from '../booth/voices/whoIsIn';
import { addMissingTracks } from '../booth/voices/addMissingTracks';
import { useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { Icon } from '../primitives/Icon';
import { IconButton } from '../primitives/IconButton';
import { Menu } from '../primitives/Menu';
import { SpeakerTag } from '../primitives/SpeakerTag';
import { TableCell, TableRow } from '../primitives/Table';
import type { Notify } from '../primitives/Toast';
import { useReadsMessage, type ReadAgain } from '../storybible/useToldRead';
import { trackName } from '../tracks/trackName';
import { useMissingSpeakers } from './useMissingSpeakers';
import { useVoiceSetup } from './voiceLayout';
import { assignmentOf, type Voice } from './voices';

const RECORDING = 'A take is recording. Stop it before you add or change tracks.';
const NO_DAW = 'REAPER is not answering, so the tracks cannot be changed.';
const READ_AGAIN = 'Read again what could not be read';
const NO_CHOICE = 'This chapter has no other track yet.';
// One press at a time: the other button says what it waits for.
const ADDING = 'Adding the tracks…';
const SAVING = 'Saving the track’s characters…';
/** After a Retry that worked the keyboard is on the card's chapter picker, its first control: the first of the rows is a switch a second Enter would turn. */
const focusVoices = focusWhatCameIn({ within: '[data-after-retry]' });
/** `nameList` turns more names than this into a count, which the toast already says. */
const NAMED = 5;

/** The character names as a title says them: both of two, a count from three on. */
const titleNames = (names: readonly string[]) => (names.length > 2 ? `these ${plural(names.length, 'character')}` : nameList(names));

type Props = {
  chapterId: string;
  /** The folder's voices as the card lists them. */
  voices: readonly Voice[];
  /** The voices a character can be put on. */
  choices: readonly Voice[];
  /** The characters the card matched its tracks against; none read, and no speaker can be told to have no track. */
  characters: readonly unknown[];
  narrow: boolean;
  recording: boolean;
  notify: Notify;
  /** The tracks REAPER made: the saved project does not hold them until the narrator saves. */
  onAdded: (tracks: BoothVoiceTrack[]) => void;
  onAssigned: (trackGuid: string) => void;
};

/**
 * The Voices card's "No track" row (docs/research/mockups/booth-voices/, #engine): the chapter's speakers no voice records, with a press that
 * makes a track for each and one that puts them all on a track the folder has. Nothing is drawn when nobody is missing; when that could not be told,
 * the row says so and holds the card's one Retry, until it can (#3850).
 */
export function NoTrackRow({
  charactersAgain,
  setupAgain,
  ...row
}: Props & {
  /** The reads of those characters and of the saved setup, which the card's own rows miss too. */
  charactersAgain?: ReadAgain;
  setupAgain?: ReadAgain;
}) {
  const { chapterId, voices, narrow } = row;
  const { missing, again } = useMissingSpeakers(chapterId, voices);
  const reads = [charactersAgain, setupAgain, again].filter((read) => read !== undefined);
  // One message: the characters', whichever chapter is shown, since who speaks takes them too; else the chapter's own. The setup's is told where it is
  // read (`useVoiceTracks`). The Retry reads all that failed.
  const told = charactersAgain?.unread ? charactersAgain : again;
  const readAgain = useReadsMessage(
    [told],
    'the Voices card',
    reads.filter((read) => read !== told),
  );
  const unread = reads.filter((read) => read.unread);
  if (unread.length > 0) {
    const reason = <span className="font-normal text-[var(--text-muted)]">Could not be read</span>;
    return (
      <TableRow>
        {!narrow && <TableCell>{null}</TableCell>}
        <TableCell className="font-medium">
          No track
          {narrow && <div className="mt-1">{reason}</div>}
        </TableCell>
        {!narrow && <TableCell>{reason}</TableCell>}
        {!narrow && <TableCell>{null}</TableCell>}
        <TableCell align="right">
          <IconButton
            ref={focusVoices}
            action="retry"
            size="sm"
            label={READ_AGAIN}
            // Not while one of several is out: a press still reads the others.
            pending={unread.every((read) => read.busy)}
            onClick={() => void readAgain()}
          />
        </TableCell>
      </TableRow>
    );
  }
  // By chapter: a press that is out for one is not drawn on another.
  return <MissingRow key={chapterId} missing={missing} {...row} />;
}

function MissingRow({ missing, chapterId, voices, choices, characters, narrow, recording, notify, onAdded, onAssigned }: Props & { missing: WhoCharacter[] }) {
  const voiceTracks = usePort('voiceTracks');
  const { setup, loaded, replace } = useVoiceSetup();
  const trackState = useChapterTrackState({ items: false });
  // Set by a choice in the track menu: its button goes with the row, so the menu must not hand focus on as it closes (#4503).
  const chose = useRef(false);
  const [busy, setBusy] = useState<'adding' | 'assigning'>();
  // A save that failed leaves the row: focus goes back to the button it was chosen from, not to the page behind the panel.
  const [back, setBack] = useState(false);
  const actions = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!back || busy) return;
    // The existing-track button is the second of the two, each in a wrapper of its own.
    actions.current?.querySelectorAll('button')[1]?.focus();
    setBack(false);
  }, [back, busy]);
  // Without the saved setup and the characters, speakers who have a track look missing, and an assignment would replace what was saved.
  if (!loaded || characters.length === 0 || (missing.length === 0 && !busy)) return null;

  const names = missing.map((character) => character.name);
  const off = recording ? RECORDING : trackState.live.source === 'saved' ? NO_DAW : undefined;
  const addLabel = missing.length === 1 ? `Add a track for ${names[0]}` : `Add ${plural(missing.length, 'track')}, one for each`;
  const useLabel = missing.length === 1 ? `Record ${names[0]} on an existing track` : `Record these ${missing.length} on an existing track`;

  const add = async () => {
    if (busy) return;
    setBusy('adding');
    try {
      // The host chooses each track it adds, so the voice the chapter records on is put back at the end: adding tracks never changes it.
      // A read that fails adds nothing, since there would be no voice to put back; a folder with no voice yet answers, with none.
      const before = await voiceTracks.boothVoiceGet(chapterId);
      const hasNarrator = voices.some((voice) => voice.narrator);
      let refusal = '';
      let threw = false;
      const { made, failed } = await addMissingTracks(missing, hasNarrator, async (name, ids) => {
        try {
          const answer = await voiceTracks.boothVoiceAdd(chapterId, name, ids);
          if (answer.outcome !== 'refused') return { guid: answer.trackGuid ?? '', name: answer.name ?? name };
          refusal = answer.message ?? 'The track was not added.';
        } catch (reason: unknown) {
          refusal = describeApiError(reason);
          threw = true;
        }
        return undefined;
      });
      // A host that failed part way may still have made and chosen the track, so the voice is put back then too.
      const touched = made.length > 0 || threw;
      const back = before.trackGuid ?? (hasNarrator ? undefined : made[0]?.answer.guid);
      if (touched && back) {
        const answer = await voiceTracks
          .boothVoiceSet(chapterId, back)
          .catch((reason: unknown) => ({ outcome: 'refused' as const, message: describeApiError(reason) }));
        const now = made[made.length - 1]?.name;
        if (answer.outcome === 'refused' && now) {
          notify(`The chapter may now record on ${isolatedIfRtl(shortName(now, 18))}, not its earlier voice. ${answer.message ?? ''}`.trim(), 'error');
        } else if (answer.outcome === 'refused') notify(`The chapter’s voice was not put back. ${answer.message ?? ''}`.trim(), 'error');
        else if (answer.message) notify(answer.message, 'error');
      }
      if (touched) {
        onAdded(made.map((track) => track.answer));
        trackState.refresh();
        replace(await voiceTracks.voiceTracksGet());
      }
      const added = nameList(
        made.map((track) => track.name),
        'track',
      );
      const which = made.length > NAMED ? plural(made.length, 'track') : added;
      if (failed === undefined) notify(`Added ${plural(made.length, 'track')} in REAPER${made.length > NAMED ? '' : `: ${added}`}.`);
      else notify(`${made.length > 0 ? `Added ${which} in REAPER. ` : ''}${isolatedIfRtl(shortName(failed, 18))} was not added: ${refusal}`, 'error');
    } catch (reason: unknown) {
      notify(describeApiError(reason), 'error');
    } finally {
      setBusy(undefined);
    }
  };

  const assign = async (voice: Voice) => {
    if (busy) return;
    chose.current = true;
    setBusy('assigning');
    try {
      const had = assignmentOf(setup, { guid: voice.guid, name: voice.name })?.characters ?? voice.characters.map((character) => character.id);
      replace(await voiceTracks.voiceTracksSetCharacters(voice.name.trim(), [...had, ...missing.map((character) => character.id)]));
      notify(`${nameList(names)} ${names.length === 1 ? 'is' : 'are'} recorded on ${isolatedIfRtl(shortName(trackName(voice.name), 18))} now.`);
      onAssigned(voice.guid);
    } catch (reason: unknown) {
      notify(describeApiError(reason), 'error');
      setBack(true);
    } finally {
      setBusy(undefined);
    }
  };

  const warning = (
    <span className="text-[var(--warn-text)]">
      <Icon name="problem" />
    </span>
  );
  const tags = (
    <span className="flex flex-wrap items-center gap-1">
      {missing.map((character) => (
        <span key={character.id} className="inline-flex max-w-full min-w-0 whitespace-nowrap">
          <SpeakerTag label={character.name} speakerId={character.id} />
        </span>
      ))}
    </span>
  );
  const title = `Record ${titleNames(names)} on…`;
  return (
    <TableRow>
      {!narrow && <TableCell align="center">{warning}</TableCell>}
      <TableCell className="font-medium">
        No track
        {narrow && <div className="mt-1 font-normal">{tags}</div>}
      </TableCell>
      {!narrow && <TableCell>{tags}</TableCell>}
      {!narrow && <TableCell>{null}</TableCell>}
      <TableCell align="right">
        <span ref={actions} className="inline-flex gap-2">
          <IconButton
            action="add"
            size="sm"
            label={addLabel}
            pending={busy === 'adding'}
            disabledReason={off ?? (busy === 'assigning' ? SAVING : undefined)}
            onClick={() => void add()}
          />
          {off || busy || choices.length === 0 ? (
            <IconButton
              action="useExistingTrack"
              size="sm"
              label={useLabel}
              pending={busy === 'assigning'}
              disabledReason={off ?? (busy === 'adding' ? ADDING : choices.length === 0 ? NO_CHOICE : undefined)}
            />
          ) : (
            <Menu
              render={<IconButton action="useExistingTrack" size="sm" label={useLabel} />}
              onOpenChange={(open) => {
                if (open) chose.current = false;
              }}
              finalFocus={() => !chose.current}
              sections={[
                {
                  key: 'tracks',
                  label: title,
                  items: choices.map((voice) => ({ key: voice.guid, label: trackName(voice.name), onSelect: () => void assign(voice) })),
                },
              ]}
            >
              {null}
            </Menu>
          )}
        </span>
      </TableCell>
    </TableRow>
  );
}
