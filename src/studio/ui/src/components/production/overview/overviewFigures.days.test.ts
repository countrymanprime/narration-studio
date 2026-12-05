// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { calcOf } from '../../schedule/calcOf.testkit';
import { daysText } from '../../schedule/dates';
import { kpiTiles } from './overviewFigures';

// The days to the due date read the same on Production's Due tile and on the Schedule (daysText): "3 days left", "today", "6 days overdue".
const today = new Date(2026, 9, 1);
const dueTile = (daysLeft: number) => {
  const tiles = kpiTiles({
    k: calcOf({ daysLeft, verdict: 'ok' }),
    today,
    book: { finishedHours: 10, recordedHours: 0, words: { total: 1, delivered: 0, proofed: 0, edited: 0, recorded: 0 }, wph: 9300 },
    due: new Date(2026, 9, 1 + daysLeft),
    openPickups: 0,
    pickupMinutes: { ok: false, reason: 'x' },
    delivery: { ok: false, reason: 'x' },
  });
  return tiles.find((tile) => tile.key === 'due')!;
};
const hint = (daysLeft: number): string => dueTile(daysLeft).hint ?? '';

describe('the Due tile counts the days like the Schedule', () => {
  it.each([3, 0, -1, -6])('reads %s days as daysText does', (daysLeft) => {
    expect(hint(daysLeft)).toMatch(new RegExp(`^${daysText(daysLeft)} · `));
  });
  it('says today at 0 days and overdue after, never "0 days" or "past"', () => {
    expect(hint(0)).toMatch(/^today · /);
    expect(hint(-6)).toMatch(/^6 days overdue · /);
    expect(hint(0)).not.toMatch(/0 days|past/);
  });
  it('lets the date wrap in a narrow tile, so a year is never cut ("Dec 31, 202")', () => {
    expect(dueTile(30).wrapValue).toBe(true);
  });
});
