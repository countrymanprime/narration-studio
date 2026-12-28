// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordedPercent } from '../../../recordedThrough';
import { WPH } from '../../schedule/estimates';
import { NextUp } from './NextUp';
import { chapter } from './pipelineFixtures';
import { buildPipelineRows } from './pipelineRows';

afterEach(cleanup);

const inputsFor = (recorded: ReturnType<typeof chapter>) => ({
  recording: {
    chapterId: recorded.id,
    stage: 'recording' as const,
    name: 'Chapter 1',
    words: recorded.wordCount,
    share: recorded.recordedSeconds === null ? null : Math.min(1, recorded.recordedSeconds / ((recorded.wordCount / WPH) * 3600)),
    percent: recordedPercent(recorded, WPH),
  },
  pickups: null,
  failing: null,
});

// #3443: Next up and the Record cell say the same percent for one chapter, at both ends: from the first second of audio, to a length that has reached or passed its estimate
// (the cell never says 100 for a measured length, only the host's "complete" does, so Next up must not either).
describe('Next up says the Record cell’s percent', () => {
  // [seconds recorded of a 3600 s estimate, the percent both say]: any recorded second is at least 1%, under a second (it prints 0:00) is 0%, and a measured length is never 100.
  it.each([
    [0, 0],
    [0.5, 0],
    [0.99, 0],
    [1, 1],
    [18, 1],
    [35.99, 1],
    [36, 1],
    [1800, 50],
    [3564, 99],
    [3599, 99],
    [3600, 99],
    [3601, 99],
    [4000, 99],
    [7200, 99],
  ])('for %s s recorded of a 3600 s estimate, both say %s%%', (seconds, percent) => {
    const c = chapter('c1', { status: 'recording', wordCount: WPH, recordedSeconds: seconds });
    const cell = buildPipelineRows([c])[0]!.cells.record.text;
    render(<NextUp inputs={inputsFor(c)} onGo={vi.fn()} timer={{ running: false, onStart: vi.fn() }} />);
    const sub = screen.getByText(/% recorded/);
    const visible = sub.cloneNode(true) as Element;
    visible.querySelectorAll('.sr-only').forEach((el) => el.remove());
    expect(visible.textContent).toContain(`${cell} recorded`);
    expect(cell).toBe(`${percent}%`);
    expect(visible.textContent).toContain(`${percent}% recorded`);
  });

  // A host that says 0% (the Go side can) is 0 on both, not 1: nothing is recorded.
  it('says 0% for a host 0, as the cell does', () => {
    const c = chapter('c1', {
      status: 'recording',
      wordCount: WPH,
      recordedSeconds: 0,
      recordedThrough: { paragraphId: 'p1', word: 0, percent: 0, complete: false, source: 'booth', confident: true },
    });
    expect(recordedPercent(c, WPH)).toBe(0);
  });

  // S2 (qa delta, a known cosmetic and not this PR's scope): with the host's "complete" the item still reads "Finish recording Chapter 1" above "100% recorded". Pinned as it is.
  it('reads 100% under "Finish recording" when the host says complete (known cosmetic, not changed here)', () => {
    const c = chapter('c1', {
      status: 'recording',
      wordCount: WPH,
      recordedSeconds: 3600,
      recordedThrough: { paragraphId: 'p1', word: 0, percent: 100, complete: true, source: 'booth', confident: true },
    });
    render(<NextUp inputs={inputsFor(c)} onGo={vi.fn()} timer={{ running: false, onStart: vi.fn() }} />);
    expect(screen.getByText('Finish recording Chapter 1')).toBeTruthy();
    expect(screen.getByText(/% recorded/).textContent).toBe('100% recorded');
  });

  // R1 (qa round 3): a chapter at or over its estimate has no time left to give: "99% recorded", not "99% recorded · about 0h 00m of finished audio left".
  it.each([3600, 4000])('leaves out the time left once %s s reaches the estimate', (seconds) => {
    const c = chapter('c1', { status: 'recording', wordCount: WPH, recordedSeconds: seconds });
    render(<NextUp inputs={inputsFor(c)} onGo={vi.fn()} timer={{ running: false, onStart: vi.fn() }} />);
    const sub = screen.getByText(/% recorded/);
    expect(sub.textContent).toBe('99% recorded');
    expect(sub.textContent).not.toMatch(/left/);
  });
});

// #4304: the Pickup session row names a few chapters, never all of them in one run-on line; past that it says a count that opens the headings, one to a line.
describe('the Pickup session row', () => {
  const draw = (chapters: string[], lines = chapters.length, titles?: string[]) =>
    render(
      <NextUp inputs={{ recording: null, pickups: { lines, chapters, titles }, failing: null }} onGo={vi.fn()} timer={{ running: false, onStart: vi.fn() }} />,
    );
  const row = () => screen.getByText(/^Pickup session/).closest('li') as HTMLElement;
  /** What the row's second line draws: its text without the bidi isolates the page puts round a right-to-left name. */
  const sub = () => (screen.getByText(/^Pickup session/).parentElement!.children[1]!.textContent ?? '').replace(/[⁦-⁩]/g, '');
  const names = (n: number) => Array.from({ length: n }, (_, i) => `Chapter ${i + 1}`);

  it.each([
    [1, 'Chapter 1'],
    [2, 'Chapter 1 and Chapter 2'],
    [3, 'Chapter 1, Chapter 2 and Chapter 3'],
    [4, '4 chapters'],
    [40, '40 chapters'],
  ])('with %s chapters reads "%s"', (count, text) => {
    draw(names(count));
    expect(sub()).toBe(text);
    expect(row().textContent).not.toMatch(/match mic|gain and position/);
  });

  it.each([
    [1, 'Pickup session · 1 line'],
    [2, 'Pickup session · 2 lines'],
    [1234, 'Pickup session · 1,234 lines'],
  ])('titles %s lines "%s"', (lines, title) => {
    draw(['Chapter 2'], lines);
    expect(screen.getByText(title)).toBeTruthy();
  });

  it('says a count, not a sentence, when a name holds "and", "&", a comma or an Arabic "و"', () => {
    draw(['War and Peace', 'Pride and Prejudice']);
    expect(sub()).toBe('2 chapters');
    for (const names of [
      ['War & Peace', 'Chapter 2'],
      ['One, Two', 'Three'],
      ['الليل، والنهار', 'الفصل'],
      ['الشمس و القمر', 'Two'],
    ]) {
      cleanup();
      draw(names);
      expect(sub(), names.join('|')).toBe(`${names.length} chapter${names.length === 1 ? '' : 's'}`);
    }
  });

  it('draws right-to-left and emoji names in the sentence while they read in one line', () => {
    draw(['الفصل الأول', '🎙️ Chapter 3 🎧']);
    expect(sub()).toBe('الفصل الأول and 🎙️ Chapter 3 🎧');
  });

  // The cap counts length too: three long names are not a sentence, they are a count that opens the list.
  it.each([
    ['long titles', ['The Extraordinarily Long Chapter Title', 'Another Very Long Chapter Heading Here', 'A Third Long Heading']],
    ['emoji titles', ['🎩🐇🕳️', '👩🏽‍❤️‍💋‍👨🏿 the long one and more words', '🏳️‍🌈 and 🫖 tea at the table']],
  ])('says a count for %s', (_, chapters) => {
    draw(chapters);
    expect(sub()).toBe('3 chapters');
  });

  it('names a blank heading the same in the sentence, the count and the list, and a repeated label as a count', () => {
    draw(['', 'Chapter 1']);
    expect(sub()).toBe('Untitled chapter and Chapter 1');
    cleanup();
    draw(['Chapter 1', 'Chapter 2', '', 'Chapter 3', ' ']);
    expect(sub()).toBe('5 chapters');
    fireEvent.click(screen.getByRole('button', { name: '5 chapters' }));
    expect(
      within(screen.getByRole('list', { name: 'Chapters with open pickups' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Chapter 1', 'Chapter 2', 'Untitled chapter', 'Chapter 3', 'Untitled chapter']);
    cleanup();
  });

  it('reads one chapter as its name, whatever joins words in it', () => {
    draw(['War, and Peace']);
    expect(sub()).toBe('War, and Peace');
  });

  // jsdom lays nothing out: the cut is what the name's box measures.
  it.each(['x'.repeat(10_000), 'The Queen, the Croquet-Ground, and the Mock Turtle'])(
    'shows one name too long for the line (%#), cut to two lines, with "Full name" only while something is cut',
    (long) => {
      const height = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(60);
      draw([long]);
      expect(screen.getByText(long).className).toContain('line-clamp-2');
      expect(screen.getByText(long).title).toBe('');
      expect(screen.queryByRole('button', { name: /chapter/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Full name' }));
      expect(within(screen.getByRole('list', { name: 'Chapters with open pickups' })).getByRole('listitem').textContent).toBe(long);
      cleanup();
      height.mockReturnValue(0);
      draw([long]);
      expect(screen.getByText(long)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Full name' })).toBeNull();
      height.mockRestore();
    },
  );

  it('cuts an item heading of any length to three lines, with no browser hint', () => {
    const long = 'x'.repeat(10_000);
    render(
      <NextUp
        inputs={{ recording: { chapterId: 'c', stage: 'recording', name: long, words: 100, share: null, percent: null }, pickups: null, failing: null }}
        onGo={() => {}}
        timer={{ running: false, onStart: () => {} }}
      />,
    );
    const heading = screen.getByText(`Finish recording ${long}`);
    expect(heading.className).toContain('line-clamp-3');
    expect(heading.title).toBe('');
  });

  it('has no list while every name is shown', () => {
    draw(names(3));
    expect(screen.queryByRole('button', { name: /chapters/ })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Chapters with open pickups' })).toBeNull();
  });

  it('opens the full headings one to a line from a button, and closes them again', async () => {
    const full = names(40).map((n) => `${n}: Pride and Prejudice`);
    draw(names(40), 40, full);
    const button = screen.getByRole('button', { name: '40 chapters' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list', { name: 'Chapters with open pickups' })).toBeNull();
    fireEvent.click(button);
    const list = await screen.findByRole('list', { name: 'Chapters with open pickups' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(full);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Chapters with open pickups' })).toBeNull());
  });

  it('calls a heading of only an invisible character untitled, and says a count when two chapters would read the same', () => {
    draw(['\u200B', 'Chapter 2']);
    expect(sub()).toBe('Untitled chapter and Chapter 2');
    cleanup();
    draw(['Chapter 1', 'Chapter 1']);
    expect(sub()).toBe('2 chapters');
  });

  describe('focus and state when the data changes under it', () => {
    const inputs = (chapters: string[] | null) => ({ recording: null, pickups: chapters && { lines: chapters.length, chapters }, failing: null });
    const view = (chapters: string[] | null) => <NextUp inputs={inputs(chapters)} onGo={vi.fn()} timer={{ running: false, onStart: vi.fn() }} />;

    it.each([
      ['the count', () => screen.getByRole('button', { name: '12 chapters' })],
      ['the list', () => screen.getByRole('list', { name: 'Chapters with open pickups' })],
    ])('keeps focus in Next up when %s goes because the chapters drop to three or fewer, or the row goes', async (_, target) => {
      for (const next of [['Chapter 1', 'Chapter 2', 'Chapter 3'], ['Chapter 1', 'Chapter 2'], null]) {
        const { rerender } = render(view(names(12)));
        // As a press does in a browser: the button takes the keyboard, then opens the list.
        act(() => screen.getByRole('button', { name: '12 chapters' }).focus());
        fireEvent.click(screen.getByRole('button', { name: '12 chapters' }));
        act(() => target().focus());
        expect(document.activeElement).toBe(target());
        rerender(view(next));
        await waitFor(() => expect(document.activeElement, `after ${next?.length ?? 'no'} chapters`).not.toBe(document.body));
        if (next) expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Review pickups' }));
        // With Next up empty it is the card's wrapper that takes focus: it keeps the global ring (#4309).
        else expect((document.activeElement as HTMLElement).className).not.toContain('outline-none');
        cleanup();
      }
    });

    it('leaves the keyboard where the narrator put it, after a press on empty page or a blur, when the data changes (#4936)', async () => {
      for (const leave of [() => fireEvent.pointerDown(document.body), () => undefined]) {
        const { rerender } = render(view(names(12)));
        const trigger = screen.getByRole('button', { name: '12 chapters' });
        act(() => trigger.focus());
        leave();
        act(() => trigger.blur());
        await act(() => new Promise((done) => setTimeout(done)));
        rerender(view(['Chapter 1', 'Chapter 2']));
        await act(() => new Promise((done) => setTimeout(done)));
        expect(document.activeElement).toBe(document.body);
        cleanup();
      }
    });

    it('takes the keyboard back without moving the page (#4936)', async () => {
      const { rerender } = render(view(names(12)));
      act(() => screen.getByRole('button', { name: '12 chapters' }).focus());
      const focus = vi.spyOn(HTMLElement.prototype, 'focus');
      rerender(view(['Chapter 1', 'Chapter 2']));
      await waitFor(() => expect(focus).toHaveBeenCalledWith({ preventScroll: true }));
      expect(focus.mock.calls.every(([options]) => options?.preventScroll)).toBe(true);
      focus.mockRestore();
    });

    it('does not bring a list back open when the count returns', () => {
      const { rerender } = render(view(names(12)));
      fireEvent.click(screen.getByRole('button', { name: '12 chapters' }));
      rerender(view(['Chapter 1', 'Chapter 2']));
      rerender(view(names(12)));
      expect(screen.getByRole('button', { name: '12 chapters' }).getAttribute('aria-expanded')).toBe('false');
    });
  });
});
