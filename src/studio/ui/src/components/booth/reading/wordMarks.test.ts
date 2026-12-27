import { describe, expect, it } from 'vitest';
import { typeHueColour } from '../../../kinds/entityColour';
import type { MarkColour, MarkStyle } from '../../../api/contracts/marks';
import type { WordDecoration } from './boothUnits';
import { wordMarks } from './wordMarks';

const span = { paragraphId: 'p1', start: 0, end: 4 };
const mark = (title: string, style: MarkStyle, colour: MarkColour = 'info'): WordDecoration => ({ ...span, kind: 'mark', colour, style, title });
const name: WordDecoration = { ...span, kind: 'entity', colour: typeHueColour('green'), title: 'Mina' };

describe('wordMarks (#4377)', () => {
  it('draws one mark as it looks by itself', () => {
    expect(wordMarks([mark('a', 'highlight')], [], false)).toMatchObject({ lines: [], hidden: [] });
    expect(wordMarks([], [name], false).base?.boxShadow).toContain('inset');
  });

  it('keeps the narrator’s highlight before a name’s tint, and draws the name as a line in its colour', () => {
    const drawn = wordMarks([mark('a', 'dotted'), mark('b', 'highlight', 'warn')], [name], false);
    expect(drawn.base?.background).toContain('--warn');
    expect(drawn.lines.map((line) => line.textDecorationStyle)).toEqual(['dotted', 'solid']);
    expect(drawn.lines[1]?.textDecorationColor).toContain('--character');
  });

  it('draws a highlight mark as a line on the word being read, whose own highlight covers any fill', () => {
    const marks = [mark('a', 'highlight', 'warn'), mark('b', 'underline')];
    expect(wordMarks(marks, [], false).base?.background).toContain('--warn');
    expect(wordMarks(marks, [], true).base).toMatchObject({ textDecorationStyle: 'solid', textDecorationColor: 'var(--warn)' });
  });

  it('places the lines so none sits on another, and lower on the word being read', () => {
    const marks = [mark('a', 'underline'), mark('b', 'double'), mark('c', 'dotted')];
    const offsets = (now: boolean) => {
      const drawn = wordMarks(marks, [], now);
      return [drawn.base!.textUnderlineOffset, ...drawn.lines.map((line) => line.textUnderlineOffset)];
    };
    // Thin lines nearest the word: underline, then dotted, then double.
    expect(offsets(false)).toEqual(['0.25em', 'calc(0.25em + 6px)', 'calc(0.25em + 3px)']);
    expect(offsets(true)).toEqual(['0.38em', 'calc(0.38em + 6px)', 'calc(0.38em + 3px)']);
  });

  it('keeps every mark when a search match paints over the word', () => {
    const match = (current: boolean): WordDecoration => ({ ...span, kind: 'find', current });
    const filled = [mark('a', 'highlight', 'warn'), mark('b', 'underline')];
    expect(wordMarks(filled, [], false, match(false)).base).toMatchObject({ textDecorationColor: 'var(--warn)' });
    const boxed = [mark('a', 'box', 'bad'), mark('b', 'underline')];
    expect(wordMarks(boxed, [], false, match(false)).base?.boxShadow).toContain('--danger');
    expect(wordMarks(boxed, [], false, match(true)).base).toMatchObject({ textDecorationColor: 'var(--danger)' });
    expect(wordMarks([mark('b', 'underline')], [name], false, match(true)).base).toMatchObject({ textDecorationLine: 'underline' });
  });

  it('draws two extra lines at most and names what is left over', () => {
    const drawn = wordMarks([mark('a', 'highlight'), mark('b', 'box'), mark('c', 'wavy')], [name], false);
    expect(drawn.lines).toHaveLength(2);
    expect(drawn.hidden.map((layer) => layer.title)).toEqual(['Mina']);
  });
});
