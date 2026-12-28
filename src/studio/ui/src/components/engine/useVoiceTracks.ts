import { useCallback, useEffect, useRef, useState } from 'react';
import { describeApiError, readableFailure } from '../../api/errorMessage';
import type { GuideEntity } from '../../api/contracts/storyBible';
import type { VoiceTracksLayout, VoiceTracksState } from '../../api/contracts/voiceTracks';
import { useErrorToast } from '../../hooks/useErrorToast';
import type { Notify } from '../primitives/Toast';
import { useToldRead } from '../storybible/useToldRead';
import { usePort } from '../../ports/usePort';
import { isCharacter } from '../../storyBibleTypes.selectors';
import { useVoiceSetup } from './voiceLayout';

/** One notice at a time for the Voice switches: a second press replaces the first rather than stacking over the card. */
const VOICE_SWITCH_TOPIC = 'voice-switch';

/** The project's voice setup (shared app-wide by VoiceSetupProvider) and the Story Bible's characters, read when the Engine panel opens;
 * each change saves at once and a refusal is a toast (frontend-primitives rule 7). A failed read of the characters is `charactersAgain`: the card that
 * misses them says so and holds the Retry (#3850). */
export function useVoiceTracks(notify: Notify, { characters: wantCharacters = true }: { characters?: boolean } = {}) {
  const voiceTracks = usePort('voiceTracks');
  const storyBible = usePort('storyBible');
  const { setup, readError, replace, show, restore, reload, beginSave } = useVoiceSetup();
  const [characters, setCharacters] = useState<GuideEntity[]>([]);

  // Reading the setup changes nothing, so Retry reads it again (issue #2919). It is read again with the tracks too, so the page keeps no Retry of its own.
  useErrorToast(readError ? `The voice setup could not be read: ${readableFailure(readError, 'The host gave no reason.')}` : '', reload);

  const { read: readCharacters, again: charactersAgain } = useToldRead({
    what: 'The characters',
    ask: () => Promise.all([storyBible.guideEntities(), storyBible.guideTypes()]),
    show: ([entities, types]) => setCharacters(entities.filter((entity) => isCharacter(types, entity.category))),
  });
  useEffect(() => {
    // The Settings row needs only the layout, so it never reads the Story Bible.
    if (wantCharacters) void readCharacters();
  }, [wantCharacters, readCharacters]);

  // Each change shows at once, built on the last one even before the host answers, so two quick ticks keep both (qa-breaker B3). A host
  // answer is taken only for the newest save on this setup (the provider counts them across every place that saves, and a project switch
  // ends them all), so a slow answer to an older one never undoes a newer change (B4). A refusal re-reads; if that fails too, the last state
  // the host answered with comes back, so the screen never keeps a change that was not saved (#3582).
  const save = useCallback(
    (change: (current: VoiceTracksState) => VoiceTracksState, call: () => Promise<VoiceTracksState>) => {
      const { newest, confirm } = beginSave();
      show(change(latest.current));
      void call()
        .then((answer) => {
          confirm(answer);
          if (newest()) replace(answer);
        })
        .catch((reason) => {
          notify(describeApiError(reason), 'error');
          if (newest())
            void voiceTracks.voiceTracksGet().then(
              (fresh) => newest() && replace(fresh),
              (again: unknown) => {
                notify(describeApiError(again), 'error');
                if (newest()) restore();
              },
            );
        });
    },
    [notify, replace, show, restore, beginSave, voiceTracks],
  );
  const latest = useRef(setup);
  latest.current = setup;

  return {
    setup,
    characters,
    charactersAgain,
    setLayout: (layout: VoiceTracksLayout) =>
      save(
        (current) => ({ ...current, layout }),
        () => voiceTracks.voiceTracksSetLayout(layout),
      ),
    setTrackCharacters: (track: string, ids: string[]) =>
      save(
        (current) => withTrackCharacters(current, track, ids),
        () => voiceTracks.voiceTracksSetCharacters(track, ids),
      ),
    /** `consequence` is what the change does beyond the row (the Booth's voice moves, the keys renumber): told once, as a notice, once the host has saved it
     * (a refusal is the error toast alone), since nothing else on the page shows it. */
    setNotAVoice: (guid: string, notAVoice: boolean, consequence?: string) =>
      save(
        (current) => withNotAVoice(current, guid, notAVoice),
        () =>
          voiceTracks.voiceTracksSetNotAVoice(guid, notAVoice).then((answer) => {
            if (consequence) notify(consequence, 'info', undefined, undefined, undefined, VOICE_SWITCH_TOPIC);
            return answer;
          }),
      ),
    setNarratorCharacter: (id: string) =>
      save(
        (current) => ({ ...current, narratorCharacter: id }),
        () => voiceTracks.voiceTracksSetNarrator(id),
      ),
  };
}

/** The host's SetTrackCharacters rule (internal/voicetracks), applied before it answers: the name trimmed, a repeated id once, an empty
 * list clearing the assignment, tracks in name order. */
function withTrackCharacters(current: VoiceTracksState, track: string, ids: string[]): VoiceTracksState {
  const name = track.trim();
  const unique = [...new Set(ids)];
  const others = current.tracks.filter((entry) => entry.track !== name);
  const guids = current.tracks.find((entry) => entry.track === name)?.guids ?? [];
  const tracks = unique.length === 0 ? others : [...others, { track: name, characters: unique, guids }];
  tracks.sort((a, b) => (a.track < b.track ? -1 : a.track > b.track ? 1 : 0));
  return { ...current, tracks };
}

/** The host's SetNotVoice rule (internal/voicetracks), applied before it answers: the GUID lower case and trimmed, once, in order. */
function withNotAVoice(current: VoiceTracksState, guid: string, notAVoice: boolean): VoiceTracksState {
  const id = guid.trim().toLowerCase();
  const others = current.notVoiceGuids.filter((other) => other !== id);
  return { ...current, notVoiceGuids: notAVoice ? [...others, id].sort() : others };
}
