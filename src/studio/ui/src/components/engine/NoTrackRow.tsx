import { useState } from 'react';
import { describeApiError } from '../../api/errorMessage';
import type { BoothVoiceTrack } from '../../api/contracts/voiceTracks';
import { usePort } from '../../ports/usePort';
import { nameList, plural } from '../../plural';
import { shortName } from '../../studio/drafts/draftSentence';
import { isolatedIfRtl } from '../../visibleText';
import { addMissingTracks } from '../booth/voices/addMissingTracks';
import { useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { Button } from '../primitives/Button';
import { Icon } from '../primitives/Icon';
import { IconButton } from '../primitives/IconButton';
import { Popover } from '../primitives/Popover';
import { SpeakerTag } from '../primitives/SpeakerTag';
import { TableCell, TableRow } from '../primitives/Table';
import type { Notify } from '../primitives/Toast';
import { trackName } from '../tracks/trackName';
import { useMissingSpeakers } from './useMissingSpeakers';
import { useVoiceSetup } from './voiceLayout';
import { assignmentOf, type Voice } from './voices';

const RECORDING = 'A take is recording. Stop it before you add or change tracks.';
const NO_DAW = 'REAPER is not answering, so the tracks cannot be changed.';
const NO_CHOICE = 'This chapter has no other track yet.';

/** The character names as a title says them: both of two, a count from three on. */
const titleNames = (names: readonly string[]) => (names.length > 2 ? `these ${names.length} characters` : nameList(names));

/**
 * The Voices card's "No track" row (docs/research/mockups/booth-voices/, #engine): the chapter's speakers no voice records, with a press that
 * makes a track for each and one that puts them all on a track the folder has. Nothing is drawn when nobody is missing.
 */
export function NoTrackRow({
  chapterId,
  voices,
  choices,
  narrow,
  recording,
  notify,
  onAdded,
  onAssigned,
}: {
  chapterId: string;
  /** The folder's voices as the card lists them. */
  voices: readonly Voice[];
  /** The voices a character can be put on. */
  choices: readonly Voice[];
  narrow: boolean;
  recording: boolean;
  notify: Notify;
  /** The tracks REAPER made: the saved project does not hold them until the narrator saves. */
  onAdded: (tracks: BoothVoiceTrack[]) => void;
  onAssigned: (trackGuid: string) => void;
}) {
  const voiceTracks = usePort('voiceTracks');
  const { setup, replace } = useVoiceSetup();
  const trackState = useChapterTrackState({ items: false });
  const missing = useMissingSpeakers(chapterId, voices, notify);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  if (missing.length === 0 && !busy) return null;

  const names = missing.map((character) => character.name);
  const off = recording ? RECORDING : trackState.live.source === 'saved' ? NO_DAW : undefined;
  const addLabel = missing.length === 1 ? `Add a track for ${names[0]}` : `Add ${missing.length} tracks, one for each`;
  const useLabel = missing.length === 1 ? `Record ${names[0]} on an existing track` : `Record these ${missing.length} on an existing track`;

  const add = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // The host chooses each track it adds, so the voice the chapter records on is put back at the end: adding tracks never changes it.
      const before = await voiceTracks.boothVoiceGet(chapterId).catch(() => undefined);
      const hasNarrator = voices.some((voice) => voice.narrator);
      let refusal = '';
      const { made, failed } = await addMissingTracks(missing, hasNarrator, async (name, ids) => {
        const answer = await voiceTracks.boothVoiceAdd(chapterId, name, ids);
        if (answer.outcome !== 'refused') return { guid: answer.trackGuid ?? '', name: answer.name ?? name };
        refusal = answer.message ?? 'The track was not added.';
        return undefined;
      });
      const back = before?.trackGuid ?? (hasNarrator ? undefined : made[0]?.answer.guid);
      if (made.length > 0 && back) await voiceTracks.boothVoiceSet(chapterId, back);
      if (made.length > 0) {
        replace(await voiceTracks.voiceTracksGet());
        onAdded(made.map((track) => track.answer));
        trackState.refresh();
      }
      const added = nameList(
        made.map((track) => track.name),
        'track',
      );
      if (failed === undefined) notify(`Added ${plural(made.length, 'track')} in REAPER: ${added}.`);
      else notify(`${made.length > 0 ? `Added ${added} in REAPER. ` : ''}${isolatedIfRtl(shortName(failed, 18))} was not added: ${refusal}`, 'error');
    } catch (reason: unknown) {
      notify(describeApiError(reason), 'error');
    } finally {
      setBusy(false);
    }
  };

  const assign = async (voice: Voice) => {
    setOpen(false);
    setBusy(true);
    try {
      const had = assignmentOf(setup, { guid: voice.guid, name: voice.name })?.characters ?? voice.characters.map((character) => character.id);
      replace(await voiceTracks.voiceTracksSetCharacters(voice.name.trim(), [...had, ...missing.map((character) => character.id)]));
      notify(`${nameList(names)} ${names.length === 1 ? 'is' : 'are'} recorded on ${isolatedIfRtl(shortName(trackName(voice.name), 18))} now.`);
      onAssigned(voice.guid);
    } catch (reason: unknown) {
      notify(describeApiError(reason), 'error');
    } finally {
      setBusy(false);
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
        <span className="inline-flex gap-2">
          <IconButton action="add" size="sm" label={addLabel} pending={busy} disabledReason={off} onClick={() => void add()} />
          {off || choices.length === 0 ? (
            <IconButton action="useExistingTrack" size="sm" label={useLabel} disabledReason={off ?? NO_CHOICE} />
          ) : (
            <Popover
              side="bottom"
              align="end"
              fitToWindow
              label={title}
              open={open}
              onOpenChange={setOpen}
              trigger={<IconButton action="useExistingTrack" size="sm" label={useLabel} aria-haspopup="dialog" />}
            >
              <div className="flex max-h-[18rem] min-w-[14rem] flex-col gap-1 overflow-auto p-2">
                <p className="text-sm font-semibold">{title}</p>
                {choices.map((voice) => (
                  <Button key={voice.guid} variant="ghost" size="sm" className="w-full justify-start normal-case" onClick={() => void assign(voice)}>
                    <span className="min-w-0 truncate normal-case">{trackName(voice.name)}</span>
                  </Button>
                ))}
              </div>
            </Popover>
          )}
        </span>
      </TableCell>
    </TableRow>
  );
}
