// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ROWS } from '../registry/rows';
import { ANCHOR_TARGETS, SETTINGS_HASHES } from './anchors';

describe('the Shortcuts anchor (Show all shortcuts in the sheet goes to /settings#shortcuts)', () => {
  it('reads #shortcuts as the Shortcuts target, which is the keys.map row of its own category', () => {
    expect(SETTINGS_HASHES['#shortcuts']).toBe('Shortcuts');
    const target = ANCHOR_TARGETS.Shortcuts;
    expect(target).toEqual({ cat: 'appearance', row: 'keys.map' });
    const row = ROWS.find((candidate) => candidate.id === target.row);
    expect(row?.cat).toBe(target.cat);
  });
});
