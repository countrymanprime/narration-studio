import { describe, expect, it } from 'vitest';
import { HEADING_PARAGRAPH, type HeardWord } from '../../../../ports/alignment';
import { summarize } from '../../model';
import { docFromHeard } from '../../script/docFromHeard';
import { cutRefusal } from '../cut/cutCommand';
import { locator } from '../cut/cutFixtures';
import { fxPlanFor } from '../fx/fxCommand';
import { replaceRefusal } from '../replace/useReplaceAudio';
import { inTitleReason } from './locate';

// The chapter title is no manuscript paragraph, so no record of an edit to it can be kept: nothing that edits its audio is offered (#4561).
describe('the chapter title’s words', () => {
  const at = (text: string, off0: number, paragraphId: string, ordinal: number): HeardWord => ({
    text,
    paragraphId,
    ordinal,
    item: 0,
    off0,
    off1: off0 + 0.4,
    conf: 0.9,
  });
  const doc = docFromHeard(
    [
      { id: HEADING_PARAGRAPH, text: 'Chapter one' },
      { id: 'p-1', text: 'Alice sat' },
    ],
    {
      heard: {
        engine: { id: 'e', name: 'E' },
        words: [at('Chapter', 0, HEADING_PARAGRAPH, 0), at('one', 1, HEADING_PARAGRAPH, 1), at('Alice', 2, 'p-1', 0), at('sat', 3, 'p-1', 1)],
      },
    },
  );
  const plan = { kind: 'daw', dawName: 'REAPER' } as const;

  it.each([
    ['the title alone', [`${HEADING_PARAGRAPH}:0`]],
    ['the title and the body', [`${HEADING_PARAGRAPH}:1`, 'p-1:0']],
  ])('refuses Delete, Mute, Add FX and Replace over %s', (_name, keys) => {
    const sum = summarize(doc, keys, [], (t) => t);
    expect(cutRefusal(plan, sum, locator)).toBe(inTitleReason('REAPER'));
    expect(fxPlanFor({ plan, summary: sum, locator, effects: [] }).refusal).toBe(inTitleReason('REAPER'));
    expect(replaceRefusal({ ok: true }, sum, locator, new Set())).toBe(inTitleReason('REAPER'));
  });
});
