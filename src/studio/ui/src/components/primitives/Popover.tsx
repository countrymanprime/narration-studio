import { restHintsUntilPointerMoves } from './Tooltip';
import { anotherPopoverTakesFocus, focusPageMain, forgetPageTookFocus, handFocusToPage, pageTookFocusFrom } from './focusReturn';
import { Popover as BasePopover } from '@base-ui/react/popover';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { POPUP_MOTION_CLASSES } from './overlayMotion';
import { clamp } from '../../clamp';
import { outOfTabSight, scrolledOutOfSight, tabbables, underCover } from './tabbables';

// A layer above a dialog carries this attribute on its popup, so Dialog.tsx's Escape handler can tell that a key is
// meant for the popover that is showing (device pickers, a settings panel) and not for the dialog it sits in - the
// same reasoning as a hint's HINT_POPUP_ATTRIBUTE (hintLayer.ts), for a popup with real, focusable content instead of
// a read-only hover note.
export const POPOVER_POPUP_ATTRIBUTE = 'data-popover-popup';
export const POPOVER_POPUP_SELECTOR = `[${POPOVER_POPUP_ATTRIBUTE}]`;
/** Every popup that opens over a panel or a dialog and takes a press outside it for itself. */
export const LAYER_OVER_PANEL = `${POPOVER_POPUP_SELECTOR}, [role=menu], [role=listbox]`;

// Measured on read-aloud-control-bar/03 and 04: at least 336 px wide; never wider than the window less its gutters.
const WIDTH = 'max-w-[min(32rem,calc(100vw-2rem))] min-w-[min(21rem,calc(100vw-2rem))]';
const POPUP_GUTTER = 16;
const MIN_POPUP_ROOM = 120;
/** How much of the window's bottom the bars fixed along it keep from a popup: all of them, unless that would leave the popup under `MIN_POPUP_ROOM` to read in. */
export function popupBottomReserve(bars: number, windowHeight: number): number {
  return clamp(bars, 0, windowHeight - 2 * POPUP_GUTTER - MIN_POPUP_ROOM);
}
/** The window's inner height, kept current: a popover open while the window is resized (or its bars change) is placed again for the new size. */
export function useWindowHeight(): number {
  const [height, setHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    const read = () => setHeight(window.innerHeight);
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  return height;
}
const COMPACT_WIDTH = 'max-w-[min(20rem,calc(100vw-2rem))]';

/**
 * Tab and Shift+Tab go round inside the popup: from its last control to its first and back (#3853). Base UI's own trap engages only around a close
 * part, and hides the rest of the page from a screen reader, which a popover does not. A menu or popup drawn from inside it keeps its own keys.
 */
function keepTab(event: KeyboardEvent<HTMLElement>): void {
  const popup = event.currentTarget;
  if (event.key !== 'Tab' || event.defaultPrevented || !popup.contains(event.target as Node)) return;
  const stops = tabbables(popup);
  const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
  // A note with no control in it (a help button's) has nothing to go round: the key goes on past it and the note closes.
  // From the popup itself (opened with `focusPopup`), Shift+Tab goes to the last control.
  if (!stops.length || (document.activeElement !== edge && !(event.shiftKey && document.activeElement === popup))) return;
  event.preventDefault();
  stops[event.shiftKey ? stops.length - 1 : 0].focus();
}

/** How far the control an anchored popover opened at may move before the popover closes: more than a trackpad's glide. */
const LEFT_BEHIND_PX = 24;

/**
 * An anchored popover stays where it opened, so it closes once that place is no longer the control's (#3855): a scroll that takes the
 * control (`by`) more than `LEFT_BEHIND_PX` from where it was, or takes it off the page, and any resize of the window. A scroll inside
 * the popup never does. Answers, for the focus hand-back, the region the control stood in once it has closed it.
 */
function useCloseWhenLeftBehind(open: boolean, by: Element | null, popup: { current: HTMLElement | null }, close: () => void) {
  const region = useRef<HTMLElement | null>(null);
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open || !by) return;
    region.current = null;
    const stood = by.parentElement?.closest<HTMLElement>('[tabindex]:not([tabindex="-1"])') ?? null;
    const from = by.getBoundingClientRect();
    const leave = () => {
      region.current = stood;
      latest.current();
    };
    const scrolled = (event: Event) => {
      if (event.target instanceof Node && popup.current?.contains(event.target)) return;
      const at = by.getBoundingClientRect();
      if (!by.isConnected || Math.abs(at.top - from.top) > LEFT_BEHIND_PX || Math.abs(at.left - from.left) > LEFT_BEHIND_PX) leave();
    };
    document.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', leave);
    return () => {
      document.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', leave);
    };
  }, [open, by, popup]);
  return region;
}

/** The focus goes to the region without scrolling it; with no such region the popup's own rule stands. */
function handFocusToRegion(region: HTMLElement): false {
  region.focus({ preventScroll: true });
  return false;
}

/**
 * A popover that stays inside the window (`fitToWindow`) would otherwise stand over other rows once its control is gone from view, with
 * nothing saying whose it is (#3903): it closes. Answers whether it closed for that, so the keyboard goes back without a scroll to it.
 */
function useCloseOutOfView(open: boolean, trigger: { current: HTMLElement | null }, close: () => void) {
  const left = useRef(false);
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    left.current = false;
    // A control already half out of a very small window when it was pressed keeps its popup: only one that has since moved out of view loses it.
    const from = trigger.current?.getBoundingClientRect();
    const moved = (box: DOMRect) => !!from && (Math.abs(box.top - from.top) > LEFT_BEHIND_PX || Math.abs(box.left - from.left) > LEFT_BEHIND_PX);
    let frame = 0;
    // A frame later, once a resize has laid the page out again.
    const check = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const by = trigger.current;
        if (!by || !moved(by.getBoundingClientRect()) || !scrolledOutOfSight(by)) return;
        left.current = true;
        latest.current();
      });
    };
    document.addEventListener('scroll', check, true);
    window.addEventListener('resize', check);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('scroll', check, true);
      window.removeEventListener('resize', check);
    };
  }, [open, trigger]);
  return left;
}

// An interactive popup over other content: a click opens it, focus moves into it, Escape closes it and returns focus to
// the trigger, and a press outside closes it too (the read-aloud dialog's microphone device list and Settings
// panel; docs/design/design-system.md#base-ui-wrappers wraps Base UI's Popover). Unlike the hint-style popup behind Tooltip's info icon (hover/focus,
// read-only, focus never moves in), this one is for a control a person operates. Sits above the dialog layer
// (--z-dialog-popover, between the dialog and a hint), so it works when opened from inside a full-size dialog.

export function Popover({
  trigger,
  anchor,
  returnTo,
  label,
  describedBy,
  side = 'bottom',
  // The mocks right-align a popover to its trigger (read-aloud-control-bar/03 and 04).
  align = 'end',
  open,
  defaultOpen,
  onOpenChange,
  fitToWindow = false,
  closeOutOfView = false,
  focusPopup = false,
  leaveFocus = false,
  focusPageOnClose,
  sideOffset = 12,
  compact = false,
  tabLeaves = false,
  stayPut,
  placeKey,
  children,
}: {
  // The popup's accessible name (its content is often controls, not a sentence a `aria-describedby` could read).
  label: string;
  /** The id of text in the popup that describes it: a screen reader says it once as the popup opens. */
  describedBy?: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  // The gap to the trigger, 12 px (mock-measured). A trigger in a page header passes the distance to the header's rule, so the popup starts
  // below the rule rather than across it (alignment audit XSC-33).
  sideOffset?: number;
  // A note of a sentence or two (the rail's unlock note): no 21 rem floor, so the box is as wide as its words, up to 20 rem (alignment audit XSL-22).
  compact?: boolean;
  // A popover that opens as the keyboard merely arrives at its trigger (the finished-hour target's info icon): Tab goes on past its last control
  // and it closes behind the focus, so Tabbing through the page is not held in it. Every other popover keeps Tab inside.
  tabLeaves?: boolean;
  // Stays where it opened while its trigger moves (the Booth's text runs under a bookmark's editor during a take), and gives the focus back to the
  // trigger only while that is still in sight; else to the page. Asked as it opens and when the window changes size: nothing of it goes above `top`,
  // and with `above` it stands with its lower edge over that line, not beside its trigger. For a popover with a trigger.
  stayPut?: () => { top: number; above?: number };
  /** A change of it places an open `stayPut` popover again, by what `stayPut` answers then. */
  placeKey?: number;
  // Uncontrolled by default (Base UI keeps the open state); pass both to control it (closing it once a session starts).
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  // Keep the popup inside the window, in the window's own bounds and even when its trigger has scrolled out of view or the window shrank under it:
  // a trigger in a scrolling panel (a dot in the Editing script) would otherwise leave the popup past the window's edge.
  fitToWindow?: boolean;
  // Close once the trigger is out of view: for a popup that belongs to one row of a list. Needs `open` and `onOpenChange`.
  closeOutOfView?: boolean;
  // Open with focus on the popup itself rather than its first control, so a key pressed just after opening (Enter from a footswitch) presses
  // nothing inside: for a popup whose first control can take the narrator elsewhere. Tab still moves into the controls.
  focusPopup?: boolean;
  // Opens without taking the keyboard, and gives nothing back as it closes unless the keyboard went in meanwhile: for a popup opened by the
  // pointer resting on its trigger, which the narrator did not ask the keyboard into (#3946).
  leaveFocus?: boolean;
  // Asked as it closes: true sends focus to the page's <main> (unless the closing action put it elsewhere) instead of back to the trigger, for a trigger that would swallow the key after a pick (Enter reopening it). Escape and a click away leave it unset.
  focusPageOnClose?: () => boolean;
  children: ReactNode;
} & (
  | {
      // The trigger's own element (a `Button`, an `IconButton`), the same `render` pattern as `Menu` and `TooltipTarget`.
      trigger: ReactElement;
      anchor?: undefined;
      returnTo?: undefined;
    }
  | {
      trigger?: undefined;
      // Where a popover with no trigger of its own opens: the rectangle of the control that was pressed, one of many the page keeps a single popover
      // for (a speaker chip in the Script reader). The caller controls `open`; the popup stays at this rectangle and does not follow the control,
      // keeps the side and place it opened at while its content changes size (a list that shrinks as the narrator types), and gives focus back to
      // what had it when the popup opened (the control pressed).
      anchor: DOMRect;
      /** What gets the focus back instead, for an opener that had not the control focused: a right-click menu's item (#3952). */
      returnTo?: Element | null;
    }
)) {
  const popup = useRef<HTMLDivElement>(null);
  // Opened again while it was still leaving, it is the same popup: what a key did to its focus hand-back (`pageTookFocusFrom`) was for the exit before.
  const triggerElement = useRef<HTMLButtonElement>(null);
  // Where a `stayPut` popover was placed as it opened.
  const [placed, setPlaced] = useState<{ rect: DOMRect; top: number; above?: number } | null>(null);
  const measure = () => {
    const by = triggerElement.current?.getBoundingClientRect();
    if (!stayPut || !by) return null;
    const { top, above } = stayPut();
    return { rect: above === undefined ? by : new DOMRect(by.x, above, by.width, 0), top, above };
  };
  const latestMeasure = useRef(measure);
  latestMeasure.current = measure;
  const opening = (next: boolean) => {
    if (next) forgetPageTookFocus(popup.current);
    if (next) setPlaced(measure());
    else restHintsUntilPointerMoves();
    onOpenChange?.(next);
  };
  useEffect(() => {
    if (open) forgetPageTookFocus(popup.current);
  }, [open]);
  // Closed by the caller (a pick, Escape) or gone with its row: what it covered is under the pointer now, and names itself only once the pointer moves.
  useEffect(() => (open ? restHintsUntilPointerMoves : undefined), [open]);
  // The window changed size under an open `stayPut` popover: placed again, two frames on, once the page behind has settled.
  const stays = Boolean(stayPut);
  useEffect(() => {
    if (!open || !stays) return;
    const again = () => requestAnimationFrame(() => requestAnimationFrame(() => setPlaced(latestMeasure.current())));
    window.addEventListener('resize', again);
    return () => window.removeEventListener('resize', again);
  }, [open, stays]);
  const placedFor = useRef(placeKey);
  useEffect(() => {
    if (placedFor.current === placeKey) return;
    placedFor.current = placeKey;
    if (open) setPlaced(latestMeasure.current());
  }, [placeKey, open]);
  const leftView = useCloseOutOfView(closeOutOfView && Boolean(open), triggerElement, () => onOpenChange?.(false));
  const windowHeight = useWindowHeight();
  const stood = stayPut ? (placed ?? undefined) : undefined;
  const place = anchor ?? stood?.rect;
  const at = useMemo(() => place && { getBoundingClientRect: () => place }, [place]);
  // With no trigger, Base UI hands focus back to the last control any popup remembered (the navigation button of a narrow window, #3823). So the
  // control that has focus as this one opens is read here, while rendering, before the content can take focus, and named as the place to return to.
  const isOpen = Boolean(anchor && open);
  const [opened, setOpened] = useState<{ open: boolean; by: Element | null }>({ open: false, by: null });
  if (opened.open !== isOpen) setOpened({ open: isOpen, by: isOpen ? (returnTo ?? document.activeElement) : opened.by });
  const backToOpener = () => (opened.by instanceof HTMLElement && opened.by.isConnected ? opened.by : true);
  const movedAway = useCloseWhenLeftBehind(isOpen, opened.by, popup, () => onOpenChange?.(false));
  // The bars fixed along the bottom of the page (the Booth's footer and its setup notice) count as the window's edge: a popup opened above them
  // stops short of them and scrolls inside itself rather than covering Record and the timer (alignment audit XBO-8). Their height is
  // `--toast-clear` on <html> (useToastClearance).
  // In a window so short that the bars would leave the popup a strip of a few lines (320x300: 210 px of bars, 58 px left), the reserve is cut so the
  // popup keeps `MIN_POPUP_ROOM` to read in, and it may then lie over the top of the bars while it is open.
  const bars = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--toast-clear')) || 0;
  const bottomBars = popupBottomReserve(bars, windowHeight);
  return (
    // Tab goes round its controls while it is open (`keepTab`; with none, or with `tabLeaves`, it passes and the popup closes); the page behind stays clickable.
    <BasePopover.Root open={open} defaultOpen={defaultOpen} onOpenChange={opening} modal="trap-focus">
      {trigger && <BasePopover.Trigger ref={triggerElement} render={trigger} />}
      <BasePopover.Portal>
        {/* Measured on read-aloud-control-bar/03 and 04: 12 px from the trigger, 16 px padding, radius 8, at least 336 px wide. */}
        <BasePopover.Positioner
          anchor={at}
          // A rectangle never moves, so nothing is tracked: the popup is placed as it opens and when the window changes size, not when its content does.
          disableAnchorTracking={Boolean(place)}
          side={stood?.above !== undefined ? 'top' : side}
          // Over a line it never flips below it: with too little room it is shorter and scrolls.
          collisionAvoidance={stood?.above !== undefined ? { side: 'none', align: 'shift' } : undefined}
          align={align}
          sideOffset={stood?.above !== undefined ? 8 : sideOffset}
          // The page gutter (16 px) from the window's sides, so at 390 px the popup sits evenly in the page rather than 4 px from one edge (XSC-33).
          collisionPadding={{ top: Math.max(POPUP_GUTTER, stood?.top ?? 0), right: POPUP_GUTTER, left: POPUP_GUTTER, bottom: POPUP_GUTTER + bottomBars }}
          collisionBoundary={fitToWindow || stays ? document.documentElement : undefined}
          sticky={fitToWindow || stays}
          className="z-[var(--z-dialog-popover)]"
        >
          <BasePopover.Popup
            ref={popup}
            initialFocus={leaveFocus ? false : focusPopup ? popup : undefined}
            finalFocus={() => {
              // Closed because what it was anchored to moved away: the keyboard goes to the region the control stands in, with no scroll back to it.
              if (movedAway.current) return handFocusToRegion(movedAway.current);
              if (leftView.current && triggerElement.current) return handFocusToRegion(triggerElement.current);
              // `focusPageOnClose` is asked first: it has side effects of its own (the voice button resets what a pick set), whatever focus does next.
              const toPage = focusPageOnClose?.() ?? false;
              // Another popover or menu that opened while this one was leaving has the focus, or is about to take it (its exit waits a frame). Giving focus back to this one's
              // trigger would take it from the new popup, which closes when focus leaves it (#3949). Base UI's own check for this is off while `finalFocus` is a function.
              if (anotherPopoverTakesFocus(popup.current, opened.by)) return false;
              // A key that leaves Enter and Space to the page (a voice key, Ctrl+Alt+Space) came while this was leaving: the page has focus, and the trigger would take it back.
              if (pageTookFocusFrom(popup.current)) return handFocusToPage();
              if (toPage) return handFocusToPage();
              // A control the narrator pressed or moved to as it closed keeps the keyboard, and nothing a drawer covers gets it (#4741).
              const active = document.activeElement;
              if (leaveFocus && !popup.current?.contains(active)) return false;
              if (active instanceof HTMLElement && active.tabIndex >= 0 && !popup.current?.contains(active)) {
                if (underCover(active)) focusPageMain();
                return false;
              }
              const back = anchor ? opened.by : triggerElement.current;
              if (back instanceof HTMLElement && (underCover(back) || (stays && outOfTabSight(back)))) return handFocusToPage();
              return backToOpener();
            }}
            // The room between that line and `top`, said here: the library's own measure takes the whole window when it may not flip.
            style={stood?.above !== undefined ? { maxHeight: stood.above - 8 - Math.max(POPUP_GUTTER, stood.top) } : undefined}
            aria-label={label}
            aria-describedby={describedBy}
            onKeyDown={tabLeaves ? undefined : keepTab}
            {...{ [POPOVER_POPUP_ATTRIBUTE]: '' }}
            className={`max-h-[var(--available-height)] w-max ${compact ? COMPACT_WIDTH : WIDTH} overflow-y-auto rounded-[var(--radius-card)] border border-[var(--line-strong)] bg-[var(--surface)] p-4 shadow-[var(--shadow-lg)] outline-none ${POPUP_MOTION_CLASSES}`}
          >
            {children}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}
