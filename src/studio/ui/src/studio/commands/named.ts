// What a journalled change calls the thing it changed (#4777): the words quoted, cut short in the sentence the message says and whole in the History row.
import { isolatedIfRtl, shortened, stripBidi } from '../../visibleText';

export type Named = { label: string; detail?: string };

const QUOTED_MAX = 40;
/** In the History row, up to here so that one change cannot fill the panel. */
const QUOTED_ROW_MAX = 200;

/** `say` with `text` in quotes; `without` where there is no text to quote. */
export function named(text: string, say: (quoted: string) => string, without: string): Named {
  const plain = stripBidi(text).replace(/\s+/g, ' ').trim();
  if (!plain) return { label: without };
  const at = (max: number) => say(`“${isolatedIfRtl(shortened(plain, max))}”`);
  const label = at(QUOTED_MAX);
  const detail = at(QUOTED_ROW_MAX);
  return detail === label ? { label } : { label, detail };
}
