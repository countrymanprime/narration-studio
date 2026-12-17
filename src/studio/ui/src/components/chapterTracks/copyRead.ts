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
  return { unconfirmed, age, sentence: unconfirmed ? `Last read ${age} · refreshing` : `Read ${age}` };
}

/** How a screen words the age of a read of this run: `Read 5 s ago`, or `Last read 5 s ago` when the last read after it failed. The one place the Engine panel's status line and the Saved project chip take it from. */
export const readSentence = (stale: boolean, seconds: number): string => `${stale ? 'Last read' : 'Read'} ${secondsAgoText(seconds)}`;
