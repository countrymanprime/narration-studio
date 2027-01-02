// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contextItemsFor } from '../../../registries/context';
import { CHAPTERS, FilesDemo, Host, TWO_FAIL, ALL_PASS, failingTwo, passing, profile, rowsOf, waiting } from './testFiles';
import { buildRows, openingId } from './rows';
import { HEADER_CLEARANCE } from './FilesTable';
import type { MeasureFileResult } from '../../../types';

afterEach(cleanup);

const mount = (props: Partial<React.ComponentProps<typeof FilesDemo>> = {}, daw?: 'reaper' | 'reaper-off' | 'audacity' | 'builtin') =>
  render(
    <Host daw={daw}>
      <FilesDemo files={TWO_FAIL} {...props} />
    </Host>,
  );
const row = (name: string) => screen.getByRole('row', { name: new RegExp(name) });

describe('Master & QC files', () => {
  it('draws the Text column: a chapter’s current Recording Check, a miss marked, and "Not checked" for a file without one (#2105)', () => {
    const files = [passing('Chapter 01.wav'), passing('Chapter 03.wav'), passing('Chapter 04.wav')];
    const texts = { [files[0]!.path]: { percent: 97, met: true }, [files[1]!.path]: { percent: 71, met: false } };
    mount({ files, chapters: CHAPTERS, chapterRows: true, texts });
    expect(screen.getByRole('columnheader', { name: 'Text' })).toBeTruthy();
    const textOf = (name: string) => within(row(name)).getAllByRole('cell')[6]!;
    expect(textOf('Chapter 1: Down the Rabbit-Hole').textContent).toContain('97%');
    expect(textOf('Chapter 3').textContent).toContain('71%');
    expect(textOf('Chapter 3').textContent).toContain('(not met)');
    expect(textOf('Chapter 4: The Rabbit Sends in a Little Bill').textContent).toContain('Not checked');
    expect(textOf('Chapter 4: The Rabbit Sends in a Little Bill').textContent).not.toContain('(not met)');
  });

  it('labels each file with the chapter heading in the manuscript style, and the retail sample row', () => {
    const files = [...TWO_FAIL, passing('Retail Sample.wav'), passing('Interlude.wav')];
    mount({ files, chapters: CHAPTERS });
    expect(row('Chapter 1: Down the Rabbit-Hole')).toBeTruthy();
    expect(row('Chapter 3')).toBeTruthy();
    expect(row('Chapter 4: The Rabbit Sends in a Little Bill')).toBeTruthy();
    expect(row('Retail sample')).toBeTruthy();
    // A file that matches no chapter keeps its file name.
    expect(row('Interlude.wav')).toBeTruthy();
    expect(screen.queryByText('Chapter 01.wav')).toBeNull();
  });

  it('opens-on-the-first-file-that-fails: and tells the page so it can move the chapter bar', async () => {
    const onSelected = vi.fn();
    mount({ onSelected });
    await waitFor(() => expect(onSelected).toHaveBeenCalledWith(failingTwo().path));
    expect(row('Chapter 04').getAttribute('aria-selected')).toBe('true');
    expect(openingId(rowsOf(ALL_PASS))).toBe(ALL_PASS[0]!.path);
  });

  // jsdom has no layout: the box is 100 px tall and every row lies below it, so bringing the selected one in moves the box.
  const layout = () => {
    const scrolled: string[] = [];
    const paged = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return (this.tagName === 'TR' ? { top: 200, bottom: 240, height: 40 } : { top: 0, bottom: 100, height: 0 }) as DOMRect;
    });
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.textContent ?? '');
    };
    return {
      /** The rows the page itself was asked to move for. */
      scrolled,
      box: () => screen.getByRole('group', { name: 'Per-file checks scroll area' }),
      restore: () => {
        paged.mockRestore();
        Element.prototype.scrollIntoView = original;
      },
    };
  };

  // #4631: stepping to a chapter scrolls the table's box, never the page, so the chapter arrows stay under the pointer.
  it('brings the selected row into the capped, scrolling box without moving the page', async () => {
    const page = layout();
    try {
      mount();
      await waitFor(() => expect(page.box().scrollTop).toBeGreaterThan(0));
      expect(page.scrolled).toEqual([]);
    } finally {
      page.restore();
    }
  });

  // The kept chapter, or a `#file=` link, is selected before the delivery profile and the files are read: the box and its rows come later, and the selected row is still brought into view.
  it('scrolls a row selected before the table existed once the table and its rows arrive', () => {
    const page = layout();
    try {
      const target = failingTwo().path;
      const view = render(
        <Host>
          <FilesDemo files={TWO_FAIL} initial={target} noProfile />
        </Host>,
      );
      view.rerender(
        <Host>
          <FilesDemo files={TWO_FAIL} initial={target} />
        </Host>,
      );
      expect(page.box().scrollTop).toBeGreaterThan(0);
    } finally {
      page.restore();
    }
  });

  // A newer engine's scrollIntoView answers with a promise, which must not become the effect's cleanup; and a link is followed once.
  it('shows a linked row by moving the page once, and survives stepping away and back', () => {
    const page = layout();
    Element.prototype.scrollIntoView = function (this: Element) {
      page.scrolled.push(this.textContent ?? '');
      return Promise.resolve() as unknown as void;
    };
    try {
      const target = failingTwo().path;
      const table = (selected: string) => (
        <Host>
          <FilesDemo files={TWO_FAIL} initial={selected} linked={target} />
        </Host>
      );
      const view = render(table(target));
      fireEvent.click(row('Chapter 01'));
      fireEvent.click(row('Chapter 04'));
      expect(page.scrolled).toHaveLength(1);
      view.unmount();
    } finally {
      page.restore();
    }
  });

  // jsdom has no layout: this checks the clearance is set on the scrolling box (the real heights are checked by hand, see the pull request). With the sticky header 36 px tall, a row scrolled
  // into view upwards would otherwise stop under it.
  it('keeps the scrolling box clear of the sticky header, so a row scrolled into view stops below it', () => {
    mount();
    const box = screen.getByRole('group', { name: 'Per-file checks scroll area' });
    expect(box.className).toContain(HEADER_CLEARANCE);
    expect(HEADER_CLEARANCE).toBe('[scroll-padding-top:2.25rem]'); // 2.25rem is the header row's 36 px
    expect(box.querySelector('thead')?.className).toContain('sticky');
  });

  it('chapter-4-fails-two-checks-the-cells-are-red-and-the-detail-says-why', async () => {
    mount();
    const r = row('Chapter 04');
    expect(within(r).getByText('Fail')).toBeTruthy();
    const red = [...r.querySelectorAll('td span.font-semibold')].map((x) => x.textContent).filter((t) => t?.includes('not met'));
    expect(red).toEqual(['✕ −57.8 (not met)', '✕ 0.4 (not met)']);
    expect(await screen.findByText(/· Why it fails/)).toBeTruthy();
    const failed = screen.getAllByRole('listitem').filter((li) => within(li).queryByText('Fail'));
    expect(failed).toHaveLength(2);
    expect(failed[0]!.textContent).toContain('Noise floor');
    expect(failed[0]!.textContent).toContain('limit:');
    expect(within(row('Chapter 01')).getByText('Pass')).toBeTruthy();
  });

  it('a-waiting-row-says-what-it-waits-on: and its detail says it is not mastered; a chapter with no file reads "Not mastered yet"', async () => {
    mount();
    const r = row('Chapter 03');
    expect(within(r).getByText('Waiting to be measured · not mastered')).toBeTruthy();
    expect(within(r).getByText('Waiting')).toBeTruthy();
    await userEvent.click(r);
    expect(screen.getByText(/· Not mastered/)).toBeTruthy();
    expect(screen.getByText('Waiting to be measured.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Play the quietest 5 s' })).toBeNull();
    cleanup();
    mount({ initial: 'C:/Renders/none.wav' });
    expect(screen.getByText('Not mastered yet.')).toBeTruthy();
    expect(document.querySelector('tr[aria-selected="true"]')).toBeNull();
  });

  it('selecting-a-file-moves-the-shared-chapter-and-arrow-keys-move-between-files: roving tabindex, Enter selects', async () => {
    const onSelected = vi.fn();
    mount({ onSelected, initial: ALL_PASS[0]!.path });
    const first = row('Chapter 01');
    await waitFor(() => expect(first.tabIndex).toBe(0));
    expect(row('Chapter 02').tabIndex).toBe(-1);
    expect(screen.getByRole('grid', { name: 'Per-file checks' })).toBeTruthy();
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(onSelected).toHaveBeenLastCalledWith(ALL_PASS[1]!.path);
    await waitFor(() => expect(row('Chapter 02').tabIndex).toBe(0));
    expect(document.activeElement).toBe(row('Chapter 02'));
    fireEvent.keyDown(row('Chapter 02'), { key: 'ArrowUp' });
    expect(onSelected).toHaveBeenLastCalledWith(ALL_PASS[0]!.path);
    fireEvent.keyDown(row('Chapter 01'), { key: 'End' });
    expect(onSelected).toHaveBeenLastCalledWith(failingTwo().path);
    fireEvent.keyDown(row('Chapter 03'), { key: 'Enter' });
    expect(onSelected).toHaveBeenLastCalledWith(waiting().path);
  });

  // #4984: a chapter with no file selects no row, so the keyboard rests on the first row. A step counts from that row, not from "none".
  it('counts the first arrow from the row with the keyboard when no row is selected', async () => {
    mount({ initial: 'no-such-chapter' });
    const [first, second] = [...document.querySelectorAll<HTMLElement>('tr[data-row]')];
    expect(document.querySelector('tr[aria-selected="true"]')).toBeNull();
    expect(first!.tabIndex).toBe(0);
    first!.focus();
    await userEvent.setup().keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(second);
    expect(second!.getAttribute('aria-selected')).toBe('true');
  });

  it('says under each failed check which stage puts it right, and nothing under a passing one (#3792)', () => {
    mount({ files: [failingTwo()], initial: failingTwo().path });
    const lines = screen.getAllByRole('listitem').filter((item) => item.querySelector('strong') !== null);
    expect(lines.map((item) => item.querySelector('strong')!.textContent)).toEqual(['Recording.', 'Editing.']);
    for (const line of lines) expect(line.textContent).toContain('Fail');
  });

  it('says a message several rows share once, in the card, and keeps a message of its own in its row (R4MS1-6, R3MS-3)', () => {
    const stopped = (name: string): MeasureFileResult => ({ ...waiting(name), status: 'cancelled' });
    const broke = { ...waiting('Chapter 05.wav'), status: 'failed' as const, error: 'not a RIFF/WAVE file' };
    mount({ files: [passing(), stopped('Chapter 02.wav'), stopped('Chapter 03.wav'), broke] });
    const card = screen.getByRole('region', { name: 'Per-file checks' });
    expect(within(card).getByText('2 rows marked Not measured: the check stopped before these files · not mastered.')).toBeTruthy();
    expect(within(row('Chapter 02')).queryByText(/stopped/)).toBeNull();
    expect(within(row('Chapter 02')).getByText('Not measured')).toBeTruthy();
    expect(within(row('Chapter 05')).getByText('Could not be measured: not a RIFF/WAVE file · not mastered')).toBeTruthy();
    // An error that stopped the run is not called a cancel.
    expect(screen.queryByText(/cancelled/)).toBeNull();
  });

  it('no-row-for-an-unmeasured-rule: nothing is invented for a rule the host did not measure', () => {
    const [one] = rowsOf([passing()]);
    expect(one!.checks.map((c) => c.ruleId)).not.toContain('acx.format'); // not_checked
    const unmeasured = passing();
    unmeasured.rules = unmeasured.rules.map((r) =>
      r.ruleId === 'acx.rms' ? { ...r, status: 'not_measurable' as const, value: null } : r.ruleId === 'acx.peak' ? { ...r, status: 'off' as const } : r,
    );
    unmeasured.report = { ...unmeasured.report!, rms_dbfs: null };
    const [none] = buildRows([unmeasured], profile);
    expect(none!.checks.map((c) => c.ruleId)).not.toContain('acx.rms');
    expect(none!.checks.map((c) => c.ruleId)).not.toContain('acx.peak');
    expect(none!.rms).toEqual({ text: '—', missed: false });
  });

  it('recheck-play-and-open-go-through-the-daw-by-capability: the label reads the DAW name, the reason is the capability’s', async () => {
    const actions = { onPlayQuietest: vi.fn(), onOpenInDaw: vi.fn(), onRecheck: vi.fn() };
    mount({ actions });
    const open = await screen.findByRole('button', { name: 'Open in REAPER' });
    await userEvent.click(open);
    expect(actions.onOpenInDaw).toHaveBeenCalledWith(failingTwo().path);
    await userEvent.click(screen.getByRole('button', { name: 'Play the quietest 5 s' }));
    expect(actions.onPlayQuietest).toHaveBeenCalledWith(failingTwo().path);
    await userEvent.click(screen.getByRole('button', { name: 'Check the files again' }));
    expect(actions.onRecheck).toHaveBeenCalled();
    cleanup();
    mount({ actions: { onPlayQuietest: vi.fn(), onOpenInDaw: vi.fn(), onRecheck: vi.fn() } }, 'audacity');
    expect(await screen.findByRole('button', { name: 'Open in Audacity' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /REAPER/ })).toBeNull();
    cleanup();
    const off = { onPlayQuietest: vi.fn(), onOpenInDaw: vi.fn(), onRecheck: vi.fn() };
    mount({ actions: off }, 'reaper-off');
    const blocked = await screen.findByRole('button', { name: 'Open in REAPER' });
    await waitFor(() => expect(blocked.getAttribute('aria-disabled')).toBe('true'));
    await userEvent.click(blocked);
    expect(off.onOpenInDaw).not.toHaveBeenCalled();
  });

  it('right-click-on-a-file-offers-its-checks', async () => {
    const actions = { onPlayQuietest: vi.fn(), onOpenInDaw: vi.fn(), onRecheck: vi.fn() };
    mount({ actions });
    await screen.findByRole('button', { name: 'Open in REAPER' });
    // The provider registers in a passive effect, which can land a tick after the button shows the DAW's name.
    await waitFor(() =>
      expect(contextItemsFor(row('Chapter 03'))!.map((i) => i.label)).toEqual([
        'Show the checks',
        'Play the quietest 5 s',
        'Open in REAPER',
        'Check the files again',
      ]),
    );
    const items = contextItemsFor(row('Chapter 03'))!;
    expect(items.find((i) => i.key === 'play')!.unavailable).toBeTruthy();
    items.find((i) => i.key === 'open')!.onSelect();
    expect(actions.onOpenInDaw).toHaveBeenCalledWith(waiting().path);
    expect(contextItemsFor(document.body)).toBeNull();
  });

  it('the-verdict-is-never-colour-alone: Pass/Fail pills carry words, a failing cell a shape and words', () => {
    mount();
    expect(within(row('Chapter 04')).getByText('Fail').closest('span')!.textContent).toBe('✕Fail');
    expect(within(row('Chapter 04')).getAllByText(/\(not met\)/)).toHaveLength(2);
    expect(within(row('Chapter 01')).getByText('Pass')).toBeTruthy();
  });
});

// #2635 and #2639: at 390 px the table stacks its rows instead of clipping Result off-screen, and 15 chapter rows scroll inside the card.
describe('the file table at narrow widths and long books', () => {
  const many = Array.from({ length: 15 }, (_, i) => passing(`Chapter ${String(i + 1).padStart(2, '0')}.wav`));
  const region = () => screen.getByRole('group', { name: 'Per-file checks scroll area' });

  it('caps its height and scrolls inside the card with the header pinned, a tab stop for the keyboard (rule 6)', () => {
    mount({ files: many });
    expect(region().className).toMatch(/max-h-\[\d+rem\]/);
    expect(region().className).toContain('overflow-auto');
    expect(region().className).toContain('scroll-x-edges');
    expect(region().tabIndex).toBe(0);
    expect(screen.getByRole('columnheader', { name: 'File' }).closest('thead')!.className).toContain('sticky');
  });

  it('keeps a very long, right-to-left or emoji name in its own cell: it wraps, reads from its own side, and Result keeps its place', () => {
    const names = [`${'פרק ראשון — הארנב הלבן '.repeat(6)}.wav`, `Chapter 🐇🐇🐇 ${'Down-the-Rabbit-Hole-'.repeat(8)}.wav`];
    mount({ files: names.map((name) => passing(name)) });
    for (const row of screen.getAllByRole('row').filter((r) => r.hasAttribute('data-row'))) {
      const cells = within(row).getAllByRole('cell');
      expect(cells[0]!.className).toContain('break-words');
      expect(cells[0]!.className).toContain('@max-[44rem]:mr-[6.5rem]');
      expect(cells[0]!.querySelector('[dir="auto"]')).toBeTruthy();
      expect(within(cells[7]!).getByText('Pass')).toBeTruthy();
    }
    expect(screen.getAllByText(/פרק ראשון/).length).toBeTruthy();
    expect(screen.getAllByText(/🐇🐇🐇/).length).toBeGreaterThan(0);
  });

  it('is not a tab stop of its own while the list is short', () => {
    mount({ files: many.slice(0, 3) });
    expect(region().getAttribute('tabindex')).toBeNull();
  });

  it('stacks a row under the table floor: name and Result on one line, the measurements under them', () => {
    mount({ files: many });
    expect(region().className).toContain('@container');
    const table = screen.getByRole('grid', { name: 'Per-file checks' });
    expect(table.className).toContain('@max-[44rem]:block');
    expect(table.className).toContain('@max-[44rem]:min-w-0');
    expect(table.className).toContain('@max-[44rem]:[&>thead]:sr-only');
    const first = row('Chapter 01');
    expect(first.className).toContain('@max-[44rem]:grid!');
    const cells = within(first).getAllByRole('cell');
    expect(cells[0]!.className).toContain('@max-[44rem]:row-1');
    expect(cells[7]!.className).toContain('@max-[44rem]:row-1');
    // Each stacked measurement carries its heading, drawn from the same text as the column header (they cannot drift), and hidden from a
    // screen reader, which has the header row.
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);
    [1, 2, 3, 4, 5, 6].forEach((index) => {
      const heading = cells[index]!.querySelector('[aria-hidden="true"]');
      expect(heading?.textContent).toBe(headers[index]);
      expect(heading?.className).toContain('@max-[44rem]:block');
    });
  });
});
