// What a journalled change calls the thing it changed (#4726, #4777): the words quoted, cut short in the sentence the message says and whole in the History row.
import { hasVisibleText, isolatedIfRtl, shortened, stripBidi } from '../../visibleText';

export type Named = { label: string; detail?: string };

export const QUOTED_MAX = 40;
/** In the History row, up to here so that one change cannot fill the panel. */
export const QUOTED_ROW_MAX = 200;

const OPENS_WITH_QUOTE = /^["'«“‘]/;
const CLOSES: Record<string, string> = { '"': '"', "'": "'", '«': '»', '“': '”', '‘': '’' };

/** A quotation the cut left open is closed again, so what follows is not read as part of it. */
function closed(cut: string, whole: string): string {
  const close = CLOSES[cut.charAt(0)];
  // An apostrophe between two letters (“don’t”) closes nothing.
  const apostrophe = /(?<=\p{L})['’](?=\p{L})/gu;
  if (cut === whole || !close || cut.slice(1).replace(apostrophe, '').includes(close)) return cut;
  return `${cut}${close}`;
}

/** `plain` cut at `max` and quoted; words that open with their own quotation mark (dialogue) are not quoted twice. */
export function quotedAt(plain: string, max: number): string {
  const cut = closed(shortened(plain, max), plain);
  return OPENS_WITH_QUOTE.test(cut) ? isolatedIfRtl(cut) : `“${isolatedIfRtl(cut)}”`;
}

/** `say` with `text` in quotes; `without` where there is no text to quote. */
export function named(text: string, say: (quoted: string) => string, without: string): Named {
  const plain = stripBidi(text).replace(/\s+/g, ' ').trim();
  if (!hasVisibleText(plain)) return { label: without };
  const label = say(quotedAt(plain, QUOTED_MAX));
  const detail = say(quotedAt(plain, QUOTED_ROW_MAX));
  return detail === label ? { label } : { label, detail };
}
