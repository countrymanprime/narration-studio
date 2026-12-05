// @vitest-environment jsdom
// The chart with and without a due date (alignment audit XSH-16, XSH-18), and its dates and figures.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { fmtDY } from '../../schedule/dates';
import { ProgressChart } from './ProgressChart';
import { MID_BOOK, STORY_TODAY, overviewFor } from './overviewFixtures';

afterEach(cleanup);

const draw = (due: Date | null) => {
  const o = overviewFor(MID_BOOK);
  return { o, ...render(<ProgressChart k={o.k} wph={9300} start={o.start} today={STORY_TODAY} due={due} recordedHours={o.recordedHours} />) };
};

describe('ProgressChart', () => {
  it('says in a "?" what draws the plan line when there is no due date, and draws no caption for it', async () => {
    const { container } = draw(null);
    expect(container.querySelector('[data-line="plan"]')).toBeNull();
    expect(container.querySelector('[data-chart-note]')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'About the plan line' }));
    expect(await screen.findByText('Set a due date to see the plan line.')).toBeTruthy();
  });

  it('draws no caption with a due date', () => {
    const { container } = draw(overviewFor(MID_BOOK).kpi.due);
    expect(container.querySelector('[data-chart-note]')).toBeNull();
  });

  it('starts the plot just under the card body padding, with the axis labels close to the left edge', () => {
    const { container } = draw(overviewFor(MID_BOOK).kpi.due);
    const due = container.querySelector('[data-line="due"]')!;
    expect(Number(due.getAttribute('y1'))).toBeLessThanOrEqual(6);
    const label = [...container.querySelectorAll('text')].find((t) => t.textContent === '0h')!;
    expect(Number(label.getAttribute('x'))).toBeLessThanOrEqual(22);
  });

  it('ends the projection on the whole-book finish date, the date the verdict pill prints', () => {
    const { container, o } = draw(overviewFor(MID_BOOK).kpi.due);
    const done = [...container.querySelectorAll('text')].find((t) => /^done /.test(t.textContent ?? ''))!;
    expect(done.textContent).toBe(`done ${fmtDY(o.k.finish, STORY_TODAY)} (est.)`);
  });

  it("draws today's dot and reads the recorded figure out in the summary", () => {
    const { container, o } = draw(overviewFor(MID_BOOK).kpi.due);
    expect(container.querySelector('[data-marker="today"]')).not.toBeNull();
    expect(o.recordedHours).toBeGreaterThan(0);
    expect(container.textContent).toContain('Recorded so far');
  });
});
