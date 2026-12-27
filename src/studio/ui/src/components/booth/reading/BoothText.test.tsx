// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, type ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoothText, TEXT_SIZE, textSizePx } from './BoothText';
import { sampleColour, sampleDecorations, sampleNotes, sampleParagraphs, sampleSpeakers } from './fixture';
import type { BrowseView } from './useBrowseView';
import { readerColumn } from '../../script/page/tools/text/readerText';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(over: Partial<ComponentProps<typeof BoothText>> = {}) {
  const onSeek = vi.fn();
  const onBrowse = vi.fn();
  const onSetSpeaker = vi.fn();
  const view = createRef<BrowseView>();
  const props: ComponentProps<typeof BoothText> = {
    paragraphs: sampleParagraphs,
    position: { paragraphId: 'p2', word: 5 },
    browse: false,
    onBrowse,
    onSeek,
    speakers: sampleSpeakers,
    speakerColour: sampleColour,
    onSetSpeaker,
    decorations: sampleDecorations,
    notes: sampleNotes,
    size: 40,
    viewRef: view,
    ...over,
  };
  const utils = render(<BoothText {...props} />);
  const box = utils.container.querySelector<HTMLElement>('[data-booth-text]')!;
  const text = box.firstElementChild as HTMLElement;
  return { ...utils, onSeek, onBrowse, onSetSpeaker, view, box, text, props };
}

/** jsdom has no layout: give the box a height and the text a length. */
function sized() {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(5000);
}
const translate = (el: HTMLElement) => parseFloat(/-?[\d.]+(?=px)/.exec(el.style.transform)![0]);
const wheel = (box: HTMLElement, deltaY: number, deltaMode = 0) => act(() => void fireEvent.wheel(box, { deltaY, deltaMode }));

describe('a move of the view before the page has drawn it', () => {
  beforeEach(sized);
  afterEach(() => vi.unstubAllGlobals());

  // The first turn of the wheel draws paragraphs at their real height, so the text changes size before React redraws with `browse` (#4700).
  it('stays where the wheel put it when the text changes size before the redraw', () => {
    const watchers: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(watch: () => void) {
          watchers.push(watch);
        }
        observe() {}
        disconnect() {}
      },
    );
    // `onBrowse` is a spy, so `browse` stays false, as it is between the wheel and the redraw.
    const { box, text, onBrowse } = setup({ position: { paragraphId: 'p1', word: 0 } });
    const rest = translate(text);
    wheel(box, 100);
    const moved = translate(text);
    expect(moved).not.toBe(rest);
    act(() => watchers.forEach((watch) => watch()));
    expect(translate(text)).toBe(moved);
    expect(onBrowse).toHaveBeenLastCalledWith(true);
  });

  it('comes back when the page puts the view back on the reading', () => {
    const { box, text, props, rerender } = setup({ position: { paragraphId: 'p1', word: 0 } });
    const rest = translate(text);
    wheel(box, 100);
    rerender(<BoothText {...props} browse />);
    expect(translate(text)).not.toBe(rest);
    rerender(<BoothText {...props} />);
    expect(translate(text)).toBe(rest);
  });
});

describe('read and unread text colour', () => {
  it('draws only what has been read in the muted colour; the sentence being read and everything not yet read keep the full text colour', () => {
    setup();
    const tones = (state: string) => [...document.querySelectorAll<HTMLElement>(`[data-state="${state}"]`)].map((unit) => unit.className);
    expect(tones('done').length).toBeGreaterThan(0);
    expect(tones('next').length).toBeGreaterThan(0);
    for (const tone of tones('done')) expect(tone).toContain('text-[var(--text-muted)]');
    for (const tone of tones('cur')) expect(tone).toContain('text-[var(--text)]');
    for (const tone of tones('next')) {
      expect(tone).toContain('text-[var(--text)]');
      expect(tone).not.toContain('text-[var(--text-muted)]');
    }
  });
});

describe('words-read-are-dimmed-one-by-one', () => {
  const words = (state: string) => [...document.querySelectorAll<HTMLElement>(`[data-state="${state}"] [data-word]`)];

  it('dims every word before the current one inside the sentence being read, and nothing at or after it', () => {
    setup();
    const cur = words('cur');
    const at = cur.findIndex((word) => word.hasAttribute('data-current'));
    expect(at).toBeGreaterThan(0);
    cur.forEach((word, i) => {
      expect(word.hasAttribute('data-read'), `word ${i}`).toBe(i < at);
    });
  });

  it('dims the current word never, and the words of a sentence not yet read never', () => {
    setup();
    expect(document.querySelector('[data-current]')!.hasAttribute('data-read')).toBe(false);
    for (const word of words('next')) expect(word.hasAttribute('data-read')).toBe(false);
  });

  it('dims every word of a sentence already read', () => {
    setup();
    const done = words('done');
    expect(done.length).toBeGreaterThan(0);
    for (const word of done) expect(word.hasAttribute('data-read')).toBe(true);
  });

  it('moves the dimming one word with the cursor', () => {
    const { rerender, props } = setup({ position: { paragraphId: 'p2', word: 5 } });
    const before = document.querySelectorAll('[data-read]').length;
    rerender(<BoothText {...props} position={{ paragraphId: 'p2', word: 6 }} />);
    expect(document.querySelectorAll('[data-read]').length).toBe(before + 1);
  });

  it('dims a tinted word before the cursor in the sentence being read', () => {
    setup({ position: { paragraphId: 'p1', word: 3 } });
    const garden = [...document.querySelectorAll<HTMLElement>('[data-word]')].find((word) => word.textContent === 'garden')!;
    expect(garden.hasAttribute('data-read')).toBe(true);
    expect(garden.style.color).toBe('var(--text-muted)');
    expect(garden.style.boxShadow).toBe('inset 0 -2px 0 var(--place)');
  });
});

describe('one-phrase-is-lit-the-ones-read-are-dimmed-and-one-word-is-marked', () => {
  it('lights one phrase, dims the ones read and marks exactly one word with no trailing space', () => {
    setup();
    const lit = document.querySelectorAll<HTMLElement>('[data-state="cur"]');
    expect(lit).toHaveLength(1);
    expect(document.querySelectorAll('[data-state="done"]')).toHaveLength(Number(lit[0].dataset.unit));
    const now = document.querySelectorAll('[data-current]');
    expect(now).toHaveLength(1);
    expect(now[0].textContent).toMatch(/^\S+$/);
    expect(now[0].nextSibling?.textContent).toMatch(/^\s*$/);
  });

  it('lets each paragraph take its own direction, so Hebrew and Arabic read from the right', () => {
    const { container } = setup();
    const paragraphs = container.querySelectorAll('[data-booth-text] p');
    expect(paragraphs.length).toBeGreaterThan(0);
    for (const paragraph of paragraphs) expect(paragraph.getAttribute('dir')).toBe('auto');
  });
  it('gives the current word a text alternative', () => {
    setup();
    expect(document.querySelector('[data-current]')!.getAttribute('aria-description')).toBe('Current word');
    expect(document.querySelector('[data-current]')!.getAttribute('aria-current')).toBe('true');
  });

  it('draws the Story Bible tint and the notes', () => {
    setup();
    expect(screen.getByText('Pace: slow down')).toBeTruthy();
    // The Garden is a Place: the registry's entity mark in the place hue, a tint with a 2px line.
    const garden = [...document.querySelectorAll<HTMLElement>('[data-word]')].find((word) => word.textContent === 'garden')!;
    expect(garden.style.boxShadow).toBe('inset 0 -2px 0 var(--place)');
  });

  it('gives a note the key that presses it, and prints nothing but the text and the notes', () => {
    const { container } = setup({ notes: sampleNotes, pressKey: { label: 'Shift+Enter', aria: 'Shift+Enter', matches: () => false } });
    expect(container.querySelector('[data-note]')!.getAttribute('aria-keyshortcuts')).toBe('Shift+Enter');
    expect(container.textContent).not.toContain('native-control-ok');
  });

  it('draws a narrator mark in its type’s colour and the line style it chose, not always a solid underline (D8)', () => {
    setup({ decorations: [{ paragraphId: 'p1', start: 4, end: 10, kind: 'mark', colour: 'info', style: 'wavy', title: 'Breath' }] });
    const garden = [...document.querySelectorAll<HTMLElement>('[data-word]')].find((word) => word.textContent === 'garden')!;
    expect(garden.style.textDecorationStyle).toBe('wavy');
    expect(garden.style.textDecorationColor).toBe('var(--info)');
  });

  it('draws a note’s marker in the colour of its mark (D8)', () => {
    setup({ notes: [{ id: 'n1', paragraphId: 'p3', name: 'Pace', text: 'slow down', colour: 'ok' }] });
    expect(screen.getByText('Pace: slow down').style.boxShadow).toBe('inset 0.25em 0 0 var(--ok)');
  });
});

describe('a-click-puts-the-reading-position-on-that-word', () => {
  it('calls onSeek with the paragraph and the word and snaps the view back', async () => {
    const { onSeek, onBrowse } = setup({ browse: true });
    await userEvent.click(document.querySelectorAll<HTMLElement>('[data-unit="0"] [data-word]')[2]);
    expect(onSeek).toHaveBeenCalledWith('p1', 2);
    expect(onBrowse).toHaveBeenCalledWith(false);
  });

  it('a click between words goes to the word nearest the click, not to the first word of the sentence (#3858)', () => {
    const { onSeek } = setup();
    // jsdom has no layout: put word i at x = 50 * i, 40 wide, on one line.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const i = Number(this.dataset.word ?? 0);
      return { left: i * 50, right: i * 50 + 40, top: 0, bottom: 20, width: 40, height: 20, x: i * 50, y: 0, toJSON: () => ({}) };
    });
    fireEvent.click(document.querySelector<HTMLElement>('[data-unit="0"]')!, { clientX: 3 * 50 + 43, clientY: 10 });
    expect(onSeek).toHaveBeenCalledWith('p1', 3);
  });

  it('a click in the space between sentences, past a line end or below the last line goes to the nearest word (#3858)', () => {
    const { onSeek } = setup();
    // Words 50 px apart on one line, across all sentences of the first paragraph.
    const words = [...document.querySelectorAll<HTMLElement>('[data-paragraph="p1"] [data-word]')];
    const at = new Map(words.map((word, i) => [word, i]));
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const i = at.get(this) ?? 0;
      return { left: i * 50, right: i * 50 + 40, top: 0, bottom: 20, width: 40, height: 20, x: i * 50, y: 0, toJSON: () => ({}) };
    });
    const paragraph = document.querySelector<HTMLElement>('[data-paragraph="p1"]')!;
    fireEvent.click(paragraph, { clientX: 2 * 50 + 44, clientY: 60 }); // below the line, closest to word 2
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith('p1', 2);
  });

  describe('clicks in the space around the words (#3858)', () => {
    /** Lay the words of paragraph p1 out in lines holding `lines` words each, 50 px apart and 40 wide, 30 px per line; word `wrapped` is split across two lines. */
    function layout(lines: number[], wrapped?: number) {
      const words = [...document.querySelectorAll<HTMLElement>('[data-paragraph="p1"] [data-word]')];
      const rect = (left: number, top: number, width = 40) => ({
        left,
        right: left + width,
        top,
        bottom: top + 20,
        width,
        height: 20,
        x: left,
        y: top,
        toJSON: () => ({}),
      });
      const cell = (i: number) => {
        let line = 0;
        let rest = i;
        while (line < lines.length - 1 && rest >= lines[line]!) rest -= lines[line++]!;
        return { line, col: rest };
      };
      const boxOf = (word: HTMLElement) => {
        const { line, col } = cell(words.indexOf(word));
        return rect(col * 50, line * 30);
      };
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.dataset.paragraph) return rect(0, 0, 400);
        return words.includes(this) ? boxOf(this) : rect(0, 0, 0);
      });
      vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
        const i = words.indexOf(this);
        // The wrapped word has a fragment at the end of its line and one at the start of the next; its bounding box would span both lines.
        if (i === wrapped) {
          const { line } = cell(i);
          return [rect((lines[line]! - 1) * 50, line * 30), rect(0, (line + 1) * 30)] as unknown as DOMRectList;
        }
        return (i >= 0 ? [boxOf(this)] : []) as unknown as DOMRectList;
      });
      return words;
    }

    it('a click right of a short line goes to the last word of that line, not the end of a longer line above', () => {
      const { onSeek } = setup();
      layout([4, 2, 99]); // words 0 to 3 on line 1 (x 0 to 190), words 4 and 5 on line 2 (x 0 to 90), the rest below
      const paragraph = document.querySelector<HTMLElement>('[data-paragraph="p1"]')!;
      fireEvent.click(paragraph, { clientX: 190, clientY: 40 }); // on line 2, 100 px right of its end, level with the end of line 1 above
      expect(onSeek).toHaveBeenCalledTimes(1);
      expect(onSeek).toHaveBeenCalledWith('p1', 5);
    });

    it("a click in the space just before a sentence's first word goes to that word, not the last word of the sentence before it", () => {
      const { onSeek } = setup();
      layout([99]); // one line: words 50 px apart
      // The space after "quiet." (word 3, x 150 to 190) belongs to the first sentence's span; word 4, the next sentence's first word, starts at x 200.
      fireEvent.click(document.querySelector<HTMLElement>('[data-unit="0"]')!, { clientX: 198, clientY: 10 });
      expect(onSeek).toHaveBeenCalledTimes(1);
      expect(onSeek).toHaveBeenCalledWith('p1', 4);
    });

    it('a click in the gap beside a word wrapped over two lines goes to the word on the clicked line', () => {
      const { onSeek } = setup();
      layout([4, 4], 3); // word 3 wraps: its end is on line 1 and a fragment starts line 2
      const paragraph = document.querySelector<HTMLElement>('[data-paragraph="p1"]')!;
      // On the second line, in the gap right after the wrapped word's fragment (x 40 to 50): word 4's box starts at x 0 in the layout, so move: the
      // click is on the second line at x 44, whose nearest fragment along that line is the wrapped word's own second fragment.
      fireEvent.click(paragraph, { clientX: 44, clientY: 40 });
      expect(onSeek).toHaveBeenCalledTimes(1);
      expect(onSeek).toHaveBeenCalledWith('p1', 3);
    });
  });
});

describe('the-wheel-scrolls-by-pixels-and-never-moves-the-position', () => {
  beforeEach(sized);

  it('moves the view by the pixels it is given, with no easing', () => {
    const { box, text, onBrowse, onSeek } = setup({ position: { paragraphId: 'p1', word: 0 } });
    wheel(box, 30);
    const y1 = translate(text);
    expect(text.style.transition).toBe('none');
    wheel(box, 30);
    expect(y1 - translate(text)).toBeCloseTo(30);
    expect(onBrowse).toHaveBeenLastCalledWith(true);
    expect(onSeek).not.toHaveBeenCalled();
  });

  it('converts lines and pages to pixels', () => {
    const { box, text } = setup({ position: { paragraphId: 'p1', word: 0 } });
    wheel(box, 1, 1);
    const y1 = translate(text);
    wheel(box, 1, 2);
    expect(y1 - translate(text)).toBeCloseTo(600);
  });

  it('reports the view back at the reading position once scrolled back', () => {
    const { box, onBrowse } = setup({ position: { paragraphId: 'p1', word: 0 } });
    wheel(box, 30);
    wheel(box, -30);
    expect(onBrowse).toHaveBeenLastCalledWith(false);
  });
});

describe('page-keys-browse-the-view', () => {
  beforeEach(sized);

  it('scrolls by a share of the height, eased, and leaves the position', () => {
    const { view, text, onBrowse, onSeek } = setup({ position: { paragraphId: 'p1', word: 0 } });
    const y0 = translate(text);
    act(() => view.current!.down(0.8));
    expect(text.style.transition).toBe('');
    expect(y0 - translate(text)).toBeCloseTo(480);
    expect(onBrowse).toHaveBeenLastCalledWith(true);
    act(() => view.current!.up(0.8));
    expect(translate(text)).toBeCloseTo(y0);
    expect(onSeek).not.toHaveBeenCalled();
  });
});

describe('starting-a-take-brings-the-view-back', () => {
  beforeEach(sized);

  it('setting browse false re-centres on the current word', () => {
    const { box, text, rerender, props } = setup({ position: { paragraphId: 'p1', word: 0 } });
    const y0 = translate(text);
    wheel(box, 100);
    rerender(<BoothText {...props} browse />);
    expect(translate(text)).not.toBeCloseTo(y0);
    rerender(<BoothText {...props} browse={false} />);
    expect(translate(text)).toBeCloseTo(y0);
  });
});

describe('looking-ahead-while-the-voice-moves-on', () => {
  beforeEach(sized);
  afterEach(() => vi.unstubAllGlobals());

  // An observer made again for every word reports the size at once each time, and the view was put back after being moved: the text flashed (#4676).
  it('watches the size once, whatever word is being read', () => {
    let made = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor() {
          made += 1;
        }
        observe() {}
        disconnect() {}
      },
    );
    const { box, rerender, props } = setup({ position: { paragraphId: 'p1', word: 0 } });
    wheel(box, 100);
    rerender(<BoothText {...props} browse />);
    const before = made;
    rerender(<BoothText {...props} browse position={{ paragraphId: 'p2', word: 6 }} />);
    rerender(<BoothText {...props} browse position={{ paragraphId: 'p3', word: 0 }} />);
    expect(made).toBe(before);
  });
});

describe('speaker-chips', () => {
  it('a suggested speaker is dashed and a confirmed one solid; a continued sentence has no chip', () => {
    setup();
    const chips = document.querySelectorAll<HTMLElement>('[data-speaker-chip]');
    expect([...chips].map((c) => c.textContent)).toEqual(['Queen', 'Alice']);
    expect(chips[0].hasAttribute('data-suggested')).toBe(true);
    expect(chips[0].style.borderStyle).toBe('dashed');
    expect(chips[1].hasAttribute('data-suggested')).toBe(false);
    expect(chips[1].style.borderStyle).not.toBe('dashed');
  });

  it('follows the speaker colour and shows uppercase through CSS', () => {
    setup();
    const chip = document.querySelector<HTMLElement>('[data-speaker-chip]')!;
    // The chip is the registry's speaker chip in the entry's colour (D6): the sample colour is the violet type hue.
    expect(chip.style.color).toBe('var(--org-text)');
    expect(chip.className).toContain('uppercase');
    expect(chip.textContent).toBe('Queen');
  });

  it('the menu confirms the suggestion or sets another speaker, and has no Narrator option', async () => {
    const { onSetSpeaker } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Speaker Queen. Change speaker' }));
    expect(screen.queryByRole('option', { name: /narrator/i })).toBeNull();
    await userEvent.click(await screen.findByRole('option', { name: 'Confirm “Queen”' }));
    expect(onSetSpeaker).toHaveBeenCalledWith('p2:0', 'Queen');

    await userEvent.click(screen.getByRole('button', { name: 'Speaker Queen. Change speaker' }));
    await userEvent.type(await screen.findByLabelText('Search speakers'), 'ki');
    await userEvent.click(screen.getByRole('option', { name: 'King' }));
    expect(onSetSpeaker).toHaveBeenLastCalledWith('p2:0', 'King');
  });

  it('does not seek when the chip is pressed', async () => {
    const { onSeek } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Speaker Alice. Change speaker' }));
    expect(onSeek).not.toHaveBeenCalled();
  });
});

describe('a-chapter-with-no-text-shows-the-placeholder', () => {
  it('shows "Chapter text appears here." as one paragraph', () => {
    const { text } = setup({ paragraphs: [], position: undefined, notes: [] });
    expect(text.querySelectorAll('p')).toHaveLength(1);
    expect(text.textContent?.trim()).toBe('Chapter text appears here.');
  });
});

describe('text-size-and-font-are-props', () => {
  it('takes 24 to 72 in steps of 4 and stores nothing', () => {
    expect([TEXT_SIZE.min, TEXT_SIZE.max, TEXT_SIZE.step]).toEqual([24, 72, 4]);
    expect([10, 24, 25, 27, 52, 90].map(textSizePx)).toEqual([24, 24, 24, 28, 52, 72]);
    const { text } = setup({ size: 52, font: 'Verdana' });
    expect(text.style.getPropertyValue('--tsize')).toBe('52px');
    expect(text.style.fontFamily).toBe('Verdana');
  });
});

// Booth pass 3, the 100,000-word chapter: a step cost 0.8 s because the browser painted, hit-tested and walked 300,000 nodes on every frame,
// the ones far off screen included. The paragraphs away from the reading position are left to the browser to skip until they near the view.
describe('paragraphs away from the reading position are skipped by the browser until they are near the view', () => {
  const paragraphOf = (el: Element) => el.closest('p')!;

  it('the paragraph being read is drawn in full; every other one is skipped until it is near, with a size to hold its place', () => {
    setup();
    const all = [...document.querySelectorAll<HTMLElement>('[data-booth-text] p')];
    const current = paragraphOf(document.querySelector('[data-state="cur"]')!);
    expect(current.className).toContain('[content-visibility:visible]');
    const others = all.filter((p) => p !== current);
    expect(others.length).toBeGreaterThan(0);
    for (const p of others) {
      expect(p.className).toContain('[content-visibility:auto]');
      expect(p.style.getPropertyValue('--est')).toMatch(/^[\d.]+em$/);
    }
  });

  it('the one drawn in full follows the reading position', () => {
    const { rerender, props } = setup({ position: { paragraphId: 'p1', word: 0 } });
    expect(paragraphOf(document.querySelector('[data-state="cur"]')!).className).toContain('[content-visibility:visible]');
    rerender(<BoothText {...props} position={{ paragraphId: 'p3', word: 0 }} />);
    const visible = [...document.querySelectorAll('[data-booth-text] p')].filter((p) => p.className.includes('[content-visibility:visible]'));
    expect(visible).toHaveLength(1);
    expect(visible[0].contains(document.querySelector('[data-state="cur"]'))).toBe(true);
  });

  it('a longer paragraph holds a taller place than a shorter one, and an empty one still holds a line', () => {
    const long = 'word '.repeat(300).trim();
    setup({
      paragraphs: [
        { ...sampleParagraphs[0], id: 'a', text: 'Short one.' },
        { ...sampleParagraphs[0], id: 'b', text: long },
        { ...sampleParagraphs[0], id: 'c', text: '' },
      ],
      position: { paragraphId: 'a', word: 0 },
    });
    const est = (id: string) =>
      parseFloat([...document.querySelectorAll<HTMLElement>('[data-booth-text] p')].find((p) => p.dataset.paragraph === id)!.style.getPropertyValue('--est'));
    expect(est('b')).toBeGreaterThan(est('a') * 5);
    expect(est('c')).toBeGreaterThanOrEqual(1.5);
  });
});

describe('paragraph spacing and search marks', () => {
  // The owner's rule (#2251 item 8, and the regression report against #2256): paragraphs start at the column's edge, left-aligned, with no
  // first-line indent, told apart by a small gap that is tighter than the 0.9em of before.
  it('paragraphs-start-at-the-column-edge-left-aligned-with-no-first-line-indent', () => {
    const { container } = setup();
    const paragraphs = Array.from(container.querySelectorAll<HTMLElement>('[data-paragraph]'));
    expect(paragraphs.length).toBeGreaterThan(1);
    for (const paragraph of paragraphs) {
      expect(paragraph.className).not.toMatch(/(^|\s)-?indent-/);
      expect(paragraph.className).not.toMatch(/(^|\s)text-(justify|center|right|end)(\s|$)/);
      expect(paragraph.className).toContain('text-start');
      expect(paragraph.className).toContain('mb-[0.5em]');
    }
  });

  it('the-column-and-its-text-are-not-indented-justified-or-balanced', () => {
    const { container } = setup();
    const column = container.querySelector<HTMLElement>('[data-booth-text] > div')!;
    expect(column.className).not.toMatch(/indent-|text-justify|text-center|text-balance|text-pretty|hyphens-|break-all/);
    expect(column.className).toContain('text-start');
  });

  it('a-note-under-a-paragraph-is-not-indented', () => {
    const { container } = setup();
    const note = container.querySelector<HTMLElement>('[data-note]');
    expect(note?.className).not.toMatch(/(^|\s)indent-\[/);
  });

  it('the-column-is-as-wide-as-the-width-it-is-given', () => {
    const column = (width?: string) => {
      cleanup();
      const { container } = setup(width === undefined ? {} : { width });
      return container.querySelector<HTMLElement>('[data-booth-text] > div')!.style.maxWidth;
    };
    expect(column()).toBe(readerColumn(64));
    expect(column('48ch')).toBe('48ch');
    expect(column('100ch')).toBe('100ch');
  });

  it('the-column-is-the-scripts-reading-column-centred-in-the-text-area', () => {
    const { container } = setup();
    const column = container.querySelector<HTMLElement>('[data-booth-text] > [data-reader-column]')!;
    expect(column, 'drawn by the shared ReaderColumn').toBeTruthy();
    expect(column.className).toMatch(/(^|\s)mx-auto(\s|$)/);
  });

  it('draws-the-matches-of-a-search-and-the-one-chosen-apart', () => {
    const { container } = setup({
      decorations: [
        { kind: 'find', paragraphId: 'p1', start: 0, end: 3, current: false },
        { kind: 'find', paragraphId: 'p2', start: 0, end: 3, current: true },
      ],
    });
    expect(container.querySelectorAll('[data-find="match"]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-find="current"]').length).toBeGreaterThan(0);
  });

  it('show-brings-a-paragraph-into-view-without-moving-the-reading', () => {
    sized();
    const { view, text, onSeek, onBrowse } = setup();
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.paragraph === 'p1' ? 1500 : 100;
    });
    const before = translate(text);
    act(() => view.current!.show('p1'));
    expect(translate(text)).not.toBe(before);
    expect(onBrowse).toHaveBeenCalledWith(true);
    expect(onSeek).not.toHaveBeenCalled();
  });

  it('show-of-a-paragraph-that-is-not-there-does-nothing', () => {
    sized();
    const { view, text } = setup();
    const before = text.style.transform;
    act(() => view.current!.show('nope'));
    expect(text.style.transform).toBe(before);
  });
});

describe('a cold read draws a ghost and the view follows it', () => {
  // jsdom has no layout: each sentence sits 100 px below the one before it.
  function laidOut() {
    sized();
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return Number(this.closest<HTMLElement>('[data-unit]')?.dataset.unit ?? 0) * 100;
    });
  }

  it('marks the word it hears apart from the real cursor, by shape and tone, and says what it is', () => {
    setup({ ghost: { paragraphId: 'p3', word: 2 } });
    const ghosts = document.querySelectorAll<HTMLElement>('[data-ghost]');
    expect(ghosts).toHaveLength(1);
    expect(ghosts[0].hasAttribute('data-current')).toBe(false);
    expect(ghosts[0].className).toContain('outline-dashed');
    expect(ghosts[0].className).toContain('after:border-dashed');
    expect(ghosts[0].className).not.toContain('bg-[var(--accent)]');
    expect(ghosts[0].getAttribute('aria-description')).toBe('Cold read: heard here');
    expect(ghosts[0].getAttribute('aria-current')).toBeNull();
    // The real cursor is still drawn where it was, and only it dims what was read.
    expect(document.querySelectorAll('[data-current]')).toHaveLength(1);
    expect(document.querySelector('[data-state="cur"] [data-current]')).toBeTruthy();
  });

  it('draws no ghost when none is given', () => {
    setup();
    expect(document.querySelector('[data-ghost]')).toBeNull();
  });

  it('keeps the ghost word drawn in full, however far it is from the real cursor', () => {
    const { container } = setup({ position: { paragraphId: 'p1', word: 0 }, ghost: { paragraphId: 'p3', word: 2 } });
    const paragraph = container.querySelector<HTMLElement>('[data-paragraph="p3"]')!;
    expect(paragraph.className).toContain('[content-visibility:visible]');
  });

  it('rests the ghost, not the real cursor, 40% down the box, and comes back to the real cursor when it goes', () => {
    laidOut();
    const real = { paragraphId: 'p1', word: 0 };
    const { text, rerender, props } = setup({ position: real });
    const atReal = translate(text);
    rerender(<BoothText {...props} position={real} ghost={{ paragraphId: 'p3', word: 2 }} />);
    const atGhost = translate(text);
    expect(atGhost).toBeLessThan(atReal);
    rerender(<BoothText {...props} position={real} ghost={undefined} />);
    expect(translate(text)).toBe(atReal);
    // The way back is eased: the move keeps the text's own transition.
    expect(text.style.transition).toBe('');
  });
});

describe('room for a page break', () => {
  it('puts 2em above the paragraph that opens a page, and above no other', () => {
    setup({ pageStarts: new Set(['p2']) });
    const gap = (id: string) => document.querySelector<HTMLElement>(`[data-paragraph="${id}"]`)!.className.includes('mt-[2em]');
    expect(gap('p2')).toBe(true);
    expect(gap('p1')).toBe(false);
    expect(gap('p3')).toBe(false);
  });
});

describe('the cursor is the only mark of where a take starts (#3858)', () => {
  it('draws no start mark and no sentence tint: the cursor word is the start', () => {
    setup({ position: { paragraphId: 'p2', word: 5 } });
    expect(document.querySelectorAll('[data-start]')).toHaveLength(0);
    expect(document.body.innerHTML).not.toContain('Next take starts here');
    expect(document.querySelectorAll('[data-current]')).toHaveLength(1);
  });
});

describe('a list opened from a speaker chip', () => {
  it('moves no reading position and clears nothing when its search box is clicked (#4259)', async () => {
    const onBackground = vi.fn();
    const { onSeek } = setup({ onBackground });
    await userEvent.click(screen.getAllByRole('button', { name: /Change speaker/ })[0]);
    await userEvent.click(await screen.findByRole('combobox'));
    expect(onSeek).not.toHaveBeenCalled();
    expect(onBackground).not.toHaveBeenCalled();
  });
});

describe('BoothText with several marks on a word (#4377)', () => {
  const span = { paragraphId: 'p1', start: 0, end: 5 };
  const marks = (count: number) =>
    (['underline', 'double', 'dotted', 'wavy'] as const)
      .slice(0, count)
      .map((style) => ({ ...span, kind: 'mark' as const, colour: 'info' as const, style, title: style }));
  const paragraphs = [{ id: 'p1', text: 'Alice sat down.' }];

  it('draws each further mark as a line inside the word and keeps its words', () => {
    const { container } = setup({ paragraphs, position: undefined, decorations: marks(3), notes: [] });
    const word = container.querySelector('[data-word="0"]')!;
    expect(word.querySelectorAll('[data-mark-line]')).toHaveLength(2);
    expect(word.textContent).toBe('Alice');
    expect(word.getAttribute('title')).toBe('underline, double, dotted');
    expect(container.querySelector('[data-more-marks]')).toBeNull();
  });

  it('says how many marks it had no room for under the paragraph', () => {
    const { container } = setup({ paragraphs, position: undefined, decorations: marks(4), notes: [] });
    expect(container.querySelector('[data-more-marks]')?.textContent).toBe('+1 mark');
  });

  it('counts two alike marks as two', () => {
    const twice = [...marks(3), { ...marks(1)[0]!, title: 'query' }, { ...marks(1)[0]!, title: 'query' }];
    const { container } = setup({ paragraphs, position: undefined, decorations: twice, notes: [] });
    expect(container.querySelector('[data-more-marks]')?.textContent).toBe('+2 marks');
  });
});
