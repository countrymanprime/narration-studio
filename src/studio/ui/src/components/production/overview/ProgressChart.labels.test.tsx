// @vitest-environment jsdom
// The chart's labels sit clear of its lines and inside the card (follow-up to #1896; issue 1942).
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../../schedule/dates';
import { calc } from '../../schedule/progress';
import { labelRect } from './chartLabels';
import { ProgressChart } from './ProgressChart';
import { MID_BOOK, STORY_TODAY, overviewFor } from './overviewFixtures';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The card's width: the sweep runs on a wide card, where a clear side exists, and the cramped 280 px one keeps every label inside. */
const atWidth = (px: number) => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(px);

const draw = (due: Date | null, recordedHours = 0.1) => {
  const o = overviewFor(MID_BOOK, due);
  return render(<ProgressChart k={o.k} wph={9300} start={addDays(o.start, -14)} today={STORY_TODAY} due={due} recordedHours={recordedHours} />);
};

const rectOf = (t: Element) =>
  labelRect(
    { x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')), anchor: t.getAttribute('text-anchor') === 'end' ? 'end' : 'start' },
    t.textContent ?? '',
  );

const labelled = (c: HTMLElement, re: RegExp) => [...c.querySelectorAll('text')].find((t) => re.test(t.textContent ?? ''))!;

const DUES: Array<[string, Date]> = [
  ['today', STORY_TODAY],
  ['tomorrow', addDays(STORY_TODAY, 1)],
  ['in a week', addDays(STORY_TODAY, 7)],
  ['in two months', addDays(STORY_TODAY, 60)],
  ['at the end of the plan year 9999', new Date(9999, 11, 31)],
  ['long past', addDays(STORY_TODAY, -40)],
];

describe('ProgressChart labels clear the lines', () => {
  for (const [name, due] of DUES) {
    it(`never crosses the due line with "today" or "done" when the due date is ${name}`, () => {
      atWidth(520);
      const { container } = draw(due);
      const dueX = Number(container.querySelector('[data-line="due"]')!.getAttribute('x1'));
      for (const re of [/^today$/, /^done /]) {
        const r = rectOf(labelled(container, re));
        const crossed = r.x1 <= dueX && dueX <= r.x2;
        // A due line on the dot itself can only be passed by the label starting beside it; it is never inside the text.
        expect(crossed, `${re} spans the due line at x=${dueX}: ${r.x1}..${r.x2}`).toBe(false);
      }
    });

    it(`keeps every label inside the card when the due date is ${name}`, () => {
      const { container } = draw(due);
      const width = Number(container.querySelector('svg')!.getAttribute('width'));
      for (const re of [/^today$/, /^done /, /^due /]) {
        const r = rectOf(labelled(container, re));
        expect(r.x1, String(re)).toBeGreaterThanOrEqual(0);
        expect(r.x2, String(re)).toBeLessThanOrEqual(width);
      }
    });
  }
});

describe('ProgressChart labels and the plan and estimate lines', () => {
  const segment = (el: Element) => ({
    x1: Number(el.getAttribute('x1')),
    y1: Number(el.getAttribute('y1')),
    x2: Number(el.getAttribute('x2')),
    y2: Number(el.getAttribute('y2')),
  });
  for (const [name, due] of DUES) {
    it(`leaves the plan and estimate lines clear of today and done when the due date is ${name}`, () => {
      atWidth(520);
      const { container } = draw(due);
      const lines = ['plan', 'projection']
        .map((l) => container.querySelector(`[data-line="${l}"]`))
        .filter((e): e is Element => e !== null)
        .map(segment);
      for (const re of [/^today$/, /^done /]) {
        const r = rectOf(labelled(container, re));
        for (const l of lines) {
          // Sample the line: none of it may fall inside the label's box.
          for (let t = 0; t <= 1; t += 0.002) {
            const px = l.x1 + (l.x2 - l.x1) * t;
            const py = l.y1 + (l.y2 - l.y1) * t;
            expect(px >= r.x1 && px <= r.x2 && py >= r.y1 && py <= r.y2, `${re} at ${px},${py}`).toBe(false);
          }
        }
      }
    });
  }
});

describe('ProgressChart today label', () => {
  it('never sits on the dot, even when both sides of it are crossed', () => {
    const { container } = draw(addDays(STORY_TODAY, 1));
    const dot = container.querySelector('[data-marker="today"]')!;
    const [cx, cy] = [Number(dot.getAttribute('cx')), Number(dot.getAttribute('cy'))];
    const r = rectOf(labelled(container, /^today$/));
    const onDot = r.x1 <= cx + 6 && r.x2 >= cx - 6 && r.y1 <= cy + 6 && r.y2 >= cy - 6;
    expect(onDot).toBe(false);
  });
});

describe('ProgressChart date axis', () => {
  it('keeps the last date label whole: it ends at the right edge instead of being cut off', () => {
    const { container } = draw(addDays(STORY_TODAY, 20));
    const width = Number(container.querySelector('svg')!.getAttribute('width'));
    const ticks = [...container.querySelectorAll('text')].filter(
      (t) => /^[A-Z][a-z]{2} \d{1,2}$/.test(t.textContent ?? '') && Number(t.getAttribute('y')) > 150,
    );
    expect(ticks.length).toBeGreaterThan(1);
    for (const t of ticks) {
      const x = Number(t.getAttribute('x'));
      const w = (t.textContent ?? '').length * 6.6;
      const left = t.getAttribute('text-anchor') === 'end' ? x - w : x - w / 2;
      const right = t.getAttribute('text-anchor') === 'end' ? x : x + w / 2;
      expect(left, t.textContent!).toBeGreaterThanOrEqual(0);
      expect(right, t.textContent!).toBeLessThanOrEqual(width);
    }
  });
});

describe('ProgressChart dates years away', () => {
  it('names the year of a due date in another year, and the axis names months and years over a long span', () => {
    atWidth(520);
    const { container } = draw(new Date(2031, 5, 15));
    expect(labelled(container, /^due /).textContent).toBe('due Jun 15, 2031');
    const ticks = [...container.querySelectorAll('text')].filter((t) => /^[A-Z][a-z]{2} \d{4}$/.test(t.textContent ?? ''));
    expect(ticks.length).toBeGreaterThan(2);
    expect(new Set(ticks.map((t) => t.textContent)).size).toBe(ticks.length);
  });

  it('keeps the day-and-month axis for a plan of a few weeks', () => {
    const { container } = draw(addDays(STORY_TODAY, 20));
    expect(labelled(container, /^due /).textContent).toMatch(/^due [A-Z][a-z]{2} \d{1,2}$/);
  });
});

describe('ProgressChart labels with a year', () => {
  const bigBook = [{ status: 'not_started' as const, words: 300_000, kind: 'narration' as const }];
  const drawBig = (px: number) => {
    atWidth(px);
    const due = new Date(2027, 5, 1);
    const start = addDays(STORY_TODAY, -14);
    return render(<ProgressChart k={calc(bigBook, STORY_TODAY, due, 0)} wph={9300} start={start} today={STORY_TODAY} due={due} recordedHours={21} />);
  };

  it('year-suffixed due and done labels do not overlap at width 280 to 340', () => {
    for (const px of [280, 300, 320, 340]) {
      const { container, unmount } = drawBig(px);
      const due = rectOf(labelled(container, /^due /));
      const done = rectOf(labelled(container, /^done/));
      const apart = done.x2 <= due.x1 || done.x1 >= due.x2 || done.y2 <= due.y1 || done.y1 >= due.y2;
      expect(apart, `at ${px}px: due ${due.x1}..${due.x2}, done ${done.x1}..${done.x2}`).toBe(true);
      unmount();
    }
  });
});

describe('ProgressChart for a finished book and an absurd one', () => {
  it('says done, with no estimate, when the book is finished', () => {
    const done = [{ status: 'finalized' as const, words: 9300 * 3, kind: 'narration' as const }];
    const { container } = render(
      <ProgressChart k={calc(done, STORY_TODAY, null, 0)} wph={9300} start={STORY_TODAY} today={STORY_TODAY} due={null} recordedHours={3} />,
    );
    expect(labelled(container, /^done/).textContent).toBe('done');
    expect(container.textContent).not.toMatch(/\(est\.\)/);
    expect(container.textContent).toContain('The book is finished.');
  });

  it('draws no NaN attribute and no Invalid Date for a book of 1e12 words', () => {
    const huge = [{ status: 'not_started' as const, words: 1e12, kind: 'narration' as const }];
    const due = addDays(STORY_TODAY, 30);
    const { container } = render(
      <ProgressChart k={calc(huge, STORY_TODAY, due, 0)} wph={9300} start={STORY_TODAY} today={STORY_TODAY} due={due} recordedHours={0} />,
    );
    expect(container.innerHTML).not.toMatch(/NaN|Invalid Date/);
  });
});
