import type { CSSProperties } from 'react';
import { kindColour } from '../../../kinds/kindMap';
import { kindMarkStyle } from '../../../kinds/markStyle';
import { narratorMarkStyle, markToken } from '../../../kinds/narratorMark';
import { planTints, underlineOffsets } from '../../primitives/tintStack';
import type { WordDecoration } from './boothUnits';

// How a Booth word draws the marks on it (#4377), by the Script's shared rule (`tintStack`): one mark looks as it does by itself; with more,
// one keeps its fill (a narrator's mark before a linked name) and each other adds a line in its own colour under the word, at most two of
// them, placed so none hides another.

const MAX_EXTRA_LINES = 2;
/** The Booth's underline offset, and the lower one on the word being read, whose own highlight would otherwise cover the lines. */
const OFFSET = '0.25em';
const OFFSET_ON_CURRENT = '0.45em';

type Layer = Extract<WordDecoration, { kind: 'mark' | 'entity' }>;

export type WordMarks = {
  /** The word's own look: the one mark, or the one that keeps its fill (or, with no fill, the first). */
  base?: CSSProperties;
  /** One underline per further mark, drawn nested inside the word. */
  lines: CSSProperties[];
  /** The marks there was no room to draw. */
  hidden: WordDecoration[];
};

const own = (layer: Layer): CSSProperties =>
  layer.kind === 'entity' ? { ...kindMarkStyle('entity', layer.colour) } : narratorMarkStyle(layer.colour, layer.style);

/** The underline style a layer takes when it is one of the others: its own, or solid for a highlight, a box and a name. */
const lineStyle = (layer: Layer): 'underline' | 'double' | 'dotted' | 'wavy' =>
  layer.kind === 'mark' && (layer.style === 'double' || layer.style === 'dotted' || layer.style === 'wavy') ? layer.style : 'underline';

const lineColour = (layer: Layer): string => `var(${layer.kind === 'entity' ? kindColour('entity', layer.colour).line : markToken(layer.colour)})`;

const isUnderline = (layer: Layer): boolean => layer.kind === 'mark' && layer.style !== 'highlight' && layer.style !== 'box';

export function wordMarks(marks: readonly WordDecoration[], entities: readonly WordDecoration[], now: boolean): WordMarks {
  const layers = [...marks, ...entities].filter((d): d is Layer => d.kind === 'mark' || d.kind === 'entity');
  if (layers.length <= 1) return { base: layers[0] && own(layers[0]), lines: [], hidden: [] };
  const { paints } = planTints(
    layers.map((layer) => (layer.kind === 'entity' ? 'name' : layer.style === 'highlight' ? 'mark' : null)),
    true,
  );
  const filled = paints.indexOf(true);
  const chosen = layers[filled === -1 ? 0 : filled]!;
  // The word being read paints its own highlight over a highlight mark's fill, so beside other marks that one is a line there too.
  const first: Layer = now && chosen.kind === 'mark' && chosen.style === 'highlight' ? { ...chosen, style: 'underline' } : chosen;
  const others = layers.filter((layer) => layer !== chosen);
  const extra = others.slice(0, MAX_EXTRA_LINES);
  const [baseOffset, ...offsets] = underlineOffsets([isUnderline(first) ? lineStyle(first) : null, ...extra.map(lineStyle)]);
  const at = (offset: number): string => {
    const from = now ? OFFSET_ON_CURRENT : OFFSET;
    return offset > 3 ? `calc(${from} + ${offset - 3}px)` : from;
  };
  return {
    base: { ...own(first), ...(baseOffset !== undefined && { textUnderlineOffset: at(baseOffset) }) },
    lines: extra.map((layer, i) => ({
      textDecorationLine: 'underline',
      textDecorationStyle: lineStyle(layer) === 'underline' ? 'solid' : (lineStyle(layer) as 'double' | 'dotted' | 'wavy'),
      textDecorationColor: lineColour(layer),
      textDecorationThickness: '2px',
      textUnderlineOffset: at(offsets[i]!),
    })),
    hidden: others.slice(MAX_EXTRA_LINES),
  };
}
