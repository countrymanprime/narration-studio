import { Collapsible as BaseCollapsible } from '@base-ui/react/collapsible';
import { faChevronRight } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useRef, type ReactNode } from 'react';
import { SCROLL_CUE, useScrollCue } from './scrollCue';

// A titled group that opens and closes: the whole title row is the button (a chevron, the title as a letter-spaced uppercase
// sub-heading, as the mock draws Settings' Advanced, and a short summary of what is inside), and the panel under it is not in the
// page while collapsed (unless `keepMounted`). `Collapsible` is the other shape of the same idea, an icon button that can sit apart from its panel; use
// this one when the row itself is the control and a count should be readable while it is closed. Base UI supplies `aria-expanded`
// and links the button to its panel with `aria-controls`.
//
// Controlled: the caller holds `open`, so a group can be opened for a reason of its own (a row was moved into it). `aside` sits beside the
// button, never inside it, because a control inside a button is not valid: it is where an info icon goes.
export function Disclosure({
  title,
  summary,
  open,
  onOpenChange,
  aside,
  panelClassName = '',
  panelFocusable = false,
  scrollCue = false,
  keepMounted = false,
  className = '',
  children,
}: {
  title: string;
  /** What is inside, in a few words ("2 sections"). It is part of the button's name, so it is read while the group is closed. */
  summary?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  aside?: ReactNode;
  /** Classes for the panel, for a group that fills the room it is given and scrolls inside it (the import review's accordion). */
  panelClassName?: string;
  /** Makes the panel a tab stop, for one that scrolls: a scrolling region must be reachable by keyboard. */
  panelFocusable?: boolean;
  /** For a scrolling panel: while more lies below its bottom edge it fades its last 20 px out, so a card cut by the edge reads as "more below" and not as a clipped card (#2656). Sets `data-more-below`. */
  scrollCue?: boolean;
  /** Keeps the panel in the page (hidden) while collapsed, so what is typed in it, and what it has read, survives closing the group. */
  keepMounted?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useScrollCue(panel, scrollCue, open);
  return (
    <BaseCollapsible.Root open={open} onOpenChange={onOpenChange} className={className}>
      <div className="flex flex-none items-center gap-1">
        <BaseCollapsible.Trigger className="group flex min-w-0 flex-1 items-center gap-2 rounded-md py-1.5 text-left">
          <FontAwesomeIcon
            icon={faChevronRight}
            className="size-3 flex-none text-[var(--text-muted)] group-data-[panel-open]:rotate-90 motion-ok:transition-transform"
          />
          <span className="font-['Barlow_Condensed',sans-serif] text-[0.8125rem] font-semibold tracking-[0.14em] text-[var(--text-muted)] uppercase">
            {title}
          </span>
          {/* The space is only for the button's name: the two spans are flex items, which drop it from the layout. */}
          {summary && ' '}
          {summary && <span className="min-w-0 text-xs text-[var(--text-muted)]">{summary}</span>}
        </BaseCollapsible.Trigger>
        {aside}
      </div>
      <BaseCollapsible.Panel
        ref={panel}
        className={`${panelClassName} ${scrollCue ? SCROLL_CUE : ''}`.trim() || undefined}
        tabIndex={panelFocusable ? 0 : undefined}
        keepMounted={keepMounted}
      >
        {children}
      </BaseCollapsible.Panel>
    </BaseCollapsible.Root>
  );
}
