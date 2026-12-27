// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../../api/ApiContext';
import { overlay } from '../../../../overlay/overlayService';
import { StudioProvider } from '../../../../studio/StudioProvider';
import { WPH } from '../../../schedule/estimates';
import { CREDITS, ONE, TWO, chapterHost } from './chapterFixtures';
import { cardFacts, ChapterCard, HeldChapterCard } from './ChapterCard';

/** The facts paragraph, whose facts are separate unbreakable spans (alignment audit XSC-10), matched on its whole text. */
const factsLine = (pattern: RegExp) => (_: string, element: Element | null) =>
  element?.tagName === 'P' && pattern.test((element.textContent ?? '').replace(/\u00a0/g, ' '));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mount(props: Partial<React.ComponentProps<typeof ChapterCard>> = {}) {
  render(
    <ApiProvider api={chapterHost()}>
      <StudioProvider>
        <ChapterCard chapter={TWO} previous={ONE} wph={WPH} onRecord={() => undefined} {...props} />
      </StudioProvider>
    </ApiProvider>,
  );
}

describe('chapter card', () => {
  it('says on a card still to be recorded that it is over the longest file, and nothing on one that is not (#3788)', () => {
    const lengthLimit = { minutes: 120, owner: 'ACX’s' };
    const long = { ...TWO, wordCount: 20_800, status: 'not_started' as const };
    mount({ chapter: long, lengthLimit });
    const line = screen.getByText('Over ACX’s 120 min limit for one file.').closest('p')!;
    expect(line.textContent).toContain('Plan where to split it.');
    cleanup();
    mount({ chapter: { ...long, status: 'editing' }, lengthLimit });
    expect(screen.queryByText(/limit for one file/)).toBeNull();
    cleanup();
    mount({ lengthLimit });
    expect(screen.queryByText(/limit for one file/)).toBeNull();
  });

  it('shows the boundary, label, title, words, finished minutes and the facts line', async () => {
    mount();
    expect(screen.getByText('End of Chapter 1 · 3,182 words')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Chapter 2: The Salt Marsh' })).toBeTruthy();
    const minutes = Math.floor((TWO.wordCount * 60) / WPH);
    await vi.waitFor(() =>
      expect(screen.getByText(factsLine(new RegExp(`2,044 words · about ${minutes} min finished audio · 1 note`))).textContent).toContain(
        'without pronunciation',
      ),
    );
  });

  // The mock's card text is Plex Sans (`--f-body`), its title line-height 1.45 and its card an 8 px radius (app.css:143-145).
  it('draws the card in Plex Sans on the roomy frame, with a stacked title', () => {
    mount();
    const card = screen.getByRole('region', { name: /chapter card/ });
    expect(card.className).toContain('IBM_Plex_Sans');
    expect(card.className).not.toContain('font-sans');
    expect(card.className).toContain('rounded-lg');
    expect(within(card).getByText('Chapter 2').className).toContain('block');
    expect(within(card).getByText('The Salt Marsh').className).toContain('block');
  });

  it('names its region by number and title, so two chapters with one title are two landmarks', () => {
    mount();
    expect(screen.getByRole('region', { name: /^Chapter 2/ }).getAttribute('aria-label')).toMatch(/The Salt Marsh/);
    cleanup();
    mount({ chapter: { ...TWO, id: 'other', index: 7 }, previous: undefined });
    expect(screen.getByRole('region', { name: /The Salt Marsh/ }).getAttribute('aria-label')).not.toBe('The Salt Marsh');
  });

  it('titles a credits chapter and names it in lower case at the boundary after it', () => {
    mount({ chapter: CREDITS, previous: undefined });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toMatch(/^Opening Credits/);
    cleanup();
    mount({ chapter: ONE, previous: CREDITS });
    expect(screen.getByText('End of opening credits · 120 words')).toBeTruthy();
  });

  it('makes its heading focusable by script, not by Tab, so a jump can land on it (#2902)', () => {
    mount();
    expect(screen.getByRole('heading', { level: 2 }).getAttribute('tabindex')).toBe('-1');
  });

  it('names a focusable heading even when the chapter has no title', () => {
    mount({ chapter: { ...TWO, title: '   ', subtitle: undefined }, previous: undefined });
    expect(screen.getByRole('heading', { level: 2, name: 'Untitled chapter' })).toBeTruthy();
  });

  it('reserves no subtitle line for a chapter without one', () => {
    mount({ chapter: { ...TWO, subtitle: '' }, previous: undefined });
    expect(screen.getByRole('heading', { level: 2 }).querySelectorAll('.block')).toHaveLength(1);
  });

  it('has no boundary line for the first chapter', () => {
    mount({ previous: undefined });
    expect(screen.queryByText(/^End of/)).toBeNull();
  });

  it('Record in Booth calls onRecord with the chapter, and is absent without it', async () => {
    const onRecord = vi.fn();
    mount({ onRecord });
    await userEvent.click(screen.getByRole('button', { name: 'Record in Booth' }));
    expect(onRecord).toHaveBeenCalledWith('c2');
    cleanup();
    mount({ onRecord: undefined });
    expect(screen.queryByRole('button', { name: 'Record in Booth' })).toBeNull();
  });

  it('changes the pressed button and says so when a prep state is pressed', async () => {
    const announce = vi.spyOn(overlay, 'announce');
    mount();
    const group = await screen.findByRole('group', { name: 'Prep state for Chapter 2: The Salt Marsh' });
    await vi.waitFor(() => expect(within(group).getByRole('button', { name: 'Not started' }).getAttribute('aria-pressed')).toBe('true'));
    await userEvent.click(within(group).getByRole('button', { name: 'Prepped' }));
    await vi.waitFor(() => expect(within(group).getByRole('button', { name: 'Prepped' }).getAttribute('aria-pressed')).toBe('true'));
    expect(within(group).getByRole('button', { name: 'Not started' }).getAttribute('aria-pressed')).toBe('false');
    expect(announce).toHaveBeenCalledWith('Chapter 2: Prepped');
  });
});

// A chapter away from the reader's view holds its place with its heading alone (#3766): no data is read and no control is drawn.
describe('held chapter card', () => {
  it('draws the same heading as the card, with no controls, and needs no page data', () => {
    render(<HeldChapterCard chapter={TWO} />);
    const heading = screen.getByRole('heading', { level: 2, name: 'Chapter 2: The Salt Marsh' });
    expect(heading.closest('[data-chapter-id]')?.getAttribute('data-chapter-id')).toBe(TWO.id);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('names the heading of a chapter with no title, as the card does', () => {
    render(<HeldChapterCard chapter={{ ...TWO, title: '   ', subtitle: undefined }} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Untitled chapter' })).toBeTruthy();
  });
});

// #3735: every time floors, and none of it is "less than 1 min", never "about 0 min".
describe('the finished minutes', () => {
  it.each([
    [2140, 'about 13 min finished audio'],
    [9300, 'about 60 min finished audio'],
    [154, 'less than 1 min finished audio'],
    [0, 'less than 1 min finished audio'],
  ])('of %i words read "%s"', (count, said) => expect(cardFacts(count, '', WPH)[1]).toBe(said));
  it('wait for the pace', () => expect(cardFacts(2140, '', undefined)[1]).toBe('about … min finished audio'));
});
