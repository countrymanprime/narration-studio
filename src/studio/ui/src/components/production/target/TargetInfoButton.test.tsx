// @vitest-environment jsdom
import { TargetPopover } from './TargetPopover';
import { act, cleanup, render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { ProductionPlan, ProductionRateBasis } from '../../../api/contracts/production';
import { createMockApi } from '../../../api/mockApi';
import { TargetInfoButton } from './TargetInfoButton';
import { chaptersOf } from '../../../api/chaptersOf';

// The measured finished lengths (seconds) of chapters 1, 2 and 4, as the shared chapter list carries them.
const LENGTHS: Record<string, number> = { '1': 685, '2': 670, '4': 868 };
const WORDS = [2000, 2500, 4000, 2351];
function mount(opts: { measured?: boolean; basis?: ProductionRateBasis } = {}) {
  const set = vi.fn(async (basis: ProductionRateBasis): Promise<ProductionPlan> => ({
    deadline: null,
    contractedAmount: null,
    payment: 'none',
    rateBasis: basis,
    milestones: [],
  }));
  const api = createMockApi({
    productionPlan: async () => ({ deadline: null, contractedAmount: null, payment: 'none', rateBasis: opts.basis, milestones: [] }),
    // The chapters (their set and words) are the shared list, as on every other page; the overview no longer supplies them.
    manuscriptChapters: async () =>
      chaptersOf(
        WORDS.map((wordCount, index) => ({
          id: String(index + 1),
          title: `Chapter ${index + 1}`,
          index,
          wordCount,
          status: 'recording' as const,
          contentKind: 'narration' as const,
          ...(opts.measured === false || LENGTHS[String(index + 1)] === undefined ? {} : { recordedSeconds: LENGTHS[String(index + 1)] }),
        })),
      ),
    setProductionRateBasis: set,
  });
  render(
    <ApiProvider api={api}>
      <div className="relative" data-testid="kpi">
        <TargetInfoButton />
      </div>
    </ApiProvider>,
  );
  return { set };
}
const icon = () => screen.getByRole('button', { name: 'Finished-hour target' });
const popup = () => screen.findByRole('dialog', { name: 'Finished-hour target' });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('popover-shows-both-rates-and-the-breakdown', () => {
  it('shows the standard and the measured rate, their targets and the breakdown', async () => {
    mount();
    await userEvent.click(icon());
    const pop = await popup();
    await waitFor(() => expect(within(pop).getByText('11,095')).toBeTruthy());
    expect(within(pop).getByText('9,300')).toBeTruthy();
    expect(pop.querySelector('[data-basis="standard"]')?.textContent).toContain('Target 1h 10m');
    expect(pop.querySelector('[data-basis="yours"]')?.textContent).toContain('Target 0h 58m');
    expect(pop.textContent).toContain('Ch 1, Ch 2 and Ch 4 have a measured length: 6,851 words in 0h 37m');
    // The marked figure has a spoken form, as the Target figures beside it do ("0h 37m" is read letter by letter).
    expect(pop.textContent).toContain('6,851 words in 0h 37m37 minutes.');
    expect(within(pop).getByRole('button', { name: 'Standard' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('writes a measured length under a minute as "<0h 01m", with its spoken form, and one word as "1 word"', () => {
    const own = { ok: true as const, value: { wph: 9300, words: 1, seconds: 42, chapters: [{ id: 'c1', tag: 'Ch 1' }] } };
    render(<TargetPopover own={own as never} hours={{ standard: 1, own: 1 }} basis="standard" onBasis={() => undefined} />);
    const text = document.body.textContent ?? '';
    expect(text).toContain('Ch 1 has a measured length: 1 word in <0h 01m');
    expect(text).toContain('less than a minute');
  });

  it('shows a dash and the reason while nothing is measured, and offers no Your pace', async () => {
    mount({ measured: false });
    await userEvent.click(icon());
    const pop = await popup();
    await waitFor(() => expect(pop.textContent).toContain('Your rate is not measured yet. No chapter has a measured length yet.'));
    expect(pop.querySelector('[data-basis="yours"]')?.textContent).toContain('—');
    expect(within(pop).queryByRole('button', { name: 'Your pace' })).toBeNull();
  });
});

// #3946 items 3, 6 and 7: the sentence stays one short line whatever the chapters are called or however many are measured.
describe('the breakdown names few, short chapters and counts the rest', () => {
  const sentence = (tags: string[]): string => {
    const own = { ok: true as const, value: { wph: 9300, words: 9000, seconds: 3600, chapters: tags.map((tag, i) => ({ id: `c${i}`, tag, words: 1 })) } };
    render(<TargetPopover own={own} hours={{ standard: 1, own: 1 }} basis="standard" onBasis={() => undefined} />);
    return document.querySelector('p')?.textContent ?? '';
  };

  it('names five and counts six', () => {
    expect(sentence(['Ch 1', 'Ch 2', 'Ch 3', 'Ch 4', 'Ch 5'])).toMatch(/^Ch 1, Ch 2, Ch 3, Ch 4 and Ch 5 have a measured length/);
    cleanup();
    expect(sentence(Array.from({ length: 6 }, (_, i) => `Ch ${i + 1}`))).toMatch(/^6 chapters have a measured length/);
  });

  it.each([
    ['a title of 10,000 characters with no spaces', ['W'.repeat(10_000), 'Two', 'Three']],
    ['two chapters that read the same', ['Untitled chapter', 'Untitled chapter', 'Three']],
  ])('counts for %s', (_name, tags) => {
    expect(sentence(tags)).toMatch(/^3 chapters have a measured length/);
  });

  it('calls a blank title "Untitled chapter", never a stray comma', async () => {
    const api = createMockApi({
      manuscriptChapters: async () =>
        chaptersOf(
          ['   ', 'Two', 'Three'].map((title, index) => ({
            id: `c${index}`,
            title,
            index,
            wordCount: 2000,
            status: 'recording' as const,
            contentKind: 'narration' as const,
            recordedSeconds: 700,
          })),
        ),
    });
    render(
      <ApiProvider api={api}>
        <TargetInfoButton />
      </ApiProvider>,
    );
    await userEvent.click(icon());
    const pop = await popup();
    await waitFor(() => expect(pop.textContent).toContain('Untitled chapter, Two and Three have a measured length'));
  });
});

describe('basis-switch-writes-the-plan', () => {
  it('writes own for Your pace and standard for Standard', async () => {
    const { set } = mount({ basis: 'own' });
    await userEvent.click(icon());
    const pop = await popup();
    await waitFor(() => expect(within(pop).getByRole('button', { name: 'Your pace' }).getAttribute('aria-pressed')).toBe('true'));
    await userEvent.click(within(pop).getByRole('button', { name: 'Standard' }));
    expect(set).toHaveBeenLastCalledWith('standard');
    await userEvent.click(within(pop).getByRole('button', { name: 'Your pace' }));
    expect(set).toHaveBeenLastCalledWith('own');
  });
});

describe('icon-takes-no-layout-space-and-opens-three-ways', () => {
  it('sits on the corner out of the flow', () => {
    mount();
    expect(icon().className).toContain('absolute');
  });

  it('opens on hover and closes after the pointer leaves, but a click keeps it open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    mount();
    await user.hover(icon());
    await popup();
    await user.unhover(icon());
    await act(async () => void vi.advanceTimersByTime(400));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Finished-hour target' })).toBeNull());

    await user.hover(icon());
    await popup();
    await user.click(icon());
    await user.unhover(icon());
    await act(async () => void vi.advanceTimersByTime(400));
    expect(screen.getByRole('dialog', { name: 'Finished-hour target' })).toBeTruthy();
  });

  // Closing by the pointer leaving hands focus back to the icon a frame or two later; that focus is not a narrator's Tab and must not open the popover again.
  describe('the hand-back of focus after a hover close', () => {
    const hoverClosed = async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      mount();
      await user.hover(icon());
      await popup();
      await user.unhover(icon());
      await act(async () => void vi.advanceTimersByTime(400));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Finished-hour target' })).toBeNull());
      return user;
    };

    it('leaves the keyboard where it was, and the popover stays closed (#3946)', async () => {
      await hoverClosed();
      await act(async () => void vi.advanceTimersByTime(100));
      expect(document.activeElement).toBe(document.body);
      expect(screen.queryByRole('dialog', { name: 'Finished-hour target' })).toBeNull();
    });

    it('is not set when the icon already has focus at the close: the next Tab onto it opens the popover at once', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      mount();
      await user.hover(icon());
      await popup();
      act(() => icon().focus());
      await act(async () => void vi.advanceTimersByTime(50));
      await user.unhover(icon());
      await act(async () => void vi.advanceTimersByTime(400));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Finished-hour target' })).toBeNull());
      act(() => icon().blur());
      await user.tab();
      expect(await popup()).toBeTruthy();
    });

    it("lets the narrator's own Tab onto the icon after it open the popover", async () => {
      const user = await hoverClosed();
      await user.tab();
      expect(await popup()).toBeTruthy();
    });
  });

  it('does not open under a pointer dragged past with a button down (#3946)', () => {
    mount();
    fireEvent.mouseEnter(icon(), { buttons: 1 });
    expect(screen.queryByRole('dialog', { name: 'Finished-hour target' })).toBeNull();
  });

  it('opens on keyboard focus and Escape closes it and returns focus to the icon', async () => {
    mount();
    await userEvent.tab();
    await popup();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Finished-hour target' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(icon()));
    expect(screen.queryByRole('dialog', { name: 'Finished-hour target' })).toBeNull();
  });
});
