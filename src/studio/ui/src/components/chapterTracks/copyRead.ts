import { secondsAgoText } from '../engine/audacityLinkText';

/** The copy of an earlier run the tracks shown stand on: when it was really read, and when this run last proved it current (null: it is being checked). */
export type CopyAge = { at: number; confirmedAt: number | null };

/**
 * How a screen words a copy's age, the one place both the Engine panel's status line and the Saved project chip take it from. The age is always the last REAL read's
 * (`copy.at`), never a stamp check's: a check that found nothing changed proves the copy current, it does not make it newer. Until it is proved (and while a read of this run
 * is on its way) the copy says so.
 */
export function copyRead(copy: CopyAge, seconds: number | null): { unconfirmed: boolean; age: string; sentence: string } {
  const age = secondsAgoText(seconds ?? 0);
  const unconfirmed = copy.confirmedAt === null;
  return { unconfirmed, age, sentence: unconfirmed ? readAge(age, { last: true, tail: 'refreshing' }) : readAge(age) };
}

/**
 * The one builder of every sentence that says when tracks were read: `Read 5 s ago`, `Last read 5 s ago` (the last read after it failed, or the copy's while it is being checked),
 * with `unchanged` (`Unchanged since the last read 5 s ago`, a copy proved current by a stamp, which is no new read) or an optional `lead` before it (`REAPER now · read 5 s ago`, the verb then in lower case) and `tail` after it (`Last read 5 s ago · refreshing`). `age` is `secondsAgoText`'s.
 */
export function readAge(
  age: string,
  { last = false, lead, tail, unchanged = false }: { last?: boolean; lead?: string; tail?: string; unchanged?: boolean } = {},
): string {
  // A copy a stamp proved unchanged: it is not REAPER's answer now, so it says what is known, the copy as last read, whatever its age (#4303).
  if (unchanged) return `Unchanged since the last read ${age}`;
  const said = `${last ? 'Last read' : 'Read'} ${age}`;
  return [lead, lead ? said.charAt(0).toLowerCase() + said.slice(1) : said, tail].filter(Boolean).join(' · ');
}

/** How a screen words the age of a read of this run: `Read 5 s ago`, or `Last read 5 s ago` when the last read after it failed. The one place the Engine panel's status line and the Saved project chip take it from. */
export const readSentence = (stale: boolean, seconds: number): string => readAge(secondsAgoText(seconds), { last: stale });
