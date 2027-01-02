// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WorkedOut } from './WorkedOut';
import { calcOf } from './calcOf.testkit';

// #3443: the worked-out list draws hours as "4h 35m" and spells each out for a screen reader ("4 hours 35 minutes").
describe('WorkedOut', () => {
  it('draws each hours figure marked and reads it spelled out', () => {
    const k = calcOf({
      recLeft: 4 + 35 / 60,
      editLeft: 4 + 17 / 60,
      proofLeft: 2 + 21 / 60,
      pickH: 11 / 60,
      remain: 11 + 24 / 60,
      days: 3,
      finish: new Date(2026, 9, 5),
      daysLeft: null,
    });
    render(<WorkedOut k={k} today={new Date(2026, 9, 1)} />);
    const term = screen.getByText('Recording left', { selector: 'dt' });
    const value = term.parentElement!.querySelector('dd')!;
    expect(value.querySelector('[aria-hidden="true"]')!.textContent).toBe('4h 35m');
    expect(value.querySelector('.sr-only')!.textContent).toBe('4 hours 35 minutes');
    const left = screen.getByText('Work left', { selector: 'dt' }).parentElement!.querySelector('dd')!;
    expect(left.querySelector('.sr-only')!.textContent).toBe('11 hours 24 minutes');
  });

  it('prints a measured rate as whole words, though the hours divide by the exact one', () => {
    render(<WorkedOut k={calcOf({ daysLeft: null })} today={new Date(2026, 9, 1)} wph={(9000 / 5879.9) * 3600} />);
    fireEvent.click(screen.getByRole('button', { name: 'About these figures' }));
    expect(document.body.textContent).toContain('words ÷ 5,510. Recording takes');
  });

  it('says the year of the finish when it is not the year of the day the page reads from', () => {
    const k = calcOf({
      recLeft: 1,
      editLeft: 1,
      proofLeft: 1,
      pickH: 0,
      remain: 3,
      days: 2,
      finish: new Date(2027, 0, 5),
      daysLeft: null,
      reqPace: Infinity,
    });
    render(<WorkedOut k={k} today={new Date(2026, 11, 28)} />);
    expect(screen.getByText('Jan 5, 2027')).toBeTruthy();
  });

  // #3443: an hours figure under a minute reads "<0h 01m" and is spoken "less than a minute".
  it('draws under a minute as <0h 01m, spoken as less than a minute', () => {
    const k = calcOf({
      recLeft: 0.004,
      editLeft: 0.004,
      proofLeft: 0.004,
      pickH: 0.004,
      remain: 0.016,
      days: 1,
      finish: new Date(2026, 9, 5),
      daysLeft: null,
    });
    render(<WorkedOut k={k} today={new Date(2026, 9, 1)} />);
    const value = screen.getByText('Pickups', { selector: 'dt' }).parentElement!.querySelector('dd')!;
    expect(value.querySelector('[aria-hidden="true"]')!.textContent).toBe('<0h 01m');
    expect(value.querySelector('.sr-only')!.textContent).toBe('less than a minute');
  });

  // #3443: Work left is floored from the exact sum of the hours, not added up from the printed parts: four parts of 1h 00.99m each print "1h 00m" (four hours between
  // them) while their exact sum, 4h 03.96m, prints "4h 03m". The page shows the parts adding to less than the total, and says so in the guide.
  it('prints Work left from the exact sum, so the printed parts can add to less than it', () => {
    const part = 1 + 0.99 / 60;
    const k = calcOf({
      recLeft: part,
      editLeft: part,
      proofLeft: part,
      pickH: part,
      remain: part * 4,
      days: 1,
      finish: new Date(2026, 9, 5),
      daysLeft: null,
    });
    render(<WorkedOut k={k} today={new Date(2026, 9, 1)} />);
    const text = (name: string) => screen.getByText(name, { selector: 'dt' }).parentElement!.querySelector('dd [aria-hidden="true"]')!.textContent;
    const parts = ['Recording left', 'Editing left', 'Proofing left', 'Pickups'].map(text);
    expect(parts).toEqual(['1h 00m', '1h 00m', '1h 00m', '1h 00m']);
    expect(text('Work left')).toBe('4h 03m');
  });

  it('says nothing is needed, not 0.0 h/day, once there is no work left', () => {
    const k = calcOf({
      recLeft: 0,
      editLeft: 0,
      proofLeft: 0,
      pickH: 0,
      remain: 0,
      days: 0,
      finish: new Date(2026, 9, 1),
      daysLeft: 5,
      reqPace: 0,
      finished: true,
    });
    render(<WorkedOut k={k} today={new Date(2026, 9, 1)} />);
    expect(screen.getByText('None needed')).toBeTruthy();
    expect(screen.queryByText('0.0 h/day')).toBeNull();
  });

  it('says Done, not an estimated date, when the book is finished', () => {
    const k = calcOf({ remain: 0, finished: true, finish: new Date(2026, 8, 26), daysLeft: 5, reqPace: 0 });
    render(<WorkedOut k={k} today={new Date(2026, 9, 1)} />);
    const row = screen.getByText('At your pace, done', { selector: 'dt' }).parentElement!;
    expect(screen.queryByText('At your pace, done (estimate)')).toBeNull();
    expect(row.querySelector('dd')!.textContent).toBe('Done');
    expect(row.textContent).not.toMatch(/Sep 26/);
  });

  it('writes a tiny pace as under a tenth, not 0.0 h/day', () => {
    const k = calcOf({ remain: 0.17, finished: false, daysLeft: 18, reqPace: 0.17 / 18 });
    render(<WorkedOut k={k} today={new Date(2026, 9, 1)} />);
    expect(screen.getByText('<0.1 h/day')).toBeTruthy();
  });
});
