// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { createMockDawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { TooltipProvider } from '../../primitives/Tooltip';
import * as opener from '../../recordingcheck/openCheckRecordings';
import { CheckCountsCard } from './CheckCountsCard';
import { KpiRow } from './KpiRow';
import { ProgressChart } from './ProgressChart';
import { StageBar } from './StageBar';
import { WeekCard } from './WeekCard';
import { COUNTS, FINISHED, MID_BOOK, MID_BOOK_WITH_CREDITS, NO_TAKE_LOG, NOTHING_RECORDED, STORY_TODAY, nameOf, overviewFor } from './overviewFixtures';
import { hm } from '../../schedule/dates';
import { timesLabel } from '../../../timesLabel';
import { RATIO, WPH } from '../../schedule/estimates';
import { deliveryCounts, NOT_MEASURED, stageSegments } from './overviewFigures';

afterEach(cleanup);
const view = (ui: ReactElement) => render(<TooltipProvider>{ui}</TooltipProvider>);

describe('KpiRow', () => {
  const row = (
    overrides: Partial<ReturnType<typeof overviewFor>['kpi']> = {},
    extra: Partial<Parameters<typeof KpiRow>[0]> = {},
    chapters = MID_BOOK,
    due: Date | null = undefined as never,
  ) => {
    const o = due === (undefined as never) ? overviewFor(chapters) : overviewFor(chapters, due);
    const onGo = vi.fn();
    view(<KpiRow {...o.kpi} {...overrides} onGo={onGo} {...extra} />);
    return { onGo, o };
  };

  it('kpi-tiles-read-from-the-plan-and-the-overview', () => {
    row();
    const strip = screen.getByRole('list', { name: 'Production figures' });
    expect(strip).toBeTruthy();
    // Three of five one-hour chapters are recorded or further on, the fourth is half recorded, the fifth not started: the stage bar's own count (3h 30m of 5h 00m, the fourth chapter half recorded).
    expect(screen.getByRole('button', { name: /Recorded audio/ }).textContent).toContain('3h 30m');
    expect(screen.getByRole('button', { name: /Recorded audio/ }).textContent).toContain('/ 5h 00m');
    expect(screen.getByRole('button', { name: /Recording/ }).textContent).toContain('est. 3× not recorded');
    expect(screen.getByRole('button', { name: /Editing \+ proof/ }).textContent).toContain('est. 2.1× + 0.94×');
  });

  // Class guard (#2634): every figure on the strip is a function of one book, the one the stage bar draws.
  it.each([
    ['mid-book', MID_BOOK],
    ['finished', FINISHED],
    ['nothing recorded', NOTHING_RECORDED],
    ['with credits', MID_BOOK_WITH_CREDITS],
  ])('derives every figure of the strip from the stage bar book (%s)', (_name, chapters) => {
    const o = overviewFor(chapters);
    const sum = (keys: string[]) => o.segments.filter((s) => keys.includes(s.key)).reduce((a, s) => a + s.hours, 0);
    const book = sum(['delivered', 'proofed', 'edited', 'recorded', 'unrecorded']);
    const tile = (key: string) => o.tiles.find((t) => t.key === key)!;
    expect(book).toBeCloseTo(o.book.finishedHours, 9);
    expect(o.book.recordedHours).toBeCloseTo(book - sum(['unrecorded']), 9);
    expect(tile('recorded').value).toBe(hm(o.book.recordedHours));
    expect(tile('recorded').unit).toBe(`/ ${hm(book)}`);
    expect(tile('recording').hint).toBe(`est. ${timesLabel(RATIO.rec)} not recorded`);
    expect(tile('editing').hint).toBe(`est. ${timesLabel(RATIO.edit)} + ${timesLabel(RATIO.proof)}`);
    // One book length on the strip: no tile hint prints a total of its own (the 3× and 3.33× work totals were two more "lengths" beside the book's).
    for (const t of o.tiles) for (const m of (t.hint ?? '').match(/\d+:\d{2}/g) ?? []) expect(m).toBe(hm(book));
    // The chart's and the week's targets read the same book.
    expect(o.k.words / WPH).toBeCloseTo(book, 9);
  });

  it('lets every tile button fill its whole cell, so the hover highlight covers the card and not a patch of it', () => {
    row();
    for (const name of [/Recorded audio/, /Recording/, /Editing \+ proof/, /Open pickups/]) {
      const button = screen.getByRole('button', { name });
      // The hint wrapper sits between the cell and the button: it has to fill the cell too, or the button's `size-full` has nothing to fill.
      expect(button.parentElement!.className).toContain('size-full');
      expect(button.className).toContain('size-full');
    }
  });

  it('names the ratio behind an estimate in the tooltip', async () => {
    row();
    await userEvent.hover(screen.getByRole('button', { name: /Recording/ }));
    expect(await screen.findByText('Hours of work, estimated 3× the book’s finished audio not yet recorded')).toBeTruthy();
  });

  it('due-tile-uses-the-deadline-tone', () => {
    row({}, {}, MID_BOOK, new Date(2026, 9, 3));
    expect(screen.getByRole('button', { name: /Due/ }).textContent).toMatch(/Oct 3.*2 days · ! (tight|behind)|✕ behind/);
    cleanup();
    // Every chapter finalized and no pickup open: finished. With open pickups the work is not done, so it is not.
    const done = overviewFor(FINISHED, undefined, undefined, 0);
    view(<KpiRow {...done.kpi} onGo={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Due/ }).textContent).toContain('✓ finished');
    cleanup();
    row({}, {}, FINISHED);
    expect(screen.getByRole('button', { name: /Due/ }).textContent).not.toContain('finished');
  });

  it('due-tile with no due date reads Not set, says where to set one and goes to the schedule', async () => {
    const { onGo } = row({}, {}, MID_BOOK, null);
    const tile = screen.getByRole('button', { name: /Due/ });
    expect(tile.textContent).toBe('DueNot setSet it on the Schedule');
    await userEvent.click(tile);
    expect(onGo).toHaveBeenCalledWith('schedule');
  });

  it('open-pickups-tile-says-minutes-or-the-reason', () => {
    row();
    expect(screen.getByRole('button', { name: /Open pickups/ }).textContent).toContain('about 12 min');
    cleanup();
    view(<KpiRow {...overviewFor(MID_BOOK, undefined, NO_TAKE_LOG).kpi} onGo={vi.fn()} />);
    // A count is measured; it carries no "not measured yet" caption (#2634).
    expect(screen.getByRole('button', { name: /Open pickups/ }).textContent).toBe('Open pickups3');
  });

  it('delivery check reads Not measured yet where the host has no chapter-level source', () => {
    view(<KpiRow {...overviewFor(MID_BOOK, undefined, NO_TAKE_LOG).kpi} onGo={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Delivery check/ }).textContent).toContain(NOT_MEASURED);
  });

  it("the book's pass and fail count comes from the chapters' QC verdicts", () => {
    const master = {
      c1: { mastered: true, qc: 'PASS' },
      c2: { mastered: true, qc: 'PASS' },
      c3: { mastered: true, qc: 'FAIL' },
      c4: { mastered: false, qc: null },
    };
    const delivery = deliveryCounts(['c1', 'c2', 'c3', 'c4', 'c5'], master);
    expect(delivery).toEqual({ ok: true, value: { pass: 2, fail: 1, total: 5 } });
    expect(deliveryCounts(['c1', 'c2'], master)).toEqual({ ok: true, value: { pass: 2, fail: 0, total: 2 } });
    // A review of a chapter that is not narrated is not counted; a book with no review is not measured.
    expect(deliveryCounts(['c5'], master).ok).toBe(false);
    expect(deliveryCounts(['c1'], undefined).ok).toBe(false);
    view(<KpiRow {...overviewFor(MID_BOOK).kpi} delivery={delivery} onGo={vi.fn()} />);
    const tile = screen.getByRole('button', { name: /Delivery check/ }).textContent;
    expect(tile).toContain('2');
    expect(tile).toContain('/ 5');
    expect(tile).toContain('1 fail · 2 unchecked');
  });

  it('tiles-navigate-by-callback', async () => {
    const { onGo } = row();
    const goes: Array<[RegExp, string]> = [
      [/Recorded audio/, 'script'],
      [/Recording/, 'booth'],
      [/Editing \+ proof/, 'editing'],
      [/Open pickups/, 'pickups'],
      [/Delivery check/, 'master'],
      [/Due/, 'schedule'],
    ];
    for (const [name, target] of goes) {
      await userEvent.click(screen.getByRole('button', { name }));
      expect(onGo).toHaveBeenLastCalledWith(target);
    }
  });

  it('target-info-slot renders on the Recording tile and nothing when absent', () => {
    row({}, { targetInfo: <span data-testid="info">i</span> });
    expect(screen.getByTestId('info')).toBeTruthy();
    cleanup();
    row();
    expect(screen.queryByTestId('info')).toBeNull();
  });
});

describe('StageBar', () => {
  it('stage-bar-sums-to-the-book', () => {
    const { segments } = overviewFor(MID_BOOK);
    view(<StageBar segments={segments} wph={9300} />);
    const bar = screen.getByRole('img', { name: 'Book progress by stage' });
    const widths = [...bar.querySelectorAll('i')].map((i) => parseFloat(i.style.width));
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1);
    // A stage with nothing in it draws no segment (a zero-width one painted a sliver, alignment audit R3PR2-13); the legend still names it.
    expect([...bar.querySelectorAll('i')].map((i) => i.title.split(':')[0])).toEqual(['Delivered', 'Edited', 'Recorded', 'Not recorded yet']);
    expect(screen.getByText('Proofed')).toBeTruthy();
    // Chapter 1 is mastered, chapter 2 is in proof (edited), chapter 3 in edit (recorded), chapter 4 half recorded, chapter 5 untouched; a chapter is an hour.
    expect(bar.querySelector('i[title="Delivered: 1 hour"]')).toBeTruthy();
    expect(bar.querySelector('i[title="Proofed: 0 minutes"]')).toBeNull();
    expect(bar.querySelector('i[title="Edited: 1 hour"]')).toBeTruthy();
    expect(bar.querySelector('i[title="Recorded: 1 hour 30 minutes"]')).toBeTruthy();
    expect(bar.querySelector('i[title="Not recorded yet: 1 hour 30 minutes"]')).toBeTruthy();
  });

  // #3443: the legend's figures are drawn as "1h 30m" and spelled out for a screen reader ("1 hour 30 minutes").
  it('spells the legend figures out for a screen reader, and draws them as hours and minutes', () => {
    const { segments } = overviewFor(MID_BOOK);
    view(<StageBar segments={segments} wph={9300} />);
    const recorded = screen.getByText('Recorded').closest('li')!;
    expect(recorded.querySelector('b [aria-hidden="true"]')!.textContent).toBe('1h 30m');
    expect(recorded.querySelector('.sr-only')!.textContent).toBe('1 hour 30 minutes');
  });

  it('says Recorded for the share recorded and has no footnote under the legend', () => {
    const { segments } = overviewFor(MID_BOOK);
    view(<StageBar segments={segments} wph={9300} />);
    expect(screen.getByText(/^Recorded/)).toBeTruthy();
    expect(screen.queryByText(/Recorded, not edited yet/)).toBeNull();
    expect(screen.queryByText(/Estimated from each chapter's words and status/)).toBeNull();
  });

  it('prints a measured rate as whole words, though the hours divide by the exact one', () => {
    view(<StageBar segments={overviewFor(MID_BOOK).segments} wph={(9000 / 5879.9) * 3600} />);
    expect(document.body.innerHTML).toContain('at 5,510 words per finished hour');
  });

  it('draws an empty bar for a book with no words, and still lists the five stages', () => {
    view(<StageBar segments={overviewFor([]).segments} wph={9300} />);
    expect(screen.getByRole('img', { name: 'Book progress by stage' }).querySelectorAll('i')).toHaveLength(0);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
  });
});

describe('stageSegments', () => {
  const hoursOf = (segments: ReturnType<typeof stageSegments>) => Object.fromEntries(segments.map((s) => [s.key, s.hours]));

  it('weights a chapter still in recording by the share of its audio measured, so the bar agrees with the Recorded audio tile', () => {
    const half = MID_BOOK.filter((c) => c.id === 'c4');
    expect(hoursOf(stageSegments(half, WPH, {}))).toMatchObject({ recorded: 0.5, unrecorded: 0.5 });
  });

  it('counts a chapter as delivered only when it is marked finalized and its master passes, so a pass on the master never marks a phase done', () => {
    const [c1] = MID_BOOK;
    const pass = { [c1.id]: { mastered: true, qc: 'PASS' } };
    // Not marked recorded, edited or proofed: the master changes nothing, and nothing is delivered.
    expect(hoursOf(stageSegments([{ ...c1, status: 'recording', recordedSeconds: null }], WPH, pass))).toMatchObject({
      delivered: 0,
      proofed: 0,
      edited: 0,
      recorded: 0,
      unrecorded: 1,
    });
    // Marked proofed (stage Proofing) is only edited, whatever the master says; marked finalized with a passing master it is delivered, and a later stage never counts for less than an earlier one.
    expect(hoursOf(stageSegments([{ ...c1, status: 'proofing' }], WPH, pass))).toMatchObject({ delivered: 0, edited: 1, unrecorded: 0 });
    expect(hoursOf(stageSegments([{ ...c1, status: 'finalized' }], WPH, pass))).toMatchObject({
      delivered: 1,
      proofed: 0,
      edited: 0,
      recorded: 0,
      unrecorded: 0,
    });
    expect(hoursOf(stageSegments([{ ...c1, status: 'finalized' }], WPH, {}))).toMatchObject({ delivered: 0, proofed: 1 });
  });

  it('does not count a chapter whose master fails its checks as delivered', () => {
    const [c1] = MID_BOOK;
    const failing = { [c1.id]: { mastered: true, qc: 'FAIL' } };
    expect(hoursOf(stageSegments([{ ...c1, status: 'finalized' }], WPH, failing))).toMatchObject({ delivered: 0, proofed: 1 });
  });

  it('leaves a reference chapter out of the book', () => {
    const [c1] = MID_BOOK;
    expect(stageSegments([{ ...c1, contentKind: 'reference' }], WPH, {}).every((s) => s.words === 0 && s.percent === 0)).toBe(true);
  });
});

describe('WeekCard', () => {
  // #3443: 3,582 s of a 3,600 s target reads "0h 59m / 1h 00m" and the bar says 99, never 100 before the target is met.
  it('floors the bar like the figures', () => {
    view(<WeekCard figures={{ week: { ok: true, value: 3582 }, target: 3600, last24h: { ok: true, value: 0 } }} />);
    expect(screen.getByRole('progressbar', { name: 'Recorded this week' }).getAttribute('aria-valuenow')).toBe('99');
  });
  it('this-week-sourced-or-reason: with a take log', () => {
    const { week } = overviewFor(MID_BOOK);
    view(<WeekCard figures={week} />);
    expect(screen.getByRole('progressbar', { name: 'Recorded this week' })).toBeTruthy();
    expect(screen.getByText(/recorded$/)).toBeTruthy();
  });

  it('this-week-sourced-or-reason: with none', () => {
    view(<WeekCard figures={overviewFor(MID_BOOK, undefined, NO_TAKE_LOG).week} />);
    expect(screen.getAllByText(NOT_MEASURED)).toHaveLength(2);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});

describe('ProgressChart', () => {
  const chart = (chapters = MID_BOOK, log = undefined as Parameters<typeof overviewFor>[2]) => {
    const o = overviewFor(chapters, undefined, log);
    return view(<ProgressChart k={o.k} wph={9300} start={o.start} today={STORY_TODAY} due={o.kpi.due} recordedHours={o.recordedHours} />);
  };

  it('chart-plan-actual-projection', () => {
    const { container } = chart();
    // The chart draws the plan, the projection and the due line.
    for (const line of ['plan', 'projection', 'due']) expect(container.querySelector(`[data-line="${line}"]`), line).toBeTruthy();
    expect(container.querySelector('[data-marker="today"]')).toBeTruthy();
    expect(screen.getByText(/^done .* \(est\.\)$/)).toBeTruthy();
    const svg = screen.getByRole('img', { name: 'Recorded audio versus plan' });
    expect(document.getElementById(svg.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(/starts .*due .*Today is .*Estimated finish/);
  });

  it('chart-today-label-clears-the-estimate-line: never centred over the dot, where the projection runs up and right from it', () => {
    const { container } = chart(MID_BOOK);
    const dot = container.querySelector('[data-marker="today"]') as SVGCircleElement;
    const label = screen.getByText('today');
    const [x, y, cx, cy] = [label.getAttribute('x'), label.getAttribute('y'), dot.getAttribute('cx'), dot.getAttribute('cy')].map(Number);
    // Beside the dot, never on it, and close enough to read as its label.
    const w = 32;
    const [x1, x2] = label.getAttribute('text-anchor') === 'end' ? [x - w, x] : [x, x + w];
    expect(x2 < cx - 5 || x1 > cx + 5 || y < cy - 8 || y > cy + 8).toBe(true);
    expect(Math.abs((x1 + x2) / 2 - cx)).toBeLessThanOrEqual(64);
  });

  it('chart-today-label-leaves-the-dot-when-the-due-line-is-close: a due date a day away puts no part of the label on the due line', () => {
    const o = overviewFor(MID_BOOK, undefined, undefined);
    const dayAfter = new Date(STORY_TODAY.getTime() + 24 * 3600 * 1000);
    view(
      <ProgressChart
        k={o.k}
        wph={9300}
        start={new Date(STORY_TODAY.getTime() - 20 * 24 * 3600 * 1000)}
        today={STORY_TODAY}
        due={dayAfter}
        recordedHours={0.1}
      />,
    );
    const label = screen.getByText('today');
    const dueX = Number(document.querySelector('[data-line="due"]')!.getAttribute('x1'));
    const x = Number(label.getAttribute('x'));
    const [x1, x2] = label.getAttribute('text-anchor') === 'end' ? [x - 32, x] : [x, x + 32];
    expect(dueX < x1 || dueX > x2).toBe(true);
  });

  it('chart-fills-its-box: follows the width a ResizeObserver reports', () => {
    const callbacks: Array<() => void> = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          callbacks.push(cb);
        }
        observe() {}
        disconnect() {}
      },
    );
    let clientWidth = 900;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => clientWidth);
    chart();
    const svg = screen.getByRole('img', { name: 'Recorded audio versus plan' });
    expect(svg.getAttribute('width')).toBe('900');
    expect(svg.getAttribute('height')).toBe('200');
    clientWidth = 700;
    act(() => callbacks.forEach((cb) => cb()));
    expect(svg.getAttribute('width')).toBe('700');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('a book with nothing recorded still draws', () => {
    chart(NOTHING_RECORDED);
    expect(screen.getByRole('img', { name: 'Recorded audio versus plan' })).toBeTruthy();
  });
});

describe('CheckCountsCard', () => {
  // The card's Check recordings is the shared button (#2833): it opens the one dialog with what needs checking, and the DAW's gate is its own.
  const withApi = (ui: ReactElement, setup: 'reaper' | 'reaper-off' = 'reaper') => {
    const daw = createMockDawClient(DAW_SETUPS[setup], { chapterIds: [], candidateIds: [], findingIds: [] });
    return view(
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{ daw }}>{ui}</PortOverrides>
      </ApiProvider>,
    );
  };

  it('check-counts-from-the-sync-state', async () => {
    const open = vi.spyOn(opener, 'openCheckRecordings').mockReturnValue(() => {});
    withApi(<CheckCountsCard counts={COUNTS} nameOf={nameOf} />);
    // Each state is a button with its count; pressing it lists the chapters, so nothing floats over the card (#4312).
    // A state with no chapters is plain text: there would be nothing to open.
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(expect.arrayContaining(['Out of date 1']));
    for (const [name, list, chapters] of [
      ['Checked, as of last save 2', 'Checked, as of last save chapters', ['Chapter 1', 'Chapter 2']],
      ['Out of date 1', 'Out of date chapters', ['Chapter 3']],
      ['Not checked yet 2', 'Not checked yet chapters', ['Chapter 4', 'Chapter 5']],
    ] as const) {
      await userEvent.click(screen.getByRole('button', { name }));
      expect(
        within(screen.getByRole('list', { name: list }))
          .getAllByRole('listitem')
          .map((li) => li.textContent),
      ).toEqual(chapters);
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('list', { name: list })).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name })));
    }
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check recordings' }).getAttribute('aria-disabled')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Check recordings' }));
    expect(open).toHaveBeenCalledWith(['c3', 'c4', 'c5'], expect.anything());
  });

  it('a state with no chapters is plain text, and focus stays in the card when the open one empties', async () => {
    const card = (stale: string[]) => (
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{}}>
          <CheckCountsCard counts={{ current: ['c1'], stale, never: [] }} nameOf={nameOf} />
        </PortOverrides>
      </ApiProvider>
    );
    const { rerender } = view(card(['c3']));
    act(() => screen.getByRole('button', { name: 'Out of date 1' }).focus());
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    rerender(<TooltipProvider>{card([])}</TooltipProvider>);
    await waitFor(() => expect(focus).toHaveBeenCalledWith({ preventScroll: true }));
    focus.mockRestore();
    expect(screen.queryByRole('button', { name: /^Out of date/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Not checked yet/ })).toBeNull();
    expect(screen.getByText('Out of date')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Checked, as of last save 1' })));
  });

  it('leaves the keyboard where the narrator put it after a press on empty page, when the card’s data changes (#4936)', async () => {
    const card = (stale: string[]) => (
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{}}>
          <CheckCountsCard counts={{ current: ['c1'], stale, never: [] }} nameOf={nameOf} />
        </PortOverrides>
      </ApiProvider>
    );
    const { rerender } = view(card(['c3']));
    const button = screen.getByRole('button', { name: 'Out of date 1' });
    act(() => button.focus());
    fireEvent.pointerDown(document.body);
    act(() => button.blur());
    rerender(<TooltipProvider>{card([])}</TooltipProvider>);
    await act(() => new Promise((done) => setTimeout(done)));
    expect(document.activeElement).toBe(document.body);
  });

  it('is disabled when the DAW cannot review, or nothing needs a check', async () => {
    const open = vi.spyOn(opener, 'openCheckRecordings').mockReturnValue(() => {});
    withApi(<CheckCountsCard counts={COUNTS} nameOf={nameOf} />, 'reaper-off');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check recordings' }).getAttribute('aria-disabled')).toBe('true'));
    await userEvent.click(screen.getByRole('button', { name: 'Check recordings' }));
    expect(open).not.toHaveBeenCalled();
    cleanup();
    withApi(<CheckCountsCard counts={{ current: ['c1'], stale: [], never: [] }} nameOf={nameOf} />);
    expect(screen.getByRole('button', { name: 'Check recordings' }).getAttribute('aria-disabled')).toBe('true');
  });
});
