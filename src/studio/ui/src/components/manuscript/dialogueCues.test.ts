import { describe, expect, it } from 'vitest';
import { dialogueCueSchema } from '../../api/schemas/dialogueCue';
import type { GuideEntity, ManuscriptParagraph } from '../../types';
import { recordedDemoDialogueCues, speakerLabelForParagraph, type DialogueCue } from './dialogueCues';
import { cueIsConfirmed, cueSpeakerEntries, cueSpeakerState, cueSuggestionReason, suggestionReasonLine } from './dialogueCues.selectors';

const entity = (id: string, canonical_name: string): GuideEntity => ({ id, canonical_name, aliases: [], category: 'Character' }) as unknown as GuideEntity;
const entitiesById = new Map([
  ['alice', entity('alice', 'Alice')],
  ['queen-of-hearts', entity('queen-of-hearts', 'Queen of Hearts')],
]);

// A cue in the exact shape Character Continuity Review's own extractor writes (the host's internal/guide
// `cuesFromText`, first manuscript_guide.py's `extract_cues_from_text`, PR #770): every field this test builds by hand mirrors that shape 1:1, since the contract test
// below checks that a fixture cue and this "real" shape validate against the same schema.
const realShapedCue: DialogueCue = {
  id: 'cue-abc123def456',
  chapterId: 'chapter-8',
  paragraphId: 'p-42',
  quote_start: 10,
  quote_end: 24,
  quote_text: 'Off with her head!',
  speaker_entity_id: 'queen-of-hearts',
  speaker_source: 'tag',
  evidence: { chapterId: 'chapter-8', paragraphId: 'p-42', excerpt: '... "Off with her head!" the Queen shouted ...', tag: 'the Queen shouted' },
  corrected: false,
};

describe('dialogueCueSchema', () => {
  it('accepts the real extractor shape and a recorded fixture shape alike', () => {
    expect(() => dialogueCueSchema.parse(realShapedCue)).not.toThrow();
    const [fixtureCue] = recordedDemoDialogueCues([{ id: 'p-1', chapterId: 'chapter-3', text: 'Mine is a long and a sad tale, said the Mouse.' }]);
    expect(() => dialogueCueSchema.parse(fixtureCue)).not.toThrow();
  });
});

describe('speakerLabelForParagraph', () => {
  const paragraph = { id: 'p-42' };

  it('single-speaker: a cue tagged to a known entity shows that entity’s name', () => {
    const cues: DialogueCue[] = [{ ...realShapedCue, speaker_source: 'tag', speaker_entity_id: 'alice' }];
    expect(speakerLabelForParagraph(paragraph, cues, entitiesById)).toBe('Alice');
  });

  it('ambiguous-cue: a cue resolved only by scene continuation still shows the resolved speaker', () => {
    const cues: DialogueCue[] = [{ ...realShapedCue, speaker_source: 'continuation', speaker_entity_id: 'queen-of-hearts' }];
    expect(speakerLabelForParagraph(paragraph, cues, entitiesById)).toBe('Queen of Hearts');
  });

  it('unknown: a cue with no resolved speaker renders unattributed, never a placeholder name', () => {
    const cues: DialogueCue[] = [{ ...realShapedCue, speaker_source: 'unknown', speaker_entity_id: null }];
    expect(speakerLabelForParagraph(paragraph, cues, entitiesById)).toBeUndefined();
  });

  it('never fabricates a name for a speaker id the reader does not have', () => {
    const cues: DialogueCue[] = [{ ...realShapedCue, speaker_entity_id: 'entity-not-in-guide' }];
    expect(speakerLabelForParagraph(paragraph, cues, entitiesById)).toBeUndefined();
  });

  it('ignores cues on other paragraphs', () => {
    const cues: DialogueCue[] = [{ ...realShapedCue, paragraphId: 'p-99', speaker_entity_id: 'alice' }];
    expect(speakerLabelForParagraph(paragraph, cues, entitiesById)).toBeUndefined();
  });
});

describe('recordedDemoDialogueCues', () => {
  const paragraphs: Pick<ManuscriptParagraph, 'id' | 'chapterId' | 'text'>[] = [
    { id: 'p-1', chapterId: 'chapter-3', text: '‘Mine is a long and a sad tale!’ said the Mouse, turning to Alice, and sighing.' },
    { id: 'p-2', chapterId: 'chapter-3', text: '‘I beg your pardon,’ said Alice very humbly: ‘you had got to the fifth bend, I think?’' },
    {
      id: 'p-3',
      chapterId: 'chapter-3',
      text: '‘You promised to tell me your history, you know,’ said Alice, ‘and why it is you hate--C and D,’ she added in a whisper.',
    },
    { id: 'p-4', chapterId: 'chapter-1', text: 'Alice was beginning to get very tired of sitting by her sister on the bank.' },
  ];

  it('attaches each recorded cue to the paragraph that actually contains its quote, with correct offsets', () => {
    const cues = recordedDemoDialogueCues(paragraphs);

    expect(cues).toHaveLength(3);
    const byParagraph = new Map(cues.map((cue) => [cue.paragraphId, cue]));
    expect(byParagraph.get('p-1')).toMatchObject({ speaker_entity_id: null, speaker_source: 'unknown' });
    expect(byParagraph.get('p-2')).toMatchObject({ speaker_entity_id: 'alice', speaker_source: 'tag' });
    expect(byParagraph.get('p-3')).toMatchObject({ speaker_entity_id: 'alice', speaker_source: 'continuation' });
    const cue = byParagraph.get('p-2')!;
    expect(paragraphs[1].text.slice(cue.quote_start, cue.quote_end)).toBe(cue.quote_text);
  });

  it('finds nothing in a manuscript that never contains the recorded quotes', () => {
    expect(recordedDemoDialogueCues([{ id: 'p-1', chapterId: 'chapter-1', text: 'An entirely different book.' }])).toEqual([]);
  });
});

describe('the speaker chip rule every page shares', () => {
  const types = [
    { name: 'Character', colour: 'green', speaks: true },
    { name: 'Place', colour: 'blue', speaks: false },
  ] as const;
  const of = (category: string) => ({ id: category, category });

  it('a correction is confirmed (solid); every automatic source is suggested (dashed); nobody is unknown', () => {
    for (const speaker_source of ['tag', 'continuation', 'proximity'] as const) {
      expect(cueSpeakerState({ ...realShapedCue, speaker_source }, of('Character'))).toBe('suggested');
    }
    expect(cueSpeakerState({ ...realShapedCue, speaker_source: 'correction' }, of('Character'))).toBe('confirmed');
    expect(cueSpeakerState({ ...realShapedCue, speaker_source: 'tag', corrected: true }, of('Character'))).toBe('confirmed');
    expect(cueSpeakerState({ ...realShapedCue, speaker_source: 'correction' }, null)).toBe('unknown');
    expect(cueIsConfirmed({ corrected: false, speaker_source: 'unknown' })).toBe(false);
  });

  it('a chip names a character: a speaking type or a Needs Review or Draft entry, never a place or an unknown type', () => {
    const entries = ['Character', 'Needs Review', 'Place', 'Draft', 'No such type'].map(of);
    expect(cueSpeakerEntries(entries, types).map((entry) => entry.category)).toEqual(['Character', 'Needs Review', 'Draft']);
    expect(cueSpeakerEntries([], types)).toEqual([]);
  });

  it("a local model's speaker is a suggestion, and its reason shows only while that suggestion stands", () => {
    const modelCue = {
      ...realShapedCue,
      speaker_source: 'local-model' as const,
      evidence: { ...realShapedCue.evidence, reason: '  Bo is the last character named.  ' },
    };
    expect(cueSpeakerState(modelCue, of('Character'))).toBe('suggested');
    expect(cueSuggestionReason(modelCue)).toBe('Bo is the last character named.');
    expect(suggestionReasonLine('Bo is the last character named.')).toBe('Suggested by the local model: Bo is the last character named.');
    expect(cueSuggestionReason({ ...modelCue, corrected: true })).toBeUndefined();
    expect(cueSuggestionReason({ ...modelCue, speaker_source: 'correction' })).toBeUndefined();
    expect(cueSuggestionReason({ ...modelCue, speaker_source: 'tag' })).toBeUndefined();
    expect(cueSuggestionReason({ ...modelCue, evidence: { ...realShapedCue.evidence, reason: '   ' } })).toBeUndefined();
    expect(cueSuggestionReason({ ...modelCue, evidence: realShapedCue.evidence })).toBeUndefined();
    expect(() => dialogueCueSchema.parse(modelCue)).not.toThrow();
    expect(() => dialogueCueSchema.parse({ ...modelCue, evidence: { ...modelCue.evidence, reason: 7 } })).toThrow();
  });

  it('the schema takes a proximity speaker', () => {
    expect(() => dialogueCueSchema.parse({ ...realShapedCue, speaker_source: 'proximity' })).not.toThrow();
    expect(() => dialogueCueSchema.parse({ ...realShapedCue, speaker_source: 'guess' })).toThrow();
  });
});
