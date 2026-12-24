import { describe, expect, it } from 'vitest';
import { planTints } from './tintStack';

describe('planTints', () => {
  it('lets two layers paint and leaves the words their colour', () => {
    expect(planTints(['name', 'mark'])).toEqual({ paints: [true, true], plainText: false });
  });

  it('gives a name up before a mark, and a mark up before a Find match', () => {
    expect(planTints(['name', 'mark', 'mark'])).toEqual({ paints: [false, true, true], plainText: true });
    expect(planTints(['mark', 'mark', 'find'])).toEqual({ paints: [true, false, true], plainText: true });
  });

  it('between equals keeps the outer two', () => {
    expect(planTints(['mark', 'mark', 'mark'])).toEqual({ paints: [true, true, false], plainText: true });
  });

  it('does not count a layer with no fill', () => {
    expect(planTints([null, 'name', null, 'mark'])).toEqual({ paints: [false, true, false, true], plainText: false });
  });

  it('keeps one fill on a lit row', () => {
    expect(planTints(['name', 'mark'], true)).toEqual({ paints: [false, true], plainText: false });
  });
});
