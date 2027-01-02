import { useId, useLayoutEffect, useMemo, useState } from 'react';
import { Button } from '../components/primitives/Button';
import { Dialog } from '../components/primitives/Dialog';
import { CommandScope } from '../input/router';
import type { Keymap } from '../input/keymap';
import { questionLayerOpen } from '../input/targets';
import { guideCards, type GuideCard } from './guideCards';
import { placeCards, type Area } from './placeCards';
import type { TipId } from './tips.catalog';
import { useFirstUseTip } from './useFirstUseTip';

/** The window the guide needs for its cards to stand beside what they explain: under it (a window zoomed far in) none is drawn. */
const ROOM = { width: 360, height: 500 };
const LIT_MARGIN = 4;

const areaOf = (element: Element): Area => {
  const box = element.getBoundingClientRect();
  return { left: box.left - LIT_MARGIN, top: box.top - LIT_MARGIN, width: box.width + 2 * LIT_MARGIN, height: box.height + 2 * LIT_MARGIN };
};

/** Whether the element is on the screen: in the window, and, for one in the page's scrolling text, in the part of the text that shows. */
function onScreen(element: Element): boolean {
  const box = element.getBoundingClientRect();
  const text = element.closest('[data-keys-text], [data-booth-text]');
  const frame = text && text !== element ? text.getBoundingClientRect() : undefined;
  const top = Math.max(0, frame?.top ?? 0);
  const bottom = Math.min(window.innerHeight, frame?.bottom ?? window.innerHeight);
  return box.width > 0 && box.height > 0 && box.top >= top && box.top < bottom;
}

/** The first of the card's places that is on the screen. */
function litOf(card: GuideCard): Area | undefined {
  for (const selector of card.lit) {
    const element = [...document.querySelectorAll(selector)].find(onScreen);
    if (element) return areaOf(element);
  }
  return undefined;
}

/**
 * A page's first-time guide (#5144): the page dims, the places it explains stay lit, and a card stands by each. "Got it", Esc, a press outside
 * the cards and a take key close it (the take key also acts), and any way of closing counts as seen. It waits for the page to be `ready`, and
 * shows neither during a take (not ready) nor over a question. The shortcut sheet brings it back.
 */
export function PageGuide({
  id,
  ready,
  keymap,
  returnFocus,
}: {
  id: TipId;
  ready: boolean;
  keymap: Keymap;
  /** Where the keyboard goes when the guide closes, as `Dialog`'s; absent, the page. */
  returnFocus?: () => HTMLElement | null;
}) {
  const { visible, dismiss } = useFirstUseTip(id);
  const [open, setOpen] = useState(false);
  const wanted = visible && ready;
  useLayoutEffect(() => {
    if (!wanted) return setOpen(false);
    // A frame on: the text has scrolled to its place. A question up then keeps the guide for the next visit.
    // The first card's place is the page's own content, which can arrive after the page is ready: look again as it changes. A question up, or a
    // window too small, waits the same way.
    let frame = 0;
    const look = () => {
      frame = 0;
      const room = window.innerWidth >= ROOM.width && window.innerHeight >= ROOM.height;
      if (!room || questionLayerOpen() || litOf(guideCards(id, keymap)[0]!) === undefined) return;
      changes.disconnect();
      window.removeEventListener('resize', later);
      setOpen(true);
    };
    const later = () => {
      frame ||= requestAnimationFrame(look);
    };
    const changes = new MutationObserver(later);
    changes.observe(document.body, { childList: true, subtree: true, attributes: true });
    window.addEventListener('resize', later);
    later();
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      window.removeEventListener('resize', later);
    };
  }, [wanted, id, keymap]);
  if (!open) return null;
  return <Guide id={id} keymap={keymap} returnFocus={returnFocus} onClose={dismiss} />;
}

function Guide({ id, keymap, returnFocus, onClose }: { id: TipId; keymap: Keymap; returnFocus: (() => HTMLElement | null) | undefined; onClose: () => void }) {
  const cards = useMemo(() => guideCards(id, keymap), [id, keymap]);
  // State, not a ref: the dialog draws its content a moment after this mounts, and the cards are placed when it does.
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const [lit, setLit] = useState<(Area | undefined)[]>(() => cards.map(litOf));
  const [places, setPlaces] = useState<{ left: number; top: number }[]>([]);
  const shown = cards.flatMap((card, i) => (lit[i] ? [{ ...card, at: lit[i] }] : []));

  useLayoutEffect(() => {
    const look = () => setLit(cards.map(litOf));
    window.addEventListener('resize', look);
    // The page settles for a moment after it is ready (a scroll to the place, a panel sliding).
    const late = window.setTimeout(look, 300);
    return () => {
      window.removeEventListener('resize', look);
      window.clearTimeout(late);
    };
  }, [cards]);
  useLayoutEffect(() => {
    const drawn = [...(layer?.querySelectorAll<HTMLElement>('[data-guide-card]') ?? [])];
    const next = placeCards(
      lit.filter((at) => at !== undefined),
      drawn.map((element) => ({ width: element.offsetWidth, height: element.offsetHeight })),
      { width: window.innerWidth, height: window.innerHeight },
    );
    setPlaces(next);
  }, [lit, layer]);

  // A mask, not one path of holes: a lit button inside a lit bar stays lit.
  const holes = useId();

  return (
    <CommandScope kind="dialog">
      <Dialog
        size="cover"
        headerless
        bodyScroll={false}
        dismissOnOutsidePress
        takeKey="close"
        title="Guide for this page"
        actions={null}
        onClose={onClose}
        returnFocus={returnFocus}
      >
        <div ref={setLayer} data-page-guide={id} className="fixed inset-0">
          <svg aria-hidden="true" className="absolute inset-0 size-full" onClick={onClose}>
            <mask id={holes}>
              <rect width="100%" height="100%" fill="white" />
              {shown.map(({ title, at }) => (
                <rect key={title} x={at.left} y={at.top} width={at.width} height={at.height} fill="black" />
              ))}
            </mask>
            <rect width="100%" height="100%" fill="var(--backdrop)" mask={`url(#${holes})`} />
          </svg>
          {shown.map((card, i) => (
            <section
              key={card.title}
              data-guide-card=""
              className="absolute flex w-[18rem] flex-col gap-1 rounded-[var(--radius-card)] border border-[var(--line-strong)] bg-[var(--surface)] p-3 text-sm shadow-[var(--shadow-lg)]"
              style={places[i] ?? { visibility: 'hidden' }}
            >
              <h3 className="m-0 text-sm font-semibold">{card.title}</h3>
              <p className="m-0">{card.text}</p>
              {i === shown.length - 1 && (
                <div className="mt-1 flex justify-end">
                  <Button size="sm" onClick={onClose}>
                    Got it
                  </Button>
                </div>
              )}
            </section>
          ))}
        </div>
      </Dialog>
    </CommandScope>
  );
}
