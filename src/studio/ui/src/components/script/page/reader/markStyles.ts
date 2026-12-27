import type { CSSProperties } from 'react';
import type { MarkColour, MarkStyle } from '../../../../api/contracts/marks';
import { boxShadow } from '../../../primitives/tintStack';

/** The token each of the mock's six mark colours is drawn with. */
const COLOUR_TOKEN: Record<MarkColour, string> = {
  copper: '--accent',
  info: '--info',
  ok: '--ok',
  warn: '--warn',
  bad: '--danger',
  violet: '--org',
};

/** The line a mark draws in its type's colour: a tint, one of four underlines, or a box. The text colour is never changed. */
/** `offset` is an underline's distance under the text, `inner` the boxes inside a box and `ring` the current Find match's ring inside it (`tintStack`). */
export function markStyle(
  colour: MarkColour,
  style: MarkStyle,
  { offset = 3, inner = 0, ring = false }: { offset?: number; inner?: number; ring?: boolean } = {},
): CSSProperties {
  const c = `var(${COLOUR_TOKEN[colour]})`;
  switch (style) {
    case 'highlight':
      return { backgroundColor: `color-mix(in srgb, ${c} 22%, transparent)` };
    case 'box':
      return { boxShadow: boxShadow(inner, c, ring), borderRadius: 2 };
    default:
      return {
        textDecorationLine: 'underline',
        textDecorationStyle: style === 'underline' ? 'solid' : style,
        textDecorationColor: c,
        textDecorationThickness: 2,
        textUnderlineOffset: offset,
      };
  }
}
