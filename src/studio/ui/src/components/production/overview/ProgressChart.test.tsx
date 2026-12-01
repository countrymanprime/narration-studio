// @vitest-environment jsdom
// The chart with and without a due date (alignment audit XSH-16, XSH-18).
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { spokenMarked } from '../../../clock';
import { addDays, fmtDY, hm } from '../../schedule/dates';
import { calc, milestoneStatus, recordedHoursOf, scheduleChapters } from '../../schedule/progress';
import { ProgressChart } from './ProgressChart';
import { FINISHED, MID_BOOK, NOTHING_RECORDED, NO_TAKE_LOG, STORY_TODAY, overviewFor } from './overviewFixtures';

afterEach(cleanup);

const draw = (due: Date | null, log?: typeof NO_TAKE_LOG) => {
  const o = overviewFor(MID_BOOK, undefined, log);
  return render(<ProgressChart k={o.k} wph={9300} start={o.start} today={STORY_TODAY} due={due} recordedHours={o.recordedHours} series={o.series} />);
};

describe('ProgressChart', () => {
  it('says in a "?" what draws the plan line when there is no due date, and draws no caption for it', async () => {
    const { container } = draw(null);
    expect(container.querySelector('[data-line="plan"]')).toBeNull();
    expect(container.querySelector('[data-chart-note]')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'About the plan line' }));
    expect(await screen.findByText('Set a due date to see the plan line.')).toBeTruthy();
  });

  it('says the recorded hours with hours and minutes, spelled out, so recorded and Recording left read from one figure', () => {
    const { container } = draw(overviewFor(MID_BOOK).kpi.due);
    const sentence = container.querySelector('.sr-only')!.textContent ?? '';
    expect(sentence).toContain('Recorded so far: 3 hours 30 minutes of the book’s 5 hours of finished audio.');
    expect(sentence).not.toMatch(/\d\.\d of \d\.\d finished hours/);
  });

  it('reads for a singular or tiny figure too, with no verb to disagree', () => {
    const o = overviewFor(MID_BOOK);
    for (const [hours, spoken] of [
      [1 / 60, 'Recorded so far: 1 minute of'],
      [0.001, 'Recorded so far: less than a minute of'],
      [1, 'Recorded so far: 1 hour of'],
    ] as const) {
      const { container, unmount } = render(
        <ProgressChart k={o.k} wph={9300} start={o.start} today={STORY_TODAY} due={null} recordedHours={hours} series={o.series} />,
      );
      expect(container.querySelector('.sr-only')!.textContent).toContain(spoken);
      expect(container.querySelector('.sr-only')!.textContent).not.toMatch(/\bare recorded\b/);
      unmount();
    }
  });

  // Retakes: three chapters of 9,300 words at host 40% (1.2 of 3 finished hours recorded), a take log of 3, 6 and 8 hours over the days before today (or 2.5 h in total, "mild").
  const retakes = (logHours: number[], extra: Array<[number, number]> = []) => {
    const chapters = scheduleChapters(
      [0, 1, 2].map((i) => ({
        id: `c${i}`,
        status: 'recording' as const,
        wordCount: 9300,
        contentKind: 'narration' as const,
        recordedSeconds: 4000,
        recordedThrough: { paragraphId: 'p', word: 1, percent: 40, complete: false, source: 'booth' as const, confident: true },
      })),
    );
    const k = calc(chapters, STORY_TODAY, null, 0, 9300);
    const series = { ok: true as const, value: [[0, 0] as [number, number], ...logHours.map((h, i): [number, number] => [3 + i * 3, h]), ...extra] };
    const recordedHours = recordedHoursOf(chapters, 9300);
    const view = render(
      <ProgressChart
        k={k}
        wph={9300}
        start={addDays(STORY_TODAY, -30)}
        today={STORY_TODAY}
        due={addDays(STORY_TODAY, 20)}
        recordedHours={recordedHours}
        series={series}
      />,
    );
    return { ...view, recordedHours };
  };
  /** Every drawn coordinate of the chart lies inside the plot area of its svg. */
  const expectInsidePlot = (container: HTMLElement) => {
    const svg = container.querySelector('svg[viewBox]')!;
    const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const inside = (x: number, y: number) => {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(w! + 1e-6);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(h! + 1e-6);
    };
    for (const c of svg.querySelectorAll('circle')) inside(Number(c.getAttribute('cx')), Number(c.getAttribute('cy')));
    for (const l of svg.querySelectorAll('line[data-line]')) {
      inside(Number(l.getAttribute('x1')), Number(l.getAttribute('y1')));
      inside(Number(l.getAttribute('x2')), Number(l.getAttribute('y2')));
    }
    for (const p of svg.querySelectorAll('polyline'))
      for (const pair of (p.getAttribute('points') ?? '').split(' ')) inside(Number(pair.split(',')[0]), Number(pair.split(',')[1]));
  };

  const points = (container: HTMLElement, selector: string): Array<[number, number]> =>
    (container.querySelector(selector)?.getAttribute('points') ?? '')
      .split(' ')
      .filter(Boolean)
      .map((q) => [Number(q.split(',')[0]), Number(q.split(',')[1])]);

  it("today's point is the printed recorded figure and every point stays inside the plot when the take log exceeds the book (retakes)", () => {
    for (const log of [[3, 6, 8], [2.5]]) {
      const { container, recordedHours, unmount } = retakes(log);
      expectInsidePlot(container);
      // The dot stands at the printed recorded figure (the spoken sentence) and the projection starts there at the dot's x; it never descends.
      expect(container.querySelector('.sr-only')!.textContent).toContain(`Recorded so far: ${spokenMarked(hm(recordedHours))}`);
      const dot = container.querySelector('[data-marker="today"]')!;
      const dotY = Number(dot.getAttribute('cy'));
      const projection = container.querySelector('[data-line="projection"]')!;
      expect(Number(projection.getAttribute('x1'))).toBeCloseTo(Number(dot.getAttribute('cx')));
      expect(Number(projection.getAttribute('y1'))).toBeCloseTo(dotY);
      expect(Number(projection.getAttribute('y2'))).toBeLessThanOrEqual(dotY + 1e-6);
      unmount();
    }
  });

  it('the history line never ends above today’s recorded point (retakes), and is joined to it', () => {
    const { container, unmount } = retakes([3, 6, 8]);
    const dot = container.querySelector('[data-marker="today"]')!;
    const dotY = Number(dot.getAttribute('cy'));
    const line = points(container, '[data-line="actual"]');
    expect(line.length).toBeGreaterThanOrEqual(2);
    // SVG y grows downward: no point of the line is higher than the dot, and the line ends on it.
    for (const [, y] of line) expect(y).toBeGreaterThanOrEqual(dotY - 1e-6);
    expect(line.at(-1)![0]).toBeCloseTo(Number(dot.getAttribute('cx')));
    expect(line.at(-1)![1]).toBeCloseTo(dotY);
    unmount();
  });

  it('a take-log point today or after today does not raise the scale, and is not drawn', () => {
    const base = retakes([0.2, 0.4]);
    const baseTicks = [...base.container.querySelectorAll('text')].map((t) => t.textContent);
    const dotX = Number(base.container.querySelector('[data-marker="today"]')!.getAttribute('cx'));
    base.unmount();
    // Points on today's day (30 days after the plan start) and after it, as big as 69 h.
    const { container } = retakes(
      [0.2, 0.4],
      [
        [30, 69],
        [33, 69],
      ],
    );
    expectInsidePlot(container);
    expect([...container.querySelectorAll('text')].map((t) => t.textContent)).toEqual(baseTicks);
    const line = points(container, '[data-line="actual"]');
    expect(line.filter(([x]) => Math.abs(x - dotX) < 1e-6)).toHaveLength(1);
    expect(Math.max(...line.map(([x]) => x))).toBeCloseTo(dotX);
  });

  it('keeps the scale to the book however long the take log is (a 1000 h log)', () => {
    const { container } = retakes([400, 1000]);
    expectInsidePlot(container);
    const labels = [...container.querySelectorAll('text')].map((t) => t.textContent ?? '').filter((t) => /^\d+h$/.test(t));
    expect(Math.max(...labels.map((t) => Number(t.slice(0, -1))))).toBeLessThanOrEqual(4);
  });

  it('drops history points before the plan start, and draws no line from an empty or one-point history', () => {
    const { container, unmount } = retakes([0.2, 0.4], [[-5, 9]]);
    expect(points(container, '[data-line="actual"]')).toHaveLength(4); // [0,0], two log days, today: the day before the plan start is dropped
    unmount();
    const k = overviewFor(MID_BOOK).k;
    const none = render(
      <ProgressChart k={k} wph={9300} start={addDays(STORY_TODAY, -30)} today={STORY_TODAY} due={null} recordedHours={1} series={{ ok: true, value: [] }} />,
    );
    expect(none.container.querySelector('[data-line="actual"]')).toBeNull();
    none.unmount();
    const one = render(
      <ProgressChart
        k={k}
        wph={9300}
        start={addDays(STORY_TODAY, -30)}
        today={STORY_TODAY}
        due={null}
        recordedHours={1}
        series={{ ok: true, value: [[0, 0]] }}
      />,
    );
    expect(one.container.querySelector('[data-line="actual"]')).toBeNull();
  });

  it('puts the today label by the plan line on the side the recorded figure says: ahead of the plan on the left, behind on the right', () => {
    const labelSide = (recordedHours: number) => {
      const o = overviewFor(MID_BOOK);
      const { container, unmount } = render(
        <ProgressChart
          k={o.k}
          wph={9300}
          start={addDays(STORY_TODAY, -30)}
          today={STORY_TODAY}
          due={addDays(STORY_TODAY, 30)}
          recordedHours={recordedHours}
          series={{ ok: true, value: [[0, 0]] }}
        />,
      );
      const dotX = Number(container.querySelector('[data-marker="today"]')!.getAttribute('cx'));
      const text = [...container.querySelectorAll('text')].find((t) => t.textContent === 'today')!;
      const side = Number(text.getAttribute('x')) < dotX ? 'left' : 'right';
      unmount();
      return side;
    };
    // Half-way through a 60-day plan the plan line stands at half the book: more than that is ahead, none is behind.
    const half = overviewFor(MID_BOOK).k.words / 9300 / 2;
    expect(labelSide(half * 1.8)).toBe('left');
    expect(labelSide(0)).toBe('right');
  });

  it('writes the all-recorded estimate with its year when it is not this year, as the verdict pill does', () => {
    const o = overviewFor(MID_BOOK);
    const far = { ...o.k, recFinish: new Date(2031, 9, 11) };
    const { container } = render(
      <ProgressChart k={far} wph={9300} start={o.start} today={STORY_TODAY} due={new Date(2027, 0, 11)} recordedHours={o.recordedHours} series={o.series} />,
    );
    expect(container.querySelector('.sr-only')!.textContent).toContain('All recorded is estimated for Oct 11, 2031');
    expect(container.querySelector('.sr-only')!.textContent).toContain('due Jan 11, 2027');
    expect(container.textContent).toContain('recorded by Oct 11, 2031');
  });

  it('ends the projection on the date the All recorded milestone estimates, for each seed book', () => {
    for (const chapters of [MID_BOOK, FINISHED, NOTHING_RECORDED]) {
      const o = overviewFor(chapters);
      const milestone = milestoneStatus({ dueDate: '2027-12-31', measure: 'rec', done: false }, scheduleChapters(chapters), STORY_TODAY);
      const date = fmtDY(o.k.recFinish, STORY_TODAY);
      const { container, unmount } = render(
        <ProgressChart k={o.k} wph={9300} start={addDays(STORY_TODAY, -30)} today={STORY_TODAY} due={null} recordedHours={o.recordedHours} series={o.series} />,
      );
      if (o.k.recLeft > 0) {
        expect(milestone.sentence).toContain(`est. ${date}`);
        expect(container.textContent).toContain(`recorded by ${date}`);
      } else {
        // Nothing left to record: the milestone is reached and the chart says so, with no estimate and no projection.
        expect(milestone.sentence).toBe('Done');
        expect(container.textContent).toContain('all recorded');
        expect(container.textContent).not.toContain('(est.)');
        expect(container.querySelector('[data-line="projection"]')).toBeNull();
        expect(container.querySelector('.sr-only')!.textContent).toContain('All recorded.');
      }
      unmount();
    }
  });

  it('draws no caption with a due date and a take log', () => {
    const { container } = draw(overviewFor(MID_BOOK).kpi.due);
    expect(container.querySelector('[data-chart-note]')).toBeNull();
  });

  it('keeps the unmeasured-days caption under the plot with no due date, and the plan line sentence in the "?"', () => {
    draw(null, NO_TAKE_LOG);
    expect(screen.getByText('Recorded days not measured yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'About the plan line' })).toBeTruthy();
  });

  it('starts the plot just under the card body padding, with the axis labels close to the left edge', () => {
    const { container } = draw(overviewFor(MID_BOOK).kpi.due);
    const due = container.querySelector('[data-line="due"]')!;
    expect(Number(due.getAttribute('y1'))).toBeLessThanOrEqual(6);
    const label = [...container.querySelectorAll('text')].find((t) => t.textContent === '0h')!;
    expect(Number(label.getAttribute('x'))).toBeLessThanOrEqual(22);
  });
});
