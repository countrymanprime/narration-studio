import type { GuideDialogueCue, GuideEntity, GuideType } from '../../../api/contracts/storyBible';
import { isCharacter } from '../../../storyBibleTypes.selectors';
import { boothUnits } from '../../booth/reading/boothUnits';
import { headingParagraphs, readingParagraphsOf } from '../../booth/page/readingSource';
import { chapterCast, chapterPeople } from '../../booth/voices/chapterCast';
import { EVERYONE_ELSE, IN_CHAPTER } from '../../booth/voices/whoIsIn';
import { cueSpeakerEntries } from '../../manuscript/dialogueCues.selectors';
import { hasVisibleText } from '../../../visibleText';

/** The reserved character id for plain narration, as in src/studio/desktop/internal/voicesample. */
const NARRATION_ID = 'narration';

export type CharacterChoice = { id: string; name: string; group?: string };

/**
 * Who a sample can be for, in the order the dialog lists them: the chapter's cast as every page that lists characters builds it (`chapterCast`: who the chapter
 * names or gives a line to, most lines first, then everyone else), then Narration. `paragraphs` are the chapter's text, which the cast is read from with the
 * Story Bible's dialogue cues. An entry still in Needs Review or Draft is a character; a name with nothing visible is no choice.
 */
export function characterChoices(
  entities: readonly GuideEntity[],
  cues: readonly GuideDialogueCue[],
  chapterId: string,
  types: readonly GuideType[],
  paragraphs: readonly { id: string; text: string }[] = [],
  /** The chapter's heading: the Booth reads it as its first lines, and a name in it counts there, so it counts here. */
  heading: { title: string; subtitle?: string } = { title: '' },
): CharacterChoice[] {
  const own = cues.filter((cue) => cue.chapterId === chapterId);
  const reading = [...headingParagraphs(heading), ...readingParagraphsOf(paragraphs, own, cueSpeakerEntries(entities, types))];
  const cast = chapterCast(chapterPeople({ paragraphs: reading, units: boothUnits(reading), entities, types }), []);
  const listed = (group: string) => (character: { id: string; name: string }) => ({ id: character.id, name: character.name, group });
  const visible = (character: { name: string }) => hasVisibleText(character.name);
  return [
    ...cast.inChapter.filter(visible).map(listed(IN_CHAPTER)),
    ...cast.elsewhere.filter(visible).map(listed(EVERYONE_ELSE)),
    { id: NARRATION_ID, name: 'Narration' },
  ];
}

/**
 * The character whose quote the word `key` (`paragraphId:ordinal`) is in, or undefined when the word is outside every quote, is a word that was
 * only said, or its speaker is not a character the Story Bible has. The quote's range is in characters of the paragraph's text.
 */
export function speakerOfWord(
  cues: readonly GuideDialogueCue[],
  paragraphs: readonly { id: string; text: string }[],
  chapterId: string,
  key: string,
  entities: readonly GuideEntity[],
  types: readonly GuideType[],
): string | undefined {
  const at = key.lastIndexOf(':');
  const paragraph = paragraphs.find((p) => p.id === key.slice(0, at));
  const ordinal = /^\d+$/.test(key.slice(at + 1)) ? Number(key.slice(at + 1)) : -1;
  if (!paragraph || ordinal < 0) return undefined;
  const start = [...paragraph.text.matchAll(/\S+/g)][ordinal]?.index;
  if (start === undefined) return undefined;
  const found = cues.find((c) => c.chapterId === chapterId && c.paragraphId === paragraph.id && c.quote_start <= start && start < c.quote_end);
  const speaker = found?.speaker_entity_id;
  return speaker && entities.some((e) => e.id === speaker && isCharacter(types, e.category)) ? speaker : undefined;
}
