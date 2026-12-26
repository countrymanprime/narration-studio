// The name of a decision on a suggestion, the same in the history, the message after it and "Undone: …" (#4726): what, and the entry it
// belongs to when it has one.
import { quotedAt, QUOTED_MAX, QUOTED_ROW_MAX, type Named as Labelled } from '../../../../studio/commands/named';
import { isolatedIfRtl, shortened, stripBidi } from '../../../../visibleText';

export type Named = { what: string; entry?: string };
export type DecisionName = Labelled;

const ENTRY_MAX = 30;

/** The label as a message's sentence: with a full stop, unless it ends in one already or in an ellipsis. */
export const sentenceOf = (label: string): string => (/[.…][\u2069]?$/.test(label) ? label : `${label}.`);

export function decisionName(verb: 'Accepted' | 'Rejected' | 'Marked', { what, entry }: Named): DecisionName {
  const plain = stripBidi(what).replace(/\.$/, '');
  const name = entry ? stripBidi(entry) : undefined;
  const say = (max: number, on: string | undefined) =>
    `${verb} ${quotedAt(plain, max)}${on ? ` on ${isolatedIfRtl(on)}` : ''}${verb === 'Marked' ? ' as reviewed' : ''}`;
  const label = say(QUOTED_MAX, name && shortened(name, ENTRY_MAX));
  const full = say(QUOTED_ROW_MAX, name);
  return full === label ? { label } : { label, detail: full };
}
