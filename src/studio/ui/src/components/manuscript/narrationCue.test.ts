// A quoted line set to narration (#4257): narration everywhere, with a chip only where the text has quotation marks.
import { describe, expect, it } from 'vitest';
import { NARRATION_PICK } from '../../api/contracts/storyBible';
import { createMockApi } from '../../api/mockApi';
import type { GuideDialogueCue } from '../../types';
import { readingParagraphsOf } from '../booth/page/readingSource';
import { boothUnits } from '../booth/reading/boothUnits';
import { phrasesOf, unattributed } from '../script/page/data/script.selectors';
import { cueSpeakerState, isPlainNarration } from './dialogueCues.selectors';
import { attributeCueCommand, UNKNOWN_SPEAKER } from '../../studio/commands/attributeCue';

const text = 'He sat. “Exit” was painted there.';
const cue = (over: Partial<GuideDialogueCue> = {}): GuideDialogueCue => ({
  id: 'c1',
  chapterId: 'chapter-1',
  paragraphId: 'p1',
  quote_start: 8,
  quote_end: 14,
  quote_text: 'Exit',
  speaker_entity_id: null,
  speaker_source: 'narration',
  evidence: { chapterId: 'chapter-1', paragraphId: 'p1', excerpt: '', tag: '' },
  corrected: true,
  ...over,
});
/** The same choice on a line with no quotation marks: the offsets take in nothing more than the words. */
const plain = cue({ quote_start: 0, quote_end: 7, quote_text: 'He sat.' });
const paragraph = { id: 'p1', chapterId: 'chapter-1', text };

describe('a line set to narration', () => {
  it('is its own state, not an unknown speaker, and is not counted as one still to be found', () => {
    expect(cueSpeakerState(cue(), null)).toBe('narration');
    expect(unattributed([cue()], [], 'chapter-1')).toBe(0);
  });

  it('is read as narration in the Booth, keeping a chip only for a quotation', () => {
    const units = boothUnits(readingParagraphsOf([paragraph], [cue()], []));
    const told = units.find((unit) => unit.toldAsNarration)!;
    expect(told).toMatchObject({ quoted: false, speaker: '', confirmed: true, text: '“Exit”' });
    expect(isPlainNarration(plain)).toBe(true);
    expect(boothUnits(readingParagraphsOf([paragraph], [plain], [])).some((unit) => unit.quoted || unit.toldAsNarration)).toBe(false);
  });

  it('has no phrase on the Script page once it is plain text again', () => {
    expect(phrasesOf([cue()], [], paragraph)).toMatchObject([{ state: 'narration', speaker: null }]);
    expect(phrasesOf([plain], [], paragraph)).toEqual([]);
  });

  it('is saved by the mock as the host saves it', async () => {
    const api = createMockApi();
    const [first] = await api.guideDialogueCues();
    await api.guideCorrectCue(first!.id, NARRATION_PICK);
    expect((await api.guideDialogueCues())[0]).toMatchObject({ speaker_entity_id: null, speaker_source: 'narration', corrected: true });
  });

  it.each([
    [NARRATION_PICK, 'Set a line to narration'],
    [UNKNOWN_SPEAKER, 'Set a line’s speaker to unknown'],
    ['alice', 'Confirmed a speaker'],
  ])('is named in History (%s)', (pick, label) => {
    expect(attributeCueCommand(createMockApi(), { id: 'c1' }, pick).label).toBe(label);
  });
});
