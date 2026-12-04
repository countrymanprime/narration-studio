// @vitest-environment jsdom
// The chart with and without a due date (alignment audit XSH-16, XSH-18), its figures and the story it tells.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { addDays, fmtDY } from '../../schedule/dates';
import { milestoneStatus, scheduleChapters } from '../../schedule/progress';
import { ProgressChart } from './ProgressChart';
import { FINISHED, MID_BOOK, NOTHING_RECORDED, STORY_TODAY, overviewFor } from './overviewFixtures';

afterEach(cleanup);

const draw = (due: Date | null) => {
  const o = overviewFor(MID_BOOK);
  return render(<ProgressChart k={o.k} wph={9300} start={o.start} today={STORY_TODAY} due={due} recordedHours={o.recordedHours} />);
};

describe('ProgressChart', () => {
  it('says in a "?" what draws the plan line when there is no due date, and the legend leaves the plan out', async () => {
    const { container } = draw(null);
    expect(container.querySelector('[data-line="plan"]')).toBeNull();
    expect(container.querySelector('[data-chart-note]')!.textContent).not.toContain('plan');
    await userEvent.click(screen.getByRole('button', { name: 'About the plan line' }));
    expect(await screen.findByText('Set a due date to see the plan line.')).toBeTruthy();
  });

  it('names its marks in a legend that says the plan spreads all the work to the due date', () => {
    const { container } = draw(overviewFor(MID_BOOK).kpi.due);
    const legend = container.querySelector('[data-chart-note]')!.textContent ?? '';
    expect(legend).toContain('recorded so far');
    expect(legend).toContain('all recorded');
    expect(legend).toContain('whole book done');
    expect(legend).toContain('spreads all the work to the due date');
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
      const { container, unmount } = render(<ProgressChart k={o.k} wph={9300} start={o.start} today={STORY_TODAY} due={null} recordedHours={hours} />);
      expect(container.querySelector('.sr-only')!.textContent).toContain(spoken);
      expect(container.querySelector('.sr-only')!.textContent).not.toMatch(/\bare recorded\b/);
      unmount();
    }
  });

  it('tells the same story as the pill: the whole book’s finish is marked and said, beside the earlier all-recorded date', () => {
    const o = overviewFor(MID_BOOK);
    const { container } = render(
      <ProgressChart k={o.k} wph={9300} start={addDays(STORY_TODAY, -30)} today={STORY_TODAY} due={addDays(STORY_TODAY, 40)} recordedHours={o.recordedHours} />,
    );
    expect(container.querySelector('[data-marker="book-done"]')).toBeTruthy();
    expect(container.textContent).toContain(`${fmtDY(o.k.finish, STORY_TODAY)} (est.)`);
    expect(container.querySelector('.sr-only')!.textContent).toContain(`The whole book is estimated done ${fmtDY(o.k.finish, STORY_TODAY)}.`);
    // The finish marker stands at the full-book height, where the projection ends.
    const projection = container.querySelector('[data-line="projection"]')!;
    expect(Number(container.querySelector('[data-marker="book-done"]')!.getAttribute('cy'))).toBeCloseTo(Number(projection.getAttribute('y2')));
  });

  it("today's point is the printed recorded figure and the projection starts there, never descending", () => {
    const o = overviewFor(MID_BOOK);
    const { container } = render(<ProgressChart k={o.k} wph={9300} start={addDays(STORY_TODAY, -30)} today={STORY_TODAY} due={null} recordedHours={1.2} />);
    const dot = container.querySelector('[data-marker="today"]')!;
    const projection = container.querySelector('[data-line="projection"]')!;
    expect(Number(projection.getAttribute('x1'))).toBeCloseTo(Number(dot.getAttribute('cx')));
    expect(Number(projection.getAttribute('y1'))).toBeCloseTo(Number(dot.getAttribute('cy')));
    expect(Number(projection.getAttribute('y2'))).toBeLessThanOrEqual(Number(dot.getAttribute('cy')) + 1e-6);
    expect(container.querySelector('[data-line="actual"]')).toBeNull();
  });

  it('ends the projection on the all-recorded date and keeps it inside the plot, however far', () => {
    const o = overviewFor(MID_BOOK);
    const xOf = (days: number, finishDays = days) => {
      const { container, unmount } = render(
        <ProgressChart
          k={{ ...o.k, recFinish: addDays(STORY_TODAY, days), finish: addDays(STORY_TODAY, finishDays) }}
          wph={9300}
          start={addDays(STORY_TODAY, -30)}
          today={STORY_TODAY}
          due={null}
          recordedHours={1.2}
        />,
      );
      const x2 = Number(container.querySelector('[data-line="projection"]')!.getAttribute('x2'));
      const width = Number(container.querySelector('svg[viewBox]')!.getAttribute('width'));
      unmount();
      return { x2, width };
    };
    const near = xOf(10);
    const far = xOf(60);
    expect(far.x2).toBeGreaterThan(near.x2);
    // The axis runs to the later of the all-recorded date and the whole book's finish, so neither leaves the plot.
    const beyond = xOf(300, 400);
    expect(beyond.x2).toBeLessThanOrEqual(beyond.width);
  });

  it('puts the today label by the plan line on the side the recorded figure says: ahead of the plan on the left, behind on the right', () => {
    const labelSide = (recordedHours: number) => {
      const o = overviewFor(MID_BOOK);
      const { container, unmount } = render(
        <ProgressChart k={o.k} wph={9300} start={addDays(STORY_TODAY, -30)} today={STORY_TODAY} due={addDays(STORY_TODAY, 30)} recordedHours={recordedHours} />,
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

  it('writes the all-recorded estimate and the whole-book finish with their year when it is not this year, as the verdict pill does', () => {
    const o = overviewFor(MID_BOOK);
    const far = { ...o.k, recFinish: new Date(2031, 9, 11), finish: new Date(2032, 0, 5) };
    const { container } = render(
      <ProgressChart k={far} wph={9300} start={o.start} today={STORY_TODAY} due={new Date(2027, 0, 11)} recordedHours={o.recordedHours} />,
    );
    const sentence = container.querySelector('.sr-only')!.textContent ?? '';
    expect(sentence).toContain('All recorded is estimated for Oct 11, 2031');
    expect(sentence).toContain('estimated done Jan 5, 2032');
    expect(sentence).toContain('due Jan 11, 2027');
  });

  it('ends the projection on the date the All recorded milestone estimates, for each seed book', () => {
    for (const chapters of [MID_BOOK, FINISHED, NOTHING_RECORDED]) {
      const o = overviewFor(chapters);
      const milestone = milestoneStatus({ dueDate: '2027-12-31', measure: 'rec', done: false }, scheduleChapters(chapters), STORY_TODAY);
      const date = fmtDY(o.k.recFinish, STORY_TODAY);
      const { container, unmount } = render(
        <ProgressChart k={o.k} wph={9300} start={addDays(STORY_TODAY, -30)} today={STORY_TODAY} due={null} recordedHours={o.recordedHours} />,
      );
      if (o.k.recLeft > 0) {
        expect(milestone.sentence).toContain(`est. ${date}`);
        expect(container.querySelector('.sr-only')!.textContent).toContain(`All recorded is estimated for ${date}`);
      } else {
        // Nothing left to record: the milestone is reached and the chart says so, with no estimate and no projection.
        expect(milestone.kind).toBe('done');
        expect(container.textContent).toContain('all recorded');
        expect(container.querySelector('[data-line="projection"]')).toBeNull();
        expect(container.querySelector('.sr-only')!.textContent).toContain('All recorded.');
      }
      unmount();
    }
  });

  it('starts the plot just under the card body padding, with the axis labels close to the left edge', () => {
    const { container } = draw(overviewFor(MID_BOOK).kpi.due);
    const due = container.querySelector('[data-line="due"]')!;
    expect(Number(due.getAttribute('y1'))).toBeLessThanOrEqual(6);
    const label = [...container.querySelectorAll('text')].find((t) => t.textContent === '0h')!;
    expect(Number(label.getAttribute('x'))).toBeLessThanOrEqual(22);
  });
});
