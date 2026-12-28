// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { backToPickups, pickupToReturnTo, rememberPickupLeft, rememberSessionLeft } from './pickupReturn';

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

describe('a Booth opened straight from Pickups is left by going Back (#4386)', () => {
  it('only on the entry right after the one Pickups was left from, in the same project, and once until it lands', () => {
    const back = vi.fn();
    window.history.replaceState({ idx: 3 }, '');
    rememberPickupLeft('you:1', 'all', '/book');
    expect(backToPickups(back, '/book')).toBe(false);
    window.history.replaceState({ idx: 4 }, '');
    expect(backToPickups(back, '/other')).toBe(false);
    expect(backToPickups(back, '/book')).toBe(true);
    // A second Escape before the first Back has landed asks for no second one.
    expect(backToPickups(back, '/book')).toBe(true);
    expect(back).toHaveBeenCalledTimes(1);
    // Opened again from the same entry, it goes back again.
    window.history.replaceState({ idx: 3 }, '');
    rememberPickupLeft('you:1', 'all', '/book');
    window.history.replaceState({ idx: 4 }, '');
    expect(backToPickups(back, '/book')).toBe(true);
    expect(back).toHaveBeenCalledTimes(2);
    // Once a Back has landed, Forward to the Booth and out again goes back again.
    window.history.replaceState({ idx: 3 }, '');
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.history.replaceState({ idx: 4 }, '');
    expect(backToPickups(back, '/book')).toBe(true);
    expect(back).toHaveBeenCalledTimes(3);
  });
});
