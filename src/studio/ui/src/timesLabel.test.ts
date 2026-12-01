import { expect, it } from 'vitest';
import { RATIO } from './components/schedule/estimates';
import { timesLabel } from './timesLabel';

it('writes a playback rate and a work ratio without a trailing zero', () => {
  expect([1, 1.25, 0.75, 2].map(timesLabel)).toEqual(['1×', '1.25×', '0.75×', '2×']);
  expect(timesLabel(0.1 + 0.2)).toBe('0.3×');
  expect(timesLabel(1 / 3)).toBe('0.333×');
  expect(timesLabel(Number.NaN)).toBe('—');
  expect(timesLabel(Infinity)).toBe('—');
  expect([RATIO.rec, RATIO.edit, RATIO.proof].map(timesLabel)).toEqual(['3×', '2.1×', '0.94×']);
});
