/** Focuses the first of these that takes it: a disabled control, or one that left the page, does not, and focus must not fall to <body> for want of one. */
function focusFirst(targets: readonly (HTMLElement | null | undefined)[]): void {
  for (const target of targets) {
    if (!target?.isConnected) continue;
    target.focus({ preventScroll: true });
    if (document.activeElement === target) return;
  }
}

import { countDialogOpen, markDialogClosed, recentDialogTarget, rememberClosedTarget } from './dialogClosed';
import { ECHO_WINDOW_MS, keyJustPressed, pressIsClickThrough } from './echoGuard';
import { pageTookFocusFrom } from './focusReturn';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faXmark } from '@fortawesome/free-solid-svg-icons';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { hintOwnsEscape } from './hintLayer';
import { IconButton } from './IconButton';
import { TooltipTarget } from './Tooltip';
import { OVERLAY_TITLE_CLASS } from './panelStyles';
import { LAYER_OVER_PANEL, POPOVER_POPUP_SELECTOR } from './Popover';
import { routeTabAcrossToasts, useToastsClearOfModal } from './Toast';

// Portals attach in the order the layers opened, so a modal later in the document is above this one.
function hasModalAbove(popup: HTMLElement): boolean {
  return Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).some(
    (other) => other !== popup && !popup.contains(other) && Boolean(popup.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING),
  );
}

/** How a dialog's content says, for as long as it draws, that a take key may close it (`useDialogTakeKey`). */
const TakeKeyContext = createContext<((takeKey: 'close' | undefined) => void) | undefined>(undefined);

/** `takeKey="close"` said by a dialog's content, for one that is a form at one moment and information at the next (Check recordings while a check runs). */
export function useDialogTakeKey(takeKey: 'close' | undefined): void {
  const say = useContext(TakeKeyContext);
  useLayoutEffect(() => {
    say?.(takeKey);
    return () => say?.(undefined);
  }, [say, takeKey]);
}

type ActionsSlot = { row: HTMLElement | null; claim: () => () => void };
const ActionsSlotContext = createContext<ActionsSlot | undefined>(undefined);

/**
 * The dialog's action row, filled from inside its body: for content that holds the state its own buttons read (the overlay service's dialogs, which pass
 * no `actions`). The buttons are drawn in the same row as `actions`, so they never scroll with the body (#4398). Outside a `Dialog`, they stay where written.
 */
export function DialogActions({ children }: { children: ReactNode }) {
  const slot = useContext(ActionsSlotContext);
  const claim = slot?.claim;
  useLayoutEffect(() => claim?.(), [claim]);
  if (!slot) return <>{children}</>;
  return slot.row ? createPortal(children, slot.row) : null;
}

/** A dialog's header row: the title and, when it can be closed, Close. Exported for a `headerless` dialog whose own panel draws it (the status report). */
export function DialogHeader({
  onClose,
  closeHeld,
  className = '',
  children,
}: {
  onClose?: () => void;
  closeHeld?: string;
  className?: string;
  children: ReactNode;
}) {
  const close = onClose && (
    <IconButton label="Close" data-dialog-close disabledReason={closeHeld} onClick={onClose}>
      <FontAwesomeIcon icon={faXmark} />
    </IconButton>
  );
  return (
    <div
      className={`flex min-h-[3.75rem] flex-none items-center justify-between gap-3 border-b border-[var(--border)] ${INSET} ${className} py-[0.85rem] [@media(max-height:260px)]:py-1! [@media(max-height:400px)]:min-h-0 [@media(max-height:400px)]:py-1.5`}
    >
      {children}
      {close && closeHeld !== undefined ? <TooltipTarget text={closeHeld}>{close}</TooltipTarget> : close}
    </div>
  );
}

type DialogProps = {
  title: string;
  // Shows the header Close button and lets Escape close the dialog.
  onClose?: () => void;
  // Escape only, for a dialog whose header has no Close button (WorkDialog closes from its action row once the job ends).
  onEscape?: () => void;
  // false: Escape is ignored even though there is an `onClose`. For a dialog whose close would abort work in flight (a
  // running download): the header button and Cancel are the deliberate ways out, a stray key is not.
  escapeCloses?: boolean;
  // Why Close and Escape are off for now: Close stays where it is, switched off, with this as its hint. A dialog that is only sometimes
  // held passes '' while it is not, so Close is not drawn again (and keeps the keyboard) when the reason comes and goes.
  closeHeld?: string;
  // The width, from one scale (DIALOG_WIDTHS), never wider than the window less 1rem a side, and at most 80dvh tall (less where that would reach within 4.75rem of the bottom edge; below 300 px the cap ramps up to the whole window, which it reaches at 261 px; see `DIALOG_MAX_HEIGHT`): 'confirm' (a question
  // and its answers, the default for an alert), 'form' (a few fields, the default otherwise), 'palette' (the jump menu), 'wide' (a table
  // or a list of rows with controls). 'full' fills the viewport with a fixed 1rem margin on every side and scrolls its body, for a surface
  // that needs the whole window (the teleprompter reading modal). 'cover' has no card at all: the content is the window, and draws its own
  // dim and cards (the first-time guide); give it `headerless` and `bodyScroll={false}`.
  // Modality (focus trap, Escape, initial focus, hidden siblings) is
  // unchanged by size: every size is the one shell docs/design/design-system.md#base-ui-wrappers describes.
  size?: DialogSize;
  // 'top' (the default): the popup hangs from the top of the window, 8vh down as the research mock's `.scrim` places every dialog, 12vh for
  // `palette` (the jump menu), so a dialog whose content grows or shrinks between states (a preview, then a result) keeps its title and Close
  // where they were (alignment audit ENX-16). 'center' centres it in the window. A full-size dialog fills the window either way.
  placement?: 'center' | 'top';
  // Draws no header row and no Close button, for a surface whose first row is its own field (the jump menu, D98). The title
  // still names the dialog, visually hidden; Escape closes through `onClose` or `onEscape`. The body has no padding.
  headerless?: boolean;
  // false: the body does not scroll and is a column the content lays out itself, so a dialog with one long list can scroll just that list (the
  // manuscript import review). Default true: the body scrolls when its content is tall.
  /** The name of the scrolling body for a screen reader, short and not its content or the description (a scroll region that is a tab stop is named by what it holds otherwise). Only a body that scrolls is a region and a tab stop: one that does not adds no node to the tree. */
  bodyLabel?: string;
  bodyScroll?: boolean;
  // Whether a press on the backdrop (or anywhere outside the popup) calls `onClose`. Required, so each dialog decides (issue 1706):
  // true for reference or transient surfaces with nothing to lose (the shortcut sheet, a detail view, a picker that applies each
  // choice at once, the jump menu); false for a confirm, a form with input, or a job, where a stray click must not discard
  // anything. A dialog with no `onClose` (work in flight) never dismisses either way.
  dismissOnOutsidePress: boolean;
  // null when there is nothing to press (a running job that cannot be cancelled): no empty action row is drawn.
  actions: ReactNode;
  // 'between': the first action at the left (a Cancel or a secondary way out), the rest at the right; a lone action sits at the right
  // either way. 'end': every action at the right.
  actionsAlign?: 'between' | 'end';
  // A region between the body and `actions` that never scrolls with it: the read-aloud dialog's
  // control bar, kept visible in every scroll position. Absent, most dialogs draw nothing here. Unlike `actions` it has no padding or alignment opinion of its own - a toolbar lays out its own row.
  footer?: ReactNode;
  // Where focus returns on close when the element that had it at open is gone (the menu item that ran, then closed). Absent: the page's <main>.
  returnFocus?: () => HTMLElement | null;
  // True: when the element that had focus is gone or was <body>, leave focus there on close instead of moving it into the page's <main>. For a question
  // that interrupts a page where a stray Enter on the first control would do harm (the Booth's "Stop recording?").
  stayOnBody?: boolean;
  /** Enter and Space do nothing in the dialog while this is true (a press that reaches a button is not taken): for a question whose first moments must not be answered by the second press of a double press. */
  holdEnter?: boolean;
  /** No button in the dialog takes a click while this is true: for a question that replaced another under the pointer (#4770). */
  holdClicks?: boolean;
  /**
   * How the Booth's take keys treat this dialog (`takeKeys.ts`); absent, it is a question or a form that keeps Enter, and Space with it. `'close'`: information, not a question (the shortcut sheet): a take key closes it and acts. `'act'`: a question
   * whose answer the take key gives (the running take's "Stop recording?"): the take key sends the Escape that answers it as Keep recording (closing it, `takeKeys.ts`), and then stops the take. The take-key selectors (`targets.ts`) test only that the attribute is there; the value says which of the two it is for a reader, and the Esc cap of the stop question comes from `ConfirmDialog`'s `cancelKey`, not from this prop.
   */
  takeKey?: 'close' | 'act';
  children: ReactNode;
} & (
  | { variant?: 'dialog'; description?: ReactNode }
  // 'alert' is an alertdialog: it interrupts and wants an answer (every ConfirmDialog). What it asks is what
  // `aria-describedby` points at, so an alert without a description is refused at the type level.
  | { variant: 'alert'; description: ReactNode }
);

export type DialogSize = 'confirm' | 'form' | 'palette' | 'wide' | 'full' | 'cover';

// The width scale (alignment audit cause B: every dialog was 70vw, so a one-line confirm was 1,006 px wide at 1440 and 271 px at 390).
// The popup is `w-full` inside a viewport padded 1rem a side, so a width also never exceeds the window less 2rem.
export const DIALOG_WIDTHS: Record<Exclude<DialogSize, 'full' | 'cover'>, string> = {
  confirm: 'max-w-[28rem]',
  form: 'max-w-[36rem]',
  palette: 'max-w-[40rem]',
  wide: 'max-w-[56rem]',
};

// The popup hangs 8vh down (12vh for the palette), so a tall window's cap leaves at least 4.75rem under it: 80dvh, or 92dvh less 4.75rem when that is less. That
// holds down to 300 px of height. Below 300 px that room is given back gradually: the cap grows
// by 2.26 px for every px the window loses (up to 6rem), so at 261 px it is the whole window less 0.5rem, which is what a window 260 px tall or less (400% zoom is 275 x 200) gets, so a
// short question fits whole (#2998). The cap is continuous in the window's height so there is no height at which the room falls off a cliff (the body was 56 px tall at 260 px and 20 px
// at 261, and a sentence was cut mid-line from 262 to 292 px; #3548, #3549). Between 261 and 300 px a shorter window gets a taller popup, up to the window's own height, and the room under it shrinks.
const DIALOG_MAX_HEIGHT = 'max-h-[min(calc(100dvh_-_0.5rem),calc(min(80dvh,calc(92dvh_-_4.75rem))_+_clamp(0px,calc(2.26*(300px_-_100dvh)),6rem)))]';

// The one horizontal inset of the header, the body and the action row. In a window under 360 px wide it is 12 px (#3457); in a window 360 px wide or less and 400 px
// tall or less it is 8 px, and 6 px on the action row (#3521). At 320 x 300 the question row's two widest labels (Discard & continue 145.16 px, Save & continue 125.34 px)
// needed 278.5 px with the 8 px between them in a row 278 px inside at 12 px, so both labels broke onto a second line, and a font a hair wider took the sentence's room.
// The 6 px action-row inset makes the row 290 px inside, and the 4 px between the two (the action row's gap and the gap of the wrapper ConfirmDialog keeps them in, both
// at any width in a window 400 px tall or less) makes the need 274.5 px: 15.5 px to spare locally, 11 px with the CI render of the labels (about 4.5 px wider), 3 px with
// a further 8 px. A taller 320 px window keeps its 1 rem side margins and the 10 px scrollbar gutter on the header and action row, and its buttons still wrap.
const INSET = 'px-[var(--space-6)] max-[360px]:px-3 [@media(max-width:360px)_and_(max-height:400px)]:px-2';
// The action row takes 6 px, not 8, in that same window, so its buttons run 2 px out from the text above them on each side: with 8 px the CI render of the labels left
// 5.0 px of the 8 px the guard asks for, and its hair-wider case -3.0 px (#3521).
const ACTIONS_INSET = 'px-[var(--space-6)] max-[360px]:px-3 [@media(max-width:360px)_and_(max-height:400px)]:px-1.5';

// An empty description (a job message that has not arrived yet) would leave `aria-describedby` pointing at nothing, and an
// empty `actions` would draw a padded blank row under the body.
const hasContent = (node: ReactNode): boolean => node !== undefined && node !== null && node !== false && node !== '';

/**
 * Whether the key was cancelled only because it landed on a disabled menu item: Base UI cancels every key but Tab there. Every item of a menu that is
 * leaving is disabled (`useLeaving`) and still has the keyboard as the dialog it opened appears, and nothing has answered that Escape (#4424).
 */
function cancelledByDisabledItem(event: Event): boolean {
  return event.target instanceof Element && event.target.matches('[role^="menuitem"][aria-disabled="true"]');
}

// The control a dialog was opened from, remembered for a moment as it goes away: the same dialog opened again straight after (Ctrl+K, Escape, Ctrl+K in quick
// succession) finds focus on nothing, since the first has not handed it back yet, and would take the page for its opener (#3416). Only the same dialog
// (its title): another dialog opened from the page, a page-wide key's or a confirm that stays on <body>, has no business returning to this opener.
const RECENT_OPENER_MS = 600;
let recentOpener: { element: HTMLElement; at: number; title: string } | null = null;
function openerAtMount(title: string): HTMLElement | null {
  const active = document.activeElement;
  const nowhere = !(active instanceof HTMLElement) || active === document.body;
  if (nowhere && recentOpener && recentOpener.title === title && Date.now() - recentOpener.at < RECENT_OPENER_MS && recentOpener.element.isConnected)
    return recentOpener.element;
  return active instanceof HTMLElement ? active : null;
}

// The one modal shell. Base UI supplies the behaviour: the page behind is hidden from
// assistive technology and unreachable by Tab, Tab loops inside, focus moves in on open and comes back on close. This
// wrapper owns the policy on top of it:
// - Escape closes a dialog that has somewhere to go (`onClose`, or `onEscape` when there is no header button) and is
//   ignored otherwise or when `escapeCloses` is false, so work in flight is never dismissed by a stray key.
// - A press on the backdrop closes it only when the dialog says so with `dismissOnOutsidePress` (a reference sheet, a picker, the jump
//   menu); a confirm, a form or a job says false, so an accidental click on the scrim cannot discard it.
// - Focus lands on the body region (so a screen reader reads the message first) unless a child asked for focus with
//   `autoFocus`, and returns to the element that opened the dialog, or into the page's <main> when that is gone.
// Dialogs are mounted conditionally (`{open && <Dialog />}`), so `open` is always true here and the parent's unmount is
// the close; no exit animation exists to wait for.

/**
 * The popups matching `selector` that are over `dialog`: inside it, or drawn after it in the page. One behind it (the popover the dialog was opened from,
 * or one still fading out as the dialog opens) takes neither the dialog's Escape nor its backdrop press (#3503).
 */
function layersOver(dialog: Element, selector: string): Element[] {
  return [...document.querySelectorAll(selector)].filter(
    (layer) => dialog.contains(layer) || (dialog.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  );
}

export function Dialog({
  title,
  onClose,
  onEscape,
  escapeCloses = true,
  closeHeld,
  description,
  variant = 'dialog',
  size,
  placement,
  headerless = false,
  bodyScroll = true,
  bodyLabel,
  dismissOnOutsidePress,
  actions,
  actionsAlign = 'between',
  footer,
  returnFocus,
  stayOnBody = false,
  holdEnter = false,
  holdClicks = false,
  takeKey,
  children,
}: DialogProps) {
  // Both families share their parts; typing them as one keeps the wrapper a single shell.
  const Parts = (variant === 'alert' ? AlertDialog : BaseDialog) as typeof BaseDialog;
  const popupRef = useRef<HTMLDivElement>(null);
  const [saidTakeKey, setSaidTakeKey] = useState<'close'>();
  // Whether this dialog opened holding Enter and Space back, and which of them were pressed down inside the hold (see the popup's key handlers).
  const [openedHolding] = useState(holdEnter);
  const begunInHold = useRef(new Set<string>());
  useEffect(() => {
    const forget = () => begunInHold.current.clear();
    window.addEventListener('blur', forget);
    return () => window.removeEventListener('blur', forget);
  }, []);
  const openedAt = useRef(Date.now());
  // Whether a popup was open over this dialog when the latest press began: read at pointerdown, before the popup has closed on that press.
  const pressBeganOverLayer = useRef(false);
  useEffect(() => {
    const note = () => {
      const own = popupRef.current;
      // A layer inside the dialog (the jump menu's list) is part of it: a press on the backdrop is still the dialog's.
      pressBeganOverLayer.current = own !== null && layersOver(own, LAYER_OVER_PANEL).some((layer) => !own.contains(layer));
    };
    // The note belongs to one press, so a later click with no pointerdown (assistive technology's) is judged afresh.
    const drop = () => window.setTimeout(() => (pressBeganOverLayer.current = false), 0);
    document.addEventListener('pointerdown', note, true);
    document.addEventListener('click', drop, true);
    return () => {
      document.removeEventListener('pointerdown', note, true);
      document.removeEventListener('click', drop, true);
    };
  }, []);
  // The Enter and Space pressed down here.
  const pressedHere = useRef(new Set<string>());
  const bodyRef = useRef<HTMLDivElement | null>(null);
  // The action row a `DialogActions` in the body draws into, and how many ask for it.
  const [actionsRow, setActionsRow] = useState<HTMLDivElement | null>(null);
  const [claims, setClaims] = useState(0);
  const claim = useCallback(() => {
    setClaims((n) => n + 1);
    return () => setClaims((n) => n - 1);
  }, []);
  const actionsSlot = useMemo(() => ({ row: actionsRow, claim }), [actionsRow, claim]);
  // The body element once it is in the DOM: the popup mounts after this component does, so a ref read in a mount effect would find nothing.
  const [bodyEl, setBodyEl] = useState<HTMLDivElement | null>(null);
  // One function for the dialog's life: an inline ref is detached and attached on every commit, and each pair is a state change, so every render would commit twice.
  const holdBody = useCallback((element: HTMLDivElement | null) => {
    bodyRef.current = element;
    setBodyEl(element);
  }, []);
  // Whether the body has more than it shows: only then is it a scroll region that earns a focus ring (a ring on plain text reads as a field).
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    if (!bodyEl) return;
    const measure = () => setScrolls(bodyEl.scrollHeight > bodyEl.clientHeight);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(bodyEl);
    if (bodyEl.firstElementChild) observer?.observe(bodyEl.firstElementChild);
    return () => observer?.disconnect();
  }, [bodyEl]);
  // What had focus when the dialog mounted: the button that opened it.
  const [opener] = useState(() => openerAtMount(title));
  // The key the control that raised this dialog was pressed with, until another key is pressed here.
  const raisedBy = useRef(keyJustPressed(opener));
  // Opened by a control inside another dialog (a jump menu result), as against by a page key after one closed: only the former takes the closing one's place.
  const [openedFromDialog] = useState(() => Boolean(opener?.closest('[role=dialog], [role=alertdialog]')));
  const dismiss = escapeCloses && !closeHeld ? (onClose ?? onEscape) : undefined;
  const width = size ?? (variant === 'alert' ? 'confirm' : 'form');
  const top = (placement ?? 'top') === 'top';
  // While a dialog is open one toast shows at a time, placed off the dialog's controls and its action row, and the page's bottom bars behind the scrim do not lift it.
  // A full-size dialog and the jump menu leave the toasts as they are.
  useToastsClearOfModal(width !== 'full' && width !== 'palette');

  const initialFocus = () => {
    const focused = document.activeElement;
    // An `autoFocus` child has already taken focus by now; leave it there.
    if (focused instanceof HTMLElement && focused !== popupRef.current && popupRef.current?.contains(focused)) return focused;
    return bodyRef.current;
  };
  // A scrolling body keeps a stable gutter for its bar (styles.css), so its content ends that much short of the header's and the action row's;
  // they keep the same gutter, so Close, the body's controls and the last action share one right edge (alignment audit XSC-36). In a window 400 px tall or less the header and the
  // action row give the gutter up, and the body keeps its own whether or not it scrolls, so there the body ends 10 px short of Close and the last action: a
  // deliberate break of that rule, for the 10 px a question's two buttons need to stay on one line at 320 px (#3521).
  const edgeGutter = bodyScroll ? 'overflow-hidden [scrollbar-gutter:stable] [@media(max-height:400px)]:[scrollbar-gutter:auto]' : '';
  // Whether Base UI handed focus back as the dialog closed; when the dialog goes with its parent instead, this stays false (see the cleanup below).
  const handedBack = useRef(false);
  const latest = useRef({ returnFocus, stayOnBody, title });
  latest.current = { returnFocus, stayOnBody, title };
  useEffect(() => countDialogOpen(), []);
  // A question the take key answers (`takeKey="act"`, the running take's "Stop recording?") opens with no button focused, on its own text. Focus never rests outside it while it is open: the page
  // behind is hidden from a screen reader and Shift+Enter there would open a popover over the question with the take still running. Focus that is on <body> or outside it when it opens, that
  // lands outside it, or that leaves it for <body> (Base UI's focus guard hands it there when its own timers are held back) goes back to the question's text, so Tab then goes to the first
  // button inside. A toast, another dialog or a popover over it is not "outside". Nothing here waits for a timer or a frame: a held clock (the visual suite's) must not leave focus out.
  useEffect(() => {
    if (takeKey !== 'act') return;
    const away = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      popupRef.current !== null &&
      !popupRef.current.contains(target) &&
      !target.closest('[data-toast-region], [data-toast-stack], [role="dialog"], [role="alertdialog"], [data-popover-popup], [data-base-ui-focus-guard]');
    const lost = (): boolean => {
      const active = document.activeElement;
      return !active || active === document.body || away(active);
    };
    const bring = () => bodyRef.current?.focus({ preventScroll: true });
    const onFocusIn = (event: FocusEvent) => {
      if (away(event.target)) bring();
    };
    const onFocusOut = (event: FocusEvent) => {
      const from = event.target;
      const mine = from instanceof Element && (popupRef.current?.contains(from) || from.closest('[data-base-ui-focus-guard]') !== null);
      // Only focus that goes nowhere (`relatedTarget` null): a Tab to the next button names it, and `activeElement` is still <body> at that instant, so reading it here would take focus back from the button.
      if (mine && event.relatedTarget === null && document.hasFocus()) queueMicrotask(() => lost() && bring());
    };
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    if (lost()) bring();
    const frame = requestAnimationFrame(() => lost() && bring());
    return () => {
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      cancelAnimationFrame(frame);
    };
  }, [takeKey]);
  // A dialog opened by a control inside another that closed (a jump menu result: "Show keyboard shortcuts") has the closing one's popup for its opener, which goes
  // with it: where the closed one was handing focus back is the place to return to, after what this dialog's own caller names (#3416).
  const closedBefore = useRef<(() => HTMLElement | null) | null>(null);
  // Read once, when the dialog first mounts: a development double run of the effects (mount, cleanup, mount) would otherwise find this dialog's own place, left by the
  // cleanup, and ask itself where to go, for ever.
  const readClosedBefore = useRef(false);
  useEffect(() => {
    if (readClosedBefore.current) return;
    readClosedBefore.current = true;
    closedBefore.current = openedFromDialog ? recentDialogTarget() : null;
  }, [openedFromDialog]);
  const namedPlace = (): HTMLElement | null => {
    const named = latest.current.returnFocus?.();
    if (named?.isConnected) return named;
    // A closed dialog's `returnFocus` is asked late, long after what it looks for may be gone (a lookup that throws): that is no place to go, not an error.
    let before: HTMLElement | null | undefined;
    try {
      before = closedBefore.current?.();
    } catch {
      before = null;
    }
    return before?.isConnected && before.tagName !== 'MAIN' ? before : null;
  };
  const placeWhenClosed = (): HTMLElement | null => {
    if (opener && opener !== document.body && opener.isConnected && opener.tagName !== 'MAIN') return opener;
    try {
      return namedPlace();
    } catch {
      return null;
    }
  };
  const placeRef = useRef(placeWhenClosed);
  placeRef.current = placeWhenClosed;
  // The slide-over behind this dialog ignores the second press of a double click on one of its buttons, and one opened as this closes returns focus to
  // where this dialog would have (dialogClosed.ts).
  useEffect(
    () => () => {
      markDialogClosed();
      rememberClosedTarget(() => placeRef.current());
    },
    [opener],
  );
  // A dialog that is removed together with the thing around it (a link made takes away the notice that opened its dialog, chip and all) never gets its
  // close hand-back, and focus would fall to <body>. Hand it back the same way, a tick later, only when focus is on nothing.
  useEffect(
    () => () => {
      if (opener && opener !== document.body && opener.isConnected) recentOpener = { element: opener, at: Date.now(), title: latest.current.title };
      if (handedBack.current) return;
      window.setTimeout(() => {
        const active = document.activeElement;
        if (active && active !== document.body && active.isConnected) return;
        if (latest.current.stayOnBody && (!opener || opener === document.body)) return;
        const named = namedPlace();
        const useOpener = opener?.isConnected && opener !== document.body && !(opener.tagName === 'MAIN' && named?.isConnected);
        focusFirst([useOpener ? opener : named, document.querySelector<HTMLElement>('main')]);
      }, 0);
    },
    [opener],
  );
  const finalFocus = () => {
    handedBack.current = true;
    const named = namedPlace();
    // The action that closed this dialog already moved focus to its destination (a jump menu result focuses what it went to): leave it there.
    const now = document.activeElement;
    const landmark = now instanceof HTMLElement && now.tagName === 'MAIN' && named?.isConnected;
    if (now instanceof HTMLElement && now !== document.body && !landmark && !popupRef.current?.contains(now) && !now.closest('[data-base-ui-focus-guard]'))
      return false;
    let target: HTMLElement | null;
    // A dialog that opened by itself had the page's landmark for an opener, which is nowhere a narrator was: the page's own named opener wins over it.
    // A take key closed this dialog (`takeKeys.ts`): the page has its focus, in <main>, not on <body> and not on whatever opened the dialog.
    if (pageTookFocusFrom(popupRef.current)) target = named?.isConnected ? named : document.querySelector<HTMLElement>('main');
    else if (opener?.isConnected && opener !== document.body && !(opener.tagName === 'MAIN' && named?.isConnected)) target = opener;
    else if (stayOnBody && (!opener || opener === document.body)) return false;
    else {
      // The opener is gone (the click removed it, or one dialog replaced another): where the opener says, then the landmark. <main> is focusable
      // (tabIndex -1) but not tabbable, so handed to Base UI it would pick its first tabbable, the header's project button (#2902): focus it here.
      target = named?.isConnected ? named : document.querySelector<HTMLElement>('main');
    }
    if (!target) return true;
    const back = target;
    // Focus is handed back here, a tick after the popup has gone, not by Base UI at unmount: the action that closed the dialog may move focus
    // in an effect after that (the Script reader focuses the chapter's heading), and a hand-back that came later would take it away (#2902).
    // Only focus that is on nothing (the body, or the removed popup) is handed back; focus on anything else, another dialog included, stays.
    window.setTimeout(() => {
      const active = document.activeElement;
      const nowhere =
        !active || active === document.body || !active.isConnected || popupRef.current?.contains(active) || (landmark && active.tagName === 'MAIN');
      // The page may have drawn its landmark again meanwhile, or the opener may be a control that is off now (the Booth's Record before a link is made):
      // <main> is the last stop, so focus does not fall to <body>.
      if (nowhere) focusFirst([back, document.querySelector<HTMLElement>('main')]);
    }, 0);
    return false;
  };

  return (
    <Parts.Root
      open
      disablePointerDismissal={!dismissOnOutsidePress}
      onOpenChange={(_open, details) => {
        if (details.reason === 'outside-press') {
          // A popup open over the dialog (colour swatches, a menu, a list) takes the press: one press closes one layer (#3739).
          if (pressBeganOverLayer.current) {
            details.cancel();
            return;
          }
          // The second click of a double click on whatever opened this dialog lands on the backdrop: it is not a dismissal.
          if (Date.now() - openedAt.current < ECHO_WINDOW_MS) return;
          if (onClose) onClose();
          return;
        }
        if (details.reason !== 'escape-key') return;
        // Another modal opened above this one: Escape is its to answer, even while focus has not yet moved into it (the key
        // then lands in this dialog first, and Base UI would stop it here and close the layer underneath).
        if (popupRef.current && hasModalAbove(popupRef.current)) {
          details.cancel();
          details.allowPropagation();
          return;
        }
        // Escape belongs to a Popover that is showing (a device picker, a settings panel inside the dialog), and to a handler that
        // already took it. It closes a hint first only when the keyboard is on its control, or the note was opened from an info
        // icon. A hint that shows because the mouse rests there goes with the dialog (#3502).
        if (
          !dismiss ||
          (details.event.defaultPrevented && !cancelledByDisabledItem(details.event)) ||
          hintOwnsEscape(popupRef.current) ||
          (popupRef.current !== null && layersOver(popupRef.current, POPOVER_POPUP_SELECTOR).length > 0)
        )
          details.cancel();
        else dismiss();
      }}
    >
      <Parts.Portal>
        {/* forceRender: Base UI leaves out the backdrop of a dialog opened inside another dialog or a SlideOver (a Drawer), which
            left the page undimmed behind a confirm opened from a panel (chapter-track-link-control/06 draws it dimmed). */}
        <Parts.Backdrop data-dialog-backdrop forceRender className={`fixed inset-0 z-[var(--z-dialog)] ${width === 'cover' ? '' : 'bg-[var(--backdrop)]'}`} />
        <Parts.Viewport
          data-dialog-viewport
          // A press on the dim area around the popup (and on the backdrop under it) is a press on nothing that can take focus, so the browser would move focus to
          // <body> while the dialog stays open (a dialog that ignores outside presses) and the next Tab would start from the page behind it. Keep focus where it is.
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) event.preventDefault();
          }}
          className={
            width === 'cover'
              ? 'fixed inset-0 z-[var(--z-dialog)]'
              : `fixed inset-0 z-[var(--z-dialog)] flex justify-center p-4 [@media(max-height:260px)]:p-1! [@media(max-height:400px)]:p-2 ${top && width !== 'full' ? `items-start ${width === 'palette' ? 'pt-[12vh]' : 'pt-[8vh]'}` : 'items-center'}`
          }
        >
          <Parts.Popup
            ref={popupRef}
            // The second click of a double click on the control that raised this dialog lands on whatever of it opened under the pointer: it presses nothing (#4027).
            onClickCapture={(event) => {
              // A popover or a dialog raised from inside this one is portaled out of its element but still bubbles here: not this dialog's to judge.
              if (!event.currentTarget.contains(event.target as Node)) return;
              if (!(holdClicks && (event.target as Element).closest('button')) && !pressIsClickThrough(event.currentTarget)) return;
              event.preventDefault();
              event.stopPropagation();
            }}
            // A press that takes no click moves no focus either: it would put the next Enter or Space on a button nobody chose.
            onMouseDownCapture={(event) => {
              if (holdClicks && (event.target as Element).closest('button')) event.preventDefault();
            }}
            // Present while Enter and Space are held back (`holdEnter`): what a test waits on instead of a guessed delay. Not exposed to assistive technology.
            data-enter-held={holdEnter ? '' : undefined}
            data-take-key={takeKey ?? saidTakeKey}
            // The jump menu leaves the toasts as they are and keeps focus to itself, so a toast over it could not be reached: they wait for it to close (`Toast.tsx`, #4246).
            data-toasts-wait={width === 'palette' ? '' : undefined}
            initialFocus={initialFocus}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                // Held back while `holdEnter`. After it, an auto-repeat is never a press in a dialog that opened holding (a held Enter's repeat, ~500 ms in, would
                // answer a question nobody has read), while a fresh press of the same key is one, whether or not its earlier keyup ever arrived.
                if (holdEnter) begunInHold.current.add(event.key);
                else if (!event.repeat) begunInHold.current.delete(event.key);
                if (holdEnter || (openedHolding && event.repeat)) event.preventDefault();
                // The keys' half of the second click (#4027): a key still held from the control that raised the dialog, or pressed on it twice, presses
                // nothing here. A fresh press a moment later, or after any other key, is the narrator's own.
                const doubled =
                  !event.repeat &&
                  raisedBy.current === event.key &&
                  Date.now() - openedAt.current < ECHO_WINDOW_MS &&
                  event.target instanceof HTMLButtonElement;
                // A refused press is not one begun here, so its own repeats stay refused however long it is held.
                if (!event.repeat) pressedHere.current[doubled ? 'delete' : 'add'](event.key);
                const held = event.repeat && !pressedHere.current.has(event.key);
                if (held || doubled) {
                  event.preventDefault();
                  begunInHold.current.add(event.key);
                }
              } else raisedBy.current = undefined;
              routeTabAcrossToasts(event, popupRef.current);
            }}
            onKeyUp={(event) => {
              // A Space press completes on keyup in some engines: held too, so a press begun inside the window cannot answer after it.
              if (event.key === ' ' && (holdEnter || begunInHold.current.has(' '))) event.preventDefault();
              begunInHold.current.delete(event.key);
            }}
            // Focus leaving the popup altogether ends what the hold remembers: a keyup that went elsewhere never arrives here. Moving between its controls does not.
            onBlur={(event) => {
              if (!popupRef.current?.contains(event.relatedTarget as Node | null)) begunInHold.current.clear();
            }}
            finalFocus={finalFocus}
            // At 260 px of height or less (400% zoom is 275 x 200) the header, the body's floor and a wrapped action row can add up to more than the dialog's room, and the
            // clipped footer would hold buttons the narrator cannot reach: the dialog itself then scrolls (#2998).
            className={
              width === 'cover'
                ? 'size-full focus:outline-none'
                : `flex w-full flex-col overflow-hidden rounded-[var(--radius-card)] border focus:outline-none [@media(max-height:260px)]:overflow-y-auto ${
                    width === 'full' ? 'max-w-[calc(100vw-2rem)]' : `${DIALOG_WIDTHS[width]} ${DIALOG_MAX_HEIGHT}`
                  }`
            }
            style={
              width === 'cover'
                ? undefined
                : {
                    height: width === 'full' ? 'calc(100dvh - 2rem)' : undefined,
                    // A full-size dialog fills the window less its margin; every other size's cap is `DIALOG_MAX_HEIGHT`, the class above.
                    maxHeight: width === 'full' ? 'calc(100dvh - 2rem)' : undefined,
                    background: 'var(--surface)',
                    borderColor: 'var(--line-strong)',
                    boxShadow: 'var(--shadow-lg)',
                  }
            }
          >
            {/* 59 px and a 1 px divider in every mock, with or without the Close button. */}
            {headerless ? (
              <Parts.Title className="sr-only">{title}</Parts.Title>
            ) : (
              <DialogHeader onClose={onClose} closeHeld={closeHeld} className={edgeGutter}>
                <Parts.Title title={title} className={`flex-1 ${OVERLAY_TITLE_CLASS} line-clamp-3`}>
                  {title}
                </Parts.Title>
              </DialogHeader>
            )}
            {/* tabIndex: the body scrolls when content is tall, and a scrolling region must be reachable by keyboard. */}
            <div
              ref={holdBody}
              tabIndex={bodyScroll ? (scrolls ? 0 : -1) : undefined}
              role={bodyScroll && bodyLabel && scrolls ? 'region' : undefined}
              aria-label={bodyScroll && scrolls ? bodyLabel : undefined}
              className={`min-h-0 flex-1 overflow-x-hidden [@media(max-height:260px)]:min-h-14 ${bodyScroll ? 'scroll-y-edges overflow-y-auto' : 'flex flex-col overflow-y-hidden'} ${headerless ? '' : INSET} break-words focus-visible:outline-none ${scrolls ? 'focus-visible:ring-2 focus-visible:ring-[var(--focus)] focus-visible:ring-inset' : ''}`}
            >
              {/* The vertical padding is on this wrapper, not the scroll box, so a sticky table head (`TableHead sticky`) sticks at the body's
                  top edge, under the header's divider, and rows do not show above it (alignment audit ENX-23). A headerless body (the jump menu)
                  keeps 8 px under its last row, which touched the edge (XSL-16, R3SL-7). The scroll box shades the edge that has more beyond it
                  (`scroll-y-edges`), so a row cut by the action row reads as more to scroll (R3GL-3, R3EN2-13). */}
              <div
                data-dialog-content
                className={`${bodyScroll ? '' : 'flex min-h-0 flex-1 flex-col'} ${headerless ? 'pb-2' : 'py-[var(--space-6)] [@media(max-height:260px)]:py-0.5! [@media(max-height:400px)]:py-2'}`}
              >
                {/* A question ends with its empty status line, which takes no room: the description is then as good as last (#5014). */}
                {hasContent(description) && (
                  <Parts.Description
                    render={typeof description === 'string' ? <p /> : <div />}
                    className="mb-3 text-sm text-[var(--text-muted)] last:mb-0 [&:has(+[data-nothing-said]:last-child)]:mb-0"
                  >
                    {description}
                  </Parts.Description>
                )}
                <ActionsSlotContext.Provider value={actionsSlot}>
                  <TakeKeyContext.Provider value={setSaidTakeKey}>{children}</TakeKeyContext.Provider>
                </ActionsSlotContext.Provider>
              </div>
            </div>
            {hasContent(footer) && (
              <div className="flex-none border-t" style={{ borderColor: 'var(--border)' }}>
                {footer}
              </div>
            )}
            {(hasContent(actions) || claims > 0) && (
              <div
                ref={setActionsRow}
                data-dialog-actions
                // The mocks' action row is 66 px under its divider (12 above a 38 px button, 16 below; the min-height counts the divider). Button is 32 px
                // so the row keeps the mocks' height and centres the buttons in the 38 px band. The actions wrap onto a second line rather than
                // squeezing their labels, and keep to the right; 'between' pushes the first of several to the left.
                className={`flex min-h-[4.1875rem] flex-none flex-wrap items-center justify-end gap-2 border-t [@media(max-height:400px)]:gap-x-1 ${ACTIONS_INSET} ${edgeGutter} pt-3 pb-4 [@media(max-height:260px)]:gap-y-1! [@media(max-height:400px)]:min-h-0 [@media(max-height:400px)]:py-1.5 ${actionsAlign === 'between' ? '[&>:first-child:not(:only-child)]:mr-auto' : ''}`}
                style={{ borderColor: 'var(--border)' }}
              >
                {actions}
              </div>
            )}
          </Parts.Popup>
        </Parts.Viewport>
      </Parts.Portal>
    </Parts.Root>
  );
}
