import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { TooltipTarget } from './Tooltip';

// A closed set of meanings, not one tone per stage name: stage names change,
// meanings do not, so a caller maps its own status onto one of these (see src/chapterStatus.ts's STATUS_TONE). `accent`
// (the proofer, a query, "Author ✓") and `org` (the Proof PACING tag) are the two the benchmark mocks add
export type StatusTone = 'neutral' | 'info' | 'progress' | 'accent' | 'success' | 'warning' | 'danger' | 'org';

/**
 * The one badge shape, measured on the benchmark mocks at 1440 px:
 * - `pill`: the status pill (a resolution, a summary, "On track", a filter). 22 px tall, fully rounded, 10 px each side,
 *   Barlow Condensed 600 at 11.5 px in the label's own case: the mocks write "Pickup", "6 need pickup", "Query sent".
 * - `tag`: the type badge (Proof's MISREAD, the Script's speaker, "Retail sample"). 16 px tall, the 3 px tag radius, 6 px
 *   each side, Barlow Condensed 600 at the 11 px label size in capitals.
 * - `booth`: the Booth's speaker tag beside the script (the benchmark's 03-booth mock). A tag at 26 px, radius 4, 8 px each side.
 * - `cell`: a Production board cell (the research mock's `.cell`). A flat 24 px block at least 52 px wide, on a 4 px radius, its
 *   label centred in Plex Mono 500 at 12 px in its own case ("✓", "3 open", "PASS"), so every cell
 *   of a column lines up whatever it says. A label longer than the cell is clipped inside it: a board's caller keeps its
 *   labels short.
 */
export type BadgeShape = 'pill' | 'tag' | 'booth' | 'cell';

/** `soft` fills the badge with its tone's soft fill; `outline` draws it hollow in the tone's line colour, the dark sets'
 * "TO VERIFY" and "CHANGED" badges (and the Keyboard panel's "Changed", which the input-commands mock draws the same).
 * `dashed` is the soft fill with a dashed border in the line colour: a suggested or unknown speaker (`KindChip`). */
export type BadgeLook = 'soft' | 'outline' | 'dashed';

/** A badge's colours: `fill` behind the label, `text` for it (and a dot's mark), `line` for the outline look. `softLine` is a border the soft
 * look keeps too, for a fill that would vanish on the surface it sits on. */
export type BadgeColors = { fill: string; text: string; line: string; softLine?: string };

// Each fill is the soft token, opaque and checked against its `-text` by paletteContrast.test.ts;
// `neutral` and `progress`/`accent` reuse pairs that were already checked (`text-muted` on `surface-2`,
// `accent-strong-on-soft`).
const TONE_STYLE: Record<StatusTone, BadgeColors> = {
  // Neutral's fill is the raised surface a card's inner row or a settings card is drawn on, where the pill vanished and its label read as a
  // stray caption set in from the text under it (alignment audit XSE2-7): its soft look keeps the --border rim, so the pill shows on any surface.
  neutral: { fill: 'var(--surface-2)', text: 'var(--text-muted)', line: 'var(--border)', softLine: 'var(--border)' },
  info: { fill: 'var(--info-soft)', text: 'var(--info-text)', line: 'var(--info)' },
  progress: { fill: 'var(--accent-soft)', text: 'var(--accent-strong)', line: 'var(--accent)' },
  accent: { fill: 'var(--accent-soft)', text: 'var(--accent-strong)', line: 'var(--accent)' },
  success: { fill: 'var(--ok-soft)', text: 'var(--ok-text)', line: 'var(--ok)' },
  warning: { fill: 'var(--warn-soft)', text: 'var(--warn-text)', line: 'var(--warn)' },
  danger: { fill: 'var(--danger-soft)', text: 'var(--danger-text)', line: 'var(--danger)' },
  org: { fill: 'var(--org-soft)', text: 'var(--org-text)', line: 'var(--org)' },
};

/** The colours a tone draws with, for a caller that draws the badge look on its own element (a Menu trigger). */
export function toneColors(tone: StatusTone): BadgeColors {
  return TONE_STYLE[tone];
}

// Every shape carries a 1 px border, transparent in the soft look, so an outline badge is the same size as a soft one; the
// side padding is the measured one less that border. `min-h` rather than `h`: a long label wraps instead of pushing the
// row sideways at a narrow width, unless its caller keeps it on one line (`whitespace-nowrap` on a wrapper, as Proof's
// table does), which the badge inherits.
const BASE = 'inline-flex max-w-full items-center border border-solid leading-[1.1]';
const BARLOW = "font-['Barlow_Condensed',sans-serif] font-semibold";
// The research mock's cell (`.cell`, app.css:121) is Plex Mono, not the label face.
const MONO = "font-['IBM_Plex_Mono',ui-monospace,monospace] font-medium";
const SHAPE_CLASS: Record<BadgeShape, string> = {
  pill: `${BARLOW} min-h-[1.375rem] gap-[0.35rem] rounded-full px-[0.5625rem] py-[0.1rem] text-[0.72rem] tracking-[0.06em]`,
  tag: `${BARLOW} min-h-4 gap-1 rounded-[var(--radius-tag)] px-[0.3125rem] py-0 text-[length:var(--font-size-label)] tracking-[0.06em] uppercase`,
  booth: `${BARLOW} min-h-[1.625rem] gap-1 rounded-[0.25rem] px-[0.4375rem] py-[0.1rem] text-[0.75rem] tracking-[0.06em] uppercase`,
  cell: `${MONO} h-6 min-w-[3.25rem] justify-center gap-1 overflow-hidden rounded-[0.25rem] px-1 py-0 text-xs whitespace-nowrap`,
};

/** The class list of a badge of `shape`, for an element that is not a `Badge` (a Menu trigger, a speaker tag button). */
export function badgeClass(shape: BadgeShape = 'pill'): string {
  return `${BASE} ${SHAPE_CLASS[shape]}`;
}

/** The inline colours of a badge in `look`. */
export function badgeStyle(colors: BadgeColors, look: BadgeLook = 'soft'): CSSProperties {
  const { fill, text, line } = colors;
  if (look === 'outline') return { background: 'transparent', color: text, borderColor: line };
  if (look === 'dashed') return { background: fill, color: text, borderColor: line, borderStyle: 'dashed' };
  return { background: fill, color: text, borderColor: colors.softLine ?? 'transparent' };
}

type BadgeProps = {
  label: ReactNode;
  colors: BadgeColors;
  shape?: BadgeShape;
  look?: BadgeLook;
  icon?: ReactNode;
  /** Makes the badge a button (a summary chip that opens what it counts). */
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  /** Placement only (a margin): the look is the badge's. */
  className?: string;
  /** Marks a button badge that removes itself, for `useRowRemoval`. */
  'data-row-remove'?: string;
};

/**
 * THE badge: every pill, tag and chip in the app is drawn by this, in a status tone through `StatusBadge` or in
 * a caller's own colours (an entity kind, a speaker). A page never pastes the classes (badgeShapes.test.ts).
 */
export function Badge({ label, colors, shape = 'pill', look = 'soft', icon, onClick, className = '', 'data-row-remove': rowRemove }: BadgeProps) {
  const content = (
    <>
      {icon && <span aria-hidden="true">{icon}</span>}
      {label}
    </>
  );
  const classes = `${badgeClass(shape)} ${className}`.trim();
  if (onClick)
    return (
      <button type="button" data-row-remove={rowRemove} className={`${classes} cursor-pointer text-left`} style={badgeStyle(colors, look)} onClick={onClick}>
        {content}
      </button>
    );
  return (
    <span className={classes} style={badgeStyle(colors, look)}>
      {content}
    </span>
  );
}

/**
 * The status dot: a 8 px circle in a colour (the mocks draw 7-8 px). With a `label` it is a mark a screen reader names
 * (`role="img"`); without one it is decoration beside text that already says the same thing.
 */
export function Dot({ color, label, className = '' }: { color: string; label?: string; className?: string }) {
  const classes = `inline-block size-2 flex-none rounded-full ${className}`.trim();
  if (label) return <span role="img" aria-label={label} className={classes} style={{ background: color }} />;
  return <span aria-hidden="true" className={classes} style={{ background: color }} />;
}

export function StatusBadge({
  tone,
  label,
  icon,
  variant = 'chip',
  shape = 'pill',
  look = 'soft',
  onClick,
  className,
}: {
  tone: StatusTone;
  label: string;
  icon?: ReactNode;
  variant?: 'chip' | 'dot' | 'icon';
  shape?: BadgeShape;
  look?: BadgeLook;
  onClick?: () => void;
  className?: string;
}) {
  const colors = TONE_STYLE[tone];

  // The dense-list dot: a mark, not text, so the label is its accessible name via `role="img"` rather than
  // visible content - a screen reader hears the label; a sighted user gets the colour only, by design. `text` already
  // clears 4.5:1, which clears the 3:1 a mark needs, so the dot needs no colour of its own.
  if (variant === 'dot') return <Dot color={colors.text} label={label} className={className} />;

  // The compact status: an icon in the tone's colour with the words in a tooltip, for a row that needs its width for text (a Chapter links
  // row, #3274). Focusable so the words reach a keyboard too; a screen reader hears them as the image's name. Needs `icon`.
  if (variant === 'icon')
    return (
      <TooltipTarget text={label}>
        <span role="img" aria-label={label} tabIndex={0} className={`inline-flex flex-none ${className ?? ''}`.trim()} style={{ color: colors.text }}>
          {icon}
        </span>
      </TooltipTarget>
    );

  return <Badge label={label} colors={colors} shape={shape} look={look} icon={icon} onClick={onClick} className={className} />;
}
