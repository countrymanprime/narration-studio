import { describe, expect, it } from 'vitest';
import type { CoverageGap, CoverageReason, CoverageResult, CoverageState } from '../../../api/contracts/coverage';
import type { Finding } from '../../../api/contracts/findings';
import {
  asOfLabel,
  cardCounts,
  cardFindings,
  cardState,
  cardTally,
  checkSentence,
  estimateLabel,
  hasRecording,
  recordedLabel,
  runningFor,
  staleWhy,
  unfinishedSentence,
} from './cardSelectors';

const gap = (id: string, kind: CoverageGap['kind'], at: number): CoverageGap => ({
  id,
  kind,
  paragraphIds: ['p1'],
  tokenCount: 3,
  firstWord: 'the',
  lastWord: 'end',
  position: { itemIndex: 0, itemGuid: 'g', sourceTime: at },
  confidence: null,
  confReason: 'no_word_scores',
});
const result = (state: CoverageResult['state'], reasons: CoverageReason[] = [], gaps: CoverageGap[] = [], unfinished = { start: 0, end: 0 }): CoverageResult =>
  ({
    chapterId: 'c',
    state,
    reasons,
    basis: { label: 'saved', modifiedAt: '2026-09-26T08:40:00', stale: false },
    result: { gaps, unfinished },
  }) as unknown as CoverageResult;
const audio = (id: string, kind: string, status: Finding['review']['status'] = 'unreviewed', start = 5): Finding =>
  ({
    id,
    category: 'audio_quality',
    evidence: { kind },
    review: { status },
    time_range: { start, end: start + 1 },
    confidence_reason: 'heard',
  }) as unknown as Finding;

describe('four states', () => {
  const run = (patch: Partial<CoverageState>): CoverageState => ({ phase: 'running', percent: 40, message: '', chapterId: 'c', ...patch });
  it('reads none, checking, current and stale from the stored result and the run', () => {
    expect(cardState(undefined, false)).toBe('none');
    expect(cardState(result('never'), false)).toBe('none');
    expect(cardState(result('current'), false)).toBe('current');
    expect(cardState(result('stale'), false)).toBe('stale');
    expect(cardState(result('current'), true)).toBe('checking');
  });
  it('is checking only for a running run of this chapter', () => {
    expect(runningFor(run({}), 'c')?.percent).toBe(40);
    expect(runningFor(run({ chapterId: 'other' }), 'c')).toBeUndefined();
    expect(runningFor(run({ phase: 'complete' }), 'c')).toBeUndefined();
  });
});

describe('recorded against the estimate', () => {
  it('uses the measured seconds and the standard rate, and invents neither', () => {
    expect(recordedLabel(125)).toBe('2:05');
    expect(recordedLabel(undefined)).toBe('—');
    expect(recordedLabel(0)).toBe('—');
    // #3869: under one second is no recording; one second is.
    for (const seconds of [0.001, 0.5, 0.99]) {
      expect(recordedLabel(seconds), `${seconds} s`).toBe('—');
      expect(hasRecording(seconds), `${seconds} s`).toBe(false);
    }
    expect(recordedLabel(1)).toBe('0:01');
    expect(hasRecording(1)).toBe(true);
    expect(hasRecording(12)).toBe(true);
    expect(estimateLabel(9300, 9300)).toBe('~1:00:00');
    expect(estimateLabel(9300, 12000)).toBe('~46:30');
    expect(estimateLabel(0, 9300)).toBe('—');
    // Unread: no figure at a rate the narrator may not have chosen.
    expect(estimateLabel(9300, undefined).trim()).toBe('');
  });
});

describe('counts by category', () => {
  const findings = cardFindings(result('current', [], [gap('a', 'misread', 30), gap('b', 'missing', 10), gap('c', 'extra', 20)]), {}, [
    audio('n', 'noise'),
    audio('b1', 'breath'),
    audio('b2', 'breath'),
    audio('k', 'mouth_click'),
  ]);
  it('counts each category and nothing while there is no result', () => {
    expect(cardCounts(findings, true)).toEqual({ misread: 1, missing: 1, extra: 1, noise: 1, breath: 2, click: 1 });
    expect(cardCounts([], false)).toBeNull();
  });
  it('lists them in time order, gaps suggesting a pickup and audio an edit', () => {
    expect(findings.map((f) => f.id)).toEqual(['n', 'b1', 'b2', 'k', 'b', 'c', 'a']);
    expect(findings.find((f) => f.id === 'a')?.suggested).toBe('Needs pickup');
    expect(findings.find((f) => f.id === 'n')?.suggested).toBe('Fix in edit');
  });
  // Issue #2251 item 30: an extra gap that says the chapter text again is a second take, fixed on Editing.
  it('lists a repeat as said twice, suggesting an edit, with the line to open on Editing', () => {
    const repeat = { ...gap('r', 'extra', 4), text: 'sorry the end', repeatOf: 'the end' };
    const [row] = cardFindings(result('current', [], [repeat]), {}, []);
    expect(row).toMatchObject({ type: 'Said twice', count: 'extra', text: '“the end”', suggested: 'Fix in edit', paragraphId: 'p1' });
    const [plain] = cardFindings(result('current', [], [{ ...repeat, repeatOf: undefined }]), {}, []);
    expect(plain).toMatchObject({ type: 'Extra', text: '“sorry the end”', suggested: 'Needs pickup' });
    expect(plain.paragraphId).toBeUndefined();
  });
  // Chapter text read again after the last audio says where the second read is (#5114).
  it('says a retake after the last audio is there', () => {
    const retake = { ...gap('r', 'extra', 4), repeatOf: 'the end', afterLastAudio: true };
    expect(cardFindings(result('current', [], [retake]), {}, [])[0]).toMatchObject({
      type: 'Said twice',
      text: 'Read again after the last audio: “the end”',
    });
    // A paragraph-long retake shows its ends, and keeps the whole of it for the row's tooltip.
    const long = Array.from({ length: 30 }, (_, n) => `w${n}`).join(' ');
    expect(cardFindings(result('current', [], [{ ...retake, repeatOf: long }]), {}, [])[0]).toMatchObject({
      text: 'Read again after the last audio: “w0 w1 w2 w3 w4 w5 w6 … w25 w26 w27 w28 w29”',
      full: long,
    });
  });
  it('takes the status from the gap reviews and the finding review', () => {
    const decided = cardFindings(result('current', [], [gap('a', 'misread', 1), gap('b', 'missing', 2)]), { a: 'accepted', b: 'ignored' }, [
      audio('n', 'noise', 'dismissed'),
    ]);
    expect(cardTally(decided)).toEqual({ todo: 0, accepted: 1, ignored: 2 });
  });
  it('never lists the unfinished start or end as a finding', () => {
    expect(cardFindings(result('current', [], [], { start: 2, end: 3 }), {}, [])).toEqual([]);
    expect(unfinishedSentence(result('current', [], [], { start: 0, end: 3 }))).toBe('Not recorded to the end.');
    expect(unfinishedSentence(result('current', [], [], { start: 2, end: 3 }))).toBe('Start not recorded. Not recorded to the end.');
    expect(unfinishedSentence(result('current'))).toBeUndefined();
  });
});

describe('sentence and as-of', () => {
  it('words the differences', () => {
    expect(checkSentence(0)).toBe('Checked against the script: no differences found');
    expect(checkSentence(1)).toBe('Checked against the script: 1 difference found');
    expect(checkSentence(12)).toBe('Checked against the script: 12 differences found');
  });
  it('says what the check is as of, from the basis', () => {
    expect(asOfLabel(result('current'))).toMatch(/^As of last save · /);
    expect(asOfLabel({ chapterId: 'c', state: 'current', reasons: [] })).toBeUndefined();
  });
});

describe('why it is out of date', () => {
  it('names the text, the recording, the update to the check or the save', () => {
    expect(staleWhy(result('stale', ['analyzer_changed', 'params_changed']))).toBe('update');
    expect(staleWhy(result('stale', ['analyzer_changed', 'item_moved']))).toBe('recording');
    expect(staleWhy(result('stale', ['manuscript_changed']))).toBe('text');
    expect(staleWhy(result('stale', ['item_trimmed']))).toBe('recording');
    expect(staleWhy(result('stale', ['take_switched', 'manuscript_changed']))).toBe('text');
    expect(staleWhy(result('stale', ['project_unreadable']))).toBe('save');
    expect(staleWhy(result('stale', []))).toBe('save');
  });
});
