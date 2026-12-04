// @vitest-environment jsdom
// The milestone table's status cells read the same work as the verdict: the open pickups count in a Whole book row and in Final delivery.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MilestoneTable, STATUS_COLUMN_REM } from './MilestoneTable';
import { parseIso } from './dates';
import { WPH } from './estimates';
import type { ScheduleChapter } from './progress';

afterEach(cleanup);

const finalized: ScheduleChapter[] = [{ status: 'finalized', words: WPH, kind: 'narration' }];
const noop = () => undefined;
const draw = (openPickups: number) =>
  render(
    <MilestoneTable
      milestones={[{ name: 'Whole book', dueDate: '2026-11-30', measure: 'all', done: false }]}
      chapters={finalized}
      today={parseIso('2026-10-01')}
      openPickups={openPickups}
      due="2026-12-31"
      onToggleDone={noop}
      onEdit={noop}
      onRemove={noop}
      onDueChange={noop}
    />,
  );
const kinds = (container: HTMLElement) => [...container.querySelectorAll('[data-status]')].map((e) => e.getAttribute('data-status'));

describe('MilestoneTable statuses', () => {
  it('reads Done in a Whole book row and in Final delivery when every chapter is Finalized and no pickup is open', () => {
    const { container } = draw(0);
    expect(kinds(container)).toEqual(['done', 'done']);
  });

  it('does not read Done in a Whole book row or in Final delivery while a pickup is open', () => {
    const { container } = draw(4);
    expect(kinds(container)).not.toContain('done');
  });

  it('gives the Status column room for the longest cell text whole: its chip and the cell padding', () => {
    // 12 px mono is about 7.4 px a character (measured 176 px for the 23-character text); the chip pads 4 px each side and the cell 10 px each side.
    const longest = 'est. 36,500 d after due';
    const chip = longest.length * 7.4 + 2 * 4;
    expect(chip + 2 * 10).toBeLessThanOrEqual(STATUS_COLUMN_REM * 16);
  });

  it('puts the First N tooltip, with its own N, on the measure under the name as well as in the Measures column', async () => {
    const { container } = render(
      <MilestoneTable
        milestones={[{ name: 'Opening', dueDate: '2026-11-30', measure: 'ch3', done: false }]}
        chapters={finalized}
        today={parseIso('2026-10-01')}
        due="2026-12-31"
        onToggleDone={noop}
        onEdit={noop}
        onRemove={noop}
        onDueChange={noop}
      />,
    );
    for (const el of [container.querySelector('[data-measure="0"]')!, container.querySelector('[data-measure-note]')!]) {
      fireEvent.focus(el);
      expect((await screen.findAllByText('Counts the opening credits first, then the first 3 numbered chapters with words')).length).toBeGreaterThan(0);
      fireEvent.blur(el);
    }
  });
});
