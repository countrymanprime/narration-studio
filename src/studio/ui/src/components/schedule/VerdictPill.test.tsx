// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { VerdictPill } from './VerdictPill';
import { WPH } from './estimates';
import { calc, type ScheduleChapter } from './progress';

afterEach(cleanup);

describe('VerdictPill dates', () => {
  it('names the year of the finish and of the due date when they are not the year of the day', () => {
    const today = new Date(2026, 11, 28);
    const due = new Date(2027, 0, 11);
    const book: ScheduleChapter[] = [{ status: 'not_started', words: WPH * 200, kind: 'narration' }];
    const k = calc(book, today, due, 0);
    const { container } = render(<VerdictPill k={k} today={today} due={due} />);
    const text = container.textContent ?? '';
    expect(text).toMatch(/done [A-Z][a-z]{2} \d{1,2}, 2027/);
    expect(text).toContain('due Jan 11, 2027');
  });
});
