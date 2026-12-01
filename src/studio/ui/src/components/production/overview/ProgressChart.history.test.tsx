// @vitest-environment jsdom
// The chart's history line, a fully recorded book, the labels at every width and the axis for a long book.
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { addDays } from '../../schedule/dates';
import { calc, scheduleChapters } from '../../schedule/progress';
import { labelRect, overlaps, textWidth, type Placement, type Rect } from './chartLabels';
import { ProgressChart } from './ProgressChart';
import { STORY_TODAY } from './overviewFixtures';

afterEach(() => {
  cleanup();
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
});

const WPH = 9300;
const book = (hours: number, status: 'recording' | 'editing', percent = 40) =>
  scheduleChapters([
    {
      id: 'c1',
      status,
      wordCount: hours * WPH,
      contentKind: 'narration' as const,
      recordedSeconds: 4000,
      recordedThrough: { paragraphId: 'p', word: 1, percent, complete: false, source: 'booth' as const, confident: true },
    },
  ]);

const drawBook = (opts: {
  hours: number;
  recorded: number;
  log: Array<[number, number]>;
  status?: 'recording' | 'editing';
  due?: Date | null;
  width?: number;
  recFinishDays?: number;
}) => {
  if (opts.width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => opts.width });
  const chapters = book(opts.hours, opts.status ?? 'recording');
  const k = calc(chapters, STORY_TODAY, null, 0, WPH);
  const kk = opts.recFinishDays === undefined ? k : { ...k, recFinish: addDays(STORY_TODAY, opts.recFinishDays) };
  return render(
    <ProgressChart
      k={kk}
      wph={WPH}
      start={addDays(STORY_TODAY, -30)}
      today={STORY_TODAY}
      due={opts.due === undefined ? addDays(STORY_TODAY, 20) : opts.due}
      recordedHours={opts.recorded}
      series={{ ok: true, value: opts.log }}
    />,
  );
};
const pts = (c: HTMLElement): Array<[number, number]> =>
  (c.querySelector('[data-line="actual"]')?.getAttribute('points') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((q) => [Number(q.split(',')[0]), Number(q.split(',')[1])]);

describe('the history line is the take log scaled to today’s point', () => {
  it('a log that plateaus does not make the book look fully recorded early: it keeps its shape and ends on the point', () => {
    const { container } = drawBook({
      hours: 3,
      recorded: 1.2,
      log: [
        [0, 0],
        [5, 4],
        [10, 5],
      ],
    });
    const line = pts(container);
    const dotY = Number(container.querySelector('[data-marker="today"]')!.getAttribute('cy'));
    // Three history days then today; the shape of the log (0, 4, 5) is kept in proportion and the last history day is at the point's height.
    expect(line).toHaveLength(4);
    expect(line[2]![1]).toBeCloseTo(dotY);
    expect(line[1]![1]).toBeGreaterThan(line[2]![1]);
    expect(line[0]![1]).toBeGreaterThan(line[1]![1]);
    for (const [, y] of line) expect(y).toBeGreaterThanOrEqual(dotY - 1e-6);
  });

  it('a realistic log rises on every day the log rises', () => {
    const { container } = drawBook({
      hours: 20,
      recorded: 6,
      log: [
        [0, 0],
        [3, 1],
        [6, 2.5],
        [9, 4],
        [12, 6.5],
        [15, 7.5],
      ],
    });
    const ys = pts(container).map(([, y]) => y);
    for (let i = 1; i < ys.length; i += 1) expect(ys[i]!).toBeLessThan(ys[i - 1]! + 1e-9);
    // Every history day is a distinct height; only the last history day and today share one (the line is scaled to end on the point).
    expect(new Set(ys.map((y) => y.toFixed(3))).size).toBe(ys.length - 1);
  });

  it('a log whose last total is 0 draws nothing, and retakes still never rise above the point', () => {
    expect(
      drawBook({
        hours: 3,
        recorded: 1.2,
        log: [
          [0, 0],
          [5, 0],
          [10, 0],
        ],
      }).container.querySelector('[data-line="actual"]'),
    ).toBeNull();
    cleanup();
    const { container } = drawBook({
      hours: 3,
      recorded: 1.2,
      log: [
        [0, 0],
        [3, 3],
        [6, 6],
        [9, 8],
      ],
    });
    const dotY = Number(container.querySelector('[data-marker="today"]')!.getAttribute('cy'));
    for (const [, y] of pts(container)) expect(y).toBeGreaterThanOrEqual(dotY - 1e-6);
  });
});

describe('a fully recorded book', () => {
  it('says all recorded with no estimate and draws no projection', () => {
    const { container } = drawBook({
      hours: 3,
      recorded: 3,
      log: [
        [0, 0],
        [5, 3],
      ],
      status: 'editing',
    });
    expect(container.textContent).toContain('all recorded');
    expect(container.textContent).not.toContain('(est.)');
    expect(container.textContent).not.toContain('recorded by');
    expect(container.querySelector('[data-line="projection"]')).toBeNull();
    expect(container.querySelector('.sr-only')!.textContent).toContain('All recorded.');
    expect(container.querySelector('.sr-only')!.textContent).not.toContain('estimated for');
  });
});

describe('no two chart labels overlap', () => {
  const rectOf = (t: SVGTextElement): Rect => {
    const p: Placement = {
      x: Number(t.getAttribute('x')),
      y: Number(t.getAttribute('y')),
      anchor: (t.getAttribute('text-anchor') ?? 'start') as Placement['anchor'],
    };
    return labelRect(p, t.textContent ?? '');
  };
  const chartLabels = (c: HTMLElement): SVGTextElement[] =>
    [...c.querySelectorAll<SVGTextElement>('svg text')].filter((t) => /^(today|due |recorded|all recorded)/.test(t.textContent ?? ''));

  it.each([294, 326, 390, 800, 1440])('at %i px wide, with the all-recorded date one day after the due date and for a 105 h book', (width) => {
    for (const opts of [
      {
        hours: 3,
        recorded: 1.2,
        log: [
          [0, 0],
          [5, 1],
        ] as Array<[number, number]>,
        due: addDays(STORY_TODAY, 20),
        recFinishDays: 21,
      },
      {
        hours: 3,
        recorded: 1.2,
        log: [
          [0, 0],
          [5, 1],
        ] as Array<[number, number]>,
        due: addDays(STORY_TODAY, 400),
        recFinishDays: 401,
      },
      {
        hours: 105,
        recorded: 40,
        log: [
          [0, 0],
          [5, 30],
        ] as Array<[number, number]>,
        due: addDays(STORY_TODAY, 10),
        recFinishDays: 11,
      },
    ]) {
      const { container, unmount } = drawBook({ ...opts, width });
      const rects = chartLabels(container).map(rectOf);
      expect(rects.length).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < rects.length; i += 1)
        for (let j = i + 1; j < rects.length; j += 1) expect(overlaps(rects[i]!, rects[j]!), `${width} px, labels ${i} and ${j}`).toBe(false);
      unmount();
    }
    expect(textWidth('x')).toBeGreaterThan(0);
  });
});

describe('the y axis fits its labels', () => {
  it('starts every axis label at x >= 0 for a 105 h book', () => {
    const { container } = drawBook({
      hours: 105,
      recorded: 40,
      log: [
        [0, 0],
        [5, 30],
      ],
      width: 390,
    });
    const axis = [...container.querySelectorAll<SVGTextElement>('svg text')].filter((t) => /^\d+h$/.test(t.textContent ?? ''));
    expect(axis.length).toBeGreaterThan(2);
    for (const t of axis) expect(Number(t.getAttribute('x')) - textWidth(t.textContent ?? ''), t.textContent ?? '').toBeGreaterThanOrEqual(0);
  });
});

describe('the date axis over New Year', () => {
  it('names the year on the first tick of the new year and on no other tick', () => {
    const { container } = drawBook({
      hours: 3,
      recorded: 1.2,
      log: [
        [0, 0],
        [5, 1],
      ],
      due: addDays(STORY_TODAY, 120),
      recFinishDays: 121,
      width: 800,
    });
    const ticks = [...container.querySelectorAll<SVGTextElement>('svg text')]
      .map((t) => t.textContent ?? '')
      .filter((t) => /^[A-Z][a-z]{2} \d{1,2}(, \d{4})?$/.test(t) && !t.startsWith('due'));
    const withYear = ticks.filter((t) => /, \d{4}$/.test(t));
    expect(withYear).toHaveLength(1);
    expect(withYear[0]).toMatch(/^Jan \d{1,2}, 2027$/);
  });
});
