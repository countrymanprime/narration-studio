import { useCallback, useEffect, useMemo, useRef } from 'react';

/** How long a take key waits for a chapter that was asked for to arrive; past it the press says so and does nothing. */
export const CHAPTER_ARRIVAL_MS = 4000;

/** What the page keeps while a chapter it asked for is on its way. */
export type ChapterArrival = {
  /** A chapter change was asked for (the address was written): until it is on screen, a take key must not start a take in the chapter being left. */
  begin: (chapter: string) => void;
  /** Whether a chapter is on its way. */
  pending: () => boolean;
  /** Resolves true when the chapter has arrived and false when it has not within `CHAPTER_ARRIVAL_MS`. */
  wait: () => Promise<boolean>;
  /** The page of the chapter on screen says how its take key acts (`setPress`); a chapter change replaces the session, so a press that waited acts through the one that arrived. */
  setPress: (press: () => unknown, chapter: string) => () => void;
  /** Acts as the take key of the chapter now on screen. */
  press: () => unknown;
};

/**
 * A take key pressed while a chapter change is arriving (a big book takes a moment to open a chapter) waits for the new chapter and then acts there: the take starts in the chapter the
 * narrator chose, never in the one being left (#4175). This is not a standing hold: it ends the moment the chapter is on screen, and a press after that acts at once.
 */
export function useChapterArrival(shown: string): ChapterArrival {
  const target = useRef<string | null>(null);
  const shownNow = useRef(shown);
  shownNow.current = shown;
  const waiters = useRef<Array<(arrived: boolean) => void>>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pressing = useRef<() => unknown>(() => undefined);
  const settle = useCallback((arrived: boolean) => {
    target.current = null;
    clearTimeout(timer.current);
    const waiting = waiters.current;
    waiters.current = [];
    for (const resolve of waiting) resolve(arrived);
  }, []);
  // The chapter has arrived when its session is there to act: the session registers its key (`setPress`) once it is mounted, and only then does a waiting press go.
  useEffect(() => () => settle(false), [settle]);
  return useMemo(
    () => ({
      begin: (chapter: string) => {
        if (chapter === shownNow.current) return;
        target.current = chapter;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => settle(false), CHAPTER_ARRIVAL_MS);
      },
      pending: () => target.current !== null,
      wait: () => new Promise<boolean>((resolve) => waiters.current.push(resolve)),
      setPress: (press: () => unknown, chapter: string) => {
        pressing.current = press;
        if (target.current !== null && target.current === chapter) settle(true);
        return () => {
          if (pressing.current === press) pressing.current = () => undefined;
        };
      },
      press: () => pressing.current(),
    }),
    [settle],
  );
}
