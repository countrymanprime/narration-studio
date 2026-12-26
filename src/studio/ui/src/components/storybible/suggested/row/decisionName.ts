// The name of a decision on a suggestion, the same in the history, the message after it and "Undone: …" (#4726): what, and the entry it
// belongs to when it has one.
import { isolatedIfRtl, stripBidi } from '../../../../visibleText';

export type Named = { what: string; entry?: string };
export type DecisionName = { label: string; detail?: string };

const SUGGESTION_MAX = 40;
const ENTRY_MAX = 30;
const OPENS_WITH_QUOTE = /^["'«“‘]/;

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

export function decisionName(verb: 'Accepted' | 'Rejected' | 'Marked', { what, entry }: Named): DecisionName {
  const plain = stripBidi(what).replace(/\.$/, '');
  const name = entry ? stripBidi(entry) : undefined;
  const say = (thing: string, on: string | undefined) => {
    const inside = isolatedIfRtl(thing);
    const quoted = OPENS_WITH_QUOTE.test(thing) ? inside : `“${inside}”`;
    return `${verb} ${quoted}${on ? ` on ${isolatedIfRtl(on)}` : ''}${verb === 'Marked' ? ' as reviewed' : ''}`;
  };
  const label = say(cut(plain, SUGGESTION_MAX), name && cut(name, ENTRY_MAX));
  const full = say(plain, name);
  return full === label ? { label } : { label, detail: full };
}
