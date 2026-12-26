import type { ReactNode } from 'react';
import { Popover } from '../primitives/Popover';
import { Icon } from '../primitives/Icon';
import { HIT_AREA } from '../primitives/hitArea';
import { isSecondClick } from '../primitives/echoGuard';
import { hasVisibleText, isolatedIfRtl } from '../../visibleText';
import { UNTITLED_CHAPTER } from '../../chapterHeading';

export const CHEVRON_CLASS = 'flex-none self-center text-[0.625rem] text-[var(--text-muted)]';

/**
 * Chapters as a button that opens their names over the page, one to a line (Next up's Pickup session row and Recording check).
 * Opened by a press only, so nothing on the page moves and a screen reader hears the list; Escape gives the focus back to the button.
 * With a `label` the button is the whole row, the label on the left and `value` on the right; without one it is `value` in its line.
 */
export function ChapterNames({ label, value, names, listLabel }: { label?: string; value: ReactNode; names: readonly string[]; listLabel: string }) {
  return (
    <Popover
      label={listLabel}
      side="left"
      align="start"
      sideOffset={8}
      compact
      fitToWindow
      trigger={
        // native-control-ok: a list row (label left, figure right) or a word in a line of text, which Button's padded uppercase chrome cannot draw.
        <button
          type="button"
          // The second click of a double click would close what the first opened.
          onClick={(event) => {
            if (isSecondClick(event)) (event as typeof event & { preventBaseUIHandler: () => void }).preventBaseUIHandler();
          }}
          className={`${HIT_AREA} cursor-pointer rounded-sm text-left hover:bg-[var(--surface-2)] ${
            label
              ? 'flex w-full items-baseline justify-between gap-3 text-[0.875rem]'
              : 'inline-flex items-baseline gap-1.5 self-start font-semibold text-[var(--text)]'
          }`}
        >
          {label && <span>{label}</span>}
          {/* The space is only for the button's name: a flex row drops it from the layout. */}
          {label && ' '}
          <span className="flex items-baseline gap-1.5">
            {value}
            <span className={CHEVRON_CLASS}>
              <Icon name="openMenu" />
            </span>
          </span>
        </button>
      }
    >
      {/* A scrolling list is a tab stop, so the keyboard can read all of it. */}
      <ul aria-label={listLabel} tabIndex={0} className="m-0 max-h-40 list-none overflow-y-auto p-0 text-[0.8125rem]">
        {names.map((name, at) => (
          <li key={at} className="[overflow-wrap:anywhere]">
            {isolatedIfRtl(hasVisibleText(name) ? name.trim() : UNTITLED_CHAPTER)}
          </li>
        ))}
      </ul>
    </Popover>
  );
}
