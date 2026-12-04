// Who is in a chapter and who speaks in it, built once for every page that lists characters (the Booth's chip list, voice list, dialog and side panel, and the
// Script page's speaker picker), so the same chapter lists the same characters in the same order wherever it is asked (#3970). Pure.
import type { GuideEntity, GuideType } from '../../../api/contracts/storyBible';
import { isCharacter } from '../../../storyBibleTypes.selectors';
import type { BoothUnit } from '../reading/boothUnits';
import { linesInChapter, voicesInChapter, type ChapterVoice } from '../side/nearby';
import { castOf, type Cast } from './whoIsIn';
import type { Voice } from '../../engine/voices';

export type ChapterPeople = {
  /** Who the chapter names or gives a line to. */
  inThisChapter: ChapterVoice[];
  /** Every character of the book: an entry of a speaking type, or still in Needs Review or Draft. */
  characters: GuideEntity[];
  /** How many lines each character speaks in the chapter, by entity id. */
  lines: Map<string, number>;
};

/** The chapter's people from its reading lines (`paragraphs`, `units`) and the Story Bible's entries and types. */
export function chapterPeople({
  paragraphs,
  units,
  entities,
  types,
}: {
  paragraphs: ReadonlyArray<{ text: string }>;
  units: readonly BoothUnit[];
  entities: readonly GuideEntity[];
  types: readonly GuideType[];
}): ChapterPeople {
  return {
    inThisChapter: voicesInChapter(paragraphs, units, entities, types),
    characters: entities.filter((entity) => isCharacter(types, entity.category)),
    lines: linesInChapter(units, entities),
  };
}

/** The one cast: this chapter's characters first, the rest of the book after, each with the voice that records it (none where `voices` is empty). */
export function chapterCast(people: ChapterPeople, voices: readonly Voice[]): Cast {
  return castOf({
    inThisChapter: people.inThisChapter.map((voice) => ({ id: voice.id, name: voice.name })),
    characters: people.characters.map((entity) => ({ id: entity.id, name: entity.canonical_name, aliases: entity.aliases.map((alias) => alias.text) })),
    lines: people.lines,
    voices,
  });
}
