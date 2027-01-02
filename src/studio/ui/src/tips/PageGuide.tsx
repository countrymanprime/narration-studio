import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { rowShowsOn } from '../components/help/ShortcutSheet';
import { Button } from '../components/primitives/Button';
import { Dialog } from '../components/primitives/Dialog';
import { KeyChord } from '../components/primitives/KeyCap';
import { listenForAltHold } from '../input/altHold';
import { listenForWork } from '../input/atWork';
import { COMMAND_CATALOG } from '../input/commands.catalog';
import { serializeGesture } from '../input/gestures';
import { handKeysToPage } from '../input/pageKeys';
import { CommandScope } from '../input/router';
import { HOLD_ALT_MS } from '../input/useKeysShown';
import type { Keymap } from '../input/keymap';
import { questionLayerOpen } from '../input/targets';
import { guideCards, type GuideCard } from './guideCards';
import { placeCards, type Area } from './placeCards';
import { TIPS, type TipId } from './tips.catalog';
import { useFirstUseTip } from './useFirstUseTip';

/** The window the guide needs for its cards to stand beside what they explain: under it (a window zoomed far in) none is drawn. */
const ROOM = { width: 360, height: 500 };
const LIT_MARGIN = 4;
/** How long the page must draw nothing new before a guide opens without its first place: the page is as it will be. */
const SETTLED_MS = 500;
/** A guide is about to be read under a held Alt: it closes before the keys are due (`HOLD_ALT_MS`), and a tapped Alt does nothing. */
const HELD_ALT_MS = HOLD_ALT_MS - 100;

const guideFits = () => window.innerWidth >= ROOM.width && window.innerHeight >= ROOM.height;

/** For each page that is up with a guide, whether its guide could open now. */
const showable = new Map<TipId, () => boolean>();

/** Whether asking for the guide now would show it: the shortcuts sheet offers it only then (not in a take, a small window or a covered page). */
export const guideCanShow = (id: TipId): boolean => showable.get(id)?.() ?? false;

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
  if (card.unless && [...document.querySelectorAll(card.unless)].some(onScreen)) return undefined;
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
  const { visible, dismissed, dismiss } = useFirstUseTip(id);
  const [open, setOpen] = useState(false);
  const wanted = visible && ready;
  useEffect(() => {
    showable.set(id, () => ready && guideFits() && guideCards(id, keymap).some(litOf));
    return () => void showable.delete(id);
  }, [id, ready, keymap]);
  // It opens when the page is ready, or not on this visit: never over the narrator's work.
  const working = useRef(false);
  // Brought back from the shortcuts sheet: asked for, whatever the narrator has done here.
  const wasDismissed = useRef(dismissed);
  useLayoutEffect(() => {
    if (wasDismissed.current && !dismissed) working.current = false;
    wasDismissed.current = dismissed;
  }, [dismissed]);
  useEffect(() => {
    if (open) return;
    return listenForWork(() => {
      working.current = true;
    });
  }, [open]);
  // A take, or anything else that covers the page, is not the moment to come back to: the guide waits for the next visit.
  const wasReady = useRef(ready);
  useLayoutEffect(() => {
    if (wasReady.current && !ready) working.current = true;
    wasReady.current = ready;
  }, [ready]);
  useLayoutEffect(() => {
    if (!wanted || working.current) return setOpen(false);
    // The page's own content can arrive after it is ready: look as it changes, and once it has stopped changing take whatever is in view.
    let frame = 0;
    let settled = 0;
    const done = () => {
      changes.disconnect();
      window.clearTimeout(settled);
      window.removeEventListener('resize', later);
    };
    const look = (isSettled: boolean) => {
      frame = 0;
      if (working.current) return done();
      if (!guideFits() || questionLayerOpen()) return;
      const cards = guideCards(id, keymap);
      if (!(isSettled ? cards.some(litOf) : litOf(cards[0]!) !== undefined)) return;
      done();
      setOpen(true);
    };
    const later = () => {
      frame ||= requestAnimationFrame(() => look(false));
      window.clearTimeout(settled);
      settled = window.setTimeout(() => look(true), SETTLED_MS);
    };
    const changes = new MutationObserver(later);
    changes.observe(document.body, { childList: true, subtree: true, attributes: true });
    window.addEventListener('resize', later);
    later();
    return () => {
      cancelAnimationFrame(frame);
      done();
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

  // The keyboard goes to the guide itself, not to a button: Enter on a ringed "Got it" would read as "close", and in the Booth it starts a take.
  useLayoutEffect(() => layer?.focus(), [layer]);

  // A key the cards teach does its work at once. The Booth's take keys are the dialog's own (`takeKey`), and "Got it" tabbed to keeps Enter and Space.
  useEffect(() => {
    const take = new Set((keymap['reading.toggle'] ?? []).map(serializeGesture));
    // Only what this page runs, as its shortcuts sheet lists: a Booth key does nothing on the Script.
    const here = COMMAND_CATALOG.filter((command) => rowShowsOn(command, TIPS[id].page));
    return handKeysToPage(Object.fromEntries(here.map((command) => [command.id, keymap[command.id]])), {
      keeps: (gesture) =>
        (id === 'guide.booth' && take.has(serializeGesture(gesture))) ||
        (document.activeElement instanceof HTMLButtonElement && ['Enter', 'NumpadEnter', 'Space'].includes(gesture.code)),
      onKey: onClose,
    });
  }, [id, keymap, onClose]);

  // Holding Alt is what the guide says to do: it closes, and the keys show.
  useEffect(() => listenForAltHold({ after: HELD_ALT_MS, onHeld: onClose }), [onClose]);

  // A press on a lit place closes the guide and does its work there; on the dimmed part it only closes.
  const litAt = ({ clientX: x, clientY: y }: MouseEvent) =>
    shown.findIndex(({ at }) => x >= at.left && x <= at.left + at.width && y >= at.top && y <= at.top + at.height);
  // A press that slid there from the dim is not a press on it.
  const began = useRef(-1);
  const press = (event: MouseEvent) => {
    const { clientX: x, clientY: y } = event;
    const onLit = litAt(event) >= 0 && litAt(event) === began.current;
    onClose();
    // Once the dialog is gone, what is there takes the press.
    if (onLit)
      window.setTimeout(() => {
        const there = document.elementFromPoint(x, y);
        const hit = there?.closest<HTMLElement>('button, [data-word], [data-k], tr') ?? (there instanceof HTMLElement ? there : null);
        // Editing picks a word as the button goes down, not on the click.
        for (const type of ['mousedown', 'mouseup']) hit?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
        hit?.click();
      });
  };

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
        <div ref={setLayer} data-page-guide={id} tabIndex={-1} className="fixed inset-0 outline-none">
          <svg aria-hidden="true" className="absolute inset-0 size-full" onMouseDown={(event) => (began.current = litAt(event))} onClick={press}>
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
                    <span aria-hidden="true" className="inline-flex normal-case">
                      <KeyChord keys={['Esc']} />
                    </span>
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
