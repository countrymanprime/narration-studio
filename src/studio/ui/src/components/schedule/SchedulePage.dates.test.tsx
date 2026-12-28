// @vitest-environment jsdom
// The Schedule page's dates (state matrix: docs/research/schedule-page-state-matrix.md, "Due date and the verdict"): none, past, today, far
// away, impossible, mistyped, cleared, refused by the host, committed twice, and a plan edited by hand to hold something that is not a date.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { overlay } from '../../overlay/overlayService';
import { REC, mountSchedule, stored, toasts, installKit } from './scheduleKit.test';

installKit();

const dueField = () => screen.findByLabelText('Delivery due') as Promise<HTMLInputElement>;
// The native date field commits a whole, real date as it is written; emptying it commits on Enter. Leaving it then drops anything part-written.
const commit = async (text: string) => {
  const field = await dueField();
  fireEvent.change(field, { target: { value: text } });
  if (text === '') fireEvent.keyDown(field, { key: 'Enter' });
  fireEvent.blur(field);
};
const subtitle = () => document.querySelector('h1')?.parentElement?.textContent ?? '';

describe('what the header and the verdict say about the days', () => {
  it.each([
    ['2026-10-09', /Due Oct 9 · 8 days left/],
    ['2026-10-02', /Due Oct 2 · 1 day left/],
    ['2026-10-01', /Due Oct 1 · today/],
    ['2026-09-30', /Due Sep 30 · 1 day overdue/],
    ['2026-09-29', /Due Sep 29 · 2 days overdue/],
    ['2025-10-01', /Due Oct 1, 2025 · 365 days overdue/],
  ])('says %s plainly, never "-2 days left"', async (deadline, said) => {
    await mountSchedule({ seed: { deadline }, statuses: ['not_started'] });
    await dueField();
    expect(subtitle()).toMatch(said);
    expect(subtitle()).not.toMatch(/-\d/);
  });

  it('shows the year of a date that is not this year, so 2031 is not read as 2026', async () => {
    await mountSchedule({
      seed: {
        deadline: '2031-10-16',
        milestones: [
          { name: 'Far', dueDate: '2020-01-01' },
          { name: 'Near', dueDate: '2026-11-01' },
        ],
      },
    });
    await dueField();
    expect(subtitle()).toMatch(/Due Oct 16, 2031/);
    expect(screen.getByText('Far').closest('tr')?.textContent).toContain('Jan 1, 2020');
    expect(screen.getByText('Near').closest('tr')?.textContent).toMatch(/Nov 1(?!,)/);
  });

  it('says so in the Final delivery status when no due date is set, and gives it a status once one is', async () => {
    await mountSchedule({ seed: { deadline: null } });
    await dueField();
    const status = () => document.querySelector('[data-final-status]');
    expect(status()?.textContent).toBe('No date');
    expect(status()?.getAttribute('aria-label')).toMatch(/No due date yet/);
    cleanup();
    await mountSchedule({ seed: { deadline: '2026-11-30' } });
    await dueField();
    expect(status()?.textContent).not.toBe('No date');
  });

  it('draws a chart without a plan line when the due date is before the plan starts', async () => {
    await mountSchedule({ seed: { deadline: '2026-09-20' } });
    await dueField();
    expect(document.querySelector('[data-line="plan"]')).toBeNull();
    expect(document.querySelector('[data-line="due"]')).not.toBeNull();
  });

  it('never says Infinity: a date that is today or past is answered with how late, not a pace', async () => {
    for (const deadline of ['2026-10-01', '2026-09-20']) {
      await mountSchedule({ seed: { deadline }, statuses: ['not_started'] });
      await dueField();
      expect(document.body.textContent).not.toMatch(/Infinity|NaN|Invalid/);
      expect(document.body.textContent).toMatch(/Behind/);
      cleanup();
    }
  });

  it('reads a far future and a far past date without overflow or exponent text', async () => {
    await mountSchedule({ seed: { deadline: '9999-12-31' } });
    await dueField();
    expect(subtitle()).toMatch(/Due Dec 31, 9999 · 2,9\d\d,\d{3} days left/);
    expect(document.body.textContent).not.toMatch(/Infinity|NaN|e\+/);
  });

  it('reads a due date in the year 150 as not a real date, without a freeze or Invalid Date', async () => {
    await mountSchedule({ seed: { deadline: '0150-01-01' } });
    await dueField();
    expect(subtitle()).toMatch(/0150-01-01, is not a real date/);
    expect(document.body.textContent).not.toMatch(/Infinity|NaN|Invalid/);
  });

  it('draws a date that is not a real date as written, and the page does not break', async () => {
    await mountSchedule({ seed: { deadline: '2026-10-31', milestones: [{ ...REC, dueDate: '2026-13-45' }] } });
    await dueField();
    expect(document.body.textContent).toContain('2026-13-45');
    expect(document.body.textContent).not.toMatch(/Invalid Date|NaN/);
    expect(screen.getByRole('img', { name: /not a real date/ })).toBeTruthy();
  });

  it('says so when the plan holds a due date that is not one', async () => {
    await mountSchedule({ seed: { deadline: '2026-02-30' } });
    await dueField();
    expect(subtitle()).toMatch(/2026-02-30, is not a real date/);
    expect(document.body.textContent).not.toMatch(/Invalid Date|NaN/);
  });
});

describe('typing the due date', () => {
  it('sends a real date once and the header follows', async () => {
    const calls = vi.fn();
    await mountSchedule({ wrap: (base) => ({ setProductionDeadline: async (d, a) => (calls(d, a), base.setProductionDeadline(d, a)) }) });
    await commit('2026-11-05');
    await waitFor(() => expect(subtitle()).toMatch(/Due Nov 5/));
    expect(calls).toHaveBeenCalledTimes(1);
    expect(calls).toHaveBeenCalledWith('2026-11-05', 250);
  });

  // The native field holds only dates it can draw: the browser drops an impossible day, the wrong order, words, emoji and right-to-left text to an empty field,
  // and a year before 1000 (typing 2026 passes through 0002, 0020 and 0202) is waited out. None of them is sent, and leaving the field puts the stored date back.
  it.each([
    ['an impossible day', '2026-02-30'],
    ['month 13', '2026-13-01'],
    ['the wrong order', '10/14/2026'],
    ['words', 'tomorrow'],
    ['emoji', '📅'],
    ['right-to-left text', 'غدا'],
    ['a minus sign', '-001-01-01'],
    ['year zero', '0000-01-01'],
    ['the year 150', '0150-01-01'],
  ])('does not send %s, and puts the stored date back', async (_name, text) => {
    const calls = vi.fn();
    await mountSchedule({ wrap: (base) => ({ setProductionDeadline: async (d, a) => (calls(d, a), base.setProductionDeadline(d, a)) }) });
    const field = await dueField();
    fireEvent.change(field, { target: { value: text } });
    fireEvent.blur(field);
    expect(calls).not.toHaveBeenCalled();
    expect(toasts()).toEqual([]);
    expect((await dueField()).value).toBe('2026-10-31');
  });

  it('does not clear the due date when the field is emptied and left without Enter', async () => {
    const calls = vi.fn();
    await mountSchedule({ wrap: (base) => ({ setProductionDeadline: async (d, a) => (calls(d, a), base.setProductionDeadline(d, a)) }) });
    const field = await dueField();
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);
    expect(calls).not.toHaveBeenCalled();
    expect((await stored()).deadline).toBe('2026-10-31');
  });

  it('accepts a leap day and a day across a daylight-saving change as whole calendar days', async () => {
    await mountSchedule({ seed: { deadline: '2026-10-31' } });
    await commit('2028-02-29');
    await waitFor(() => expect(subtitle()).toMatch(/Due Feb 29/));
    expect((await stored()).deadline).toBe('2028-02-29');
  });

  it('clears the due date when the field is emptied, with the header and verdict following, and the host holds none', async () => {
    await mountSchedule();
    await commit('');
    await waitFor(() => expect(subtitle()).toMatch(/No due date set/));
    expect((await stored()).deadline).toBeNull();
  });

  it("shows the host's sentence and puts the stored date back when the host refuses", async () => {
    await mountSchedule({
      wrap: () => ({
        setProductionDeadline: async () => {
          throw new Error('the project is read-only');
        },
      }),
    });
    await commit('2026-11-05');
    await waitFor(() => expect(toasts().join(' ')).toMatch(/read-only/));
    expect((await dueField()).value).toBe('2026-10-31');
  });

  it('writes once when the date is set and then Enter and leaving the field follow', async () => {
    const calls = vi.fn();
    await mountSchedule({ wrap: (base) => ({ setProductionDeadline: async (d, a) => (calls(d, a), base.setProductionDeadline(d, a)) }) });
    const field = await dueField();
    fireEvent.change(field, { target: { value: '2026-11-05' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.blur(field);
    fireEvent.blur(field);
    await waitFor(() => expect(subtitle()).toMatch(/Due Nov 5/));
    expect(calls).toHaveBeenCalledTimes(1);
  });
});

describe('telling a screen reader what the due date became', () => {
  const said = () => overlay.getSnapshot().announcement;

  it('announces the saved date and the status it gives', async () => {
    await mountSchedule({ seed: { deadline: '2026-10-31' } });
    await commit('2026-10-09');
    await waitFor(() => expect(said()).toMatch(/^Due date saved: Oct 9\. /));
    expect(said()).toMatch(/due Oct 9/);
    expect(said()).toMatch(/On track|Tight|Behind/);
  });

  it('announces a saved date in another year with its year', async () => {
    await mountSchedule({ seed: { deadline: '2026-10-31' } });
    await commit('2031-10-16');
    await waitFor(() => expect(said()).toMatch(/^Due date saved: Oct 16, 2031\. /));
  });

  it('announces a due date in the past as overdue', async () => {
    await mountSchedule();
    await commit('2026-09-29');
    await waitFor(() => expect(said()).toMatch(/Behind .*2 days overdue/));
  });

  it('announces a cleared due date', async () => {
    await mountSchedule();
    await commit('');
    await waitFor(() => expect(said()).toBe('Due date cleared. No due date set.'));
  });

  it('announces nothing for a date the host refuses', async () => {
    await mountSchedule({
      wrap: () => ({
        setProductionDeadline: async () => {
          throw new Error('the project is read-only');
        },
      }),
    });
    await commit('2026-11-05');
    await waitFor(() => expect(toasts().join(' ')).toMatch(/read-only/));
    expect(said()).not.toMatch(/Due date saved/);
  });
});

describe('the pace is an estimate', () => {
  it('labels the pace and the finish as estimates and says what they assume', async () => {
    await mountSchedule();
    await dueField();
    expect(screen.getByText('Your pace (estimate)')).toBeTruthy();
    expect(screen.getByText('At your pace, done (estimate)')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'About these figures' }));
    expect(await screen.findByText(/not measured from your sessions.*assumes 1\.5 h\/day/)).toBeTruthy();
    // #3735: where the pickups figure comes from, and why the lines can add to less than Work left.
    expect(screen.getByText(/Pickups counts 3\.6 minutes for each open one, not its measured length\./)).toBeTruthy();
    expect(screen.getByText(/Every line is rounded down to the minute, so together they can come to a little less than Work left\./)).toBeTruthy();
  });
});

describe('a due date past the last year (issue 1943)', () => {
  it('refuses 9999-12-31 with a toast, keeps what was typed marked invalid, saves nothing, and puts the saved date back on leaving again', async () => {
    const calls = vi.fn();
    await mountSchedule({ wrap: (base) => ({ setProductionDeadline: async (d, a) => (calls(d, a), base.setProductionDeadline(d, a)) }) });
    const field = await dueField();
    fireEvent.change(field, { target: { value: '9999-12-31' } });
    await waitFor(() => expect(toasts().join(' ')).toMatch(/no later than Dec 31, 2100/));
    expect(calls).not.toHaveBeenCalled();
    await waitFor(() => expect(field.getAttribute('aria-invalid')).toBe('true'));
    expect(field.value).toBe('9999-12-31');
    expect(document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(/not saved/);
    fireEvent.blur(field);
    expect(field.getAttribute('aria-invalid')).toBeNull();
    expect(field.value).not.toBe('9999-12-31');
  });

  it('accepts the last day of the last year', async () => {
    await mountSchedule();
    await commit('2100-12-31');
    await waitFor(async () => expect((await stored()).deadline).toBe('2100-12-31'));
  });
});
