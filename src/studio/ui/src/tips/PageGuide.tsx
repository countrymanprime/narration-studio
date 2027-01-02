import { useLayoutEffect, useMemo, useState } from 'react';
import { Button } from '../components/primitives/Button';
import { Dialog } from '../components/primitives/Dialog';
import { CommandScope } from '../input/router';
import type { Keymap } from '../input/keymap';
import { questionLayerOpen } from '../input/targets';
import { guideCards, type GuideCard } from './guideCards';
import { placeCards, type Area } from './placeCards';
import type { TipId } from './tips.catalog';
import { useFirstUseTip } from './useFirstUseTip';

/** The window the guide needs for its cards to stand beside what they explain: under it (a phone, a window zoomed far in) none is drawn. */
const ROOM = { width: 640, height: 400 };
const LIT_MARGIN = 4;

const areaOf = (element: Element): Area => {
  const box = element.getBoundingClientRect();
  return { left: box.left - LIT_MARGIN, top: box.top - LIT_MARGIN, width: box.width + 2 * LIT_MARGIN, height: box.height + 2 * LIT_MARGIN };
};

/** The first of the card's places that is drawn inside the window. */
function litOf(card: GuideCard): Area | undefined {
  for (const selector of card.lit) {
    const element = document.querySelector(selector);
    const box = element?.getBoundingClientRect();
    if (box && box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < window.innerHeight) return areaOf(element!);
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
    // The first card's place is the page's own content: until it is drawn there is no guide to show.
    const frame = requestAnimationFrame(() => {
      const room = window.innerWidth >= ROOM.width && window.innerHeight >= ROOM.height;
      setOpen(room && !questionLayerOpen() && litOf(guideCards(id, keymap)[0]!) !== undefined);
    });
    return () => cancelAnimationFrame(frame);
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

  // One path with a hole at each lit place.
  const hole = ({ left, top, width, height }: Area) => `M${left} ${top}h${width}v${height}h${-width}Z`;
  const dim = `M0 0H${window.innerWidth}V${window.innerHeight}H0Z${shown.map((card) => hole(card.at)).join('')}`;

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
            <path d={dim} fillRule="evenodd" fill="var(--backdrop)" />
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
