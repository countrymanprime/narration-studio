import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { keyLayerOpen } from '../../../input/targets';
import { ECHO_WINDOW_MS } from '../../primitives/echoGuard';
import { hintOwnsEscape, hintShowingIn } from '../../primitives/hintLayer';
import { focusPageMain } from '../../primitives/focusReturn';
import { focusIsLost } from '../../../hooks/focusIsLost';
import { useLayoutClass } from '../../../hooks/useLayoutClass';
import { IconButton } from '../../primitives/IconButton';
import './builtinSections';
import { boothSections, type BoothSideData } from './sections';

/** A click on anything inside one of these keeps the drawer open: the toggle, the words and notes whose click fills the panel, and a toast (the Undo of a dismissal made in the panel). */
const KEEP_OPEN = '[data-booth-side-keep],[data-toast-region],[role="dialog"],[role="menu"],[role="tooltip"]';

/**
 * Spends the Escapes of the next moment: the press that closed the drawer took a hint with it, so a second press meant for what the narrator saw as the
 * next layer (the drawer) must not leave the Booth (#4941). A layer opened meanwhile still takes its own.
 */
function spendQuickEscapes(): void {
  const spend = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || keyLayerOpen()) return;
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('keydown', spend, true);
  window.setTimeout(() => window.removeEventListener('keydown', spend, true), ECHO_WINDOW_MS);
}

/**
 * Whether the side panel is open. Above 1280 CSS px it is inline and starts open; at 1280 and below it is a drawer over the text, which
 * it dims (`--panel-scrim`), the full width of a window under 480 px, and starts closed, and it closes when the window shrinks into that layout so it never covers the text uninvited.
 */
export function useBoothSideOpen(): { open: boolean; setOpen: (open: boolean) => void; toggle: () => void; drawer: boolean } {
  const drawer = useLayoutClass().medium;
  const [state, setState] = useState({ drawer, open: !drawer });
  // A change of layout resets the default; adjusting during render keeps the first paint right.
  if (state.drawer !== drawer) setState({ drawer, open: !drawer });
  const setOpen = useCallback((open: boolean) => setState((current) => ({ ...current, open })), []);
  const toggle = useCallback(() => setState((current) => ({ ...current, open: !current.open })), []);
  return { open: state.open, setOpen, toggle, drawer };
}

/** The top bar's button for the panel. Mark whatever it controls with `aria-controls="booth-side"`. */
export function BoothSideToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <IconButton action="sidePanel" aria-pressed={open} aria-controls="booth-side" data-booth-side-keep="" onClick={onToggle} />;
}

/**
 * The Booth's side panel: its sections from the registry, in order. As a drawer, Esc closes it (taken in the capture phase and stopped, so the
 * page's own Esc, which exits the Booth, never sees it) and a click outside closes it. It traps no focus and never moves it.
 * Showing a reference opens it.
 */
export function BoothSidePanel({
  data,
  open,
  drawer,
  onOpenChange,
}: {
  data: BoothSideData;
  open: boolean;
  drawer: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const shown = data.reference?.entry ?? data.reference?.notes?.[0];
  const [lastShown, setLastShown] = useState(shown);
  if (lastShown !== shown) {
    setLastShown(shown);
    if (shown && !open) onOpenChange(true);
  }

  // Closed with the keyboard in it (Escape, a press on nothing, the window made narrow), the panel hands focus to the page, not to nothing (#4709). The
  // browser drops the focus as the panel hides, before any effect runs, so where it was is noted as it moves; going to something else clears the note.
  const holdsFocus = useRef(false);
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    if (wasOpen.current && !open && holdsFocus.current && (focusIsLost() || ref.current?.contains(document.activeElement))) focusPageMain();
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    if (!drawer || !open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // Anything open over the drawer (a menu, a popover, the jump menu or another dialog, a question) takes the Escape first, and the drawer takes the next
      // (#4787): this listener runs in the capture phase, ahead of the popup's own.
      if (keyLayerOpen()) return;
      // A hint asked for (the keyboard on its control, a note from an info icon) takes it too, and the key is spent: the page must not read it as leaving
      // the Booth. One that shows only because the mouse rests there goes with the drawer, as with a dialog (#3502, #4941).
      if (hintOwnsEscape(ref.current)) return event.preventDefault();
      event.preventDefault();
      // Stopped here whatever has focus: from the panel or from nothing the page's own Escape would run too and leave the Booth. A hint that went with
      // the drawer leaves as its control is hidden.
      event.stopPropagation();
      if (hintShowingIn(ref.current)) spendQuickEscapes();
      onOpenChange(false);
    };
    const onDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || ref.current?.contains(target) || target.closest(KEEP_OPEN)) return;
      onOpenChange(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown);
    };
  }, [drawer, open, onOpenChange]);

  return (
    <>
      {/* As a drawer it dims the text it covers, as the Script and Editing drawers do, so a word cut at its edge reads as behind it
          (alignment audit XBO-19). A press on the dim closes it, as any press outside does. */}
      {drawer && open ? (
        <div data-booth-side-scrim="" aria-hidden="true" className="absolute inset-0 z-[var(--z-panel-scrim)] bg-[var(--panel-scrim)]" />
      ) : null}
      <aside
        ref={ref}
        id="booth-side"
        onFocus={() => (holdsFocus.current = true)}
        onBlur={(event) => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) holdsFocus.current = false;
        }}
        // As a drawer it lies over the text, and Tab there passes by what is behind it.
        data-tab-cover={drawer ? '' : undefined}
        aria-label="Side panel"
        // A tab stop of its own, so the panel scrolls from the keyboard when it is taller than the window and holds nothing focusable.
        tabIndex={0}
        hidden={!open}
        className={`flex w-80 max-w-full flex-col gap-[18px] overflow-y-auto border-l border-[var(--border)] bg-[var(--surface)] p-4 text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus)] ${drawer ? 'absolute inset-y-0 right-0 z-[var(--z-panel)] shadow-lg max-[30rem]:w-full' : ''}`}
      >
        {boothSections().map(({ id, component: Section }) => (
          <Section key={id} data={data} />
        ))}
      </aside>
    </>
  );
}
