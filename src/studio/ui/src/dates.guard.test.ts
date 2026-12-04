// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { kpiTiles } from './components/production/overview/overviewFigures';
import { fmtDY } from './components/schedule/dates';
import { calc, milestoneStatus, scheduleChapters } from './components/schedule/progress';

// Class guard: every due or estimate date on Production and the Schedule is printed through `fmtDY` (`schedule/dates.ts`), which adds the year when it is not the year
// of the day the page reads from, so a due date of Jan 11 read on Dec 28 says "Jan 11, 2027" everywhere and never "Jan 11" in one place and the year in another.
// `fmtD` as a name (a call, a reference like `.map(fmtD)`, an import alias) is not allowed in these two folders except in the chart's drawing (its due and done labels and its axis ticks: short labels on a scale
// that carry no year; the year is on the text surfaces and in the chart's spoken summary). The chart's spoken summary goes through `fmtDY` like every other date.
const SRC = __dirname;
function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (/\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name)) yield path;
  }
}
const files = [...sources(join(SRC, 'components'))]
  .map((path) => relative(SRC, path).split(sep).join('/'))
  .filter((file) => /^components\/(production|schedule)\//.test(file) && file !== 'components/schedule/dates.ts');
const BARE = /\bfmtD\b(?!Y)/g;
const AXIS_TICK_FILE = 'components/production/overview/ProgressChart.tsx';

const uses = (text: string): number => text.match(BARE)?.length ?? 0;

describe('Production and the Schedule print every due and estimate date through fmtDY', () => {
  it('sees a call, a reference and an alias', () => {
    expect(uses('fmtD(d)')).toBe(1);
    expect(uses('dates.map(fmtD)')).toBe(1);
    expect(uses("import { fmtD as short } from './dates';")).toBe(1);
    expect(uses('fmtDY(d, today)')).toBe(0);
  });

  it('names fmtD nowhere but the chart’s drawing: the import, the due and done labels and the axis tick', () => {
    expect(files.length).toBeGreaterThan(40);
    const offenders = files.filter((file) => file !== AXIS_TICK_FILE && uses(readFileSync(join(SRC, file), 'utf8')) > 0);
    expect(offenders, 'print dates with fmtDY(date, today)').toEqual([]);
    // In the chart: the import, the due label, the done label and the axis tick, nothing else (a label on the drawing is short, with no year).
    expect(uses(readFileSync(join(SRC, AXIS_TICK_FILE), 'utf8'))).toBe(4);
  });

  it('formats no date by hand: toLocaleDateString only in the chart’s month-and-year tick', () => {
    // chapterRemovalText.ts prints the day a chapter's kind was changed: a past event, not a due or estimate date.
    const offenders = files.filter(
      (file) =>
        file !== AXIS_TICK_FILE && file !== 'components/production/chapterRemovalText.ts' && /toLocaleDateString/.test(readFileSync(join(SRC, file), 'utf8')),
    );
    expect(offenders, 'print dates with fmtDY(date, today)').toEqual([]);
    expect(readFileSync(join(SRC, AXIS_TICK_FILE), 'utf8').match(/toLocaleDateString/g)).toHaveLength(1);
  });

  describe('read on Dec 28, 2026', () => {
    const today = new Date(2026, 11, 28);
    const due = new Date(2027, 0, 11);
    const chapters = scheduleChapters([{ status: 'not_started', wordCount: 9300 * 40, contentKind: 'narration' }]);

    it('says the year on the Due tile and on a milestone estimate that lands in the new year', () => {
      const k = calc(chapters, today, due, 0);
      const tiles = kpiTiles({
        k,
        today,
        book: { finishedHours: 40, recordedHours: 0, words: { total: 1, delivered: 0, proofed: 0, edited: 0, recorded: 0 }, wph: 9300 },
        due,
        openPickups: 0,
        pickupMinutes: { ok: false, reason: 'x' },
        delivery: { ok: false, reason: 'x' },
      });
      expect(tiles.find((tile) => tile.key === 'due')!.value).toBe('Jan 11, 2027');
      const milestone = milestoneStatus({ dueDate: '2027-01-11', measure: 'all', done: false }, chapters, today);
      expect(fmtDY(k.finish, today)).toMatch(/, 2027$/);
      expect(milestone.sentence).toContain(`Estimated ${fmtDY(k.finish, today)}`);
    });
  });
});
