// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { VerdictPill } from './VerdictPill';
import type { Calc } from './progress';

afterEach(cleanup);

describe('VerdictPill dates', () => {
  it('names the year of the finish and of the due date when they are not the year of the day', () => {
    const today = new Date(2026, 11, 28);
    const due = new Date(2027, 0, 11);
    // A Calc with its dates fixed, so the test does not depend on the pace: behind, finishing on Feb 20, 2027.
    const k = { finished: false, verdict: 'behind', finish: new Date(2027, 1, 20), daysLeft: 14, reqPace: 3 } as unknown as Calc;
    const { container } = render(<VerdictPill k={k} today={today} due={due} />);
    const text = container.textContent ?? '';
    expect(text).toContain('done Feb 20, 2027');
    expect(text).toContain('due Jan 11, 2027');
  });

  it('leaves the year off dates in the year of the day', () => {
    const today = new Date(2026, 9, 1);
    const k = { finished: false, verdict: 'behind', finish: new Date(2026, 9, 20), daysLeft: 5, reqPace: 3 } as unknown as Calc;
    const { container } = render(<VerdictPill k={k} today={today} due={new Date(2026, 9, 6)} />);
    expect(container.textContent).toContain('done Oct 20, due Oct 6');
  });
});
