import { describe, expect, it } from 'vitest';
import { MOCK_ACX } from '../../api/deliveryProfilesMock';
import { fileLengthLimit, minutesOverLimit, overLimitHeadline } from './fileLength';

const WPH = 9_300;
/** The words whose estimate at `WPH` is `minutes`. */
const words = (minutes: number): number => Math.ceil((minutes * WPH) / 60);
const chapter = (over: Partial<Parameters<typeof minutesOverLimit>[0]> = {}) => ({ wordCount: words(134), status: 'not_started' as const, ...over });
const acx = fileLengthLimit(MOCK_ACX)!;

describe('fileLengthLimit: the longest file the delivery profile takes (#3788)', () => {
  it('takes a built-in profile’s limit and name', () => {
    expect(acx).toEqual({ minutes: 120, owner: 'ACX’s' });
    expect(overLimitHeadline(acx)).toBe('Over ACX’s 120 min limit for one file.');
  });

  it('calls the narrator’s own profile "the delivery profile"', () => {
    expect(fileLengthLimit({ ...MOCK_ACX, builtIn: false })!.owner).toBe('the delivery profile’s');
  });

  it('says nothing without a longest-file rule, or with the rule off or unbounded', () => {
    const rules = MOCK_ACX.rules.filter((rule) => rule.metric !== 'duration_seconds');
    const length = MOCK_ACX.rules.find((rule) => rule.metric === 'duration_seconds')!;
    expect(fileLengthLimit({ ...MOCK_ACX, rules })).toBeUndefined();
    expect(fileLengthLimit({ ...MOCK_ACX, rules: [...rules, { ...length, off: true }] })).toBeUndefined();
    expect(fileLengthLimit({ ...MOCK_ACX, rules: [...rules, { ...length, max: null }] })).toBeUndefined();
    expect(fileLengthLimit(undefined)).toBeUndefined();
  });
});

describe('minutesOverLimit', () => {
  it.each([
    [119, undefined],
    [120, undefined],
    [121, 121],
  ])('an estimate of %i minutes against 120', (minutes, expected) => {
    expect(minutesOverLimit(chapter({ wordCount: words(minutes) }), WPH, acx)).toBe(expected);
  });

  it('says nothing for credits, reference material or a chapter already recorded', () => {
    expect(minutesOverLimit(chapter({ isCredits: true }), WPH, acx)).toBeUndefined();
    expect(minutesOverLimit(chapter({ contentKind: 'reference' }), WPH, acx)).toBeUndefined();
    for (const status of ['editing', 'proofing', 'finalized'] as const) expect(minutesOverLimit(chapter({ status }), WPH, acx)).toBeUndefined();
    expect(minutesOverLimit(chapter({ status: 'recording' }), WPH, acx)).toBe(134);
  });

  it('says nothing while the pace or the limit is unread, and follows a faster pace', () => {
    expect(minutesOverLimit(chapter(), undefined, acx)).toBeUndefined();
    expect(minutesOverLimit(chapter(), WPH, undefined)).toBeUndefined();
    expect(minutesOverLimit(chapter(), 12_000, acx)).toBeUndefined();
  });
});
