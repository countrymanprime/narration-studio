import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOCK_ACX } from '../../api/deliveryProfilesMock';
import { measureJobSchema } from '../../api/schemas/measure';
import type { DeliveryProfile, DeliveryRule, DeliveryRuleResult, MeasureFileResult } from '../../types';
import { fileVerdict, leftToCheck, missesWithLimit, suggestedFix } from './fileVerdict';

// The host's own judged payload (bindings_measure_contract_test.go): Chapter 01 at 48 kHz, Chapter 02 silent, Chapter 03 unreadable.
const measured = measureJobSchema.parse(
  JSON.parse(readFileSync(join(__dirname, '..', '..', '..', '..', '..', '..', 'tests', 'fixtures', 'contracts', 'measure-success.json'), 'utf8')),
);
const file = (name: string): MeasureFileResult => {
  const found = measured.files.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`no ${name}`);
  return found;
};

describe('fileVerdict', () => {
  it('fails a file with any rule not met, never passes one with a value it could not measure or nothing judged, and has no verdict for an unread file', () => {
    expect(fileVerdict(file('Chapter 01.wav'))).toBe('fail');
    expect(fileVerdict(file('Chapter 03.mp3'))).toBe('none');
    // A silent render meets its sample rate and length, but its levels could not be measured: no verdict, never a pass.
    expect(fileVerdict(file('Chapter 02.wav'))).toBe('none');
    const met = file('Chapter 01.wav').rules.map((result) => (result.status === 'not_met' ? { ...result, status: 'met' as const } : result));
    expect(fileVerdict({ ...file('Chapter 01.wav'), rules: met })).toBe('pass');
    expect(fileVerdict({ ...file('Chapter 01.wav'), rules: met.map((result) => ({ ...result, status: 'not_checked' as const })) })).toBe('none');
  });

  it('counts the rules left to the narrator: not checked by the app, or not measurable', () => {
    expect(leftToCheck(file('Chapter 01.wav'))).toBe(1);
    expect(leftToCheck(file('Chapter 02.wav'))).toBe(6);
  });
});

describe('suggestedFix: which stage puts a missed rule right, and how (#3792)', () => {
  const of = (metric: string, violation: DeliveryRuleResult['violation'], sample = false, over: Partial<DeliveryRule> = {}) => {
    const rule = { ...MOCK_ACX.rules[0], id: 'x', metric, unit: '', min: null, max: null, oneOf: [], ...over } as DeliveryRule;
    const found = suggestedFix(rule, { ruleId: 'x', status: 'not_met', value: 1, violation }, sample);
    return found && `${found.owner}. ${found.text}`;
  };

  it.each([
    ['rms_dbfs', 'below_min', 'Mastering. Master it to spec, which brings RMS into range, then re-check.'],
    ['sample_peak_dbfs', 'above_max', 'Mastering. Master it to spec, which holds the peaks under the limit, then re-check.'],
    ['true_peak_dbtp', 'above_max', 'Mastering. Master it to spec, which holds the peaks under the limit, then re-check.'],
    [
      'noise_floor_dbfs',
      'above_max',
      'Recording. Mastering does not lower it. Reduce the noise in your DAW, or record it again in a quieter room, then render and re-check.',
    ],
    ['head_room_tone_seconds', 'below_min', 'Editing. Add room tone at the start, then re-check.'],
    ['head_room_tone_seconds', 'above_max', 'Editing. Trim the silence at the start, then re-check.'],
    ['tail_room_tone_seconds', 'below_min', 'Editing. Add room tone at the end, then re-check.'],
    ['tail_room_tone_seconds', 'above_max', 'Editing. Trim the silence at the end, then re-check.'],
    ['duration_seconds', 'above_max', 'Editing. Split it into shorter files at a section break, then re-check each.'],
    ['channels', 'not_one_of', 'Render. Render every file with the same channels (mono, as a rule), then re-check.'],
  ] as const)('%s %s', (metric, violation, expected) => {
    expect(of(metric, violation)).toBe(expected);
  });

  it('never splits the retail sample: it is made shorter or longer by choosing another passage', () => {
    expect(of('duration_seconds', 'above_max', true)).toBe('Editing. Choose a shorter passage for the sample, then re-check.');
    expect(of('duration_seconds', 'below_min', true)).toBe('Editing. Choose a longer passage for the sample, then re-check.');
    expect(of('duration_seconds', 'below_min')).toBeUndefined();
  });

  it('takes the sample rate and bit rate from the profile', () => {
    expect(of('sample_rate', 'not_one_of', false, { unit: 'Hz', oneOf: [44100] })).toBe('Render. Render it again at 44.1 kHz, then re-check.');
    expect(of('sample_rate', 'not_one_of')).toBe('Render. Render it again at the required sample rate, then re-check.');
    expect(of('mp3_format', 'not_cbr', false, { unit: 'kbps', min: 192 })).toBe('Render. Encode it again as a constant bit rate MP3 at 192 kbps or higher.');
    expect(of('mp3_format', 'not_cbr')).toBe('Render. Encode it again as a constant bit rate MP3.');
  });

  it('says nothing for a rule it has no advice on', () => {
    expect(of('head_digital_silence_seconds', 'below_min')).toBeUndefined();
  });
});

describe('missesWithLimit', () => {
  const rule = (over: Partial<DeliveryRule>): DeliveryRule => ({
    ...MOCK_ACX.rules[0],
    min: null,
    max: null,
    oneOf: [],
    sameAcrossFiles: false,
    unit: '',
    ...over,
  });
  const against = (...rules: DeliveryRule[]): DeliveryProfile => ({ ...MOCK_ACX, rules });
  const missed = (target: DeliveryRule, value: number | null, violation: DeliveryRuleResult['violation'] = 'above_max'): MeasureFileResult => ({
    ...file('Chapter 01.wav'),
    rules: [{ ruleId: target.id, status: 'not_met', value, violation }],
  });

  it('says the value and the limit of a level, a duration and a sample rate in the units a narrator reads', () => {
    const noise = rule({ id: 'n', label: 'Noise floor', metric: 'noise_floor_dbfs', unit: 'dBFS', max: -60 });
    expect(missesWithLimit(missed(noise, -57.8), against(noise))).toEqual(['noise floor −57.8 dBFS (limit ≤ −60 dBFS)']);
    const length = rule({ id: 'd', label: 'Length', metric: 'duration_seconds', unit: 's', max: 7200 });
    expect(missesWithLimit(missed(length, 7500), against(length))).toEqual(['length 2:05:00 (limit ≤ 120 min)']);
    const rate = rule({ id: 'r', label: 'Sample rate', metric: 'sample_rate', unit: 'Hz', oneOf: [44100] });
    expect(missesWithLimit(missed(rate, 48000, 'not_one_of'), against(rate))).toEqual(['sample rate 48 kHz (limit 44.1 kHz)']);
  });

  it('reads a one-of rule that must match in every file, and a rule with a limit in words', () => {
    const rate = rule({ id: 'r', label: 'Sample rate', metric: 'sample_rate', unit: 'Hz', oneOf: [44100, 48000], sameAcrossFiles: true });
    expect(missesWithLimit(missed(rate, 32000, 'not_one_of'), against(rate))).toEqual([
      'sample rate 32 kHz (limit 44.1 kHz or 48 kHz, the same in every file)',
    ]);
    const bitrate = rule({ id: 'b', label: 'Bit rate', metric: 'bitrate', boundText: '192 kbps+ CBR' });
    expect(missesWithLimit(missed(bitrate, 128), against(bitrate))).toEqual(['bit rate 128 (limit 192 kbps+ CBR)']);
  });

  it('leaves out the value a missed rule has none of, and the limit a rule has no text for, and still names the rule', () => {
    const noise = rule({ id: 'n', label: 'Noise floor', metric: 'noise_floor_dbfs', unit: 'dBFS', max: -60 });
    expect(missesWithLimit(missed(noise, null), against(noise))).toEqual(['noise floor (limit ≤ −60 dBFS)']);
    const open = rule({ id: 'o', label: 'Peak', metric: 'sample_peak_dbfs', unit: 'dBFS' });
    expect(missesWithLimit(missed(open, -1.5), against(open))).toEqual(['peak −1.5 dBFS']);
    expect(missesWithLimit(missed(open, null), against(open))).toEqual(['peak']);
  });

  it('skips a miss whose rule the profile no longer has, and any rule that was met', () => {
    const noise = rule({ id: 'n', label: 'Noise floor', metric: 'noise_floor_dbfs', unit: 'dBFS', max: -60 });
    expect(missesWithLimit(missed(noise, -57.8), against())).toEqual([]);
    const met: MeasureFileResult = { ...file('Chapter 01.wav'), rules: [{ ruleId: noise.id, status: 'met', value: -64 }] };
    expect(missesWithLimit(met, against(noise))).toEqual([]);
  });
});
