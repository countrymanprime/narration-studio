// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { pickupToReturnTo, rememberPickupLeft, rememberSessionLeft } from './pickupReturn';

afterEach(() => window.history.replaceState(null, ''));

describe('the way back from the Booth is the project’s own (#4099)', () => {
  it('returns what was left to the entry it was left from, in the project it was left in', () => {
    rememberPickupLeft('p1', 'chapter-3', 'C:/Projects/A');
    expect(pickupToReturnTo('C:\\Projects\\A\\')).toMatchObject({ kind: 'line', id: 'p1', scope: 'chapter-3' });
  });

  it('is nothing for another project: a Back onto the entry after a project change neither scopes that page nor is kept for it', () => {
    rememberPickupLeft('p1', 'chapter-3', 'C:/Projects/A');
    expect(pickupToReturnTo('C:/Projects/B')).toBeNull();
    rememberSessionLeft('chapter-4', 'C:/Projects/A');
    expect(pickupToReturnTo('C:/Projects/B')).toBeNull();
    expect(pickupToReturnTo('C:/Projects/A')).toMatchObject({ kind: 'session', scope: 'chapter-4' });
  });
});
