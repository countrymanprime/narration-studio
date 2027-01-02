// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NarrationApi } from '../../../types';
import { TooltipProvider } from '../../primitives/Tooltip';
import { NextUp } from './NextUp';
import { NoManuscript } from './NoManuscript';
import { calcOf } from '../../schedule/calcOf.testkit';
import { PageHeader } from './PageHeader';
import { PipelineTable } from './PipelineTable';
import { buildPipelineRows } from './pipelineRows';
import { calcFor, MID_BOOK, MID_BOOK_RECOMMENDATIONS, MID_BOOK_SOURCES, NEXT_UP_BUSY, NEXT_UP_EMPTY, STORY_DUE, STORY_TODAY } from './pipelineFixtures';
import { useStageTimer } from './useStageTimer';
import { recommendation } from '../readiness/readinessFixtures';

const opened = vi.hoisted(() => vi.fn());
vi.mock('../readiness/openReadiness', () => ({ openReadiness: opened }));

afterEach(() => {
  cleanup();
  opened.mockReset();
});

const view = (ui: ReactElement) => render(<TooltipProvider>{ui}</TooltipProvider>);
const noop = () => undefined;

function table(overrides: Partial<Parameters<typeof PipelineTable>[0]> = {}) {
  const onGo = vi.fn();
  view(
    <PipelineTable
      rows={buildPipelineRows(MID_BOOK, MID_BOOK_SOURCES)}
      recommendations={MID_BOOK_RECOMMENDATIONS}
      onGo={onGo}
      notify={noop}
      onStatus={noop}
      {...overrides}
    />,
  );
  return { onGo };
}

describe('PipelineTable', () => {
  // The mock's `.cell` fills its column (`width: 100%`), where the badge shape is only a 52 px minimum.
  it('draws each stage cell across its column', () => {
    table();
    expect(document.querySelector('[data-cell]')!.className).toContain('w-full');
  });

  it('one-row-per-chapter-with-stage-cells: a row per chapter and the same width for every stage column', () => {
    table();
    const grid = screen.getByRole('table', { name: 'Chapter pipeline' });
    expect(within(grid).getAllByRole('row')).toHaveLength(MID_BOOK.length + 1);
    const widths = Array.from(grid.querySelectorAll('col')).map((col) => col.style.width);
    // Every stage column holds its cell and 4 px either side; the last also holds the card's 16 px edge (alignment audit XPR2-10).
    expect(widths.slice(3, 9)).toEqual(Array(6).fill('3.75rem'));
    expect(widths[9]).toBe('4.5rem');
    // Recorded and estimated are two columns (owner report, #2251), each on one line.
    expect(widths.slice(1, 3)).toEqual(['4.5rem', '4rem']);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(
      expect.arrayContaining(['Chapter', 'Rec.i', 'Est.i', 'Prep', 'Record', 'Edit', 'Proof', 'Pickups', 'Master', 'QC']),
    );
    // The estimate was headed "Fin." (finished), which read as a measurement.
    expect(screen.queryByText('Fin.')).toBeNull();
  });

  it('centres every column header, the name column included, from one shared treatment', () => {
    table();
    for (const header of screen.getAllByRole('columnheader')) {
      expect(header.className, header.textContent ?? '').toContain('text-center');
    }
  });

  it('left-aligns the chapter name in every row while its header stays centred (owner report, #3426)', () => {
    table();
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[0]!);
    expect(names.length).toBeGreaterThan(0);
    for (const cell of names) {
      expect(cell.className, cell.textContent ?? '').toContain('text-left');
      expect(cell.className, cell.textContent ?? '').not.toContain('text-center');
    }
  });

  it('keeps the board at its natural height: it grows with the chapter list (owner report, #2251)', () => {
    table();
    const region = screen.getByRole('group', { name: 'Chapter pipeline scroll area' });
    expect(region.className).toContain('overflow-x-auto');
    expect(region.className).not.toMatch(/max-h-|overflow-auto|overflow-y/);
  });

  it("shows each row's recorded length beside its estimate, or a word saying why there is none", () => {
    table();
    const c4 = screen.getByRole('img', { name: 'Chapter 4: 30 minutes recorded of about 1 hour estimated' });
    expect(c4.textContent).toBe('0h 30m');
    expect(within(c4.closest('tr')!).getByRole('cell', { name: '1 hour' })).toBeTruthy();
    const c5 = screen.getByRole('img', { name: 'Chapter 5: recorded not read' });
    expect(c5.textContent).toBe('Not read');
  });

  it('draws an under-way stage as a mark that needs no font, never the half-circle glyph', () => {
    table();
    const cell = screen.getByRole('button', { name: 'Chapter 3: Edit in progress' });
    expect(cell.textContent).toBe('');
    expect(cell.querySelector('[data-under-way]')).toBeTruthy();
  });

  it('readiness-chip-sits-on-the-current-stage-cell: on the stage the chapter is in and nowhere else, opening the panel', async () => {
    table();
    const chips = document.querySelectorAll('[data-rchip]');
    expect(Array.from(chips).map((chip) => chip.getAttribute('data-rchip'))).toEqual(['c3', 'c4']);
    expect(chips[0]!.closest('td')).toBe(within(screen.getByRole('button', { name: 'Chapter 3: Edit in progress' }).closest('tr')!).getAllByRole('cell')[5]);
    expect(chips[1]!.closest('td')).toBe(screen.getByRole('button', { name: /^Chapter 4: Record 50% recorded$/ }).closest('td'));
    await userEvent.click(chips[1] as HTMLElement);
    expect(opened).toHaveBeenCalledWith(expect.objectContaining({ chapterId: 'c4' }));
  });

  it('cells-go-to-their-stage-and-chapter: each cell is a button that reports its target and chapter', async () => {
    const { onGo } = table();
    await userEvent.click(screen.getByRole('button', { name: 'Chapter 3: Edit in progress' }));
    await userEvent.click(screen.getByRole('button', { name: 'Chapter 4: Record 50% recorded' }));
    await userEvent.click(screen.getByRole('button', { name: 'Chapter 2: Proof 66%, 6 of 9 notes cleared' }));
    expect(onGo.mock.calls).toEqual([
      ['editing', 'c3'],
      ['booth', 'c4'],
      ['proof', 'c2'],
    ]);
  });

  it('pickups-cell-waits-for-a-full-recording: the cell before the end is not a button', () => {
    table();
    expect(screen.queryByRole('button', { name: /^Chapter 4: Pickups/ })).toBeNull();
    expect(screen.getByRole('img', { name: 'Chapter 4: Pickups waiting for the recording' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chapter 2: Pickups 2 open' })).toBeTruthy();
  });

  it('scrolls inside its panel and is a tab stop', () => {
    table();
    const region = screen.getByRole('group', { name: 'Chapter pipeline scroll area' });
    expect(region.tabIndex).toBe(0);
    expect(region.className).toContain('overflow-x-auto');
    // It says it scrolls: a shadow on the side with more (R4TA-1), and the names stay pinned while the stages move.
    expect(region.className).toContain('scroll-x-edges');
    expect(screen.getByRole('columnheader', { name: 'Chapter' }).className).toContain('sticky');
  });

  it('readiness-chip-inside-its-cell: the chip shares the stage cell instead of hanging off its corner, and the cell gives it room', () => {
    table();
    const chip = document.querySelector<HTMLElement>('[data-rchip="c4"]')!;
    const cell = screen.getByRole('button', { name: /^Chapter 4: Record 50% recorded$/ });
    expect(chip.closest('.absolute')).toBeNull();
    expect(chip.parentElement!.parentElement).toBe(cell.parentElement!.parentElement);
    expect(cell.className).toContain('min-w-0!');
  });
});

describe('PipelineTable, the Prep column', () => {
  // Owner report, #2251: the "?" box beside Prep was not asked for. A chapter whose stage is Prep draws no chip; the verdict is in the cell's tip.
  it('draws no readiness chip in the Prep column and puts the verdict in the cell tip', () => {
    const recommendations = new Map([
      ...MID_BOOK_RECOMMENDATIONS,
      ['c5', recommendation({ chapterId: 'c5', title: 'Chapter 5', from: 'not_started', target: 'recording' })],
    ]);
    table({ recommendations });
    expect(document.querySelector('[data-rchip="c5"]')).toBeNull();
    expect(document.querySelectorAll('[data-rchip]')).toHaveLength(2);
    const cell = screen.getByRole('button', { name: /^Chapter 5: Prep/ });
    expect(cell.closest('td')!.querySelector('[data-rchip]')).toBeNull();
    expect(cell.getAttribute('aria-label')).toMatch(/not started/);
    // The verdict stays reachable without the chip: it is the cell's description.
    expect(cell.getAttribute('aria-description')).toMatch(/Ready/);
  });
});

describe('NextUp', () => {
  const timer = { running: false, onStart: vi.fn() };

  it('next-up-ranks-by-risk-then-group-then-stage: each item has its title, sub line and one action', () => {
    view(<NextUp inputs={NEXT_UP_BUSY} onGo={noop} timer={timer} />);
    const items = within(screen.getByRole('list', { name: 'Next up' })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Finish recording Chapter 4'),
      expect.stringContaining('Pickup session · 4 lines'),
      expect.stringContaining('Chapter 2 fails 1 ACX check'),
    ]);
    expect(within(items[0]!).getByRole('button', { name: 'Open Booth' })).toBeTruthy();
    expect(within(items[1]!).getByRole('button', { name: 'Review pickups' })).toBeTruthy();
    expect(within(items[2]!).getByRole('button', { name: 'Inspect failed check' })).toBeTruthy();
  });

  it("tints each item's disc by its status: recording in progress, an open pickup session a warning, a failed check danger (kinds/statusTone.ts)", () => {
    view(<NextUp inputs={NEXT_UP_BUSY} onGo={noop} timer={timer} />);
    const items = within(screen.getByRole('list', { name: 'Next up' })).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('[data-tone]')?.getAttribute('data-tone'))).toEqual(['info', 'warning', 'danger']);
  });

  // The mock's `.next .ico` (app.css:125): a 30 px rounded square, not a 24 px circle.
  it('draws each disc as a 30 px square on an 8 px radius', () => {
    view(<NextUp inputs={NEXT_UP_BUSY} onGo={noop} timer={timer} />);
    const disc = within(screen.getByRole('list', { name: 'Next up' }))
      .getAllByRole('listitem')[0]!
      .querySelector('[data-tone]') as HTMLElement;
    expect(disc.className).toContain('size-[1.875rem]');
    expect(disc.className).toContain('rounded-lg');
    expect(disc.className).not.toContain('rounded-full');
  });

  it('says the pickups could not be read in place of "Nothing needs you right now." when they were not, and nothing beside other items', () => {
    const { rerender } = view(<NextUp inputs={NEXT_UP_EMPTY} pickupsUnread onGo={noop} timer={timer} />);
    expect(screen.getByText('The pickups could not be read.')).toBeTruthy();
    expect(screen.queryByText('Nothing needs you right now.')).toBeNull();
    rerender(
      <TooltipProvider>
        <NextUp inputs={NEXT_UP_EMPTY} pickupsUnread deliveryUnread onGo={noop} timer={timer} />
      </TooltipProvider>,
    );
    expect(screen.getByText('The pickups and the delivery check could not be read.')).toBeTruthy();
    rerender(
      <TooltipProvider>
        <NextUp inputs={NEXT_UP_BUSY} pickupsUnread onGo={noop} timer={timer} />
      </TooltipProvider>,
    );
    expect(screen.queryByText('The pickups could not be read.')).toBeNull();
  });

  it('says "Nothing needs you right now." when empty', () => {
    view(<NextUp inputs={NEXT_UP_EMPTY} onGo={noop} timer={timer} />);
    expect(screen.getByText('Nothing needs you right now.')).toBeTruthy();
  });

  it('open-booth-is-navigation: it stays enabled when recording is off (#1721), with Start timer beside it and no sentence between them', async () => {
    const onGo = vi.fn();
    view(<NextUp inputs={NEXT_UP_BUSY} onGo={onGo} timer={timer} />);
    const open = screen.getByRole('button', { name: 'Open Booth' }) as HTMLButtonElement;
    expect(open.disabled).toBe(false);
    // Why recording is off is the header's Start session's own reason, said once on the page (alignment audit XPR2-9).
    // Start timer sits in its reason's wrapper (off while the timer is read), still directly beside Open Booth.
    expect(open.nextElementSibling?.contains(screen.getByRole('button', { name: /^Start timer on/ }))).toBe(true);
    await userEvent.click(open);
    expect(onGo).toHaveBeenCalledWith('booth', 'c4');
  });

  it('goes to the Booth, Pickups and Master', async () => {
    const onGo = vi.fn();
    view(<NextUp inputs={NEXT_UP_BUSY} onGo={onGo} timer={timer} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open Booth' }));
    await userEvent.click(screen.getByRole('button', { name: 'Review pickups' }));
    await userEvent.click(screen.getByRole('button', { name: 'Inspect failed check' }));
    expect(onGo.mock.calls).toEqual([['booth', 'c4'], ['pickups'], ['master', 'c2']]);
  });

  it('timer-stays-as-built: Start timer is on the recording item and hidden while a timer runs', async () => {
    const onStart = vi.fn();
    const { rerender } = view(<NextUp inputs={NEXT_UP_BUSY} onGo={noop} timer={{ running: false, onStart }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Start timer on Chapter 4' }));
    expect(onStart).toHaveBeenCalledWith('c4', 'recording');
    rerender(
      <TooltipProvider>
        <NextUp inputs={NEXT_UP_BUSY} onGo={noop} timer={{ running: true, onStart }} />
      </TooltipProvider>,
    );
    expect(screen.queryByRole('button', { name: /Start timer/ })).toBeNull();
  });
});

describe('useStageTimer', () => {
  const session = { id: 's1', chapterId: 'c4', stage: 'recording', startedAt: '2026-10-11T10:00:00Z', source: 'manual' } as const;

  it('calls productionStartTimer and says why a start was refused', async () => {
    const api = {
      productionStartTimer: vi.fn().mockResolvedValue({ status: 'refused', reason: 'timer_running', message: 'Another timer is running.' }),
      productionStopTimer: vi.fn(),
    } satisfies Pick<NarrationApi, 'productionStartTimer' | 'productionStopTimer'>;
    const onChange = vi.fn();
    const { result } = renderHook(() => useStageTimer(api as never, onChange, vi.fn()));
    await act(() => result.current.start('c4', 'recording'));
    expect(api.productionStartTimer).toHaveBeenCalledWith('c4', 'recording');
    expect(result.current.problem).toBe('Another timer is running.');
    expect(onChange).toHaveBeenCalled();
  });

  it('calls productionStopTimer and says what was logged', async () => {
    const api = { productionStartTimer: vi.fn(), productionStopTimer: vi.fn().mockResolvedValue({ stopped: true, session }) };
    const onRunning = vi.fn();
    const { result } = renderHook(() => useStageTimer(api as never, vi.fn(), onRunning));
    await act(() => result.current.stop(() => 'Chapter 4'));
    expect(onRunning).toHaveBeenCalledWith(null);
    expect(result.current.notice).toBe('Timer stopped: the session on Chapter 4 is logged.');
  });
});

describe('PageHeader', () => {
  const header = (over: Partial<Parameters<typeof PageHeader>[0]> = {}) => {
    const handlers = { onStopTimer: vi.fn(), onStartSession: vi.fn(), onExport: vi.fn(), onOpenSchedule: vi.fn() };
    view(
      <PageHeader
        chapters={5}
        words={46500}
        k={calcFor(MID_BOOK)}
        today={STORY_TODAY}
        due={STORY_DUE}
        record={{ ok: true, reason: '' }}
        timerRunning={false}
        {...handlers}
        {...over}
      />,
    );
    return handlers;
  };

  it.each([
    [3, /\(3 days left\)/],
    [0, /\(today\)/],
    [-6, /\(6 days overdue\)/],
  ])('counts %s days to the due date as the Schedule does', (daysLeft, said) => {
    header({ k: calcOf({ daysLeft }) });
    expect(document.body.textContent).toMatch(said);
    expect(document.body.textContent).not.toMatch(/ past\)|\(0 days/);
  });

  it('names the year of a delivery due date that is not in the year of the day', () => {
    header({ due: new Date(STORY_TODAY.getFullYear() + 5, 9, 16) });
    expect(screen.getByText(`Oct 16, ${STORY_TODAY.getFullYear() + 5}`)).toBeTruthy();
  });

  it('header-shows-deadline-tone-verdict-and-actions: figures, the due date, the verdict that opens Schedule, Export and Start session', async () => {
    const h = header();
    expect(screen.getByRole('heading', { level: 1, name: 'Production' })).toBeTruthy();
    expect(screen.getByText(/5 chapters · 46,500 words · delivery due/)).toBeTruthy();
    expect(screen.getByText('Oct 31')).toBeTruthy();
    expect(screen.getByText(/30 days left/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /(On track|Tight|Behind)/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Export status report' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start session' }));
    expect(h.onOpenSchedule).toHaveBeenCalledOnce();
    expect(h.onExport).toHaveBeenCalledOnce();
    expect(h.onStartSession).toHaveBeenCalledOnce();
  });

  it('draws blocks, not figures, the due date or a verdict, while the production log is read, and keeps the title and the actions', () => {
    header({ loading: true, chapters: 0, words: 0, due: null });
    expect(screen.getByRole('heading', { level: 1, name: 'Production' })).toBeTruthy();
    expect(screen.queryByText(/chapters/)).toBeNull();
    expect(screen.queryByText(/no delivery date set/)).toBeNull();
    expect(screen.queryByText('No due date set')).toBeNull();
    expect(screen.queryByRole('button', { name: /(On track|Tight|Behind|No due date set)/ })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Export status report' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start session' })).toBeTruthy();
  });

  it('says "0 chapters" once a read that found nothing has ended, and that no due date is set once, in the pill (alignment audit R3PR1-7)', () => {
    header({ loading: false, chapters: 0, words: 0, due: null });
    expect(screen.getByText('0 chapters · 0 words')).toBeTruthy();
    expect(screen.getAllByText(/no (delivery|due) date set/i)).toHaveLength(1);
    expect(screen.getByText('No due date set')).toBeTruthy();
  });

  it('says the tone in a word and a shape when the due date is close, once, in the verdict pill beside the date (XPR1-13, XPR2-44)', () => {
    header({ due: new Date(2026, 9, 5), k: calcFor(MID_BOOK, new Date(2026, 9, 5)) });
    const pill = screen.getByRole('button', { name: /(Tight|Behind)/ });
    expect(pill.textContent).toMatch(/[!✕]/);
    expect(screen.queryByText(/due soon|overdue or behind/)).toBeNull();
    // The pill sits on the line of figures it is the verdict of, not on a row of its own.
    expect(screen.getByText(/delivery due/).parentElement).toBe(pill.closest('div'));
  });

  it('says why Start session is off once, and not before the capabilities are read (XPR2-9, XPR2-41)', () => {
    header({ loading: true, record: { ok: false, reason: 'No recorder is connected.' } });
    expect(screen.getByRole('button', { name: 'Start session' }).getAttribute('aria-description')).toBeNull();
  });

  it('disables Start session with the record capability reason', () => {
    header({ record: { ok: false, reason: 'No recorder is connected.' } });
    const button = screen.getByRole('button', { name: 'Start session' }) as HTMLButtonElement;
    expect(button.getAttribute('aria-disabled')).toBe('true');
    // The button's own reason, not a line under the header that would move the page when the DAW drops (#4060).
    expect(button.getAttribute('aria-description')).toBe('No recorder is connected.');
    expect(screen.queryByText('No recorder is connected.')).toBeNull();
  });

  it('offers no settings link beside the reason Start session is off: no setting switches recording on', () => {
    header({ record: { ok: false, reason: 'No recorder is connected.' } });
    expect(screen.queryByRole('button', { name: 'Open DAW settings' })).toBeNull();
  });

  it('shows Stop timer only while a timer runs', async () => {
    const h = header({ timerRunning: true });
    await userEvent.click(screen.getByRole('button', { name: 'Stop timer' }));
    expect(h.onStopTimer).toHaveBeenCalledOnce();
  });

  it('says so with no delivery date', () => {
    header({ due: null, k: calcFor(MID_BOOK, null) });
    expect(screen.getByText('No due date set')).toBeTruthy();
    expect(screen.queryByText(/no delivery date set/)).toBeNull();
  });
});

describe('NoManuscript', () => {
  it('the no-manuscript state offers the import button given as a prop and a Set a due date icon', async () => {
    const onSetDueDate = vi.fn();
    view(<NoManuscript projectName="A project" importButton={<button type="button">Import manuscript</button>} onSetDueDate={onSetDueDate} />);
    expect(screen.getByText('Start by importing your manuscript')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import manuscript' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Set a due date' }));
    expect(onSetDueDate).toHaveBeenCalledOnce();
  });
});
