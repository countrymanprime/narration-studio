import { useId, type ReactNode } from 'react';
import {
  PANEL_BODY_CLASS,
  PANEL_CAPS_TITLE_CLASS,
  PANEL_ENTRY_TITLE_CLASS,
  PANEL_FRAME_CLASS,
  PANEL_HEADER_CLASS,
  PANEL_SCROLL_BODY_CLASS,
  PANEL_SUBTITLE_CLASS,
  PANEL_TITLE_CLASS,
} from './panelStyles';

const TITLE_CLASS: Record<PanelTitleStyle, string> = { card: PANEL_TITLE_CLASS, caps: PANEL_CAPS_TITLE_CLASS, entry: PANEL_ENTRY_TITLE_CLASS };

// `band`'s classes. The header gives up its box so its title and actions are items of the card's row, either side of the body.
const BAND = {
  frame: 'min-[600px]:max-[1180px]:flex min-[600px]:max-[1180px]:flex-wrap min-[600px]:max-[1180px]:items-center',
  header: 'min-[600px]:max-[1180px]:contents',
  title: 'min-[600px]:max-[1180px]:flex-none min-[600px]:max-[1180px]:pl-4',
  body: 'min-[600px]:max-[1180px]:order-1 min-[600px]:max-[1180px]:min-w-0 min-[600px]:max-[1180px]:flex-1',
  actions: 'min-[600px]:max-[1180px]:order-2 min-[600px]:max-[1180px]:my-0 min-[600px]:max-[1180px]:pr-4',
};

type PanelTitleStyle = 'card' | 'caps' | 'entry';

type PanelLook = {
  children: ReactNode;
  // The body has no padding, so a table (or a list of rows) runs to the card's edges under the header's divider.
  flush?: boolean;
  // The body scrolls inside the height the caller gives the panel (through `className`), under a header that stays put.
  scroll?: boolean;
  // A panel asking for the narrator's attention: its frame takes the review colour.
  tone?: 'review';
  // The card takes the height its cell gives it (a grid row stretched to a taller neighbour) and the body takes what the header leaves, so a chart can fill it.
  fill?: boolean;
  // From 600 to 1179 px wide the card is one row, title, body, then actions: for a short card that stands above a page's list there and docks beside
  // it when wider (Pickups' session, #4362), so it takes no more height than its buttons.
  band?: boolean;
  // Layout only (width, flex, margin): the look is the panel's own.
  className?: string;
};

// `titleStyle="caps"` is the dark Settings mocks' category title; `"entry"` is the Story Bible entry's name (26 px). `subtitle`, `leading` and `actions` sit in the header
// row, so they need a title. A bare panel may still be named by `label` when a visible title would repeat what is already
// on screen.
type PanelProps = PanelLook &
  (
    | { title?: undefined; titleStyle?: undefined; subtitle?: undefined; leading?: undefined; actions?: undefined; label?: string }
    | { title: string; titleStyle?: PanelTitleStyle; subtitle?: ReactNode; leading?: ReactNode; actions?: ReactNode; label?: undefined }
  );

// A card around a group of content (the look docs/design/design-system.md). With a `title` it is a named region: the title is a
// level-2 heading (a panel sits beneath the page's level-1 heading) in a header row with a divider under it, and the
// section is labelled by it, so a screen reader can list and jump to it. Without one it is the bare card.
export function Panel({
  title,
  titleStyle,
  subtitle,
  leading,
  actions,
  label,
  flush = false,
  scroll = false,
  fill = false,
  band = false,
  tone,
  className = '',
  children,
}: PanelProps) {
  const titleId = useId();
  const layout = scroll ? 'flex flex-col overflow-hidden' : fill ? 'flex flex-col' : '';
  return (
    <section
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : label}
      className={`${PANEL_FRAME_CLASS} ${layout} ${band ? BAND.frame : ''} ${className}`}
      style={tone === 'review' ? { borderColor: 'var(--review)' } : undefined}
    >
      {title && <PanelHeader title={title} titleId={titleId} titleStyle={titleStyle} subtitle={subtitle} leading={leading} actions={actions} band={band} />}
      <div
        className={`${flush ? '[--panel-pad:0px]' : PANEL_BODY_CLASS} ${scroll ? PANEL_SCROLL_BODY_CLASS : fill ? 'min-h-0 flex-1' : ''} ${band ? BAND.body : ''}`}
        // A scrolling body is a tab stop, so the keyboard can scroll it when nothing inside it takes focus.
        {...(scroll ? { tabIndex: 0, role: 'group', 'aria-labelledby': title ? titleId : undefined, 'aria-label': title ? undefined : label } : {})}
      >
        {children}
      </div>
    </section>
  );
}

// The header row on its own, for a card that is not a `section` of its own (a TabPanel drawn as a card): the title, the
// subtitle on its line, whatever leads it (a category dot) and the actions at the right, over a divider. The caller
// names its surface by `titleId`.
export function PanelHeader({
  title,
  titleId,
  titleStyle = 'card',
  subtitle,
  leading,
  actions,
  band = false,
}: {
  title: string;
  band?: boolean;
  titleId?: string;
  titleStyle?: PanelTitleStyle;
  subtitle?: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className={`${PANEL_HEADER_CLASS} ${band ? BAND.header : ''}`}>
      {/* A 12 rem basis: beside wide actions the title keeps that much and the actions wrap under it, instead of the title
          squeezing to nothing. */}
      <div className={`flex min-w-0 flex-[1_1_12rem] flex-wrap items-baseline gap-x-2.5 gap-y-1 ${band ? BAND.title : ''}`}>
        {leading && <span className="flex items-center gap-2 self-center">{leading}</span>}
        <h2 id={titleId} className={TITLE_CLASS[titleStyle]}>
          {title}
        </h2>
        {subtitle && <div className={PANEL_SUBTITLE_CLASS}>{subtitle}</div>}
      </div>
      {/* The negative margin lets a 36 px button sit in the 50 px header without growing it (PANEL_HEADER_CLASS). */}
      {actions && <div className={`-my-[0.3125rem] flex flex-wrap items-center gap-2 ${band ? BAND.actions : ''}`}>{actions}</div>}
    </div>
  );
}
