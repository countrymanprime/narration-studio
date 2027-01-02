import { describe, expect, it } from 'vitest';
import { coverOf, MIN_FREE_WIDTH } from './useDrawerCover';

describe('coverOf', () => {
  it('is what the drawer lies over on the right', () => {
    expect(coverOf({ left: 80, right: 930 }, 576)).toBe(354);
  });

  it('is nothing for a drawer beside the element', () => {
    expect(coverOf({ left: 80, right: 1050 }, 1072)).toBe(0);
  });

  it('is nothing where the part left free is too narrow to hold a bar', () => {
    expect(coverOf({ left: 16, right: 300 }, 16 + MIN_FREE_WIDTH - 1)).toBe(0);
    expect(coverOf({ left: 16, right: 300 }, 16 + MIN_FREE_WIDTH)).toBe(300 - 16 - MIN_FREE_WIDTH);
  });
});
