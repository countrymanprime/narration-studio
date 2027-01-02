import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { clamp } from '../../clamp';
import { ariaKeyShortcuts } from '../../input/hints';
import type { Gesture } from '../../input/gestures';
import { Button } from '../primitives/Button';
import { Icon } from '../primitives/Icon';
import { KeyChord } from '../primitives/KeyCap';
import { KeyHint } from '../primitives/KeyHint';
import { useHeldHints, type KeyHintItem } from '../../input/keyHint';
import { overlaps } from '../primitives/toastPlacement';
import type { KeysShown } from '../../input/useKeysShown';
import { useToastClearance } from '../../hooks/useToastClearance';

/** What is opened over the page: it closes the keys. A message is not listed: the toasts keep off the page's controls by themselves. */
const OVER_THE_PAGE = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-popover-popup]';
const LEAVING = '[hidden], [data-ending-style], [data-closed]';
const ANNOUNCE_HELD_MS = 600;
const CARD =
  'inline-flex h-8 items-center whitespace-nowrap rounded-[var(--radius-button)] border border-[var(--line-strong)] bg-[var(--surface)] px-2 text-[0.8125rem] leading-none shadow-[var(--shadow-lg)]';
const STACKED =
  'inline-flex flex-col items-center rounded-[var(--radius-button)] border border-[var(--line-strong)] bg-[var(--surface)] px-1 py-0.5 text-[0.75rem] leading-none whitespace-nowrap text-[var(--text)] shadow-[var(--shadow-lg)]';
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

/** What a page's text is called in its markup: the scrolling text, what is being read in it, the line around that, and what no label may cover. */
export interface KeysPlaces {
  text: string;
  current: string;
  line: string;
  keepClear: string;
  /** The bottom group stands at the window's foot, left aligned under `text`, and never moves: the page gets room at its end for it. */
  toWindow?: boolean;
  /** The line being read is the last line of the browser's own selection. */
  selection?: boolean;
  /** What labels over a group of buttons may not cover; they may cover the rest of `keepClear`. Text only: a wide box is clear beside its words. */
  names?: string;
  /** The button the labels in place `keys` stand just above and left of; without it they are at the text's lower right. */
  keysBy?: string;
  /** What those labels stand over, vertically centred; without it on screen they stand just above `keysBy`. */
  keysOver?: string;
  /** Buttons a label under others moves beside rather than cover. */
  beside?: string;
  /** Where the keyboard goes when what has it leaves with the keys; absent, the text, which then must take focus. */
  focus?: () => HTMLElement | null;
}

/** The button a label points at: the first on screen that its selector finds. One scrolled out of the text is not on screen. */
function buttonFor(page: HTMLElement, text: Element, selector: string): DOMRect | null {
  const area = text.getBoundingClientRect();
  for (const button of page.querySelectorAll(selector)) {
    const box = button.getBoundingClientRect();
    const scrolledAway = text.contains(button) && (box.bottom > area.bottom + 1 || box.top < area.top - 1);
    if (box.width > 0 && !scrolledAway) return box;
  }
  return null;
}

/** The box around all of them; none where there are none. */
function spanOf(all: readonly DOMRect[]): DOMRect | null {
  const shown = all.filter((box) => box.width > 0);
  if (shown.length === 0) return null;
  const left = Math.min(...shown.map((box) => box.left));
  const top = Math.min(...shown.map((box) => box.top));
  return new DOMRect(left, top, Math.max(...shown.map((box) => box.right)) - left, Math.max(...shown.map((box) => box.bottom)) - top);
}

/** The box of an element's own words, which may be much narrower than the element. */
function textBox(element: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(element);
  return typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : element.getBoundingClientRect();
}

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };

/**
 * Puts every label where it belongs and hides the ones that do not fit (#5144): nothing lies on the line being read or the one after it, on what
 * the page keeps clear, or on another label. Done on the elements themselves, as a frame's work: nothing else on the page moves.
 */
function place(page: HTMLElement, layer: HTMLElement, text: Element, places: KeysPlaces): void {
  const frame = layer.getBoundingClientRect();
  const area = text.getBoundingClientRect();
  // A label that stands in for something on screen, or whose key acts only where the keyboard is, shows only then.
  const inWindow = (box: DOMRect) => box.height > 0 && box.top < window.innerHeight && box.bottom > 0;
  for (const holder of layer.querySelectorAll<HTMLElement>('[data-keys-unless], [data-keys-focus]')) {
    const { keysUnless, keysFocus } = holder.dataset;
    const covered = keysUnless !== undefined && [...page.querySelectorAll(keysUnless)].some((other) => inWindow(other.getBoundingClientRect()));
    const elsewhere = keysFocus !== undefined && !document.activeElement?.matches(keysFocus);
    holder.style.display = covered || elsewhere ? 'none' : '';
  }
  const word = text.querySelector(places.current);
  const picked = places.selection ? window.getSelection() : null;
  const range = picked && picked.rangeCount > 0 && !picked.isCollapsed ? picked.getRangeAt(0) : null;
  const lines = range && typeof range.getClientRects === 'function' ? range.getClientRects() : undefined;
  const at = lines?.length ? lines[lines.length - 1] : word?.getBoundingClientRect();
  const line = word?.closest(places.line) ?? (range?.endContainer.parentElement ?? null)?.closest(places.line);
  const height = (line && Number.parseFloat(getComputedStyle(line).lineHeight)) || at?.height || 0;
  // The band of the two lines, across the text: the line being read and the next, as far as the text shows. Below it is not text.
  const until = at ? Math.min(area.bottom, at.top + 2 * height) : 0;
  const band = at ? { left: area.left, right: area.right, top: at.top - 4, bottom: until, width: area.width, height: until - at.top + 4 } : null;
  const within = (y: number) => clamp(y, area.top, area.bottom);
  const span = (element: HTMLElement | null, top: number, bottom: number) => {
    if (!element) return;
    Object.assign(element.style, {
      top: `${top - frame.top}px`,
      height: `${Math.max(0, bottom - top)}px`,
      left: `${area.left - frame.left}px`,
      width: `${area.width}px`,
    });
  };
  const [above, below] = layer.querySelectorAll<HTMLElement>('[data-keys-fade]');
  span(above ?? null, area.top, band ? within(band.top) : area.top);
  span(below ?? null, band ? within(band.bottom) : area.bottom, area.bottom);

  const top = layer.querySelector<HTMLElement>('[data-keys-top]');
  if (top) top.style.top = `${area.top - frame.top + 8}px`;
  const bottom = layer.querySelector<HTMLElement>('[data-keys-bottom]');
  const rest = frame.bottom - Math.min(places.toWindow ? frame.bottom : area.bottom, window.innerHeight) + 8;
  if (bottom) bottom.style.bottom = `${rest}px`;
  if (bottom && places.toWindow) {
    const column = text.getBoundingClientRect();
    Object.assign(bottom.style, { left: `${column.left - frame.left}px`, right: 'auto', width: `${column.width}px` });
  }
  // Twins of what stands elsewhere: hidden until its label turns out to have no room there.
  const spills = [...layer.querySelectorAll<HTMLElement>('[data-keys-spill]')];
  for (const twin of spills) twin.style.display = 'none';
  // What the group must not lie on: the selected words.
  const avoid = lines?.length ? { top: lines[0]!.top, bottom: at!.bottom } : null;
  const covers = () => {
    const box = bottom?.getBoundingClientRect();
    return !!avoid && !!box && box.height > 0 && avoid.top < area.bottom && box.top < avoid.bottom && box.bottom > avoid.top;
  };

  const boxes = (selector: string) => [...page.querySelectorAll(selector)].map((other) => other.getBoundingClientRect());
  const messages = [...document.querySelectorAll(MESSAGES)].map((other) => other.getBoundingClientRect());
  const taken: Box[] = [...boxes(places.keepClear), ...messages];
  // What the chips of a group may not cover: fewer things, and the labels already placed.
  const held: Box[] = [...(places.names ? [...page.querySelectorAll(places.names)].map(textBox) : []), ...messages];
  const clearOf = (box: Box, others: readonly Box[]) =>
    box.left >= frame.left && box.right <= frame.right && box.top >= 0 && box.bottom <= window.innerHeight && !others.some((other) => overlaps(box, other));
  const fitAmong = (label: HTMLElement, others: readonly Box[]): boolean => {
    const box = label.getBoundingClientRect();
    const fits = clearOf(box, others);
    label.style.visibility = fits ? '' : 'hidden';
    if (fits) {
      taken.push(box);
      held.push(box);
    }
    return fits;
  };
  const fit = (label: HTMLElement) => fitAmong(label, band ? [...taken, band] : taken);

  // "Hide keys" and "All shortcuts" always show, by their button where the page says one.
  const always = layer.querySelector<HTMLElement>('[data-keys-always]');
  const by = always && places.keysBy ? page.querySelector(places.keysBy)?.getBoundingClientRect() : undefined;
  if (always && by) {
    // Over the middle of what it names, whatever size the text is, never over a button of the bar under it; ending short of its button's right
    // edge, so the next button's label has room.
    const over = places.keysOver ? page.querySelector(places.keysOver)?.getBoundingClientRect() : undefined;
    const above = by.top - always.offsetHeight - 8;
    // A button in a page's header has no room above it: they stand under it.
    const top = over?.height ? over.top + (over.height - always.offsetHeight) / 2 : above >= frame.top ? above : by.bottom + 8;
    always.style.left = `${clamp(by.right - 16 - frame.left - always.offsetWidth, 0, frame.width - always.offsetWidth)}px`;
    always.style.top = `${top - frame.top}px`;
  }
  for (const label of always?.querySelectorAll<HTMLElement>('[data-key-label]') ?? []) {
    const box = label.getBoundingClientRect();
    taken.push(box);
    held.push(box);
  }

  placeChips(page, layer, text, frame, held, band);
  // The chips' boxes, for the labels placed after them.
  for (const box of held) if (!taken.includes(box)) taken.push(box);

  // Any other button's label stands over its button, or under one at the top of the page, with a short line to it; where its neighbour is in the
  // way it goes a row further out. Left to right, so neighbours alternate.
  const pointers = [...layer.querySelectorAll<HTMLElement>('[data-keys-for]:not([data-keys-group])')].map((pointer) => ({
    pointer,
    button: pointer.dataset.keysSpan === undefined ? buttonFor(page, text, pointer.dataset.keysFor!) : spanOf(boxes(pointer.dataset.keysFor!)),
  }));
  pointers.sort((a, b) => (a.button?.left ?? 0) - (b.button?.left ?? 0));
  for (const { pointer, button } of pointers) {
    const label = pointer.querySelector<HTMLElement>('[data-key-label]');
    const stem = pointer.querySelector<HTMLElement>('[data-keys-pointer]');
    pointer.style.visibility = button ? '' : 'hidden';
    if (!button || !label || !stem) continue;
    const step = label.offsetHeight + 4;
    const below = button.top - frame.top < label.offsetHeight + 8;
    pointer.style.flexDirection = below ? 'column-reverse' : 'column';
    const center = button.left + button.width / 2 - frame.left;
    // Over its button, or else at the page's left edge, which is free of the text there.
    const lefts = [center - Math.min(16, pointer.offsetWidth / 2), 0].map((x) => clamp(x, 0, frame.width - pointer.offsetWidth));
    // Under its buttons it would cover another: it stands right of that one, with no line.
    stem.style.height = '8px';
    pointer.style.left = `${lefts[0]}px`;
    pointer.style.top = `${button.bottom - frame.top}px`;
    const covered = below && places.beside ? boxes(places.beside).filter((other) => overlaps(label.getBoundingClientRect(), other)) : [];
    if (covered.length > 0) {
      stem.style.height = '0px';
      pointer.style.left = `${Math.max(...covered.map((other) => other.right)) - frame.left + 8}px`;
      pointer.style.top = `${covered[0]!.top + covered[0]!.height / 2 - frame.top - label.offsetHeight / 2}px`;
      pointer.style.visibility = fit(label) ? '' : 'hidden';
      continue;
    }
    const fits = [0, 1, 2].some((row) =>
      lefts.some((left) => {
        stem.style.height = `${8 + row * step}px`;
        pointer.style.left = `${left}px`;
        // The line ends on its button, wherever the label had to go.
        stem.style.marginLeft = `${clamp(center - left, 0, pointer.offsetWidth - 1)}px`;
        const y = below ? button.bottom - frame.top : Math.min(button.top, frame.bottom) - frame.top - pointer.offsetHeight;
        pointer.style.top = `${clamp(y, 0, frame.height - pointer.offsetHeight)}px`;
        const line = stem.getBoundingClientRect();
        // Its line runs through no other label's words.
        return center >= left && center <= left + pointer.offsetWidth && !taken.some((other) => overlaps(line, other)) && fit(label);
      }),
    );
    if (!fits) pointer.style.visibility = 'hidden';
  }

  // Keys about one control of the text (a line's takes) stand in a row to its right, only while it is in view.
  for (const beside of layer.querySelectorAll<HTMLElement>('[data-keys-beside]')) {
    // The control may be a toolbar drawn outside the page's own box.
    const control = buttonFor(document.body, text, beside.dataset.keysBeside!);
    beside.style.visibility = control ? '' : 'hidden';
    if (!control) continue;
    const left = beside.dataset.keysBefore === undefined ? control.right + 8 : control.left - beside.offsetWidth - 8;
    beside.style.left = `${left - frame.left}px`;
    beside.style.top = `${control.top + control.height / 2 - frame.top - beside.offsetHeight / 2}px`;
    for (const label of beside.querySelectorAll<HTMLElement>('[data-key-label]')) fitAmong(label, taken);
  }

  // The top edge after the buttons' own: on the Booth "Back to top" and the way out are all there is.
  for (const label of top?.querySelectorAll<HTMLElement>('[data-key-label]') ?? []) fit(label);

  // The row stands by the line being read, above it where that is free and under the next line otherwise; with the line out of view it is left out.
  const row = layer.querySelector<HTMLElement>('[data-keys-line]');
  if (row) {
    const tall = row.getBoundingClientRect().height;
    const inView = !!at && !!band && at.top >= area.top && at.bottom <= Math.min(area.bottom, window.innerHeight);
    const free = (y: number) => y >= area.top && y + tall <= area.bottom && !taken.some((other) => other.bottom > y && other.top < y + tall);
    // With words selected the row stands under the last of them only: over it would be on the others.
    const spot = !inView || covers() ? undefined : (lines?.length ? [at.bottom + 4] : [band.top - tall - 4, band.bottom + 4]).find(free);
    row.style.visibility = spot === undefined ? 'hidden' : '';
    if (spot !== undefined) {
      row.style.top = `${spot - frame.top}px`;
      // Under selected words the row stands on the next line: that is where it was asked to be.
      for (const label of row.querySelectorAll<HTMLElement>('[data-key-label]')) fitAmong(label, lines?.length ? taken : band ? [...taken, band] : taken);
    }
  }

  // A label with no room where it acts is named in the group instead.
  const drawnElsewhere = (twin: HTMLElement) => {
    const own = twin.querySelector<HTMLElement>('[data-key-label]')!.dataset.keyLabel!;
    return [...layer.querySelectorAll<HTMLElement>(`[data-key-label="${own}"]`)].some(
      (label) => !twin.contains(label) && !label.closest('[data-keys-spill]') && getComputedStyle(label).visibility !== 'hidden',
    );
  };
  for (const twin of spills) twin.style.display = drawnElsewhere(twin) ? 'none' : '';
  // The group stands just over the selected row or words where its own place would cover them.
  if (bottom && covers()) {
    if (row) row.style.visibility = 'hidden';
    for (const twin of spills) if (twin.dataset.keysSpill === 'line') twin.style.display = '';
    const over = frame.bottom - avoid!.top + 8;
    if (avoid!.top - bottom.offsetHeight - 8 >= area.top) bottom.style.bottom = `${over}px`;
    // A label placed before the group moved, and now under it, gives way; its twin, if it has one, joins the group.
    const group = bottom.getBoundingClientRect();
    for (const label of layer.querySelectorAll<HTMLElement>('[data-keys-beside] [data-key-label], [data-keys-for] [data-key-label]'))
      if (overlaps(label.getBoundingClientRect(), group)) label.style.visibility = 'hidden';
    for (const twin of spills) if (!drawnElsewhere(twin)) twin.style.display = '';
  }
  for (const label of bottom?.querySelectorAll<HTMLElement>(':scope > [data-keys-rest] [data-key-label]') ?? []) fit(label);
  if (places.toWindow) {
    makeRoom(page, bottom);
    clearOfGroup(page, layer, word);
  }
}

/** The nearest box that scrolls the page. */
const scrollerOf = (page: HTMLElement): HTMLElement | null => {
  for (let at: HTMLElement | null = page; at; at = at.parentElement) if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
};

/**
 * Room at the end of the page as high as the bottom group, counted when a row is brought into view, so the group can stand still over it. It only
 * grows while the keys show: the group's height follows what is in view, and shrinking the page under it would move the view again.
 */
function makeRoom(page: HTMLElement, group: HTMLElement | null): void {
  if (!group) return;
  const room = Math.max(group.offsetHeight + 16, Number.parseFloat(page.style.paddingBottom) || 0);
  page.style.paddingBottom = `${room}px`;
  const scroller = scrollerOf(page);
  if (scroller) scroller.style.scrollPaddingBottom = `${room}px`;
}

/** The current line each layer last saw. */
const lastLine = new WeakMap<HTMLElement, Element>();
/** When the page has settled after a new row: its panels and its own scrolling come a moment later. */
const SETTLED_MS = [120, 400];

/** Scrolls the page until the row stands above the room the group takes of the window. */
function bringClear(page: HTMLElement, row: Element, room: number): void {
  const box = row.getBoundingClientRect();
  // Against the room, not the group's place, which a page that just grew has not caught up with.
  const over = box.bottom - (window.innerHeight - room);
  const scroller = scrollerOf(page);
  if (scroller && row.isConnected && over > 0 && box.top < window.innerHeight) scroller.scrollTop += over;
}

/**
 * A newly selected row stands clear of the group, and with the keys kept so does the row selected when they come. The page moves to a row by
 * itself only when it is out of sight, not when it is merely under the group; a row the narrator has not changed is left where they scrolled it.
 */
function clearOfGroup(page: HTMLElement, layer: HTMLElement, row: Element | null): void {
  if (!row) return;
  const before = lastLine.get(layer);
  lastLine.set(layer, row);
  if (before === row || (!before && layer.dataset.keysShown !== 'kept')) return;
  const bring = () => {
    if (layer.isConnected && lastLine.get(layer) === row) bringClear(page, row, Number.parseFloat(page.style.paddingBottom) || 0);
  };
  bring();
  for (const wait of SETTLED_MS) window.setTimeout(bring, wait);
}

/**
 * The labels of close neighbours (#5144): two rows and never more, every other one in the far row, each centred on its button so the far row's
 * line runs between two near labels. The `actions` are all over their `target` or, where that has no room for both rows, all over `fallback`.
 */
function placeChips(page: HTMLElement, layer: HTMLElement, text: Element, frame: DOMRect, taken: Box[], band: Box | null): void {
  const chips = [...layer.querySelectorAll<HTMLElement>('[data-keys-group]')];
  for (const chip of chips) chip.style.visibility = 'hidden';
  const at = (group: string, selector: (chip: HTMLElement) => string | undefined) =>
    chips
      .filter((chip) => chip.dataset.keysGroup === group)
      .flatMap((chip) => {
        const wanted = selector(chip);
        const button = wanted ? buttonFor(page, text, wanted) : null;
        return button ? [{ chip, button }] : [];
      });
  const spots = (list: ReturnType<typeof at>, rows: 1 | 2 = 2) =>
    [...list]
      .sort((a, b) => a.button.left - b.button.left)
      .map(({ chip, button }, index) => {
        const width = chip.offsetWidth;
        const high = chip.querySelector<HTMLElement>('[data-key-label]')!.offsetHeight;
        const far = rows === 2 ? index % 2 : 0;
        const stem = 8 + far * (high + 4);
        const center = button.left + button.width / 2;
        const left = clamp(center - width / 2, frame.left, frame.right - width);
        const top = button.top - stem - high;
        return { chip, center, stem, box: { left, right: left + width, top, bottom: top + high, width, height: high } };
      });
  // Which of the spots are free of the page's own and of each other.
  const free = (list: ReturnType<typeof spots>) => {
    const used = [...taken, ...(band ? [band] : [])];
    return list.filter(({ box }) => {
      const fits = box.top >= frame.top && box.left >= frame.left && box.right <= frame.right && !used.some((other) => overlaps(box, other));
      if (fits) used.push(box);
      return fits;
    });
  };
  const draw = (list: ReturnType<typeof spots>) => {
    for (const { chip, center, stem, box } of list) {
      Object.assign(chip.style, { visibility: '', left: `${box.left - frame.left}px`, top: `${box.top - frame.top}px` });
      const line = chip.querySelector<HTMLElement>('[data-keys-pointer]')!;
      line.style.height = `${stem}px`;
      line.style.marginLeft = `${clamp(center - box.left, 0, box.width - 1)}px`;
      taken.push(box);
    }
  };
  /** A group shows whole or not at all. */
  const whole = (list: ReturnType<typeof at>, rows: 1 | 2 = 2) => {
    const placed = spots(list, rows);
    const fits = placed.length > 0 && free(placed).length === placed.length;
    if (fits) draw(placed);
    return fits;
  };
  // Over the black toolbar the selection's keys leave the word buttons to themselves, in one row. Without it the whole group is on the bottom
  // bar, in one pattern with the word buttons, which stand among its buttons.
  const words = at('words', (chip) => chip.dataset.keysFor);
  const onToolbar = whole(at('actions', (chip) => chip.dataset.keysFor));
  const onBar = onToolbar ? [] : at('actions', (chip) => chip.dataset.keysFallback);
  if (onToolbar) {
    if (!whole(words, 1)) whole(words);
  } else if (!whole([...onBar, ...words])) {
    whole(onBar);
    if (!whole(words)) whole(words, 1);
  }
}

function Label({ hint, className = '' }: { hint: KeyHintItem; className?: string }) {
  if (hint.stacked)
    return (
      <span data-key-label={hint.id} className={`${STACKED} ${className}`}>
        <span className="inline-flex items-center gap-1">
          <KeyChord keys={hint.keys} />
          {hint.also?.map((chord) => (
            <span key={chord.join('+')} className="inline-flex items-center gap-1">
              / <KeyChord keys={chord} />
            </span>
          ))}
        </span>
        <span>{hint.label}</span>
      </span>
    );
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
  places,
  shown,
  onClose,
  hints,
  top,
  onShowAll,
}: {
  page: RefObject<HTMLElement | null>;
  /** Fixed for the page: where its text and its current line are. */
  places: KeysPlaces;
  shown: KeysShown;
  onClose: () => void;
  hints: readonly KeyHintItem[];
  /** "Back to top": a real button in the top row, drawn only while the chapter's top is out of view. */
  top?: { label: string; gestures: readonly Gesture[]; onPress: () => void };
  onShowAll: () => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  // The group at the window's foot is a bar there while it shows: messages stand above it.
  useToastClearance(foot, !!shown && !!places.toWindow, true);
  const [topGone, setTopGone] = useState(false);
  const textOf = useCallback(() => page.current?.querySelector<HTMLElement>(places.text), [page, places]);
  const now = useHeldHints(hints);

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
      place(root, own, text, places);
    };
    const later = () => {
      frame ||= requestAnimationFrame(look);
    };
    // The text moves by a transform with no event of its own. The layer's own changes are left out, or placing would ask for another placing.
    const changes = new MutationObserver((records) => {
      if (records.some((record) => !layer.current?.contains(record.target))) later();
    });
    changes.observe(document.body, { childList: true, subtree: true, attributes: true });
    // Watching first: placing can change the page (the room at its end), which asks for another placing.
    look();
    const events = ['resize', 'transitionend', 'animationend', 'scroll', 'focusin', 'focusout', 'selectionchange'] as const;
    for (const name of events) (name === 'selectionchange' ? document : window).addEventListener(name, later, true);
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      for (const name of events) (name === 'selectionchange' ? document : window).removeEventListener(name, later, true);
    };
  }, [shown, page, places, textOf, onClose, hints]);
  // The room at the page's end goes only when the keys close. The placing above starts again whenever the labels change, and taking the room
  // away and back would let the browser pull a page scrolled to its end up.
  const open = shown !== null;
  useLayoutEffect(() => {
    const padded = page.current;
    if (!open || !places.toWindow || !padded) return;
    return () => {
      padded.style.paddingBottom = '';
      const scroller = scrollerOf(padded);
      if (scroller) scroller.style.scrollPaddingBottom = '';
    };
  }, [open, page, places]);

  // The button has just been drawn or gone: the top row is placed again with it.
  useLayoutEffect(() => {
    const own = layer.current;
    const text = textOf();
    if (shown && page.current && own && text) place(page.current, own, text, places);
  }, [topGone, shown, page, textOf, places]);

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
      if (element?.contains(document.activeElement)) (places.focus?.() ?? textOf())?.focus({ preventScroll: true });
    },
    [textOf, places],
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
  const relabelled = shown === 'kept' ? now.map((hint) => (hint.keys.join() === 'Esc' ? { ...hint, label: 'Hide keys' } : hint)) : now;
  // On a page with no Esc of its own just now, the way to close kept keys is still said.
  const drawn =
    shown === 'kept' && !now.some((hint) => hint.keys.join() === 'Esc')
      ? [...relabelled, { id: 'hint-keys.hide', keys: ['Esc'], label: 'Hide keys', place: 'keys' as const }]
      : relabelled;
  // The bottom group: what found no room where it acts first, then the page's own, then Esc, then "All shortcuts".
  const last = (hint: KeyHintItem) => (hint.id === 'hint-help.shortcuts' ? 2 : hint.keys.join() === 'Esc' ? 1 : 0);
  const at = (where: KeyHintItem['place']) => drawn.filter((hint) => hint.place === where);
  const grouped = [...drawn.filter((hint) => hint.spill), ...at('keys')].sort((a, b) => last(a) - last(b));
  const always = (
    <div data-keys-always="" className={`flex flex-wrap items-center justify-end gap-2 ${places.keysBy ? 'absolute' : ''}`}>
      {grouped.map((hint) =>
        hint.spill ? (
          <span key={`${hint.id}-spill`} aria-hidden="true" data-keys-spill={hint.place}>
            <Label hint={hint} />
          </span>
        ) : hint.id === 'hint-help.shortcuts' ? (
          <span key={hint.id} data-key-label={hint.id} className="pointer-events-auto inline-flex">
            <Button variant="secondary" size="sm" className="shadow-[var(--shadow-lg)]" onClick={onShowAll}>
              {hint.label}
              <span aria-hidden="true" className="inline-flex gap-1 normal-case">
                <KeyChord keys={hint.keys} />
              </span>
            </Button>
          </span>
        ) : (
          <span key={`${hint.id}${hint.unless ?? ''}`} aria-hidden="true" data-keys-unless={hint.unless}>
            <Label hint={hint} />
          </span>
        ),
      )}
    </div>
  );
  const besides = [...new Set(at('beside').flatMap((hint) => hint.target ?? []))];
  const topHint = drawn.find((hint) => hint.id === 'hint-booth.top');
  const topRow = at('top').filter((hint) => hint !== topHint);
  const middle = Math.ceil(topRow.length / 2);
  return (
    <>
      <span role="status" className="sr-only">
        {said}
      </span>
      {shown && (
        <div ref={holdLayer} data-keys-layer="" data-keys-shown={shown} className="pointer-events-none absolute inset-0 z-[var(--z-panel)] overflow-hidden">
          <div data-keys-fade="" aria-hidden="true" className="absolute bg-[var(--bg)] opacity-25" />
          <div data-keys-fade="" aria-hidden="true" className="absolute bg-[var(--bg)] opacity-25" />
          <div data-keys-top="" className={ROW}>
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
          <div data-keys-line="" aria-hidden="true" className={ROW}>
            {at('line').map((hint) => (
              <Label key={hint.id} hint={hint} />
            ))}
          </div>
          <div aria-hidden="true">
            {at('button').map((hint) => (
              <span
                key={hint.id}
                data-keys-for={hint.target}
                data-keys-group={hint.group}
                data-keys-fallback={hint.fallback}
                data-keys-span={hint.span ? '' : undefined}
                data-keys-focus={hint.focus}
                className="absolute flex flex-col items-start"
              >
                {/* Over every line: a neighbour's line runs behind it. */}
                <Label hint={hint} className="relative z-[1]" />
                <span data-keys-pointer="" className="h-2 border-l border-[var(--text)]" />
              </span>
            ))}
            {besides.map((target) => (
              <span
                key={target}
                data-keys-beside={target}
                data-keys-before={at('beside').some((hint) => hint.target === target && hint.before) ? '' : undefined}
                className="absolute flex items-center gap-2"
              >
                {at('beside')
                  .filter((hint) => hint.target === target)
                  .map((hint) => (
                    <Label key={hint.id} hint={hint} />
                  ))}
              </span>
            ))}
          </div>
          <div
            ref={foot}
            data-keys-bottom=""
            className={`absolute right-2 flex ${places.toWindow ? 'items-start [&>[data-keys-always]]:justify-start' : 'max-w-[60%] items-end'} flex-col gap-1 [&>[data-keys-always]]:max-w-full`}
          >
            <div data-keys-rest="" aria-hidden="true" className="flex flex-wrap items-center justify-end gap-2">
              {at('bottom').map((hint) => (
                <Label key={hint.id} hint={hint} />
              ))}
            </div>
            {!places.keysBy && always}
          </div>
          {places.keysBy && always}
        </div>
      )}
    </>
  );
}
