// Some changes make a thing again under a new id: a delete's Undo, and a mark's change of type or opening words. The steps journalled before
// name the old one, so their inverses ask here what it is called now, and their `touches` what it was called first (#4684).

import { GONE_FOR_GOOD, type Result } from '../journal/createJournal';

type Names = { next: Map<string, string>; first: Map<string, string> };
const byJournal = new WeakMap<object, Names>();

function namesOf(journal: object): Names {
  let names = byJournal.get(journal);
  if (!names) byJournal.set(journal, (names = { next: new Map(), first: new Map() }));
  return names;
}

/** The thing once called `from` is now `to`. */
export function renamed(journal: object, from: string, to: string): void {
  if (from === to) return;
  const { next, first } = namesOf(journal);
  // A name taken up again is current, so it leads nowhere.
  next.delete(to);
  next.set(from, to);
  first.set(to, first.get(from) ?? from);
}

export function currentId(journal: object, id: string): string {
  const { next } = namesOf(journal);
  let name = id;
  for (let to = next.get(name); to !== undefined; to = next.get(name)) name = to;
  return name;
}

export const firstId = (journal: object, id: string): string => namesOf(journal).first.get(id) ?? id;

/** The answer of an inverse whose thing is not there any more: the journal says it once and lets the step go. */
export const goneForGood = (reason: string): Result<never> => ({ ok: false, refusal: { code: GONE_FOR_GOOD, reason } });
