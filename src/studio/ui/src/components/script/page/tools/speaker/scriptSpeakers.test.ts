import { describe, expect, it } from 'vitest';
import type { GuideDialogueCue, GuideEntity, GuideType } from '../../../../../api/contracts/storyBible';
import { scriptSpeakers } from './scriptSpeakers';

const types: GuideType[] = [
  { name: 'Character', colour: 'green', speaks: true },
  { name: 'Place', colour: 'blue', speaks: false },
];
const entry = (id: string, name: string, category = 'Character'): GuideEntity =>
  ({ id, canonical_name: name, category, aliases: [], personality_notes: [] }) as unknown as GuideEntity;
const cue = (entity: string, chapterId = 'c1'): GuideDialogueCue =>
  ({ id: `${entity}-${chapterId}`, chapterId, speaker_entity_id: entity }) as unknown as GuideDialogueCue;

const entries = [entry('a', 'Alice'), entry('h', 'Hatter'), entry('m', 'March Hare', 'Needs Review'), entry('c', 'Caterpillar'), entry('g', 'garden', 'Place')];
const text = [{ text: 'Alice met the Hatter.' }];

describe('the Script speaker list is the Booth cast', () => {
  it("lists the chapter's characters (named in its text or given a line, most lines first), then the rest, a character in Needs Review included, never a place", () => {
    const list = scriptSpeakers(entries, types, [cue('h'), cue('h'), cue('a')], text, 'c1');
    expect(list.names).toEqual(['Hatter', 'Alice', 'Caterpillar', 'March Hare']);
    expect([...list.inChapter]).toEqual(['Hatter', 'Alice']);
    expect(list.entryOf.get('March Hare')).toBe('m');
  });

  it("counts only this chapter's lines and lists a character who only has a line", () => {
    const list = scriptSpeakers(entries, types, [cue('c'), cue('h', 'c2')], [{ text: 'Nothing here.' }], 'c1');
    expect([...list.inChapter]).toEqual(['Caterpillar']);
    expect(list.names[0]).toBe('Caterpillar');
  });

  it('lists only the entries still in Needs Review or Draft when no type speaks', () => {
    const none: GuideType[] = [{ name: 'Character', colour: 'green', speaks: false }];
    expect(scriptSpeakers(entries, none, [], text, 'c1').names).toEqual(['March Hare']);
  });
});
