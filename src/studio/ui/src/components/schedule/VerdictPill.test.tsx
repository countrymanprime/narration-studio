// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { calcOf } from './calcOf.testkit';
import { VerdictPill } from './VerdictPill';

afterEach(cleanup);

const text = (k: ReturnType<typeof calcOf>, today: Date, due: Date) => render(<VerdictPill k={k} today={today} due={due} />).container.textContent ?? '';

describe('VerdictPill dates', () => {
  it('names the year of the finish and of the due date when they are not the year of the day', () => {
    // A Calc with its dates fixed, so the test does not depend on the pace: behind, finishing on Feb 20, 2027.
    const k = calcOf({ verdict: 'behind', finish: new Date(2027, 1, 20), daysLeft: 14, reqPace: 3 });
    const said = text(k, new Date(2026, 11, 28), new Date(2027, 0, 11));
    expect(said).toContain('done Feb 20, 2027');
    expect(said).toContain('due Jan 11, 2027');
  });

  it('names the year of the finish on an on-track and a tight pill too', () => {
    const today = new Date(2026, 11, 28);
    const due = new Date(2027, 2, 1);
    expect(text(calcOf({ verdict: 'ok', finish: new Date(2027, 0, 5), daysLeft: 60 }), today, due)).toContain('at current pace done Jan 5, 2027');
    cleanup();
    expect(text(calcOf({ verdict: 'tight', finish: new Date(2027, 1, 27), daysLeft: 60 }), today, due)).toContain('done Feb 27, 2027, due Mar 1, 2027');
  });

  it('leaves the year off dates in the year of the day', () => {
    const k = calcOf({ verdict: 'behind', finish: new Date(2026, 9, 20), daysLeft: 5, reqPace: 3 });
    expect(text(k, new Date(2026, 9, 1), new Date(2026, 9, 6))).toContain('done Oct 20, due Oct 6');
  });
});
