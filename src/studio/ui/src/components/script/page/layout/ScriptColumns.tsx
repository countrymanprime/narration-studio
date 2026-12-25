// The Script page's three columns (the mock's `.script` grid in `pages/script/ScriptPage.tsx` and `styles/app.css`): the chapter list
// (240 px), the reader, and the rail (380 px). At 1280 px and below the rail is a drawer over the text; below 1180 px the chapter list
// is one too. A drawer slides in from its side with a scrim behind it, both drawn inside the columns (never fixed to the window) and on
// the panel layers, which sit under the navigation rail (`--z-panel`, styles.css): the rail stays clickable, and a press anywhere
// outside the drawer closes it. A closed drawer is hidden from the keyboard and screen readers, and the columns clip sideways so that
// a drawer parked off screen adds no width to the page (`clip`, not `hidden`: a hidden box can still be scrolled by focus or code, #4376). The widths are the mock's (`src/layoutBreakpoints.ts`), so this supersedes docs/design/design-system.md's
// 1280/1440 where they differ (the Script PRD's DQ-1).

import { useEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { ScriptViewState } from '../data/scriptView';
import { useLayoutClass } from '../../../../hooks/useLayoutClass';
import { tabbables } from '../../../primitives/tabbables';
import { useDrawerFocus } from './useDrawerFocus';

export type Drawer = ScriptViewState['drawer'];

const DRAWER = 'z-[var(--z-panel)] motion-ok:transition-[transform,visibility] motion-ok:duration-(--motion-base)';
const CHAPTER_DRAWER = `max-[1180px]:absolute max-[1180px]:top-2 max-[1180px]:bottom-2 max-[1180px]:left-2 max-[1180px]:w-[min(360px,calc(100%-16px))] max-[1180px]:shadow-[var(--shadow-lg)] ${DRAWER}`;
// The rail sheet is as tall as what it holds, up to the columns' height less its 8 px insets, so a short tab is not a tall empty
// sheet (alignment audit XSC-13); the chapter drawer keeps the full height, as the list is long.
const RAIL_DRAWER = `max-[1281px]:absolute max-[1281px]:top-2 max-[1281px]:max-h-[calc(100%-16px)] max-[1281px]:right-2 max-[1281px]:w-[min(380px,calc(100%-16px))] max-[1281px]:shadow-[var(--shadow-lg)] ${DRAWER}`;
const CHAPTER_CLOSED = 'max-[1180px]:invisible max-[1180px]:-translate-x-[calc(100%+16px)]';
const RAIL_CLOSED = 'max-[1281px]:invisible max-[1281px]:translate-x-[calc(100%+16px)]';
/** The scrim shows only while the open drawer is a drawer at this width. */
const SCRIM_FOR: Record<'ch' | 'rail', string> = { ch: 'min-[1180px]:hidden', rail: 'min-[1281px]:hidden' };

export function ScriptColumns({
  drawer,
  onClose,
  chapters,
  reader,
  rail,
  onLeaveRail,
}: {
  drawer: Drawer;
  onClose: () => void;
  chapters: ReactNode;
  reader: ReactNode;
  rail: ReactNode;
  /** Escape in the side panel where it is a column beside the text, not a drawer. */
  onLeaveRail?: () => void;
}) {
  const chapterPanel = useRef<HTMLDivElement>(null);
  const railPanel = useRef<HTMLDivElement>(null);
  useDrawerFocus(drawer, chapterPanel, railPanel);
  const layout = useLayoutClass();
  // A drawer over the text keeps Tab inside it, as the slide-overs do; as a column it is part of the page and Tab passes through.
  const overText = drawer === 'ch' ? layout.narrow : drawer === 'rail' && layout.medium;
  useEffect(() => {
    if (!drawer || !overText) return;
    const panel = (drawer === 'ch' ? chapterPanel : railPanel).current;
    const onTab = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented || !panel) return;
      const at = document.activeElement;
      // A dialog, menu or popover over the drawer keeps its own Tab.
      if (at?.closest('[data-base-ui-portal], [role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      const inside = tabbables(panel);
      if (!inside.length) return;
      const edge = event.shiftKey ? inside[0] : inside[inside.length - 1];
      // From outside, from the last one on, or from a place with no next one (a heading focused by script at the panel's edge).
      const leaving =
        !panel.contains(at) ||
        at === edge ||
        !inside.some((el) => at!.compareDocumentPosition(el) & (event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING));
      if (!leaving) return;
      event.preventDefault();
      (event.shiftKey ? inside[inside.length - 1] : inside[0]).focus();
    };
    document.addEventListener('keydown', onTab);
    return () => document.removeEventListener('keydown', onTab);
  }, [drawer, overText]);
  // A press outside the open drawer closes it: the scrim, the navigation rail, the header. Left alone: the panel itself, a menu or popover
  // drawn from inside it (a portal), and the button that toggles it (it is `aria-expanded` while the drawer is open and toggles on its own click).
  useEffect(() => {
    if (!drawer) return;
    const panel = drawer === 'ch' ? chapterPanel : railPanel;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || panel.current?.contains(target)) return;
      if (target.closest('[aria-expanded="true"], [data-base-ui-portal], [role="dialog"], [role="menu"]')) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [drawer, onClose]);
  // The router leaves Escape to a focused button or tab (`input/targets.ts`), so the open drawer takes it here; a popover or menu
  // drawn from inside it (a portal, outside the panel) closes itself instead.
  const escape = (panel: RefObject<HTMLDivElement | null>, which: 'ch' | 'rail') => (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!(event.target instanceof Node) || !panel.current?.contains(event.target)) return;
    if (drawer !== which) {
      if (which === 'rail' && !drawer && !layout.medium) onLeaveRail?.();
      return;
    }
    event.preventDefault();
    onClose();
  };
  return (
    <div
      data-script-columns=""
      data-drawer={drawer ?? undefined}
      className="relative grid h-full min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-4 overflow-x-clip min-[1180px]:grid-cols-[240px_minmax(0,1fr)] min-[1281px]:grid-cols-[240px_minmax(0,1fr)_380px]"
    >
      {drawer && (
        // The scrim is a pointer target only: Escape and the drawer's own close button are the keyboard's way out.
        <div
          data-scrim=""
          aria-hidden="true"
          className={`absolute inset-0 z-[var(--z-panel-scrim)] bg-[var(--panel-scrim)] ${SCRIM_FOR[drawer]}`}
          onClick={onClose}
        />
      )}
      <div
        ref={chapterPanel}
        data-panel="chapters"
        onKeyDown={escape(chapterPanel, 'ch')}
        className={`flex min-h-0 flex-col ${CHAPTER_DRAWER} ${drawer === 'ch' ? '' : CHAPTER_CLOSED}`}
      >
        {chapters}
      </div>
      <div className="min-h-0 min-w-0">{reader}</div>
      <div
        ref={railPanel}
        data-panel="rail"
        onKeyDown={escape(railPanel, 'rail')}
        className={`flex min-h-0 flex-col ${RAIL_DRAWER} ${drawer === 'rail' ? '' : RAIL_CLOSED}`}
      >
        {rail}
      </div>
    </div>
  );
}
