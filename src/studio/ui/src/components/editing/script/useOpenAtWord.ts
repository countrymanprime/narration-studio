import { useEffect, useState, type RefObject } from 'react';

/** Frames the script is given to settle before it is left where it is, and how long it must hold still to count as settled. */
const MOST_FRAMES = 60;
const STILL_FRAMES = 5;
const TOUCHED = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const;

/**
 * Brings the word the chapter opened on a third of the way down the script, as the voice is followed. Paragraphs out of sight only have a
 * guessed height (`Paragraph.tsx`) and take their real one once drawn, so the word is measured again each frame until it holds still;
 * the narrator touching the page ends it.
 */
export function useOpenAtWord(box: RefObject<HTMLElement | null>, key: string | null): void {
  // The word of the first draw: a later one is the narrator's own move.
  const [opened] = useState(key);
  useEffect(() => {
    const script = box.current?.closest<HTMLElement>('[data-script]') ?? box.current;
    if (!script || !opened) return;
    let frame = 0;
    let frames = 0;
    let still = 0;
    const stop = (): void => {
      cancelAnimationFrame(frame);
      for (const kind of TOUCHED) window.removeEventListener(kind, stop, true);
    };
    const settle = (): void => {
      const word = script.querySelector<HTMLElement>(`[data-k="${CSS.escape(opened)}"]`);
      if (!word) return stop();
      const at = script.getBoundingClientRect();
      const before = script.scrollTop;
      const off = word.getBoundingClientRect().top - at.top - at.height * 0.3;
      if (Math.abs(off) > 1) script.scrollTop += off;
      // Still: in place, or as near as the end of the text lets it come.
      still = script.scrollTop === before ? still + 1 : 0;
      frames += 1;
      if (still >= STILL_FRAMES || frames >= MOST_FRAMES) return stop();
      frame = requestAnimationFrame(settle);
    };
    for (const kind of TOUCHED) window.addEventListener(kind, stop, true);
    settle();
    return stop;
  }, [box, opened]);
}
