// Highlight tints add up, and three under one word put its text below 4.5:1 (#139; src/paletteContrast.test.ts measures the
// stacks). So at most two layers paint a fill, one on a lit row, and which ones goes by what they are: a Find match first,
// then the narrator's own marks, then the names the app linked. A layer that gives up its fill keeps its line.

/** What a filled layer is, weakest claim on a fill first. */
export type TintRank = 'name' | 'mark' | 'find';

const CLAIM: Record<TintRank, number> = { name: 0, mark: 1, find: 2 };
const MAX_TINTS = 2;

export type TintPlan = {
  /** Per layer: whether it paints its fill. */
  paints: boolean[];
  /** Three or more filled layers: a kind's text colour can be under 4.5:1 on the other two's tints, so the words take `--text` (a Find match keeps its own). */
  plainText: boolean;
  /** Two or more filled layers: too many for the muted text of a name whose type nobody defines. */
  shared: boolean;
};

/**
 * `layers` are the layers over one piece of text, outermost first; null is a layer with no fill of its own. `lit` is a row
 * that is itself tinted ("this just changed"), which leaves room for one fill. Between equals the outer layer keeps its fill.
 */
export function planTints(layers: readonly (TintRank | null)[], lit = false): TintPlan {
  const filled = layers.flatMap((rank, index) => (rank ? [{ index, claim: CLAIM[rank] }] : []));
  const kept = new Set(
    [...filled]
      .sort((a, b) => b.claim - a.claim || a.index - b.index)
      .slice(0, lit ? MAX_TINTS - 1 : MAX_TINTS)
      .map(({ index }) => index),
  );
  return { paints: layers.map((_, index) => kept.has(index)), plainText: filled.length > MAX_TINTS, shared: filled.length > 1 };
}

// Lines on the same words would draw over each other, so each takes its own step and removing any mark changes what is drawn (#4394).

/**
 * How far under the text each underline on the same words goes, in the order given (null for a layer that draws none). They are placed by
 * style, the thin ones nearest the word, not by nesting: each steps past the whole of the one before it (a double or wavy line is twice as
 * tall), and none goes into the next line of text.
 */
export function underlineOffsets(styles: readonly (string | null)[]): (number | undefined)[] {
  const nearest = ['underline', 'thin', 'dotted', 'double', 'wavy'];
  const lines = styles.flatMap((style, index) => (style ? [{ index, style }] : []));
  // Between equals the inner layer (the later one) is nearer the word.
  lines.sort((a, b) => nearest.indexOf(a.style) - nearest.indexOf(b.style) || b.index - a.index);
  const offsets: (number | undefined)[] = styles.map(() => undefined);
  let below = 0;
  for (const { index, style } of lines) {
    offsets[index] = Math.min(3 + below, 12);
    below += style === 'double' || style === 'wavy' ? 6 : 3;
  }
  return offsets;
}

// Bars and boxes never grow over the letters, where they would cost the text its contrast: a stepped one is drawn outside its own box.

/** A mark's bottom bar, `base` px inside its box; with `over` lines or boxes drawn inside it, it goes below the box instead, 2 px further for each. */
export const barShadow = (over: number, colour: string, base = 2): string =>
  over ? `0 ${Math.min(2 * over, 6)}px 0 ${colour}` : `inset 0 -${base}px 0 ${colour}`;

/**
 * A box mark's frame, 1.5 px inside its box; with `inner` boxes drawn inside it, it goes around them instead, 1.5 px wider for each, and
 * clear of the current Find match's ring when that is one of the things inside.
 */
export const boxShadow = (inner: number, colour: string, ring = false): string =>
  inner ? `0 0 0 ${Math.min(1.5 * inner, 4.5) + (ring ? 2 : 0)}px ${colour}` : `inset 0 0 0 1.5px ${colour}`;
