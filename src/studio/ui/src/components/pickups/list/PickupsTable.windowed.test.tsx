// @vitest-environment jsdom
// A long list draws only the rows near the view (#4351). The keyboard, a jump, the way back from the Booth, a removal and a scroll must still reach
// and keep the right line, whether or not its row was drawn.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { PickupItem } from '../../../api/contracts/pickups';
import { createMockApi } from '../../../api/mockApi';
import { OverlayProvider } from '../../../overlay/OverlayProvider';
import { createOverlayService } from '../../../overlay/overlayService';
import { TooltipProvider } from '../../primitives/Tooltip';
import { WINDOW_AFTER } from '../../../hooks/rowWindow';
import { CHAPTERS, MIXED } from './pickupFixtures';
import { PickupsTable } from './PickupsTable';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Props = Parameters<typeof PickupsTable>[0];

const lines = (count: number): PickupItem[] =>
  Array.from({ length: count }, (_, i) => ({ ...MIXED[0]!, id: `you:c1-${i}`, chapterId: 'c1', time: i, script: `Line ${i}`, done: false, included: true }));

function setup(count: number, over: Partial<Props> = {}) {
  const fns = {
    onScope: vi.fn(),
    onStep: vi.fn(),
    onAdd: vi.fn().mockResolvedValue(undefined),
    onSetIncluded: vi.fn().mockResolvedValue(undefined),
    onSetDone: vi.fn().mockResolvedValue(undefined),
    onRemove: vi.fn().mockResolvedValue(undefined),
    onOpenInBooth: vi.fn(),
    onOpenInScript: vi.fn(),
    onGoToProof: vi.fn(),
    onReload: vi.fn(),
  };
  const service = createOverlayService();
  const host = createMockApi();
  const tree = (props: Partial<Props>) => (
    <ApiProvider api={host}>
      <TooltipProvider>
        <OverlayProvider service={service}>
          <PickupsTable
            pickups={lines(count)}
            read={{ kind: 'ready', readAt: 0 }}
            chapters={CHAPTERS}
            scope="all"
            currentChapterId="c1"
            chaptersToCheck={[]}
            {...fns}
            {...props}
          />
        </OverlayProvider>
      </TooltipProvider>
    </ApiProvider>
  );
  const view = render(tree(over));
  return { ...fns, rerender: (props: Partial<Props>) => view.rerender(tree(props)), user: userEvent.setup() };
}

const drawn = () => [...document.querySelectorAll<HTMLElement>('tr[data-pk]')].map((row) => row.dataset.pk);
const rowOf = (index: number) => document.querySelector<HTMLTableRowElement>(`tr[data-pk="you:c1-${index}"]`);
const focusedId = () => (document.activeElement as HTMLElement | null)?.dataset.pk;

describe('PickupsTable with a long list', () => {
  it('draws a short list whole and says no row count', () => {
    setup(WINDOW_AFTER - 1);
    expect(drawn()).toHaveLength(WINDOW_AFTER - 1);
    expect(screen.getByRole('table', { name: 'Pickups' }).hasAttribute('aria-rowcount')).toBe(false);
  });

  it('draws a bounded number of rows of 5,000 and says where each stands', () => {
    setup(5000);
    expect(drawn().length).toBeLessThan(60);
    expect(document.querySelectorAll('*').length).toBeLessThan(3000);
    expect(screen.getByRole('table', { name: 'Pickups' }).getAttribute('aria-rowcount')).toBe('5002');
    expect(document.querySelector('tbody')!.textContent).toContain('5,000 open');
    // Header row 1, the chapter's band 2, the first line 3.
    expect(rowOf(0)!.getAttribute('aria-rowindex')).toBe('3');
  });

  it('moves with Down past the rows that were drawn', async () => {
    const { user } = setup(400);
    rowOf(0)!.focus();
    const beyond = drawn().length + 5;
    for (let i = 0; i < beyond; i++) await user.keyboard('{ArrowDown}');
    expect(focusedId()).toBe(`you:c1-${beyond}`);
  });

  // The height held while rows are swapped must not stay once the list is short again (all chapters, then one of them).
  it('lets go of the held height when the list becomes short', async () => {
    const view = setup(400);
    const box = () => screen.getByRole('table', { name: 'Pickups' }).parentElement!;
    view.rerender({ pickups: lines(20) });
    await waitFor(() => expect(drawn()).toHaveLength(20));
    expect(box().style.minHeight).toBe('');
  });

  // The same through a chapter with no lines, where the table itself goes: whatever takes its place must not keep the long list's height.
  it('lets go of the held height through an empty chapter', async () => {
    const view = setup(400);
    const box = () => screen.getByRole('table', { name: 'Pickups' }).parentElement!;
    view.rerender({ scope: 'c2' });
    const empty = screen.getByText('No pickups for this chapter').parentElement!;
    expect(empty.style.minHeight).toBe('');
    view.rerender({ pickups: lines(5) });
    await waitFor(() => expect(drawn()).toHaveLength(5));
    expect(box().style.minHeight).toBe('');
  });

  it('draws and focuses a line a jump picks, however far down', async () => {
    const view = setup(5000);
    expect(rowOf(4000)).toBeNull();
    view.rerender({ reveal: { id: 'you:c1-4000', n: 1 } });
    await waitFor(() => expect(focusedId()).toBe('you:c1-4000'));
    expect(rowOf(4000)!.getAttribute('aria-selected')).toBe('true');
  });

  it('goes back to the line left in the Booth, however far down', async () => {
    setup(5000, { returnTo: 'you:c1-3000' });
    await waitFor(() => expect(focusedId()).toBe('you:c1-3000'));
  });

  it('keeps the focused row drawn when the view scrolls far from it', async () => {
    const { user } = setup(5000);
    await user.click(within(rowOf(1)!).getAllByRole('cell')[1]!);
    const body = rowOf(1)!.closest('tbody')!;
    body.getBoundingClientRect = () => ({ top: -100_000, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: -100_000, toJSON: () => ({}) });
    fireEvent.scroll(window);
    await waitFor(() => expect(drawn()).toContain('you:c1-1400'));
    expect(focusedId()).toBe('you:c1-1');
  });

  // Tab from a control in the kept row goes to the next line, not to whatever row the view has (#4386).
  it('keeps the rows beside the focused one drawn when the view scrolls far', async () => {
    setup(5000, { returnTo: 'you:c1-1000' });
    await waitFor(() => expect(focusedId()).toBe('you:c1-1000'));
    const body = rowOf(1000)!.closest('tbody')!;
    body.getBoundingClientRect = () => ({ top: -200_000, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: -200_000, toJSON: () => ({}) });
    fireEvent.scroll(window);
    await waitFor(() => expect(drawn()).toContain('you:c1-2810'));
    expect(drawn()).toContain('you:c1-999');
    expect(rowOf(1000)!.nextElementSibling!.hasAttribute('data-show-where')).toBe(true);
  });

  // A chapter's band stands between the two lines and takes no focus: the neighbours kept are pickups.
  it('keeps Tab and Shift+Tab on the next and previous line across a chapter band', async () => {
    const two = lines(400).map((pickup, i) => (i < 200 ? pickup : { ...pickup, chapterId: 'c2' }));
    const { user } = setup(400, { pickups: two, returnTo: 'you:c1-199' });
    await waitFor(() => expect(focusedId()).toBe('you:c1-199'));
    const body = rowOf(199)!.closest('tbody')!;
    body.getBoundingClientRect = () => ({ top: -26_000, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: -26_000, toJSON: () => ({}) });
    fireEvent.scroll(window);
    await waitFor(() => expect(drawn()).toContain('you:c1-365'));
    expect(drawn()).toContain('you:c1-198');
    expect(drawn()).toContain('you:c1-200');
    // Past the focused row's own controls and its Show where, Tab lands in the next line.
    const inRow = () => (document.activeElement as HTMLElement).closest<HTMLElement>('tr[data-pk]')?.dataset.pk;
    for (let press = 0; press < 20 && (inRow() === 'you:c1-199' || !inRow()); press++) await user.tab();
    expect(inRow()).toBe('you:c1-200');
  });

  it('keeps a focused Show where button drawn when the view scrolls far from it', async () => {
    const { user } = setup(5000);
    await user.click(within(rowOf(1)!).getAllByRole('cell')[1]!);
    const button = within(document.querySelector<HTMLElement>('tr[data-show-where]')!).getByRole('button', { name: 'Go to the note in Proof' });
    button.focus();
    const body = rowOf(1)!.closest('tbody')!;
    body.getBoundingClientRect = () => ({ top: -100_000, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: -100_000, toJSON: () => ({}) });
    fireEvent.scroll(window);
    await waitFor(() => expect(drawn()).toContain('you:c1-1400'));
    expect(document.activeElement).toBe(button);
    expect(button.isConnected).toBe(true);
  });

  // With both spacers replaced the table is empty for a moment, and WebKit puts the scroll back at the top.
  it('keeps the spacer elements while the rows between them are swapped', async () => {
    setup(5000);
    const body = rowOf(0)!.closest('tbody')!;
    const scrollTo = (px: number) => {
      body.getBoundingClientRect = () => ({ top: -px, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: -px, toJSON: () => ({}) });
      fireEvent.scroll(window);
    };
    const spacers = () => [...body.querySelectorAll('tr[aria-hidden="true"]')];
    scrollTo(100_000);
    await waitFor(() => expect(drawn()).toContain('you:c1-1400'));
    const before = spacers();
    // Above the kept first line (the band), between it and the view, and below the view.
    expect(before).toHaveLength(3);
    scrollTo(200_000);
    await waitFor(() => expect(drawn()).toContain('you:c1-2810'));
    expect(spacers()).toHaveLength(3);
    spacers().forEach((spacer, i) => expect(spacer).toBe(before[i]));
  });

  it('puts focus on the next line after a removal at the edge of what is drawn', async () => {
    const all = lines(400);
    const view = setup(400, { pickups: all });
    view.onRemove.mockImplementation(async (id: string) => {
      view.rerender({ pickups: all.filter((pickup) => pickup.id !== id), onRemove: view.onRemove });
      return undefined;
    });
    const last = drawn().length - 1;
    await view.user.click(within(rowOf(last)!).getByRole('button', { name: /^Remove from pickups:/ }));
    await waitFor(() => expect(focusedId()).toBe(`you:c1-${last + 1}`));
  });
});
