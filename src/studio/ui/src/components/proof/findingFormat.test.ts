import { describe, expect, it } from 'vitest';
import { WIRE_FINDINGS, WIRE_TAKE_REVIEW_FINDINGS } from '../../api/mockFixtures';
import { FINDING_CATEGORIES, shownFindingNoteType } from '../../api/contracts/findings';
import type { Finding } from '../../types';
import {
  analyzerLabel,
  categoryLabel,
  chapterLabel,
  confidenceLabel,
  evidenceRows,
  findingSummary,
  formatDecidedAt,
  repeatOf,
  retakeSentence,
} from './findingFormat';

/** A delivery finding as the host saves it for the Review page (tests/fixtures/contracts/findings-list-delivery-qc.json). */
const deliveryFinding = (evidence: Record<string, unknown>): Finding => ({
  schema_version: 1,
  id: 'delivery-1',
  analyzer: 'measure',
  project: { path: 'C:/Projects/Alice' },
  source: { file: 'C:/Projects/Alice/renders/Chapter 01.wav' },
  category: 'delivery_qc',
  severity: 'error',
  confidence: 1,
  confidence_reason: 'deterministic measurement of the decoded samples',
  evidence: { profile: 'acx@2026-09', profile_name: 'ACX (September 2026)', ...evidence },
  evidence_version: 'sha256:1',
  review: { status: 'unreviewed' },
});

describe('findingFormat', () => {
  it('words every documented category, and a newer one as words rather than an identifier', () => {
    for (const category of FINDING_CATEGORIES) expect(categoryLabel(category)).not.toContain('_');
    expect(categoryLabel('breath_noise')).toBe('Breath noise');
    expect(analyzerLabel('room-tone-check')).toBe('Room tone check');
    expect(analyzerLabel('measure')).toBe('Delivery measurement');
  });

  it('shows a score as a percentage and no score as no score', () => {
    expect(confidenceLabel(0.9)).toBe('90%');
    expect(confidenceLabel(0)).toBe('0%');
    expect(confidenceLabel(null)).toBe('No score');
  });

  it('sums up a finding by what was expected and what was heard', () => {
    const [misread, skipped, extra, entity] = WIRE_FINDINGS;
    expect(findingSummary(misread)).toBe('“a White Rabbit with pink eyes” read as “a white rabbit with pale eyes”');
    expect(findingSummary(skipped)).toBe('“Oh dear!” not heard');
    expect(findingSummary(extra)).toBe('“and then” heard, not in the script');
    expect(findingSummary(entity)).toBe('“White Rabbit”');
    expect(findingSummary({ ...entity, manuscript: undefined })).toBe('Story Bible entry');
  });

  // Issue #2251 item 30: extra words that say the chapter text again are a second take, not words outside the script.
  it('says a repeat is said twice, with what was said again, from Transcript Compare and from the recording check', () => {
    const extra = WIRE_FINDINGS[2];
    const again = {
      ...extra,
      category: 'duplicate_read',
      manuscript: { ...extra.manuscript!, expected: 'Curiouser and' },
      evidence: { ...extra.evidence, repeat_of: 'Curiouser and' },
    };
    expect(repeatOf(again)).toBe('Curiouser and');
    expect(findingSummary(again)).toBe('Said twice: “Curiouser and”');
    const long = Array.from({ length: 30 }, (_, n) => `w${n}`).join(' ');
    expect(findingSummary({ ...again, evidence: { ...again.evidence, repeat_of: long } })).toBe('Said twice: “w0 w1 w2 w3 w4 w5 w6 … w25 w26 w27 w28 w29”');
    expect(evidenceRows(again).slice(0, 2)).toEqual([
      { label: 'Kind', value: 'Said twice' },
      { label: 'Said again', value: 'Curiouser and' },
    ]);
    const gap = { ...again, evidence: { kind: 'extra', repeat_of: 'Curiouser and' } };
    expect(findingSummary(gap)).toBe('Said twice: “Curiouser and”');
    // Only a duplicate read with the words it repeats is one: a take-review group or a stray key is not.
    expect(repeatOf({ ...extra, evidence: { ...extra.evidence, repeat_of: 'x' } })).toBeUndefined();
    expect(repeatOf({ ...again, evidence: { ...again.evidence, repeat_of: '  ' } })).toBeUndefined();
  });

  it('lists the evidence it knows how to word, in reading order, and leaves the rest out', () => {
    expect(evidenceRows(WIRE_FINDINGS[2])).toEqual([
      { label: 'Kind', value: 'Extra words' },
      { label: 'Script', value: 'Curiouser and curiouser!' },
      { label: 'Recording', value: 'Curiouser and then curiouser!' },
      { label: 'Existing REAPER marker', value: 'TAKE 2' },
    ]);
    expect(evidenceRows({ ...WIRE_FINDINGS[0], evidence: { kind: 'SWAPPED', marker_state: 'pending', timing_gap_seconds: 'n/a' } })).toEqual([
      { label: 'Kind', value: 'Swapped' },
    ]);
  });

  // The take review no longer runs (#2765): a group a project already holds is a plain note, worded by its category and
  // its evidence's kind, never as a list of reads.
  // #2800 (walkthrough 1): the summary says what the group was, from the kind, the read count and the script span it saved; its
  // type is a repeat, not a misread.
  it('words a saved take-review group as a plain note, not as its reads', () => {
    const [pickup, duplicate] = WIRE_TAKE_REVIEW_FINDINGS;
    expect(findingSummary(pickup)).toBe('Partial pickup: 2 reads of sentences 4–8');
    expect(findingSummary(duplicate)).toBe('Near duplicate: 2 reads of sentences 13–16');
    expect(findingSummary({ ...pickup, evidence: { ...pickup.evidence, matched_span_last: 3, members: [{}] } })).toBe('Partial pickup: 1 read of sentence 4');
    expect(findingSummary({ ...pickup, evidence: { kind: 'restart', members: 'lost' } })).toBe('Pickup');
    expect(shownFindingNoteType(pickup)).toBe('repeat');
    expect(shownFindingNoteType({ ...pickup, analyzer: 'teleprompter' })).toBe('misread');
    expect(evidenceRows(pickup)).toEqual([{ label: 'Kind', value: 'Pickup' }]);
    expect(evidenceRows(duplicate)).toEqual([{ label: 'Kind', value: 'Near duplicate' }]);
    expect(analyzerLabel(pickup.analyzer)).toBe('Take review');
  });

  it('shows a decision time that is not a date as it came', () => {
    expect(formatDecidedAt(undefined)).toBeUndefined();
    expect(formatDecidedAt('yesterday')).toBe('yesterday');
    expect(formatDecidedAt('2026-09-21T10:00:00Z')).toMatch(/2026/);
  });

  it('words a delivery finding by its rule, its value and how it missed, in the file it is about', () => {
    const rms = deliveryFinding({
      rule: 'acx.rms',
      rule_label: 'RMS',
      metric: 'rms_dbfs',
      unit: 'dBFS',
      value: -24.1,
      violation: 'below_min',
      limit_min: -23,
      limit_max: -18,
      requirement: 'Each file measures between -23 dB and -18 dB RMS.',
    });
    expect(findingSummary(rms)).toBe('RMS −24.1 dBFS, below the minimum of −23');
    expect(chapterLabel(rms)).toBe('Chapter 01.wav');
    expect(evidenceRows(rms)).toEqual([
      { label: 'Rule', value: 'RMS' },
      { label: 'Requirement', value: 'Each file measures between -23 dB and -18 dB RMS.' },
      { label: 'Measured', value: '−24.1 dBFS' },
      { label: 'Judged against', value: 'ACX (September 2026)' },
    ]);
    const peak = deliveryFinding({
      rule: 'acx.peak',
      rule_label: 'Peak',
      metric: 'sample_peak_dbfs',
      unit: 'dBFS',
      value: -2.4,
      violation: 'above_max',
      limit_max: -3,
    });
    expect(findingSummary(peak)).toBe('Peak −2.4 dBFS, above the maximum of −3');
    const rate = deliveryFinding({
      rule: 'acx.sample_rate',
      rule_label: 'Sample rate',
      metric: 'sample_rate',
      unit: 'Hz',
      value: 48000,
      violation: 'not_one_of',
      allowed: [44100],
    });
    expect(findingSummary(rate)).toBe('Sample rate 48 kHz, not 44.1 kHz');
    const floor = deliveryFinding({ rule: 'acx.noise_floor', rule_label: 'Noise floor', metric: 'noise_floor_dbfs', unit: 'dBFS', available: false });
    expect(findingSummary(floor)).toBe('Noise floor could not be measured');
    expect(evidenceRows(floor)).toContainEqual({ label: 'Measured', value: 'Could not be measured' });
    const format = deliveryFinding({
      rule: 'acx.format',
      rule_label: 'MP3 format',
      metric: 'mp3_format',
      unit: 'kbps',
      value: 176,
      violation: 'not_cbr',
      limit_min: 192,
    });
    expect(findingSummary(format)).toBe('MP3 format 176 kbps, not a constant bit rate');
    // A delivery finding saved before its rule was named on it still reads as its rule id, never as nothing.
    expect(findingSummary(deliveryFinding({ rule: 'acx.rms', metric: 'rms_dbfs', value: -24.1, violation: 'below_min', limit_min: -23 }))).toBe(
      'acx.rms −24.1, below the minimum of −23',
    );
  });
});

describe('retakeSentence', () => {
  it('is the summary a retake is listed with in the notes', () => {
    const base = { category: 'duplicate_read', manuscript: { expected: 'Alice was', recorded: 'Alice was' } };
    const evidence = { after_last_audio: true, paragraph: 12, last_paragraph: 12, repeat_of: 'Alice was' };
    expect(findingSummary({ ...base, evidence, time_range: { start: 842, end: 849 } } as never)).toBe(
      '¶ 12 was read again after the last audio, at 00:14:02.000.',
    );
  });

  it('names the recording check as where a retake came from', () => {
    expect(analyzerLabel('recording-retake')).toBe('Recording check');
  });

  const retake = (evidence: Record<string, unknown>, start?: number) => ({
    evidence: { after_last_audio: true, ...evidence },
    ...(start === undefined ? {} : { time_range: { start, end: start + 7 } }),
  });

  it('names the paragraph, the time and where a retake that stops half way got to', () => {
    expect(retakeSentence(retake({ paragraph: 12, last_paragraph: 12 }, 842))).toBe('¶ 12 was read again after the last audio, at 00:14:02.000.');
    expect(retakeSentence(retake({ paragraph: 12, last_paragraph: 14 }, 842))).toBe('¶ 12 to 14 were read again after the last audio, at 00:14:02.000.');
    expect(retakeSentence(retake({ paragraph: 3, last_paragraph: 3, stops_at: 'rabbit-hole' }))).toBe(
      '¶ 3 was read again after the last audio, up to ‘rabbit-hole’.',
    );
  });

  it('says nothing for another finding, or a retake listed before it named its paragraph', () => {
    expect(retakeSentence(retake({}, 842))).toBeUndefined();
    expect(retakeSentence({ evidence: { paragraph: 2 } })).toBeUndefined();
  });
});
