// @vitest-environment jsdom
// One layout for the chart's labels: none crosses a gridline, the due, plan or projection line or a leader, none overlaps another label, the date ticks never touch, and the y axis fits its labels.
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
type Scene = { name: string; hours: number; recorded: number; status: 'recording' | 'editing'; dueDays: number | null; today?: Date };
const SCENES: Scene[] = [
  { name: 'mid-book', hours: 3, recorded: 1.2, status: 'recording', dueDays: 40 },
  { name: 'at-risk', hours: 3, recorded: 0.5, status: 'recording', dueDays: 5 },
  { name: 'due a day before the all-recorded date', hours: 30, recorded: 4, status: 'recording', dueDays: 12 },
  { name: 'a 105 h book', hours: 105, recorded: 40, status: 'recording', dueDays: 60 },
  { name: 'a fully recorded 105 h book', hours: 105, recorded: 105, status: 'editing', dueDays: 30 },
  { name: 'year end', hours: 40, recorded: 2, status: 'recording', dueDays: 14, today: new Date(2026, 11, 28) },
];
const WIDTHS = [294, 326, 390, 800, 1100, 1440];

const draw = (scene: Scene, width: number) => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
  const today = scene.today ?? STORY_TODAY;
  const chapters = scheduleChapters([
    {
      id: 'c1',
      status: scene.status,
      wordCount: scene.hours * WPH,
      contentKind: 'narration' as const,
      recordedSeconds: 4000,
      recordedThrough: {
        paragraphId: 'p',
        word: 1,
        percent: Math.round((scene.recorded / scene.hours) * 100),
        complete: false,
        source: 'booth' as const,
        confident: true,
      },
    },
  ]);
  const k = calc(chapters, today, null, 0, WPH);
  return render(
    <ProgressChart
      k={k}
      wph={WPH}
      start={addDays(today, -30)}
      today={today}
      due={scene.dueDays === null ? null : addDays(today, scene.dueDays)}
      recordedHours={scene.recorded}
    />,
  );
};

const labelRects = (svg: Element): Rect[] =>
  [...svg.querySelectorAll<SVGTextElement>('text')]
    .filter((t) =>
      /^(today|due |done |recorded by |all recorded|[A-Z][a-z]{2} \d{1,2}, \d{4} \(est\.\)|[A-Z][a-z]{2} \d{1,2} \(est\.\))/.test(t.textContent ?? ''),
    )
    .map((t) =>
      labelRect(
        { x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')), anchor: (t.getAttribute('text-anchor') ?? 'start') as Placement['anchor'] },
        t.textContent ?? '',
      ),
    );

const segments = (svg: Element): Array<{ x1: number; y1: number; x2: number; y2: number }> =>
  [...svg.querySelectorAll('line')].map((l) => ({
    x1: Number(l.getAttribute('x1')),
    y1: Number(l.getAttribute('y1')),
    x2: Number(l.getAttribute('x2')),
    y2: Number(l.getAttribute('y2')),
  }));

/** Whether a segment passes through a rectangle shrunk by one px (so a leader that ends on its label's edge is not a crossing). */
const crossesRect = (s: { x1: number; y1: number; x2: number; y2: number }, r: Rect): boolean => {
  const box = { x1: r.x1 + 1, x2: r.x2 - 1, y1: r.y1 + 1, y2: r.y2 - 1 };
  let t0 = 0;
  let t1 = 1;
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  for (const [p, q] of [
    [-dx, s.x1 - box.x1],
    [dx, box.x2 - s.x1],
    [-dy, s.y1 - box.y1],
    [dy, box.y2 - s.y1],
  ] as Array<[number, number]>) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return true;
};

describe('the chart labels sit clear of everything', () => {
  for (const scene of SCENES) {
    it.each(WIDTHS)(`${scene.name}: at %i px no label touches a line, a leader or another label`, (width) => {
      const { container, unmount } = draw(scene, width);
      const svg = container.querySelector('svg[viewBox]')!;
      const labels = labelRects(svg);
      const lines = segments(svg);
      expect(labels.length).toBeGreaterThanOrEqual(1);
      for (const [i, label] of labels.entries()) {
        for (const line of lines)
          expect(crossesRect(line, label), `label ${i} ${JSON.stringify(label)} crossed by ${JSON.stringify(line)} at ${width} px`).toBe(false);
        for (const [j, other] of labels.entries()) if (j > i) expect(overlaps(label, other), `labels ${i} and ${j} at ${width} px`).toBe(false);
      }
      unmount();
    });

    it.each(WIDTHS)(`${scene.name}: at %i px the date ticks do not touch and the axis labels fit`, (width) => {
      const { container, unmount } = draw(scene, width);
      const svg = container.querySelector('svg[viewBox]')!;
      const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number);
      const texts = [...svg.querySelectorAll<SVGTextElement>('text')];
      const ticks = texts
        .filter((t) => Number(t.getAttribute('y')) === h! - 8)
        .map((t) => {
          const text = t.textContent ?? '';
          const x = Number(t.getAttribute('x'));
          const anchor = t.getAttribute('text-anchor');
          const wide = text.length * 6.6;
          return anchor === 'end' ? { x1: x - wide, x2: x } : { x1: x - wide / 2, x2: x + wide / 2 };
        })
        .sort((a, b) => a.x1 - b.x1);
      for (let i = 1; i < ticks.length; i += 1) expect(ticks[i]!.x1 - ticks[i - 1]!.x2, `ticks ${i - 1} and ${i} at ${width} px`).toBeGreaterThanOrEqual(8);
      expect(ticks.at(-1)!.x2).toBeLessThanOrEqual(w! + 1e-6);
      for (const t of texts.filter((t) => /^\d+h$/.test(t.textContent ?? ''))) {
        expect(Number(t.getAttribute('x')) - textWidth(t.textContent ?? ''), `axis label ${t.textContent} at ${width} px`).toBeGreaterThanOrEqual(0);
      }
      unmount();
    });
  }
});

describe('the date axis over New Year', () => {
  it('names the year on the first tick of the new year and on no other tick', () => {
    const { container } = draw({ name: 'across the year', hours: 3, recorded: 1.2, status: 'recording', dueDays: 120 }, 800);
    const ticks = [...container.querySelectorAll<SVGTextElement>('svg text')]
      .map((t) => t.textContent ?? '')
      .filter((t) => /^[A-Z][a-z]{2} \d{1,2}(, \d{4})?$/.test(t));
    const withYear = ticks.filter((t) => /, \d{4}$/.test(t));
    expect(withYear).toHaveLength(1);
    expect(withYear[0]).toMatch(/^Jan \d{1,2}, 2027$/);
  });
});

describe('a fully recorded book', () => {
  it('says all recorded with no estimate beside it and draws no projection', () => {
    const { container } = draw(SCENES[4]!, 800);
    expect(container.textContent).toContain('all recorded');
    expect(container.textContent).not.toContain('recorded by');
    expect(container.querySelector('[data-line="projection"]')).toBeNull();
    expect(container.querySelector('.sr-only')!.textContent).toContain('All recorded.');
  });
});
