import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../../../primitives/Button';
import { IconButton } from '../../../../primitives/IconButton';
import { Toolbar, ToolbarButton } from '../../../../primitives/Toolbar';
import { useBookmarks } from '../../../bookmarks/model/useBookmarks';
import { useShowInRail } from '../../data/useShowInRail';
import { useMarks, useScriptCommands, useScriptView } from '../../data/useScriptData';
import { useBibleKindChoices } from '../../rail/bible/kinds';
import type { ReaderSelection } from '../../registry/contextProvider';
import type { ToolSelection } from './getSelection';
import { KindMenu } from './KindMenu';
import { MarkMenu } from './MarkMenu';
import { TOOL_BUTTON } from './toolButton';
import { clamp } from '../../../../../clamp';

/** The record button's red: the mock's `--bad` on the ink pill, eased toward the surface so it holds 3:1 on the pill in both themes. */
const RECORD_RED = 'border-0! bg-transparent! text-[color-mix(in_srgb,var(--danger)_60%,var(--surface))]! not-aria-disabled:hover:bg-white/15!';
export const ACROSS_PARAGRAPHS = 'Select within one paragraph.';
const ABOVE = 46;
const EDGE = 8;
/** The gap under the selection when there is no room for the toolbar above it. */
const BELOW = 8;

/** Where the selection is now: the live range's rectangle while the browser still holds it (it moves with the text when the reader
 * scrolls), else the rectangle taken when it was made. */
function liveRect(fallback: DOMRect): DOMRect {
  const selected = window.getSelection();
  if (!selected || selected.rangeCount === 0 || selected.isCollapsed) return fallback;
  const rect = selected.getRangeAt(0).getBoundingClientRect();
  return rect.width || rect.height ? rect : fallback;
}

type Props = {
  /** The reader's selection; null for a caret, and the toolbar is not drawn. */
  selection: ToolSelection | null;
  /** The page's zoom factor: the rectangle is in screen pixels, the toolbar in the page's. */
  zoom?: number;
  onDismiss: () => void;
  /** Opens the mark composer for a type on the selection. */
  onCompose: (type: string, selection: ReaderSelection) => void;
  /** Opens the Define marks dialog. */
  onDefineMarks: () => void;
  /** Starts a recording at the selection; omitted before the Booth swap, and then the button is not drawn. */
  onRecordHere?: (selection: ReaderSelection) => void;
  /** Looks the selection up in the side panel: the page's own, the same one the right-click menu runs. */
  onLookUp: (text: string, selection: ReaderSelection) => void;
  /** Escape was pressed inside the toolbar: the keyboard goes back to the words. */
  onLeave?: (selection: ReaderSelection) => void;
};

/**
 * The small toolbar over a selection in the reader (the mock's `SelectionTool`): Mark, Story Bible and Look up, with Bookmark
 * here and Record from here as icon buttons, all one 32 px size so they are evenly spaced (XSC-38). Across paragraphs it is one disabled
 * button saying why. It follows the selection's rectangle, and Escape, a press elsewhere or an opening drawer dismisses it. A press on
 * it keeps the selection.
 */
export function SelectionTool({ selection, zoom = 1, onDismiss, onCompose, onDefineMarks, onRecordHere, onLookUp, onLeave }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const { types } = useMarks();
  const kinds = useBibleKindChoices();
  const commands = useScriptCommands();
  const bookmarks = useBookmarks();
  const showInRail = useShowInRail();
  const [drawer] = useScriptView((state) => state.drawer);
  const present = selection !== null;

  // Over the selection as it is now, re-placed on every scroll and resize, so it never floats over other lines (alignment audit
  // XSC-5); under it when there is no room above.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !selection) return;
    const place = () => {
      const box = el.getBoundingClientRect();
      const width = box.width / zoom;
      const rect = liveRect(selection.rect);
      const above = rect.top / zoom - ABOVE;
      // Kept inside the window: with the words scrolled out of view it waits at the nearest edge rather than follow them off screen.
      const lowest = window.innerHeight / zoom - box.height / zoom - EDGE;
      el.style.left = `${clamp(rect.left / zoom + rect.width / zoom / 2 - width / 2, EDGE, document.documentElement.clientWidth - width - EDGE)}px`;
      el.style.top = `${clamp(above >= EDGE ? above : rect.bottom / zoom + BELOW, EDGE, lowest)}px`;
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  });

  // An opening drawer covers the text the toolbar belongs to: the toolbar goes rather than sit on top of the drawer (XSC-6).
  useEffect(() => {
    if (drawer && present) onDismiss();
  }, [drawer, present, onDismiss]);

  useEffect(() => {
    if (!present) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss();
    };
    const away = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target && !ref.current?.contains(target) && !target.closest('[role="menu"]')) onDismiss();
    };
    document.addEventListener('keydown', escape);
    document.addEventListener('mousedown', away);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('mousedown', away);
    };
  }, [present, onDismiss]);

  if (!selection || drawer) return null;
  const keep = (event: { preventDefault: () => void }) => event.preventDefault();
  const place = !('multi' in selection && selection.multi) ? (selection as ReaderSelection) : null;

  return createPortal(
    <Toolbar
      ref={ref}
      label="Selection tools"
      onMouseDown={keep}
      // Escape goes back to the words at once, and Tab goes along the buttons as the arrows do.
      onKeyDownCapture={(event) => {
        // A menu or a popup of a button is drawn elsewhere on the page and keeps its own keys.
        if (!event.currentTarget.contains(event.target as Node)) return;
        if (event.key === 'Tab') {
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)'));
          const at = buttons.indexOf(document.activeElement as HTMLElement);
          if (at < 0) return;
          event.preventDefault();
          buttons[(at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
          return;
        }
        if (event.key !== 'Escape' || !place) return;
        event.preventDefault();
        event.stopPropagation();
        onLeave?.(place);
      }}
      className="fixed isolate z-[var(--z-popover)] rounded-lg bg-[var(--text)] p-1 text-[var(--surface)] shadow-[var(--shadow-lg)]"
    >
      {place === null ? (
        <Button variant="inverse" size="sm" disabled className="opacity-100!">
          {ACROSS_PARAGRAPHS}
        </Button>
      ) : (
        <>
          <MarkMenu
            types={types}
            onMark={(type) => {
              onDismiss();
              onCompose(type, place);
            }}
            onFlagWord={() => {
              onDismiss();
              showInRail({ tab: 'pron', word: place.quote.trim() });
            }}
            onDefine={() => {
              onDismiss();
              onDefineMarks();
            }}
          />
          <KindMenu
            kinds={kinds}
            onChoose={(kind) => {
              onDismiss();
              void commands.createEntryFrom(kind, place.quote).then((entryId) => entryId && showInRail({ tab: 'bible', entryId, miss: null, missSel: null }));
            }}
          />
          <ToolbarButton
            render={
              <IconButton
                action="bookmark"
                label="Bookmark here"
                size="sm"
                className={TOOL_BUTTON}
                onClick={(event) => {
                  onDismiss();
                  // Pressed from the keyboard: the words get it back, and the bookmark's editor closes onto their line.
                  if (event.detail === 0) onLeave?.(place);
                  void bookmarks.add({ chapterId: place.chapterId, paragraphId: place.paragraphId, offset: place.start });
                }}
              />
            }
          />
          {onRecordHere && (
            <ToolbarButton
              render={
                <IconButton
                  action="recordHere"
                  label="Record from here"
                  size="sm"
                  className={RECORD_RED}
                  onClick={() => {
                    onDismiss();
                    onRecordHere(place);
                  }}
                />
              }
            />
          )}
          <ToolbarButton
            render={
              <IconButton
                action="lookUp"
                size="sm"
                className={TOOL_BUTTON}
                onClick={() => {
                  onDismiss();
                  onLookUp(place.quote, place);
                }}
              />
            }
          />
        </>
      )}
    </Toolbar>,
    // Inside the app's `<main>`, so the toolbar is in a landmark (axe `region`); it is `fixed`, so where it sits in the tree does not move it.
    document.querySelector('main') ?? document.body,
  );
}
