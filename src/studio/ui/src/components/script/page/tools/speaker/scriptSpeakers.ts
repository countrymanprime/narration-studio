// Who can be picked as the speaker of a phrase on the Script page: the Booth's list (`castOf`), so the two pages list the same characters in the
// same order: this chapter's characters first (named in its text or given a line), then everyone else. The narration is never a choice. Pure.

import type { ManuscriptParagraph } from '../../../../../api/contracts/manuscript';
import type { GuideDialogueCue, GuideEntity, GuideType } from '../../../../../api/contracts/storyBible';
import { headingParagraphs, readingParagraphsOf } from '../../../../booth/page/readingSource';
import { boothUnits } from '../../../../booth/reading/boothUnits';
import { linesInChapter, voicesInChapter } from '../../../../booth/side/nearby';
import { castOf } from '../../../../booth/voices/whoIsIn';
import { speakerCandidates } from '../../data/script.selectors';

export type ScriptSpeakers = {
  /** Every character's name, this chapter's first. */
  names: string[];
  /** This chapter's characters. */
  inChapter: Set<string>;
  /** The entry a listed name stands for. */
  entryOf: Map<string, string>;
  /** The other names of each listed name's entry, which typing finds. */
  aliases: Map<string, string[]>;
};

export function scriptSpeakers(
  entries: readonly GuideEntity[],
  types: readonly GuideType[],
  cues: readonly GuideDialogueCue[],
  paragraphs: readonly Pick<ManuscriptParagraph, 'id' | 'text'>[],
  chapterId: string,
  /** The chapter's heading: the Booth reads it as its first lines, and a name in it counts there, so it counts here. */
  heading: { title: string; subtitle?: string } = { title: '' },
): ScriptSpeakers {
  const characters = speakerCandidates(entries, types);
  // The Booth's own chain (its reading lines, then who is named or speaks in them), so the same chapter lists the same characters in the same order on both pages.
  const own = cues.filter((cue) => cue.chapterId === chapterId);
  const units = boothUnits([...headingParagraphs(heading), ...readingParagraphsOf(paragraphs, own, characters)]);
  const lines = linesInChapter(units, characters);
  const present = voicesInChapter([...headingParagraphs(heading), ...paragraphs], units, characters, types).map((voice) => voice.id);
  const nameOf = new Map(characters.map((entry) => [entry.id, entry.canonical_name]));
  const cast = castOf({
    inThisChapter: present.flatMap((id) => (nameOf.has(id) ? [{ id, name: nameOf.get(id) as string }] : [])),
    characters: characters.map((entry) => ({ id: entry.id, name: entry.canonical_name })),
    lines,
    voices: [],
  });
  const all = [...cast.inChapter, ...cast.elsewhere];
  return {
    names: all.map((character) => character.name),
    inChapter: new Set(cast.inChapter.map((character) => character.name)),
    entryOf: new Map(all.map((character) => [character.name, character.id])),
    aliases: new Map(characters.map((entry) => [entry.canonical_name, entry.aliases.map((alias) => alias.text)])),
  };
}
