import { useMemo } from 'react';
import type { GuideEntity } from '../../../api/contracts/storyBible';
import { speakerColour } from '../../../kinds/entityColour';
import { isCharacter } from '../../../storyBibleTypes.selectors';
import type { GuideType } from '../../../types';
import type { BoothUnit } from '../reading/boothUnits';
import { voicesInChapter } from '../side/nearby';

type Args = {
  paragraphs: ReadonlyArray<{ text: string }>;
  units: readonly BoothUnit[];
  entities: readonly GuideEntity[];
  types: readonly GuideType[];
  /** Records the narrator's speaker for a quote (`useBoothData`). */
  correctCue: (cueId: string, entityId: string) => Promise<void>;
  /** Says why a correction failed. */
  toast: (text: string) => void;
};

/** Who speaks in the chapter and in what colour, and the speaker chip's correction of a quote's speaker. */
export function useBoothSpeakers({ paragraphs, units, entities, types, correctCue, toast }: Args) {
  const inThisChapter = useMemo(() => voicesInChapter(paragraphs, units, entities, types), [paragraphs, units, entities, types]);
  const characters = useMemo(() => entities.filter((entity) => isCharacter(types, entity.category)), [entities, types]);
  // The picker's first group is the one list of who is in this chapter (the voice list's, the side panel's): a character the chapter only names is in it too.
  const inChapter = useMemo(() => new Set(inThisChapter.map((voice) => voice.name)), [inThisChapter]);
  const colourOf = useMemo(() => {
    const byName = new Map(characters.map((entity) => [entity.canonical_name, entity]));
    return (speaker: string) => {
      const entity = byName.get(speaker);
      return entity ? (speakerColour(types, { category: entity.category, speakerColor: entity.speaker_color }) ?? undefined) : undefined;
    };
  }, [characters, types]);
  const setSpeaker = (cueId: string, speaker: string) => {
    const entity = characters.find((item) => item.canonical_name === speaker);
    if (!entity) return;
    correctCue(cueId, entity.id).catch((reason) => toast(reason instanceof Error ? reason.message : String(reason)));
  };
  return { inThisChapter, characters, inChapter, colourOf, setSpeaker };
}
