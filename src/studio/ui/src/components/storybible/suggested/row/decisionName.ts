// The name of a decision on a suggestion, the same in the history, the message after it and "Undone: …" (#4726): what, and the entry it
// belongs to when it has one.
import { isolatedIfRtl, stripBidi } from '../../../../visibleText';

export type Named = { what: string; entry?: string };
export type DecisionName = { label: string; detail?: string };

const SUGGESTION_MAX = 40;
/** In the History row, which shows the sentence whole up to here so that one change cannot fill the panel. */
const SUGGESTION_ROW_MAX = 200;
const ENTRY_MAX = 30;
const OPENS_WITH_QUOTE = /^["'«“‘]/;
const CLOSES: Record<string, string> = { '"': '"', "'": "'", '«': '»', '“': '”', '‘': '’' };

/** At most `max` characters, the last an ellipsis when something was left out. */
function cut(text: string, max: number): string {
  const all = Array.from(text);
  return all.length <= max
    ? text
    : `${all
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`;
}

/** A quotation the cut left open is closed again, so what follows is not read as part of it. */
function closed(shortened: string, whole: string): string {
  const close = CLOSES[shortened.charAt(0)];
  // An apostrophe between two letters (“don’t”) closes nothing.
  const apostrophe = /(?<=\p{L})['’](?=\p{L})/gu;
  if (shortened === whole || !close || shortened.slice(1).replace(apostrophe, '').includes(close)) return shortened;
  return `${shortened}${close}`;
}

/** The label as a message's sentence: with a full stop, unless it ends in one already or in an ellipsis. */
export const sentenceOf = (label: string): string => (/[.…][\u2069]?$/.test(label) ? label : `${label}.`);

export function decisionName(verb: 'Accepted' | 'Rejected' | 'Marked', { what, entry }: Named): DecisionName {
  const plain = stripBidi(what).replace(/\.$/, '');
  const name = entry ? stripBidi(entry) : undefined;
  const say = (thing: string, on: string | undefined) => {
    const inside = isolatedIfRtl(thing);
    const quoted = OPENS_WITH_QUOTE.test(thing) ? inside : `“${inside}”`;
    return `${verb} ${quoted}${on ? ` on ${isolatedIfRtl(on)}` : ''}${verb === 'Marked' ? ' as reviewed' : ''}`;
  };
  const label = say(closed(cut(plain, SUGGESTION_MAX), plain), name && cut(name, ENTRY_MAX));
  const full = say(closed(cut(plain, SUGGESTION_ROW_MAX), plain), name);
  return full === label ? { label } : { label, detail: full };
}
