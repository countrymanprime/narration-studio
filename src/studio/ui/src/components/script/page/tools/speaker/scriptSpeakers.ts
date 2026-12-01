// Who can be picked as the speaker of a phrase on the Script page: the Booth's list (`castOf`), so the two pages list the same characters in the
// same order: this chapter's characters first (named in its text or given a line), then everyone else. The narration is never a choice. Pure.

import type { ManuscriptParagraph } from '../../../../../api/contracts/manuscript';
import type { GuideDialogueCue, GuideEntity, GuideType } from '../../../../../api/contracts/storyBible';
import { voicesInChapter } from '../../../../booth/side/nearby';
import { castOf } from '../../../../booth/voices/whoIsIn';
import { speakerCandidates } from '../../data/script.selectors';

export type ScriptSpeakers = {
  /** Every character's name, this chapter's first. */
  names: string[];
  /** This chapter's characters. */
  inChapter: Set<string>;
  /** The entry a listed name stands for. */
  entryOf: Map<string, string>;
};

export function scriptSpeakers(
  entries: readonly GuideEntity[],
  types: readonly GuideType[],
  cues: readonly GuideDialogueCue[],
  paragraphs: readonly Pick<ManuscriptParagraph, 'text'>[],
  chapterId: string,
): ScriptSpeakers {
  const characters = speakerCandidates(entries, types);
  const lines = new Map<string, number>();
  for (const cue of cues) {
    if (cue.chapterId !== chapterId || !cue.speaker_entity_id) continue;
    lines.set(cue.speaker_entity_id, (lines.get(cue.speaker_entity_id) ?? 0) + 1);
  }
  // Named in the chapter's text, or given a line in it: the Booth's rule (no quoted-line labels here, the page has the cues).
  const named = voicesInChapter(paragraphs, [], characters, types).map((voice) => voice.id);
  const present = [...named, ...characters.filter((entry) => lines.has(entry.id) && !named.includes(entry.id)).map((entry) => entry.id)];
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
  };
}
