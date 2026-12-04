import { useEffect, useMemo, useRef } from 'react';

/** How long one waiting take key waits before it says the chapter is still opening; the wait goes on for the next press, it is never released into the chapter being left. */
export const CHAPTER_ARRIVAL_MS = 4000;
/** How often a pending chapter is asked whether its page is ready. */
const READY_POLL_MS = 30;

/** What one waiting press is told: `go` (the chapter is there and ready: act in it), `late` (not yet: say so, start nothing), `cancelled` (the pick is gone: start nothing). */
export type ArrivalOutcome = 'go' | 'late' | 'cancelled';

/** What the page keeps while a chapter it asked for is on its way. */
export type ChapterArrival = {
  /** A chapter change was asked for (the address was written): until its page is there and ready, a take key must not start a take in the chapter being left. */
  begin: (chapter: string) => void;
  /** Whether a chapter is on its way. */
  pending: () => boolean;
  /** The chapter on its way, or null. */
  target: () => string | null;
  /** The pick is gone (the address no longer asks for the chapter: a refused leave, another pick) or the Booth is: a waiting press starts nothing. */
  cancel: () => void;
  /** The address was seen asking for the chapter: only after that does an address that stops asking for it cancel the wait. */
  noteAsked: (chapter: string | null) => void;
  /** Resolves when the chapter's page is ready (`go`), a press has waited `CHAPTER_ARRIVAL_MS` (`late`) or the pick is gone (`cancelled`). */
  wait: () => Promise<ArrivalOutcome>;
  /** The page of a chapter says how its take key acts and whether it is ready (`setPress`); a chapter change replaces the session, so a press that waited acts through the one that arrived. */
  setPress: (press: () => unknown, chapter: string, ready: () => boolean) => () => void;
  /** Acts as the take key of the chapter now on screen. */
  press: () => unknown;
};

/**
 * A take key pressed while a chapter change is arriving (a big book takes a moment to open a chapter) waits for the new chapter and acts there once its page is ready, the state in which a
 * normal press works: the take starts in the chapter the narrator chose, never in the one being left, and never before its listening is ready to follow (#4175). The wait ends when the page is
 * ready or the pick is gone, and a press that finds it is not over after `CHAPTER_ARRIVAL_MS` says so and starts nothing. This is not a standing hold: it ends the moment the chapter is ready.
 */
export function useChapterArrival(shown: string): ChapterArrival {
  const target = useRef<string | null>(null);
  const asked = useRef(false);
  const shownNow = useRef(shown);
  shownNow.current = shown;
  const waiters = useRef<Array<(outcome: ArrivalOutcome) => void>>([]);
  const poll = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const registered = useRef<{ press: () => unknown; chapter: string; ready: () => boolean } | null>(null);
  const finish = useRef<(outcome: 'go' | 'cancelled') => void>(() => {});
  finish.current = (outcome) => {
    target.current = null;
    asked.current = false;
    clearInterval(poll.current);
    poll.current = undefined;
    const waiting = waiters.current;
    waiters.current = [];
    for (const resolve of waiting) resolve(outcome);
  };
  const check = useRef(() => {});
  check.current = () => {
    const page = registered.current;
    if (target.current !== null && page && page.chapter === target.current && page.ready()) finish.current('go');
  };
  useEffect(() => () => finish.current('cancelled'), []);
  return useMemo<ChapterArrival>(
    () => ({
      begin: (chapter: string) => {
        if (chapter === shownNow.current) return;
        target.current = chapter;
        asked.current = false;
        clearInterval(poll.current);
        poll.current = setInterval(() => check.current(), READY_POLL_MS);
      },
      pending: () => target.current !== null,
      target: () => target.current,
      cancel: () => finish.current('cancelled'),
      noteAsked: (chapter) => {
        if (target.current === null) return;
        if (chapter === target.current) asked.current = true;
        else if (asked.current && shownNow.current !== target.current) finish.current('cancelled');
      },
      wait: () =>
        new Promise<ArrivalOutcome>((resolve) => {
          let settled = false;
          const done = (outcome: ArrivalOutcome) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(outcome);
          };
          const timer = setTimeout(() => {
            waiters.current = waiters.current.filter((each) => each !== done);
            done('late');
          }, CHAPTER_ARRIVAL_MS);
          waiters.current.push(done);
          check.current();
        }),
      setPress: (press, chapter, ready) => {
        const page = { press, chapter, ready };
        registered.current = page;
        check.current();
        return () => {
          if (registered.current === page) registered.current = null;
        };
      },
      press: () => registered.current?.press(),
    }),
    [],
  );
}
