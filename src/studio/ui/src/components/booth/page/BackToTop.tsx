import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ariaKeyShortcuts, gestureKeys } from '../../../input/hints';
import type { Keymap } from '../../../input/keymap';
import { Button } from '../../primitives/Button';
import { Icon } from '../../primitives/Icon';
import { KeyCap } from '../../primitives/KeyCap';
import { overlaps } from '../../primitives/toastPlacement';
import { BACK_TO_TOP } from '../toastSentences';

/** What is opened over the page, which the button never lies on. A message is not listed: the toasts keep off it as off any control. */
const OVER_THE_PAGE = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-popover-popup]';
const LEAVING = '[hidden], [data-ending-style], [data-closed]';

/** What is open over the page and matches `OVER_THE_PAGE`. The text is not walked: it holds none, and a huge chapter's is a frame's work to search. */
function openOverThePage(text: Element): Element[] {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, (node) => {
    if (node === text) return NodeFilter.FILTER_REJECT;
    return (node as Element).matches(OVER_THE_PAGE) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
  });
  const found: Element[] = [];
  while (walker.nextNode()) found.push(walker.currentNode as Element);
  return found;
}

/** A button about to go or be hidden would drop the keyboard on <body>: the chapter's text takes it first. */
function keepTheKeyboard(page: HTMLElement | null, holder: HTMLElement | null): void {
  if (holder?.contains(document.activeElement)) page?.querySelector<HTMLElement>('[data-booth-text]')?.focus({ preventScroll: true });
}

/** Whether the button may show: the chapter's first paragraph has left the screen, and nothing it would lie on is where it stands. */
function mayShow(root: HTMLElement, button: HTMLElement): boolean {
  const text = root.querySelector('[data-booth-text]');
  const first = text?.querySelector('[data-paragraph]');
  if (!text || !first || first.getBoundingClientRect().bottom > text.getBoundingClientRect().top) return false;
  const at = button.getBoundingClientRect();
  // One word at most, found only once the top has gone: a selector over a huge chapter is not run for nothing.
  const reading = text.querySelector('[data-current]');
  const focused = document.activeElement;
  // A box that holds the button (the page, <main>) has the keyboard without being under it, and so has the text box it lies over.
  // Nor a message's control: the toasts place themselves clear of the button, and hiding it while one is on its way there would leave it hidden (#5143).
  const held =
    focused instanceof HTMLElement && !focused.contains(button) && !button.contains(focused) && focused !== text && !focused.closest('[data-toast-region]')
      ? [focused]
      : [];
  return ![...openOverThePage(text), ...(reading ? [reading] : []), ...held].some(
    (other) => !other.closest(LEAVING) && overlaps(at, other.getBoundingClientRect()),
  );
}

/**
 * "Back to top", floating at the lower right of the chapter's text once the reader has left the top (#5048). It moves nothing on the page, and it
 * gives way: it hides while a menu or an editor would touch it, and while the word being read or the focused control is where it stands. A toast
 * places itself clear of it (`toastPlacement`), so a toast's focused control is not counted. The page does not draw it while a take or a cold read runs or starts.
 */
export function BackToTop({ page, keymap, onPress }: { page: RefObject<HTMLElement | null>; keymap: Keymap; onPress: () => void }) {
  const holder = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  // What was last drawn: the page is looked at on every change, and only a different answer draws again.
  const drawn = useRef(false);
  // A layout effect, so its cleanup runs while the button is still in the page.
  useLayoutEffect(() => {
    let frame = 0;
    const area = page.current;
    const own = holder.current;
    const look = () => {
      frame = 0;
      const root = page.current;
      const at = holder.current;
      const next = !!root && !!at && mayShow(root, at);
      if (next === drawn.current) return;
      if (!next) keepTheKeyboard(root, at);
      drawn.current = next;
      setShown(next);
    };
    const later = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    // The text moves by a transform and messages come and go with no event of their own: every change of the page is looked at, once a frame.
    const changes = new MutationObserver(later);
    changes.observe(document.body, { childList: true, subtree: true, attributes: true });
    const events = ['resize', 'transitionend', 'animationend', 'focusin', 'focusout', 'scroll'] as const;
    for (const name of events) window.addEventListener(name, later, true);
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      for (const name of events) window.removeEventListener(name, later, true);
      keepTheKeyboard(area, own);
    };
  }, [page]);
  const first = keymap['booth.top']?.[0];
  return (
    <div ref={holder} className={`absolute right-4 bottom-2 z-[3] ${shown ? '' : 'invisible'}`}>
      <Button
        variant="secondary"
        size="lg"
        className="shadow-[var(--shadow-lg)]"
        aria-keyshortcuts={first ? ariaKeyShortcuts([first]) : undefined}
        onClick={onPress}
      >
        <Icon name="backToTop" />
        {BACK_TO_TOP}
        {first && (
          <span aria-hidden="true" className="inline-flex gap-1 normal-case">
            {gestureKeys(first).map((key) => (
              <KeyCap key={key} k={key} />
            ))}
          </span>
        )}
      </Button>
    </div>
  );
}
