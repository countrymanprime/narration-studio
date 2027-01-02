import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { clamp } from '../../clamp';
import { ariaKeyShortcuts } from '../../input/hints';
import type { Gesture } from '../../input/gestures';
import { Button } from '../primitives/Button';
import { Icon } from '../primitives/Icon';
import { KeyChord } from '../primitives/KeyCap';
import { KeyHint } from '../primitives/KeyHint';
import type { KeyHintItem } from '../primitives/KeyHints';
import { overlaps } from '../primitives/toastPlacement';
import type { KeysShown } from '../../input/useKeysShown';

/** What is opened over the page: it closes the keys. A message is not listed: the toasts keep off the page's controls by themselves. */
const OVER_THE_PAGE = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-popover-popup]';
const LEAVING = '[hidden], [data-ending-style], [data-closed]';
const ANNOUNCE_HELD_MS = 600;
const CARD =
  'inline-flex h-8 items-center rounded-[var(--radius-button)] border border-[var(--line-strong)] bg-[var(--surface)] px-2 text-[0.8125rem] leading-none shadow-[var(--shadow-lg)]';
const ROW = 'absolute inset-x-2 flex items-center justify-center gap-2';
/** The messages drawn over the page: a label they would cover is left out. */
const MESSAGES = '[data-toast-stack] > *';

/** What is open over the page. The text is not walked: it holds none, and a huge chapter's is a frame's work to search. */
function openOverThePage(text: Element): boolean {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, (node) => {
    if (node === text) return NodeFilter.FILTER_REJECT;
    return (node as Element).matches(OVER_THE_PAGE) && !(node as Element).closest(LEAVING) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
  });
  return walker.nextNode() !== null;
}

/** Whether the chapter's first paragraph has left the screen. */
function topIsGone(text: Element): boolean {
  const first = text.querySelector('[data-paragraph]');
  return !!first && first.getBoundingClientRect().bottom <= text.getBoundingClientRect().top;
}

/**
 * Puts every label where it belongs and hides the ones that do not fit (#5144): nothing lies on the line being read or the one after it, on the
 * chapter's heading, or on another label. Done on the elements themselves, as a frame's work: nothing else on the page moves.
 */
function place(page: HTMLElement, layer: HTMLElement, text: Element): void {
  const frame = layer.getBoundingClientRect();
  const word = text.querySelector('[data-current]');
  const at = word?.getBoundingClientRect();
  const line = word?.closest('[data-paragraph]');
  const height = (line && Number.parseFloat(getComputedStyle(line).lineHeight)) || at?.height || 0;
  // The band of the two lines, inside the text: the line being read and the next.
  const band = at ? { left: frame.left, right: frame.right, top: at.top - 4, bottom: at.top + 2 * height, width: frame.width, height: 2 * height } : null;
  const clear = (height: number) => clamp(height, 0, frame.height);
  const [above, below] = layer.querySelectorAll<HTMLElement>('[data-keys-fade]');
  if (above) above.style.height = `${band ? clear(band.top - frame.top) : 0}px`;
  if (below) below.style.height = `${band ? clear(frame.bottom - band.bottom) : 0}px`;

  // The row stands by the line being read, clear of the top edge's own row; with that line out of view it is left out.
  const row = layer.querySelector<HTMLElement>('[data-keys-line]');
  let rowShows = false;
  if (row) {
    const tall = row.getBoundingClientRect().height;
    const edge = layer.querySelector('[data-keys-top]')?.getBoundingClientRect().bottom ?? frame.top;
    const over = band ? band.top - frame.top - tall - 4 : -1;
    const under = band ? band.bottom - frame.top + 4 : 0;
    const above = over >= edge - frame.top;
    const inView = !!at && at.top >= frame.top && at.bottom <= frame.bottom;
    row.style.top = `${above ? over : under}px`;
    rowShows = inView && (above || under + tall <= frame.height);
    row.style.visibility = rowShows ? '' : 'hidden';
  }

  // A button's label stands at the bottom edge, over its button, with a short line down to it.
  for (const pointer of layer.querySelectorAll<HTMLElement>('[data-keys-for]')) {
    const button = page.querySelector(`[data-keys-target="${pointer.dataset.keysFor}"]`)?.getBoundingClientRect();
    pointer.style.display = button ? '' : 'none';
    if (button) pointer.style.left = `${clamp(button.left - frame.left, 0, frame.width - pointer.offsetWidth)}px`;
  }

  const taken = [
    ...(band ? [band] : []),
    ...[...text.querySelectorAll('[data-paragraph][data-heading]'), ...document.querySelectorAll(MESSAGES)].map((other) => other.getBoundingClientRect()),
  ];
  for (const label of layer.querySelectorAll<HTMLElement>('[data-key-label]')) {
    // A row that is left out takes no room from the others.
    if (!rowShows && row?.contains(label)) continue;
    const box = label.getBoundingClientRect();
    const fits = box.left >= frame.left && box.right <= frame.right && !taken.some((other) => overlaps(box, other));
    label.style.visibility = fits ? '' : 'hidden';
    if (fits) taken.push(box);
  }
  // A label that was left out takes its line with it.
  for (const pointer of layer.querySelectorAll<HTMLElement>('[data-keys-for]')) {
    const line = pointer.querySelector<HTMLElement>('[data-keys-pointer]');
    if (line) line.style.visibility = pointer.querySelector<HTMLElement>('[data-key-label]')?.style.visibility ?? '';
  }
}

function Label({ hint, className = '' }: { hint: KeyHintItem; className?: string }) {
  return (
    <span data-key-label={hint.id} className={`${CARD} ${className}`}>
      <KeyHint keys={hint.keys} also={hint.also} action={hint.label} strong />
    </span>
  );
}

/**
 * A page's keys, each where it acts (#5144): one row by the line being read, what goes back along the top edge of the text, what goes forward
 * along the bottom, and a button's label over its button. It covers the page only while shown, takes no focus and lets every press through; the
 * labels are hidden from a screen reader, which has `aria-keyshortcuts` and the shortcuts sheet.
 */
export function KeysLayer({
  page,
  shown,
  onClose,
  hints,
  top,
  onShowAll,
}: {
  page: RefObject<HTMLElement | null>;
  shown: KeysShown;
  onClose: () => void;
  hints: readonly KeyHintItem[];
  /** "Back to top": a real button in the top row, drawn only while the chapter's top is out of view. */
  top?: { label: string; gestures: readonly Gesture[]; onPress: () => void };
  onShowAll: () => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [topGone, setTopGone] = useState(false);
  const textOf = useCallback(() => page.current?.querySelector<HTMLElement>('[data-booth-text]'), [page]);

  useLayoutEffect(() => {
    if (!shown) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const root = page.current;
      const own = layer.current;
      const text = textOf();
      if (!root || !own || !text) return;
      if (openOverThePage(text)) return onClose();
      setTopGone(topIsGone(text));
      place(root, own, text);
    };
    const later = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    // The text moves by a transform with no event of its own. The layer's own changes are left out, or placing would ask for another placing.
    const changes = new MutationObserver((records) => {
      if (records.some((record) => !layer.current?.contains(record.target))) later();
    });
    changes.observe(document.body, { childList: true, subtree: true, attributes: true });
    const events = ['resize', 'transitionend', 'animationend', 'scroll'] as const;
    for (const name of events) window.addEventListener(name, later, true);
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      for (const name of events) window.removeEventListener(name, later, true);
    };
  }, [shown, page, textOf, onClose, hints]);
  // The button has just been drawn or gone: the top row is placed again with it.
  useLayoutEffect(() => {
    const own = layer.current;
    const text = textOf();
    if (shown && page.current && own && text) place(page.current, own, text);
  }, [topGone, shown, page, textOf]);

  // Said once for keys that stay: a held Alt is announced only after a while, so a quick look says nothing.
  const [said, setSaid] = useState('');
  useEffect(() => {
    if (!shown) {
      setSaid((was) => (was ? 'Keys hidden.' : ''));
      return;
    }
    const timer = window.setTimeout(
      () => setSaid(shown === 'kept' ? 'Keys shown. Escape closes them. Shift slash for the full list.' : 'Keys shown. Shift slash for the full list.'),
      shown === 'kept' ? 0 : ANNOUNCE_HELD_MS,
    );
    return () => window.clearTimeout(timer);
  }, [shown]);

  // What goes while it has the keyboard (the layer, "Back to top") hands it to the text, never to <body> (#3850). A ref's cleanup runs while the
  // element is still in the page.
  const handOver = useCallback(
    (element: HTMLElement | null) => () => {
      if (element?.contains(document.activeElement)) textOf()?.focus({ preventScroll: true });
    },
    [textOf],
  );
  const holdLayer = useCallback(
    (element: HTMLDivElement | null) => {
      layer.current = element;
      return handOver(element);
    },
    [handOver],
  );
  // "Back to top" goes with its press.
  const pressTop = () => {
    textOf()?.focus({ preventScroll: true });
    top?.onPress();
  };
  // Keys that stay take the first Esc, so that cap's label says what Esc does now.
  const drawn = shown === 'kept' ? hints.map((hint) => (hint.keys.join() === 'Esc' ? { ...hint, label: 'Hide keys' } : hint)) : hints;
  const at = (where: KeyHintItem['place']) => drawn.filter((hint) => hint.place === where);
  const topHint = drawn.find((hint) => hint.id === 'hint-booth.top');
  const topRow = at('top').filter((hint) => hint !== topHint);
  const middle = Math.ceil(topRow.length / 2);
  return (
    <>
      <span role="status" className="sr-only">
        {said}
      </span>
      {shown && (
        <div ref={holdLayer} data-keys-layer="" className="pointer-events-none absolute inset-0 z-[3] overflow-hidden">
          <div data-keys-fade="" aria-hidden="true" className="absolute inset-x-0 top-0 bg-[var(--bg)] opacity-25" />
          <div data-keys-fade="" aria-hidden="true" className="absolute inset-x-0 bottom-0 bg-[var(--bg)] opacity-25" />
          <div data-keys-line="" aria-hidden="true" className={ROW}>
            {at('line').map((hint) => (
              <Label key={hint.id} hint={hint} />
            ))}
          </div>
          <div data-keys-top="" className={`${ROW} top-2`}>
            {topRow.slice(0, middle).map((hint) => (
              <span key={hint.id} aria-hidden="true">
                <Label hint={hint} />
              </span>
            ))}
            {top && topGone && (
              <span ref={handOver} data-key-label="back-to-top" className="pointer-events-auto inline-flex">
                <Button
                  variant="secondary"
                  size="lg"
                  className="shadow-[var(--shadow-lg)]"
                  aria-keyshortcuts={ariaKeyShortcuts(top.gestures)}
                  onClick={pressTop}
                >
                  <Icon name="backToTop" />
                  {top.label}
                  {topHint && (
                    <span aria-hidden="true" className="inline-flex gap-1 normal-case">
                      <KeyChord keys={topHint.keys} />
                    </span>
                  )}
                </Button>
              </span>
            )}
            {topRow.slice(middle).map((hint) => (
              <span key={hint.id} aria-hidden="true">
                <Label hint={hint} />
              </span>
            ))}
          </div>
          <div aria-hidden="true">
            {[...at('record'), ...at('voice')].map((hint) => (
              <span key={hint.id} data-keys-for={hint.place} className="absolute bottom-0 flex flex-col items-start">
                <Label hint={hint} />
                <span data-keys-pointer="" className="ml-4 h-2 border-l border-[var(--text)]" />
              </span>
            ))}
          </div>
          <div className="absolute right-2 bottom-2 flex max-w-[60%] flex-col items-end gap-1">
            <div aria-hidden="true" className="flex flex-wrap items-center justify-end gap-2">
              {at('bottom').map((hint) => (
                <Label key={hint.id} hint={hint} />
              ))}
            </div>
            {at('keys').map((hint) => (
              <span key={hint.id} data-key-label={hint.id} className="pointer-events-auto inline-flex">
                <Button variant="secondary" size="sm" className="shadow-[var(--shadow-lg)]" onClick={onShowAll}>
                  {hint.label}
                  <span aria-hidden="true" className="inline-flex gap-1 normal-case">
                    <KeyChord keys={hint.keys} />
                  </span>
                </Button>
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
