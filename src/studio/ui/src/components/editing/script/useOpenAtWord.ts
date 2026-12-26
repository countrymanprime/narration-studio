import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { clamp } from '../../../clamp';

/** Frames the script is given to settle before it is left where it is, and how long it must hold still to count as settled. */
const MOST_FRAMES = 60;
const STILL_FRAMES = 5;
/** The narrator's own hand on the page, which ends a scroll still settling. */
const BY_HAND = ['wheel', 'pointerdown', 'touchstart'] as const;

/** How far the script has to scroll (down positive) for the word to be where it is wanted, both boxes measured on screen. */
type Off = (word: DOMRect, view: DOMRect, card?: DOMRect) => number;

/**
 * Scrolls the script until the word is where `off` wants it. Paragraphs out of sight only have a guessed height (`Paragraph.tsx`) and take
 * their real one once drawn, so the word is measured again each frame, one scroll a frame, until it holds still. Returns how to stop.
 */
function settleAt(box: HTMLElement | null, key: string, off: Off, ends: readonly string[]): () => void {
  const script = box?.closest<HTMLElement>('[data-script]') ?? box;
  if (!script) return () => {};
  let frame = 0;
  let frames = 0;
  let still = 0;
  const stop = (): void => {
    cancelAnimationFrame(frame);
    for (const kind of ends) window.removeEventListener(kind, stop, true);
  };
  const settle = (): void => {
    const word = script.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"]`);
    if (!word) return stop();
    const before = script.scrollTop;
    const card = script.querySelector('[data-flagcard]')?.getBoundingClientRect();
    const by = off(word.getBoundingClientRect(), script.getBoundingClientRect(), card);
    if (Math.abs(by) > 1) script.scrollTop += by;
    // Still: in place, or as near as the end of the text lets it come.
    still = script.scrollTop === before ? still + 1 : 0;
    frames += 1;
    if (still >= STILL_FRAMES || frames >= MOST_FRAMES) return stop();
    frame = requestAnimationFrame(settle);
  };
  for (const kind of ends) window.addEventListener(kind, stop, true);
  settle();
  return stop;
}

/** A third of the way down, as the voice is followed. */
const aThirdDown: Off = (word, view) => word.top - view.top - view.height * 0.3;
/** How far to scroll so `top` to `bottom` shows, with up to `line` of room where there is some: nothing while it does, its top where it cannot all. */
function justShow(top: number, bottom: number, view: DOMRect, line: number): number {
  const room = clamp((view.height - (bottom - top)) / 2, 0, line);
  if (top < view.top + room) return top - view.top - room;
  return clamp(bottom - view.bottom + room, 0, top - view.top - room);
}

/** Only when out of sight, and only as far as leaves about one line of room. */
const justInSight: Off = (word, view) => justShow(word.top, word.bottom, view, word.height);
/** The flag's card as `justInSight` shows a word, and the word with it when both fit: the card names the word and holds the decision. */
const cardInSight: Off = (word, view, card) => {
  if (!card) return justInSight(word, view);
  const top = Math.min(word.top, card.top);
  const bottom = Math.max(word.bottom, card.bottom);
  return bottom - top <= view.height ? justShow(top, bottom, view, word.height) : justShow(card.top, card.bottom, view, word.height);
};

/** Brings the word the chapter opened on a third of the way down the script; the narrator touching the page, a key too, ends it. */
export function useOpenAtWord(box: RefObject<HTMLElement | null>, key: string | null): void {
  // The word of the first draw: a later one is the narrator's own move.
  const [opened] = useState(key);
  useEffect(() => (opened ? settleAt(box.current, opened, aThirdDown, [...BY_HAND, 'keydown']) : undefined), [box, opened]);
}

/** The mark `useFollowScroll` puts on the script while it is following the voice. */
export const FOLLOWING_ATTRIBUTE = 'data-following';

/**
 * After each move by key (`moves` counts them) the word the cursor is on is in sight; a click, or the DAW, scrolls nothing. While the voice
 * is followed the script is the voice's: the cursor stays behind it, and going to the cursor would be undone at the next word.
 */
export function useWordInSight(box: RefObject<HTMLElement | null>, key: string | null, moves: number, withCard = false): void {
  useLayoutEffect(() => {
    const followed = box.current?.closest('[data-script]')?.hasAttribute(FOLLOWING_ATTRIBUTE);
    if (moves && key && !followed) return settleAt(box.current, key, withCard ? cardInSight : justInSight, BY_HAND);
    // A move by key is the trigger: the word is read with it, and a later move of another kind must not scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box, moves]);
}
