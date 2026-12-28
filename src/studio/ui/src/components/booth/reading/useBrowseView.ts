import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref, type RefObject, type WheelEvent } from 'react';
import { clamp } from '../../../clamp';

/** Page Up and Page Down: move the view by a share of its height, eased. The reading position stays. */
export type BrowseView = {
  up: (screens: number) => void;
  down: (screens: number) => void;
  /**
   * Brings a paragraph (by its id: a search hit during a take) or a control in the text into the resting place without moving the reading position.
   * Returns the way back: the view as it was, unless the narrator has since scrolled, stepped or asked for another place.
   */
  show: (place: string | HTMLElement) => (() => void) | undefined;
  /** Puts the word being read back in its resting place at once, when the view has left it. */
  back: () => void;
};

type Options = {
  /** The box the text scrolls in, and the text that moves inside it. */
  box: RefObject<HTMLElement | null>;
  text: RefObject<HTMLElement | null>;
  /** The sentence and word being read; the view keeps this word 40% down the box. */
  cur: number;
  wcur: number;
  /** The paragraph holding the sentence `cur`: the unit is looked for inside it, not in the whole chapter's markup. */
  paragraphIndex?: number;
  /** The view has been moved away from the reading position. Set false and the view comes back. */
  browse: boolean;
  onBrowse: (on: boolean) => void;
  viewRef?: Ref<BrowseView>;
};

const LINE_PX = 40;
/** How long after a jump to a far paragraph its place is worked out once more: the text's move (`--motion-slow`) has ended by then. */
const SETTLE_MS = 700;
const REST = 0.4;
/** The gap kept between the word being read and the edge of the box when the box is too short for the word to rest 40% down. */
const EDGE_PX = 8;

/** How far down a box `areaHeight` high the word `wordHeight` high being read rests: 40% down, or higher when the box is too short for it to show whole. */
export function restAt(areaHeight: number, wordHeight: number): number {
  return clamp(areaHeight * REST, 0, areaHeight - wordHeight - EDGE_PX);
}

// The wheel moves the view by the pixels it is given, with no easing; the Page keys ease. Neither moves the reading position
// (DQ-17): only a click on a word, a step or a new take does, and that puts the view back on it. The distance from the reading
// position is a pixel count held in a ref, not state: a wheel tick must not re-render the text.
export function useBrowseView({ box, text, cur, wcur, paragraphIndex, browse, onBrowse, viewRef }: Options) {
  const away = useRef(0);
  // Which `show` is the latest: the view coming back to the reading position ends the one pending, so its late placements (a transition's end, a frame, a timer) do not pull the view away again.
  const showing = useRef(0);
  // How many times the narrator has moved the view (a scroll, a show, a return): the way back from a show is refused after another. `showing` cannot
  // say it, since a placement at the reading position counts there too, and a control on the line being read is shown exactly there.
  const moves = useRef(0);
  // Whether the view is away from the reading position, known the moment it is moved. `browse` says the same only once React has drawn again, and the
  // text can change size before that (a paragraph drawn at its real height as the wheel brings it in), which then put the view back (#4700).
  const looking = useRef(browse);

  // The top of a view moved away from the reading position, as a paragraph and how far into it: a change of text size keeps it there (#4676). A share of
  // the paragraph, not a sentence: one far from the view is held at an estimated height with nothing inside it laid out.
  const kept = useRef<{ paragraph: HTMLElement; share: number } | null>(null);
  const keep = useCallback(
    (y: number): void => {
      const paragraph = Array.from(text.current?.querySelectorAll<HTMLElement>('[data-paragraph]') ?? []).find(
        (item) => item.offsetTop + item.offsetHeight > -y,
      );
      kept.current = paragraph ? { paragraph, share: (-y - paragraph.offsetTop) / (paragraph.offsetHeight || 1) } : null;
    },
    [text],
  );

  const restingY = useCallback((): number | null => {
    const area = box.current;
    const content = text.current;
    // A selector search of a 1,000-paragraph chapter (300,000 nodes) cost about a second a step, so the search starts at the paragraph.
    const own = paragraphIndex === undefined ? undefined : content?.children[paragraphIndex];
    const scope = own?.hasAttribute('data-paragraph') ? own : content;
    const unit = scope?.querySelector<HTMLElement>(`[data-unit="${cur}"]`);
    if (!area || !content || !unit) return null;
    const words = unit.querySelectorAll<HTMLElement>('[data-word]');
    const word = words[clamp(wcur, 0, words.length - 1)] ?? unit;
    // 40% down the box, unless the box is so short (a small window, a notice above the footer, a large Text size) that the word would run past
    // its bottom: then as high as it needs to be to show whole. The word being read is never under what sits below the text.
    return -(word.offsetTop - restAt(area.clientHeight, word.offsetHeight));
  }, [box, text, cur, wcur, paragraphIndex]);

  const clampY = useCallback(
    (y: number): number => {
      const area = box.current;
      const content = text.current;
      if (!area || !content) return y;
      return clamp(y, -(content.offsetHeight - area.clientHeight * 0.6), area.clientHeight * REST);
    },
    [box, text],
  );

  // How the text was last laid out, and the word it was placed for. A new layout (the font, the size, the width, the box) is corrected at once, so the
  // text is never seen elsewhere, until the word moves again. A change of height alone (a paragraph far off drawn at its real height, often in the
  // middle of a move) leaves the easing as it is, so a move runs on to the corrected place.
  const shape = useRef('');
  const word = useRef('');
  const place = useCallback(
    (resized = false): void => {
      const area = box.current;
      const content = text.current;
      if (!area || !content) return;
      const look = getComputedStyle(content);
      const now = `${look.fontSize} ${look.fontFamily} ${content.offsetWidth} ${area.clientHeight}`;
      const reshaped = shape.current !== '' && shape.current !== now;
      shape.current = now;
      const rest = restingY();
      if (rest === null) return;
      const wasAway = away.current;
      if (!looking.current) {
        showing.current += 1;
        away.current = 0;
      } else if ((reshaped || resized) && kept.current?.paragraph.isConnected) {
        const { paragraph, share } = kept.current;
        away.current = -(paragraph.offsetTop + share * paragraph.offsetHeight) - rest;
      }
      const at = `${cur}:${wcur}`;
      const moved = word.current !== at;
      if (reshaped) content.style.transition = 'none';
      else if ((moved || away.current !== wasAway) && !looking.current) content.style.transition = '';
      const y = looking.current ? clampY(rest + away.current) : rest;
      content.style.transform = `translateY(${y}px)`;
      // The voice moved on while the view is away: the view goes with it, as it always has, and what is at its top is new.
      if (looking.current && !reshaped && moved) keep(y);
      word.current = at;
    },
    [box, text, restingY, clampY, keep, cur, wcur],
  );

  // The page has the last word once it has drawn: a step, a click on a word or a new take sets `browse` off, and the view comes back.
  useLayoutEffect(() => {
    looking.current = browse;
  }, [browse, cur, wcur]);
  // Whenever the word, the mode or the box changes, the text is put where it belongs.
  useLayoutEffect(() => place());
  // The box or the text changed size (the window, the Text size or width, a paragraph far off drawn at its real height). Watched once: an observer
  // made again for every word would report the size at once each time.
  const latest = useRef(place);
  latest.current = place;
  useEffect(() => {
    const resized = (): void => latest.current(true);
    window.addEventListener('resize', resized);
    const observer = typeof ResizeObserver === 'undefined' || !box.current ? null : new ResizeObserver(resized);
    if (observer && box.current) observer.observe(box.current);
    if (observer && text.current) observer.observe(text.current);
    return () => {
      window.removeEventListener('resize', resized);
      observer?.disconnect();
    };
  }, [box, text]);

  const scrollBy = useCallback(
    (px: number, eased: boolean): void => {
      const content = text.current;
      const rest = restingY();
      if (!content || rest === null || !px) return;
      showing.current += 1;
      moves.current += 1;
      const y = clampY(rest + away.current - px);
      away.current = y - rest;
      content.style.transition = eased ? '' : 'none';
      content.style.transform = `translateY(${y}px)`;
      keep(y);
      looking.current = Math.abs(away.current) > 1;
      onBrowse(looking.current);
    },
    [text, restingY, clampY, keep, onBrowse],
  );

  const height = () => box.current?.clientHeight ?? 0;
  const show = useCallback(
    (place: string | HTMLElement): (() => void) | undefined => {
      const area = box.current;
      const content = text.current;
      const rest = restingY();
      const target =
        typeof place === 'string'
          ? content && Array.from(content.querySelectorAll<HTMLElement>('[data-paragraph]')).find((item) => item.dataset.paragraph === place)
          : place;
      if (!area || !content || !target || rest === null) return;
      const was = { away: away.current, browse, top: kept.current, word: word.current };
      // A control jumps into place: what its press opens is placed beside it at once, and a text still sliding would leave that behind, off screen.
      content.style.transition = typeof place === 'string' ? '' : 'none';
      showing.current += 1;
      moves.current += 1;
      const mine = showing.current;
      const move = moves.current;
      // A paragraph far from the view is held at an estimated height until it is drawn, so the first place is only near; once the paragraphs
      // on the way are drawn at their real heights it is worked out again (twice, as a frame after layout is not always the last one).
      const put = (): void => {
        if (showing.current !== mine) return;
        // A control's own offset is from whatever holds it, so it is measured against the text instead, in the page's own pixels (Zoom scales the rects).
        let top = target.offsetTop;
        if (typeof place !== 'string') {
          const frame = content.getBoundingClientRect();
          top = (target.getBoundingClientRect().top - frame.top) / (frame.height / content.offsetHeight || 1);
        }
        const y = clampY(-(top - restAt(area.clientHeight, target.offsetHeight)));
        away.current = y - rest;
        content.style.transform = `translateY(${y}px)`;
        keep(y);
        looking.current = Math.abs(away.current) > 1;
        onBrowse(looking.current);
      };
      put();
      // The paragraphs on the way are drawn as the text moves, so it is worked out again when the move ends (and, with no motion, a frame on).
      content.addEventListener('transitionend', put, { once: true });
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(put));
      setTimeout(put, SETTLE_MS);
      return () => {
        const now = restingY();
        // A step from a place scrolled to by hand brought the view to the word being read, and stays.
        const stepped = was.browse && word.current !== was.word;
        if (moves.current !== move || stepped || now === null || Math.abs(away.current - was.away) <= 1) return;
        showing.current += 1;
        // Following the voice again, or back to the place scrolled to by hand.
        // The hand-scrolled place is the text that was at the top: the distance alone drifts as paragraphs on the way are drawn at their real heights.
        const top = was.top?.paragraph.isConnected ? -(was.top.paragraph.offsetTop + was.top.share * was.top.paragraph.offsetHeight) : now + was.away;
        const y = was.browse ? clampY(top) : now;
        away.current = y - now;
        area.scrollTop = 0;
        content.style.transition = 'none';
        content.style.transform = `translateY(${y}px)`;
        keep(y);
        looking.current = was.browse;
        onBrowse(was.browse);
      };
    },
    [box, text, restingY, clampY, keep, browse, onBrowse],
  );
  const back = useCallback((): void => {
    const content = text.current;
    const rest = restingY();
    if (!content || rest === null) return;
    showing.current += 1;
    moves.current += 1;
    away.current = 0;
    looking.current = false;
    // The browser also scrolls the box itself to show something far off that took the focus.
    if (box.current) box.current.scrollTop = 0;
    content.style.transition = 'none';
    content.style.transform = `translateY(${rest}px)`;
    onBrowse(false);
  }, [box, text, restingY, onBrowse]);
  useImperativeHandle(viewRef, () => ({
    down: (screens) => scrollBy(screens * height(), true),
    up: (screens) => scrollBy(-screens * height(), true),
    show,
    back,
  }));

  const onWheel = (event: WheelEvent): void => {
    if (!event.deltaY) return;
    // A mouse wheel reports lines or pages in some browsers; the view moves in pixels.
    const px = event.deltaMode === 1 ? event.deltaY * LINE_PX : event.deltaMode === 2 ? event.deltaY * height() : event.deltaY;
    scrollBy(px, false);
  };

  return { onWheel, show };
}
