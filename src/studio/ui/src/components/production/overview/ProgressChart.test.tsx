// @vitest-environment jsdom
// The chart with and without a due date (alignment audit XSH-16, XSH-18).
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { spokenMarked } from '../../../clock';
import { addDays, hm } from '../../schedule/dates';
import { calc, recordedHoursOf, scheduleChapters } from '../../schedule/progress';
import { ProgressChart } from './ProgressChart';
import { MID_BOOK, NO_TAKE_LOG, STORY_TODAY, overviewFor } from './overviewFixtures';

afterEach(cleanup);

const draw = (due: Date | null, _unused = false, log?: typeof NO_TAKE_LOG) => {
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
  const retakes = (logHours: number[]) => {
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
    const series = { ok: true as const, value: [[0, 0] as [number, number], ...logHours.map((h, i): [number, number] => [3 + i * 3, h])] };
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

  it("today's point is the printed recorded figure and every point stays inside the plot when the take log exceeds the book (retakes)", () => {
    for (const log of [[3, 6, 8], [2.5]]) {
      const { container, recordedHours, unmount } = retakes(log);
      expectInsidePlot(container);
      // The dot stands at the printed recorded figure (the spoken sentence) and the projection starts there; it never descends.
      expect(container.querySelector('.sr-only')!.textContent).toContain(`Recorded so far: ${spokenMarked(hm(recordedHours))}`);
      const dotY = Number(container.querySelector('[data-marker="today"]')!.getAttribute('cy'));
      const projection = container.querySelector('[data-line="projection"]')!;
      expect(Number(projection.getAttribute('y1'))).toBeCloseTo(dotY);
      expect(Number(projection.getAttribute('y2'))).toBeLessThanOrEqual(dotY + 1e-6);
      // The history line is not joined to today: it ends before the dot's day.
      const xs = (container.querySelector('[data-line="actual"]')!.getAttribute('points') ?? '').split(' ').map((q) => Number(q.split(',')[0]));
      expect(Math.max(...xs)).toBeLessThan(Number(container.querySelector('[data-marker="today"]')!.getAttribute('cx')));
      unmount();
    }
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

  it('writes the estimated finish with its year when it is not this year, as the verdict pill does', () => {
    const o = overviewFor(MID_BOOK);
    const far = { ...o.k, finish: new Date(2031, 9, 11) };
    const { container } = render(
      <ProgressChart k={far} wph={9300} start={o.start} today={STORY_TODAY} due={null} recordedHours={o.recordedHours} series={o.series} />,
    );
    expect(container.querySelector('.sr-only')!.textContent).toContain('Estimated finish Oct 11, 2031');
    expect(container.textContent).toContain('done Oct 11, 2031 (est.)');
  });

  it('draws no caption with a due date and a take log', () => {
    const { container } = draw(overviewFor(MID_BOOK).kpi.due);
    expect(container.querySelector('[data-chart-note]')).toBeNull();
  });

  it('keeps the unmeasured-days caption under the plot with no due date, and the plan line sentence in the "?"', () => {
    draw(null, true, NO_TAKE_LOG);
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
