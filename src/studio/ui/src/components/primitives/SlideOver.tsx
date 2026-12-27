import { aDialogIsOpen, justClosedDialog, rememberClosedTarget } from './dialogClosed';
import { TitleSubtitle } from './TitleSubtitle';
import { Drawer } from '@base-ui/react/drawer';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faXmark } from '@fortawesome/free-solid-svg-icons';
import { useEffect, useRef, type ReactNode } from 'react';
import { forgetPageTookFocus, handFocusToPage, pageTookFocusFrom, useReturnFocusTarget } from './focusReturn';
import { IconButton } from './IconButton';
import { OVERLAY_TITLE_CLASS } from './panelStyles';
import { POPOVER_POPUP_ATTRIBUTE } from './Popover';

// A popup open over the panel: a popover (the voice picker), a menu (a chapter's More actions) or a listbox. A press outside it is a press outside the panel too, and the
// popup closes on it by itself, so the panel ignores it: one press dismisses only the top layer (#3416). Whether a layer was open is read when the press begins
// (`pointerdown`, before the layer has closed): a real click is down, then up, and the popup is gone by the time the panel hears the outside press.
const LAYER_OVER_PANEL = `[${POPOVER_POPUP_ATTRIBUTE}], [role=menu], [role=listbox]`;
const layerOverPanel = (): boolean => document.querySelector(LAYER_OVER_PANEL) !== null;

// Right-edge panel with a transparent click-away backdrop, on Base UI's Drawer. It is a real modal
// panel: the page behind is hidden and unreachable, Tab loops inside, Escape and a press on the backdrop close it, and
// focus goes back to what opened it. The library keeps the panel mounted while it slides out and removes it afterwards,
// so a closed panel is not in the page at all. All positioning is Tailwind: an
// unlayered panel rule would shadow these utilities and keep the panel permanently off-screen behind a live
// backdrop. `data-slide-over` and `data-slide-over-backdrop` mark the panel and its backdrop for tests.
// `size="wide"` is for a panel that holds tables and lists that would otherwise be a page (the engine panel), not a detail view.
// `headingLevel` 2 is for a panel that opens over any page and sits beside it rather than inside one of its sections (the
// engine panel again): its title then follows the page's <h1> directly, where the default <h3> would skip a level.
const WIDTH = { default: 'w-[min(20rem,100vw)]', wide: 'w-[min(44rem,100vw)]' } as const;

export function SlideOver({
  open,
  title,
  subtitle,
  closeLabel = 'Close',
  size = 'default',
  headingLevel = 3,
  onClose,
  onEscape,
  returnFocus,
  children,
}: {
  open: boolean;
  title: ReactNode;
  /** What the panel is about, dimmed under its title (a chapter's name). One line, cut with an ellipsis; the panel's accessible name is "title: subtitle". */
  subtitle?: string;
  closeLabel?: string;
  size?: keyof typeof WIDTH;
  headingLevel?: 2 | 3;
  onClose: () => void;
  // Runs before Escape closes the panel; returning true means the caller already handled the key
  // itself (for example, clearing a search - R8) and the panel should stay open.
  onEscape?: () => boolean;
  // Where focus goes on close when the element that had it at open is gone (the jump menu item that ran History, then closed). Absent: the page's <main>.
  returnFocus?: () => HTMLElement | null;
  children: ReactNode;
}) {
  const finalFocus = useReturnFocusTarget(open, returnFocus);
  const popup = useRef<HTMLDivElement>(null);
  // A double press on the control that opened the panel lands its second press on the scrim as the panel slides in; a press that soon is the
  // same gesture, not a wish to dismiss.
  const openedAt = useRef(0);
  // Whether a layer was open over the panel when the latest press began.
  const pressBeganOverLayer = useRef(false);
  const finalFocusRef = useRef(finalFocus);
  finalFocusRef.current = finalFocus;
  useEffect(() => {
    if (!open) return;
    // Opened again while it was still leaving, it is the same popup: what a key did to its focus hand-back (`pageTookFocusFrom`) was for the exit before.
    forgetPageTookFocus(popup.current);
    const noteLayer = () => {
      pressBeganOverLayer.current = layerOverPanel() || aDialogIsOpen();
    };
    // The note belongs to one press: it is dropped once the click has been heard, so a later click that has no pointerdown (assistive technology's) is judged afresh.
    const dropNote = () => {
      window.setTimeout(() => {
        pressBeganOverLayer.current = false;
      }, 0);
    };
    pressBeganOverLayer.current = false;
    document.addEventListener('pointerdown', noteLayer, true);
    document.addEventListener('click', dropNote, true);
    openedAt.current = Date.now();
    // As this closes, a panel opened from a control inside it takes over its hand-back place (focusReturn.ts).
    return () => {
      document.removeEventListener('pointerdown', noteLayer, true);
      document.removeEventListener('click', dropNote, true);
      pressBeganOverLayer.current = false;
      rememberClosedTarget(() => {
        const target = finalFocusRef.current();
        return target instanceof HTMLElement ? target : null;
      });
    };
  }, [open]);
  return (
    <Drawer.Root
      open={open}
      modal
      swipeDirection="right"
      onOpenChange={(next, eventDetails) => {
        if (next) return;
        if (
          eventDetails.reason === 'outside-press' &&
          (Date.now() - openedAt.current < 400 || justClosedDialog() || pressBeganOverLayer.current || aDialogIsOpen() || layerOverPanel())
        ) {
          eventDetails.cancel();
          return;
        }
        if (eventDetails.reason === 'escape-key' && onEscape?.()) {
          eventDetails.cancel();
          return;
        }
        onClose();
      }}
    >
      <Drawer.Portal>
        <Drawer.Backdrop data-slide-over-backdrop className="fixed inset-0 z-[var(--z-slide-over-scrim)] bg-[var(--panel-scrim)]" />
        <Drawer.Viewport className="fixed inset-0 z-[var(--z-slide-over)] flex items-stretch justify-end">
          <Drawer.Popup
            ref={popup}
            data-slide-over
            // A key that leaves Enter and Space to the page (a voice key, Ctrl+Alt+Space) came while the panel was leaving: the page has focus, and the opener would take it back.
            finalFocus={() => (pageTookFocusFrom(popup.current) ? handFocusToPage() : finalFocus())}
            className={`flex h-full ${WIDTH[size]} [transform:translateX(var(--drawer-swipe-movement-x,0px))] flex-col border-l border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-lg)] outline-none data-[swiping]:duration-0 motion-ok:transition-transform motion-ok:duration-(--motion-base) motion-ok:ease-(--ease-enter) data-[ending-style]:motion-ok:[transform:translateX(100%)] data-[starting-style]:motion-ok:[transform:translateX(100%)]`}
          >
            {/* Content: a mouse drag inside the panel selects text instead of starting a swipe-to-dismiss (touch still swipes). */}
            <Drawer.Content className="flex min-h-0 flex-1 flex-col">
              {/* 52 px with its divider, the app's top bar (AppShell's h-13), so the panel's rule meets the bar's where they touch (alignment audit
                  XSL-13, R4SM-19), at that height whatever the title: a long title or subtitle (a chapter's name under "Editing check") keeps to
                  one line with an ellipsis and names itself in full on hover, rather than growing the header (ENX-11). */}
              <div className={`flex h-13 flex-none items-center justify-between gap-3 border-b border-[var(--border)] px-[1.1rem]`}>
                <Drawer.Title
                  render={headingLevel === 2 ? <h2 /> : <h3 />}
                  title={typeof title === 'string' ? (subtitle ? `${title}: ${subtitle}` : title) : undefined}
                  className={`min-w-0 flex-1 ${subtitle ? '' : 'truncate'} ${OVERLAY_TITLE_CLASS}`}
                >
                  {subtitle ? <TitleSubtitle layout="stacked" inHeader truncate title={title} subtitle={subtitle} /> : title}
                </Drawer.Title>
                <IconButton label={closeLabel} onClick={onClose}>
                  <FontAwesomeIcon icon={faXmark} />
                </IconButton>
              </div>
              {/* tabIndex: the body scrolls when content is tall, and a scrolling region must be reachable by keyboard. */}
              <div
                tabIndex={0}
                className="scroll-chrome-hidden flex-1 overflow-y-auto p-[1.1rem] focus-visible:ring-2 focus-visible:ring-[var(--focus)] focus-visible:outline-none focus-visible:ring-inset"
              >
                {children}
              </div>
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
