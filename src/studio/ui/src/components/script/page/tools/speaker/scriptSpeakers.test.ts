import { describe, expect, it } from 'vitest';
import type { GuideDialogueCue, GuideEntity, GuideType } from '../../../../../api/contracts/storyBible';
import { scriptSpeakers } from './scriptSpeakers';
import { chapterCast, chapterPeople } from '../../../../booth/voices/chapterCast';
import { boothUnits } from '../../../../booth/reading/boothUnits';
import { headingParagraphs, readingParagraphsOf } from '../../../../booth/page/readingSource';
import { cueSpeakerEntries } from '../../../../manuscript/dialogueCues.selectors';

const types: GuideType[] = [
  { name: 'Character', colour: 'green', speaks: true },
  { name: 'Place', colour: 'blue', speaks: false },
];
const entry = (id: string, name: string, category = 'Character', aliases: string[] = []): GuideEntity =>
  ({ id, canonical_name: name, category, aliases: aliases.map((text) => ({ text })), personality_notes: [] }) as unknown as GuideEntity;
let n = 0;
// Each cue is the quote of a paragraph of its own (`“Hello there.” she said.`), the Booth's reading lines the list is counted from.
const quote = '“Hello there.”';
const cue = (entity: string, chapterId = 'c1'): GuideDialogueCue => {
  n += 1;
  return {
    id: `${entity}-${n}`,
    chapterId,
    paragraphId: `p${n}`,
    quote_start: 0,
    quote_end: quote.length,
    speaker_entity_id: entity,
  } as unknown as GuideDialogueCue;
};
const paragraphsFor = (cues: GuideDialogueCue[], extra = ''): { id: string; text: string }[] =>
  cues.map((c) => ({ id: c.paragraphId, text: `${quote} she said. ${extra}` }));

const entries = [entry('a', 'Alice'), entry('h', 'Hatter'), entry('m', 'March Hare', 'Needs Review'), entry('c', 'Caterpillar'), entry('g', 'garden', 'Place')];
const text = [{ id: 'p1', text: `Alice met the Hatter. ${'x'.repeat(60)}` }];

describe('the Script speaker list is the Booth cast', () => {
  it("lists the chapter's characters (named in its text or given a line, most lines first), then the rest, a character in Needs Review included, never a place", () => {
    const cues = [cue('h'), cue('h'), cue('a')];
    const list = scriptSpeakers(entries, types, cues, paragraphsFor(cues), 'c1');
    expect(list.names).toEqual(['Hatter', 'Alice', 'Caterpillar', 'March Hare']);
    expect([...list.inChapter]).toEqual(['Hatter', 'Alice']);
    expect(list.entryOf.get('March Hare')).toBe('m');
  });

  it("counts only this chapter's lines and lists a character who only has a line", () => {
    const cues = [cue('c'), cue('h', 'c2')];
    const list = scriptSpeakers(entries, types, cues, paragraphsFor(cues), 'c1');
    expect([...list.inChapter]).toEqual(['Caterpillar']);
    expect(list.names[0]).toBe('Caterpillar');
  });

  it('gives each character the other names typing finds', () => {
    const list = scriptSpeakers([entry('r', 'White Rabbit', 'Character', ['Rabbit'])], types, [], text, 'c1');
    expect(list.aliases.get('White Rabbit')).toEqual(['Rabbit']);
  });

  it('lists only the entries still in Needs Review or Draft when no type speaks', () => {
    const none: GuideType[] = [{ name: 'Character', colour: 'green', speaks: false }];
    expect(scriptSpeakers(entries, none, [], text, 'c1').names).toEqual(['March Hare']);
  });

  it("counts a name in the chapter's heading like the Booth, which reads the heading as its first lines", () => {
    const cues = [cue('h'), cue('a')];
    const body = paragraphsFor(cues);
    const withHeading = scriptSpeakers(entries, types, cues, body, 'c1', { title: 'Alice', subtitle: 'Alice and the Caterpillar' });
    expect(withHeading.names[0]).toBe('Alice');
    expect(withHeading.inChapter.has('Caterpillar')).toBe(true);
  });

  it("lists exactly what the Booth's own builder lists for the same chapter, in the same order", () => {
    const cues = [cue('h'), cue('h'), cue('a'), cue('m')];
    const body = paragraphsFor(cues);
    const heading = { title: 'Alice', subtitle: 'and the Caterpillar' };
    const reading = [...headingParagraphs(heading), ...readingParagraphsOf(body, cues, cueSpeakerEntries(entries, types))];
    const boothCast = chapterCast(chapterPeople({ paragraphs: reading, units: boothUnits(reading), entities: entries, types }), []);
    const list = scriptSpeakers(entries, types, cues, body, 'c1', heading);
    expect(list.names).toEqual([...boothCast.inChapter, ...boothCast.elsewhere].map((character) => character.name));
    expect([...list.inChapter]).toEqual(boothCast.inChapter.map((character) => character.name));
  });
});
