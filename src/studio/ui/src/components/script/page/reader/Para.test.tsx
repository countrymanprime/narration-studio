// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mark, MarkColour, MarkStyle } from '../../../../api/contracts/marks';
import { buildLayerIndex, paragraphLayers, type Layer } from './layers';
import { HIT_AREA } from '../../../primitives/hitArea';
import { Para } from './Para';
import { cue, entry, GUIDE_TYPES, mark, paragraph, TYPES } from './readerFixtures';

afterEach(cleanup);

const TEXT = 'Mina said, "Come along," and left the harbour.';
const at = (needle: string): { start: number; end: number } => ({ start: TEXT.indexOf(needle), end: TEXT.indexOf(needle) + needle.length });
const para = paragraph('p1', 'c1', TEXT);
const QUOTE = at('"Come along,"');

const layersOf = (parts: Parameters<typeof buildLayerIndex>[0]): Layer[] => paragraphLayers(buildLayerIndex(parts), para);
const base = { marks: [], markTypes: TYPES, entries: [], cues: [], types: GUIDE_TYPES };
const text = (container: HTMLElement): string => container.querySelector('p[data-pid]')?.textContent ?? '';

describe('Para', () => {
  it('draws the paragraph text unchanged under every kind of layer at once', () => {
    const layers = layersOf({
      ...base,
      marks: [mark('m1', 'p1', at('said, "Come'), 'note')],
      entries: [entry('e1', 'Mina', 'Character')],
      cues: [cue('q1', 'p1', 'c1', QUOTE, 'e1', 'correction')],
    });
    const { container } = render(<Para paragraph={para} layers={layers} find={[at('along')]} findCurrent={0} />);
    expect(text(container)).toBe(TEXT);
  });

  it.each<[MarkColour, MarkStyle, string]>([
    ['info', 'underline', 'solid'],
    ['warn', 'wavy', 'wavy'],
    ['ok', 'double', 'double'],
    ['violet', 'dotted', 'dotted'],
  ])('draws a %s %s mark as a coloured line carrying its id', (_colour, style, decoration) => {
    const types = [{ key: 't', name: 'Type', colour: _colour, style, asks: false }];
    const layers = layersOf({ ...base, markTypes: types, marks: [mark('m1', 'p1', at('left'), 't')] });
    const { container } = render(<Para paragraph={para} layers={layers} />);
    const el = container.querySelector<HTMLElement>('[data-a="m1"]')!;
    expect(el.textContent).toBe('left');
    expect(el.dataset.st).toBe(style);
    expect(el.style.textDecorationStyle).toBe(decoration);
  });

  it('draws highlight and box marks without a text decoration', () => {
    const types = [
      { key: 'h', name: 'H', colour: 'copper' as const, style: 'highlight' as const, asks: false },
      { key: 'b', name: 'B', colour: 'bad' as const, style: 'box' as const, asks: false },
    ];
    const layers = layersOf({ ...base, markTypes: types, marks: [mark('m1', 'p1', at('Mina'), 'h'), mark('m2', 'p1', at('left'), 'b')] });
    const { container } = render(<Para paragraph={para} layers={layers} />);
    expect(container.querySelector<HTMLElement>('[data-a="m1"]')!.style.backgroundColor).toContain('color-mix');
    expect(container.querySelector<HTMLElement>('[data-a="m2"]')!.style.boxShadow).toContain('inset');
  });

  it('carries data-ent on a Story Bible name and marks no other word: the reader marks story elements only (#2595)', () => {
    const layers = layersOf({ ...base, entries: [entry('e1', 'Mina', 'Character')] });
    const { container } = render(<Para paragraph={para} layers={layers} />);
    expect(container.querySelector('[data-w]')).toBeNull();
    expect(container.querySelector('[data-ent="e1"]')?.textContent).toBe('Mina');
  });

  it('nests overlapping layers with the shorter one inside', () => {
    const layers = layersOf({ ...base, marks: [mark('long', 'p1', at('Mina said,'), 'note'), mark('short', 'p1', at('said'), 'stress')] });
    const { container } = render(<Para paragraph={para} layers={layers} />);
    const inner = container.querySelector('[data-a="short"]')!;
    expect(inner.parentElement?.getAttribute('data-a')).toBe('long');
    expect(text(container)).toBe(TEXT);
  });

  it('marks the current Find match and the others', () => {
    const { container } = render(<Para paragraph={para} layers={[]} find={[at('Mina'), at('harbour')]} findCurrent={1} />);
    const found = container.querySelectorAll('mark');
    expect(found).toHaveLength(2);
    expect(container.querySelector('.a-find-cur')?.textContent).toBe('harbour');
  });

  it('puts the selected mark in an outline', () => {
    const layers = layersOf({ ...base, marks: [mark('m1', 'p1', at('Mina'), 'note')] });
    const { container } = render(<Para paragraph={para} layers={layers} activeMarkId="m1" />);
    expect(container.querySelector('[data-a="m1"]')?.className).toContain('ring-2');
  });

  describe('lines on the same words (#4394)', () => {
    const drawn = (marks: Mark[], options: { entries?: boolean; find?: boolean } = {}) => {
      const layers = layersOf({ ...base, marks, entries: options.entries ? [entry('e1', 'Mina', 'Character')] : [] });
      const { container } = render(<Para paragraph={para} layers={layers} find={options.find ? [at('Mina')] : undefined} />);
      return (selector: string) => container.querySelector<HTMLElement>(selector)!.style;
    };
    const TYPE: Record<MarkStyle, string> = { highlight: 'stress', underline: 'note', double: 'pause', dotted: 'breath', wavy: 'ask', box: 'redo' };
    const styled = (id: string, style: MarkStyle): Mark => mark(id, 'p1', at('Mina'), TYPE[style]);

    it('gives each underline its own step under the text, a highlight without a fill included', () => {
      const style = drawn([styled('a', 'underline'), styled('b', 'dotted'), styled('c', 'wavy')]);
      const offsets = ['a', 'b', 'c'].map((id) => style(`[data-a="${id}"]`).textUnderlineOffset);
      expect(new Set(offsets).size).toBe(3);
    });

    // Underlines are placed by style, thin ones nearest the word, whichever was added first: 3 px past a thin one, 6 px past a double or wavy one.
    it.each([
      [
        ['dotted', 'double'],
        ['3px', '6px'],
      ],
      [
        ['double', 'dotted'],
        ['6px', '3px'],
      ],
      [
        ['wavy', 'underline'],
        ['6px', '3px'],
      ],
      [
        ['double', 'wavy'],
        ['3px', '9px'],
      ],
      [
        ['underline', 'double', 'dotted'],
        ['3px', '9px', '6px'],
      ],
      [
        ['wavy', 'double', 'dotted'],
        ['12px', '6px', '3px'],
      ],
    ] as const)('places %s by style', (styles, offsets) => {
      const ids = ['a', 'b', 'c'];
      const style = drawn(styles.map((name, i) => styled(ids[i]!, name)));
      expect(styles.map((_, i) => style(`[data-a="${ids[i]}"]`).textUnderlineOffset)).toEqual(offsets);
    });

    // Whatever is stacked, nothing behind the letters is thicker than one mark alone draws: a 2 px bar and a 1.5 px box. The rest is outside the box.
    it('draws nothing thicker behind the letters for any stack of styles on a name', () => {
      const styles = ['highlight', 'underline', 'double', 'dotted', 'wavy', 'box'] as const;
      for (let set = 0; set < 1 << styles.length; set++) {
        const marks = styles
          .filter((_, i) => set & (1 << i))
          .flatMap((name, i) => [styled(`m${i}`, name), ...(name === 'box' ? [styled('b2', name), styled('b3', name)] : [])]);
        render(<Para paragraph={para} layers={layersOf({ ...base, marks, entries: [entry('e1', 'Mina', 'Character')] })} find={[at('Mina')]} />);
        for (const element of document.querySelectorAll<HTMLElement>('[data-ent], [data-a], mark')) {
          const shadow = element.style.boxShadow;
          if (!shadow.startsWith('inset')) continue;
          const [, , y, , spread] = shadow.split(' ');
          expect(Math.abs(parseFloat(y!)), shadow).toBeLessThanOrEqual(2);
          if (spread && spread.endsWith('px')) expect(parseFloat(spread), shadow).toBeLessThanOrEqual(1.5);
        }
        cleanup();
      }
    });

    it('gives a highlight that is drawn as a line its own step too', () => {
      const style = drawn([styled('a', 'highlight'), styled('b', 'highlight'), styled('c', 'highlight'), styled('d', 'underline')]);
      const lined = ['a', 'b', 'c', 'd'].filter((id) => style(`[data-a="${id}"]`).textDecorationLine === 'underline');
      expect(lined).toHaveLength(2);
      expect(new Set(lined.map((id) => style(`[data-a="${id}"]`).textUnderlineOffset)).size).toBe(2);
    });

    it('draws a second box around the first, not further into the letters, and clear of the Find ring', () => {
      const shadows = (find: boolean) => {
        const style = drawn([styled('a', 'box'), styled('b', 'box')], { find });
        return [style('[data-a="a"]').boxShadow, style('[data-a="b"]').boxShadow];
      };
      expect(shadows(false)).toEqual(['0 0 0 1.5px var(--danger)', 'inset 0 0 0 1.5px var(--danger)']);
      cleanup();
      render(<Para paragraph={para} layers={layersOf({ ...base, marks: [styled('a', 'box'), styled('b', 'box')] })} find={[at('Mina')]} findCurrent={0} />);
      expect(document.querySelector<HTMLElement>('[data-a="a"]')!.style.boxShadow).toBe('0 0 0 3.5px var(--danger)');
    });

    it('moves a name’s bar below its box when lines are drawn inside it, so nothing thickens over the letters', () => {
      const plain = drawn([], { entries: true })('[data-ent="e1"]').boxShadow;
      cleanup();
      expect(plain).toBe('inset 0 -2px 0 var(--character)');
      expect(drawn([styled('a', 'box')], { entries: true })('[data-ent="e1"]').boxShadow).toBe('0 2px 0 var(--character)');
      cleanup();
      expect(drawn([styled('a', 'underline')], { entries: true, find: true })('[data-ent="e1"]').boxShadow).toBe('0 4px 0 var(--character)');
    });
  });

  describe('the registry kinds', () => {
    it('draws a name as a tint and a 2px underline in its type colour, a Needs Review entry in warn', () => {
      const layers = layersOf({ ...base, entries: [entry('e1', 'Mina', 'Character'), entry('e2', 'harbour', 'Needs Review')] });
      const { container } = render(<Para paragraph={para} layers={layers} />);
      const mina = container.querySelector<HTMLElement>('[data-ent="e1"]')!;
      expect(mina.style.boxShadow).toBe('inset 0 -2px 0 var(--character)');
      expect(mina.style.background).toBe('color-mix(in srgb, var(--character) 20%, transparent)');
      expect(container.querySelector<HTMLElement>('[data-ent="e2"]')!.style.boxShadow).toBe('inset 0 -2px 0 var(--warn)');
    });

    it('draws a Find hit with the search hue and rings the current one', () => {
      const { container } = render(<Para paragraph={para} layers={[]} find={[at('Mina'), at('along')]} findCurrent={1} />);
      const [first, current] = [...container.querySelectorAll<HTMLElement>('mark[data-kind="search"]')];
      expect(first.style.boxShadow).toBe('inset 0 -1.5px 0 var(--search)');
      expect(first.className).not.toContain('outline-2');
      // An outline, not a ring: the hit's own inline box-shadow would paint over a ring (#4382).
      expect(current.className).toContain('outline-2');
    });

    // A ring and no fill: an opaque fill hid the marks under the current match (#4394).
    it('draws the current Find match as a warn ring with no fill, unlike the others', () => {
      const { container } = render(<Para paragraph={para} layers={[]} find={[at('Mina'), at('along')]} findCurrent={1} />);
      const [first, current] = [...container.querySelectorAll<HTMLElement>('mark[data-kind="search"]')];
      expect(current.style.background).toBe('none');
      expect(current.className).toContain('outline-[var(--warn)]');
      expect(first.style.background).not.toBe('none');
      expect(first.className).not.toContain('outline-[var(--warn)]');
    });

    it("says on the chip when the local model suggested the speaker, and not for the search's own suggestion", () => {
      const model = cue('q1', 'p1', 'c1', at('"Come'), 'e1', 'local-model');
      const { container } = render(
        <Para
          paragraph={para}
          layers={layersOf({
            ...base,
            entries: [entry('e1', 'Mina', 'Character')],
            cues: [{ ...model, evidence: { ...model.evidence, reason: 'Mina was named last.' } }, cue('q2', 'p1', 'c1', at('along,"'), 'e1', 'tag')],
          })}
        />,
      );
      const byModel = container.querySelector<HTMLElement>('[data-chip="q1"]')!;
      expect(byModel.getAttribute('aria-label')).toBe('Speaker: Mina, suggested by the local model. Change speaker');
      expect(byModel.title).toBe('Suggested by the local model');
      expect(byModel.dataset.state).toBe('suggested');
      const byRule = container.querySelector<HTMLElement>('[data-chip="q2"]')!;
      expect(byRule.getAttribute('aria-label')).toBe('Speaker: Mina, suggested. Change speaker');
      expect(byRule.hasAttribute('title')).toBe(false);
    });

    it('draws a suggested speaker dashed in its colour and an unknown one dashed and neutral', () => {
      const { container } = render(
        <Para
          paragraph={para}
          layers={layersOf({
            ...base,
            entries: [entry('e1', 'Mina', 'Character')],
            cues: [cue('q1', 'p1', 'c1', at('"Come'), 'e1', 'tag'), cue('q2', 'p1', 'c1', at('along,"'), null, 'unknown')],
          })}
        />,
      );
      const suggested = container.querySelector<HTMLElement>('[data-chip="q1"]')!;
      expect(suggested.style.borderStyle).toBe('dashed');
      expect(suggested.style.borderColor).toBe('var(--character)');
      const unknown = container.querySelector<HTMLElement>('[data-chip="q2"]')!;
      expect(unknown.style.borderStyle).toBe('dashed');
      expect(unknown.style.color).toBe('var(--text-muted)');
    });

    it('takes presses in a box at least 24 px each way, though it is drawn in the 0.7 em line (R3SC-8)', () => {
      const { container } = render(<Para paragraph={para} layers={layersOf({ ...base, cues: [cue('q2', 'p1', 'c1', at('along,"'), null, 'unknown')] })} />);
      const chip = container.querySelector<HTMLElement>('[data-chip="q2"]')!;
      for (const part of HIT_AREA.split(' ')) expect(chip.classList).toContain(part);
    });
  });

  describe('speaker chips', () => {
    const people = [entry('e1', 'Mina', 'Character', 4)];
    const chips = (cues: ReturnType<typeof cue>[], onPick = vi.fn()) => {
      const { container } = render(<Para paragraph={para} layers={layersOf({ ...base, entries: people, cues })} onPickSpeaker={onPick} />);
      return { container, onPick };
    };

    it('takes the speaker colour, with the narrator override, for a confirmed speaker', () => {
      const { container } = chips([cue('q1', 'p1', 'c1', QUOTE, 'e1', 'correction')]);
      const chip = container.querySelector<HTMLElement>('[data-chip="q1"]')!;
      expect(chip.dataset.state).toBe('confirmed');
      expect(chip.dataset.label).toBe('Mina');
      expect(chip.style.color).toBe('var(--speaker-4-text)');
      expect(chip.style.borderStyle).toBe('solid');
      expect(chip.getAttribute('aria-label')).toBe('Speaker: Mina, confirmed. Change speaker');
    });

    it('draws a suggested speaker as a suggestion and an unknown one as a question mark', () => {
      const { container } = chips([cue('q1', 'p1', 'c1', at('"Come'), 'e1', 'tag'), cue('q2', 'p1', 'c1', at('along,"'), null, 'unknown')]);
      expect(container.querySelector<HTMLElement>('[data-chip="q1"]')?.dataset.state).toBe('suggested');
      const unknown = container.querySelector<HTMLElement>('[data-chip="q2"]')!;
      expect(unknown.dataset.state).toBe('unknown');
      expect(unknown.dataset.label).toBe('?');
    });

    it('draws one chip at the start of the phrase and no chip on narration', () => {
      const { container } = chips([cue('q1', 'p1', 'c1', QUOTE, 'e1', 'correction')]);
      expect(container.querySelectorAll('[data-chip]')).toHaveLength(1);
      const chip = container.querySelector('[data-chip]')!;
      expect(chip.nextSibling?.textContent).toBe('"Come along,"');
      const none = render(<Para paragraph={para} layers={[]} />);
      expect(none.container.querySelector('[data-chip]')).toBeNull();
    });

    it('calls onPickSpeaker with the cue and the chip rectangle', () => {
      const { container, onPick } = chips([cue('q1', 'p1', 'c1', QUOTE, 'e1', 'correction')]);
      fireEvent.click(container.querySelector('[data-chip]')!);
      expect(onPick).toHaveBeenCalledWith('q1', expect.objectContaining({ width: expect.any(Number) }));
    });
  });

  describe('the bookmark gutter', () => {
    it('renders the slot for its paragraph in the left gutter', () => {
      const renderGutter = vi.fn(() => <span>ribbon</span>);
      const { container } = render(<Para paragraph={para} layers={[]} renderGutter={renderGutter} />);
      expect(renderGutter).toHaveBeenCalledWith(para);
      expect(container.querySelector('[data-gutter]')?.textContent).toBe('ribbon');
    });

    it('hangs the gutter outside the text, centred in its 24 px inset, so the text starts at the paragraph edge, with 6 px above and below', () => {
      const { container } = render(<Para paragraph={para} layers={[]} />);
      expect(container.querySelector('[data-gutter]')?.className).toContain('left-[-20px]');
      const box = container.querySelector('[data-para]')!.className;
      expect(box).toContain('py-1.5');
      expect(box).not.toMatch(/\bpl-/);
    });

    it('is empty with no slot and flashes for the bookmark just jumped to', () => {
      const { container, rerender } = render(<Para paragraph={para} layers={[]} />);
      expect(container.querySelector('[data-gutter]')?.childNodes).toHaveLength(0);
      expect(container.querySelector('[data-para]')?.classList.contains('flash')).toBe(false);
      rerender(<Para paragraph={para} layers={[]} flash />);
      expect(container.querySelector('[data-para]')?.classList.contains('flash')).toBe(true);
    });
  });

  it('is not drawn again when its props are the same', () => {
    const renderGutter = vi.fn(() => null);
    const layers: Layer[] = [];
    const { rerender } = render(<Para paragraph={para} layers={layers} renderGutter={renderGutter} />);
    rerender(<Para paragraph={para} layers={layers} renderGutter={renderGutter} />);
    expect(renderGutter).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('tints that would add up to under 4.5:1 (#139)', () => {
  const highlight = [{ ...TYPES[0], key: 'hi', style: 'highlight' as const }];
  const span = at('Mina');
  const draw = (depth: number, props: { flash?: boolean; find?: { start: number; end: number }[] } = {}) => {
    const layers = layersOf({
      ...base,
      markTypes: highlight,
      marks: ['a', 'b', 'c'].slice(0, depth).map((id) => mark(id, 'p1', span, 'hi')),
      entries: [entry('e1', 'Mina', 'Character')],
    });
    const { container } = render(<Para paragraph={para} layers={layers} findCurrent={-1} {...props} />);
    return {
      name: container.querySelector<HTMLElement>('[data-ent]')!,
      markOf: (id: string) => container.querySelector<HTMLElement>(`[data-a="${id}"]`)!,
    };
  };

  it('leaves a name under one mark both fills and its own text colour', () => {
    const { name, markOf } = draw(1);
    expect(name.style.backgroundColor).not.toBe('transparent');
    expect(name.style.color).not.toBe('var(--text)');
    expect(markOf('a').style.backgroundColor).not.toBe('');
  });

  it('takes the fill from the name, not the marks, when there are three', () => {
    const { name, markOf } = draw(2);
    expect(name.style.backgroundColor).toBe('transparent');
    expect(name.style.color).toBe('var(--text)');
    expect(name.style.textDecorationLine + name.style.boxShadow).not.toBe('');
    expect(markOf('a').style.backgroundColor).not.toBe('');
    expect(markOf('b').style.backgroundColor).not.toBe('');
  });

  it('draws a third highlight mark as its underline, so it does not vanish', () => {
    const inner = draw(3).markOf('c');
    expect(inner.style.backgroundColor).toBe('');
    expect(inner.style.textDecorationLine).toBe('underline');
  });

  it('draws two highlights without a tint on two different lines', () => {
    const { markOf } = draw(3, { flash: true });
    expect([markOf('b').style.textUnderlineOffset, markOf('c').style.textUnderlineOffset]).toEqual(['6px', '3px']);
  });

  it('starts a highlight drawn as a line under an underline mark, and stops before the next line of text', () => {
    const marks = [...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => mark(id, 'p1', span, 'hi')), mark('line', 'p1', span, 'note')];
    const layers = layersOf({ ...base, markTypes: [...highlight, TYPES[0]], marks });
    const { container } = render(<Para paragraph={para} layers={layers} findCurrent={-1} />);
    const offsets = ['c', 'd', 'e', 'f'].map((id) => container.querySelector<HTMLElement>(`[data-a="${id}"]`)!.style.textUnderlineOffset);
    expect(offsets).toEqual(['12px', '12px', '9px', '6px']);
  });

  it.each([
    ['under a highlight', 1, false],
    ['on the row just gone to', 0, true],
  ])('draws the name of an undefined type in the body text colour %s', (_where, depth, flash) => {
    const marks = ['a'].slice(0, depth).map((id) => mark(id, 'p1', span, 'hi'));
    const layers = layersOf({ ...base, markTypes: highlight, marks, entries: [entry('e1', 'Mina', 'Nobody Defines This')], types: [] });
    const { container } = render(<Para paragraph={para} layers={layers} findCurrent={-1} flash={flash} />);
    expect(container.querySelector<HTMLElement>('[data-ent]')!.style.color).toBe('var(--text)');
  });

  it('keeps one fill on the row just gone to', () => {
    const { name, markOf } = draw(1, { flash: true });
    expect(name.style.backgroundColor).toBe('transparent');
    expect(markOf('a').style.backgroundColor).not.toBe('');
  });
});
