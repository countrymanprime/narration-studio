// The state matrix (definition of done, rule 3) for the dialog's character list, written before the code: a pure function of the Story Bible's
// entries and dialogue cues, the chapter and the first selected word.
//
//   empty                          'with no Story Bible there is only Narration'
//   one, many                      'the speakers of this chapter come first, then every other character, then Narration'
//   not characters                 'only characters are offered'
//   unknown speakers               'a cue with no speaker, or a speaker the Story Bible lost, adds nobody'
//   other chapters                 'a speaker of another chapter is under all characters'
//   long, right-to-left, emoji     'names in any script are listed as given, sorted by name'
//   preselect                      'the speaker of the quote the first word is in', 'a word outside every quote opens on the first speaker of the chapter', 'with no characters it is Narration'
//   rapid double-fire, reload,
//   leave mid-action               not tested: a pure function holds no state
import { describe, expect, it } from 'vitest';
import type { GuideDialogueCue, GuideEntity, GuideType } from '../../../api/contracts/storyBible';
import { characterChoices, speakerOfWord } from './voiceSampleCharacters';

const entity = (id: string, name: string, category = 'Character'): GuideEntity =>
  ({ id, canonical_name: name, category, aliases: [], personality_notes: [] }) as unknown as GuideEntity;
const cue = (id: string, chapterId: string, paragraphId: string, start: number, end: number, speaker: string | null): GuideDialogueCue =>
  ({ id, chapterId, paragraphId, quote_start: start, quote_end: end, quote_text: '', speaker_entity_id: speaker }) as GuideDialogueCue;

const TYPES: GuideType[] = [
  { name: 'Character', colour: 'green', speaks: true },
  { name: 'Place', colour: 'blue', speaks: false },
];

const ENTITIES = [
  entity('e-hatter', 'The Hatter'),
  entity('e-alice', 'Alice'),
  entity('e-queen', 'The Queen of Hearts'),
  entity('e-wonderland', 'Wonderland', 'Place'),
];

describe('characterChoices', () => {
  it('with no Story Bible there is only Narration', () => {
    expect(characterChoices([], [], 'c-1', TYPES)).toEqual([{ id: 'narration', name: 'Narration' }]);
  });

  const TEXT = [
    { id: 'p-1', text: '“Off with her head.” said the Queen of Hearts.' },
    { id: 'p-2', text: '“Curiouser.” said Alice.' },
    { id: 'p-3', text: '“And curiouser.” said Alice.' },
  ];
  const SAID = (id: string, paragraphId: string, speaker: string): GuideDialogueCue => {
    const text = TEXT.find((p) => p.id === paragraphId)!.text;
    return cue(id, 'c-1', paragraphId, 0, text.indexOf('”') + 1, speaker);
  };

  it('the speakers of this chapter come first, most lines first, then every other character, then Narration', () => {
    const cues = [SAID('1', 'p-1', 'e-queen'), SAID('2', 'p-2', 'e-alice'), SAID('3', 'p-3', 'e-alice')];
    expect(characterChoices(ENTITIES, cues, 'c-1', TYPES, TEXT)).toEqual([
      { id: 'e-alice', name: 'Alice', group: 'In this chapter' },
      { id: 'e-queen', name: 'The Queen of Hearts', group: 'In this chapter' },
      { id: 'e-hatter', name: 'The Hatter', group: 'Everyone else' },
      { id: 'narration', name: 'Narration' },
    ]);
  });

  it('is the cast the Booth lists: a character only named in the chapter is in it', () => {
    const named = [{ id: 'p-1', text: 'Mara said nothing, and the Hatter laughed.' }];
    const entries = [entity('e-hatter', 'Hatter'), entity('e-mara', 'Mara'), entity('e-queen', 'Queen')];
    const groups = characterChoices(entries, [], 'c-1', TYPES, named).map((c) => `${c.group}:${c.name}`);
    expect(groups).toEqual(expect.arrayContaining(['In this chapter:Hatter', 'In this chapter:Mara', 'Everyone else:Queen']));
  });

  it('a character named only in the chapter heading is in the chapter, as the Booth reads it', () => {
    const entries = [entity('e-alice', 'Alice'), entity('e-hatter', 'Hatter')];
    const heading = { title: 'Alice', subtitle: 'at the party' };
    const text = [{ id: 'p-1', text: 'Nothing happened.' }];
    const groups = characterChoices(entries, [], 'c-1', TYPES, text, heading).map((c) => `${c.group}:${c.name}`);
    expect(groups).toEqual(expect.arrayContaining(['In this chapter:Alice', 'Everyone else:Hatter']));
  });

  it('a character with nothing visible in its name is no choice', () => {
    const blank = [entity('e-zw', '\u200b'), entity('e-sp', '   '), entity('e-ok', 'Alice')];
    expect(characterChoices(blank, [], 'c-1', TYPES).map((c) => c.name)).toEqual(['Alice', 'Narration']);
  });

  it('only characters are offered', () => {
    expect(characterChoices(ENTITIES, [], 'c-1', TYPES).map((c) => c.id)).not.toContain('e-wonderland');
  });

  it('a cue with no speaker, or a speaker the Story Bible lost, adds nobody', () => {
    const cues = [cue('1', 'c-1', 'p-1', 0, 10, null), cue('2', 'c-1', 'p-1', 12, 20, 'e-gone')];
    expect(characterChoices(ENTITIES, cues, 'c-1', TYPES).filter((c) => c.group === 'In this chapter')).toEqual([]);
  });

  it('an entry still in Needs Review or Draft is a character, a place is not', () => {
    const filed = [entity('e-hare', 'March Hare', 'Needs Review'), entity('e-draft', 'Dormouse', 'Draft'), entity('e-place', 'Wonderland', 'Place')];
    expect(characterChoices(filed, [], 'c-1', TYPES).map((c) => c.name)).toEqual(['Dormouse', 'March Hare', 'Narration']);
  });

  it('a speaker of another chapter is under all characters', () => {
    const choices = characterChoices(ENTITIES, [cue('1', 'c-9', 'p-1', 0, 10, 'e-queen')], 'c-1', TYPES);
    expect(choices.find((c) => c.id === 'e-queen')?.group).toBe('Everyone else');
  });

  it('names in any script are listed as given, sorted by name', () => {
    const names = [entity('e-1', 'שלום'), entity('e-2', '🦎 Lizard'), entity('e-3', 'Bill the Lizard'.repeat(5))];
    expect(characterChoices(names, [], 'c-1', TYPES).map((c) => c.name)).toEqual(['🦎 Lizard', 'Bill the Lizard'.repeat(5), 'שלום', 'Narration']);
  });
});

describe('speakerOfWord', () => {
  const paragraphs = [{ id: 'p-1', text: '"Off with his head!" cried the Queen.' }];
  const cues = [cue('1', 'c-1', 'p-1', 0, 20, 'e-queen')];

  it('the speaker of the quote the first word is in', () => {
    expect(speakerOfWord(cues, paragraphs, 'c-1', 'p-1:1', ENTITIES, TYPES)).toBe('e-queen');
  });

  it('a word outside every quote opens on the first speaker of the chapter', () => {
    expect(speakerOfWord(cues, paragraphs, 'c-1', 'p-1:5', ENTITIES, TYPES)).toBeUndefined();
  });

  it('a said word, a missing paragraph and a quote of another chapter name nobody', () => {
    expect(speakerOfWord(cues, paragraphs, 'c-1', 'p-1:x0', ENTITIES, TYPES)).toBeUndefined();
    expect(speakerOfWord(cues, paragraphs, 'c-1', 'p-9:0', ENTITIES, TYPES)).toBeUndefined();
    expect(speakerOfWord(cues, paragraphs, 'c-2', 'p-1:1', ENTITIES, TYPES)).toBeUndefined();
  });

  it('a speaker the Story Bible lost is not preselected', () => {
    expect(speakerOfWord([cue('1', 'c-1', 'p-1', 0, 20, 'e-gone')], paragraphs, 'c-1', 'p-1:1', ENTITIES, TYPES)).toBeUndefined();
  });
});
