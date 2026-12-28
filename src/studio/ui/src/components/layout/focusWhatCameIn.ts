import { askFocus } from '../../hooks/focusIsLost';

const CONTROLS = 'a[href], button, input, select, textarea, [tabindex]';
/** A part of a card whose controls all act (a second Enter would): it takes the keyboard itself. */
const RESTS = '[data-after-retry][tabindex]';
const usable = (scope: ParentNode): HTMLElement[] =>
  scope instanceof HTMLElement && scope.matches(RESTS)
    ? [scope]
    : [...scope.querySelectorAll<HTMLElement>(CONTROLS)].filter(
        (el) => el.tabIndex >= 0 && !el.matches(':disabled, [aria-disabled="true"]') && !el.closest('[inert]'),
      );

/**
 * A `ref` for a Retry that goes once its read answers. If it still has focus then, focus moves to the first control that came in beside its
 * `UnreadLine` (`fromStart`: the first control there, come in or not), or, for a Retry in a card's title, to the first control of the part of the card (or
 * dialog) that `within` names. Without one: the Settings row's "?", the row, the page. As `keepFocusOnRemoval` does, it acts on removal and not on the press, so
 * a failed read leaves focus on the button.
 */
export function focusWhatCameIn({
  fromStart = false,
  within,
  otherwise,
}: {
  fromStart?: boolean;
  within?: string;
  /** Where the keyboard goes when nothing came in, in place of the row and the page: a drawer is not the page. */
  otherwise?: () => HTMLElement | null;
}) {
  return (button: HTMLButtonElement | null) => {
    if (!button) return undefined;
    return () => {
      if (document.activeElement !== button) return;
      const scope = within ? button.closest('section, [role="dialog"]') : button.closest('[data-unread-line]')?.parentElement;
      const row = button.closest<HTMLElement>('[data-row]');
      const page = button.closest<HTMLElement>('[role="dialog"], main');
      // The line's box may be a wrapper that goes with it, so what stays is looked for up to the page, and what was already there is not new.
      const boxes: Element[] = [];
      for (let box = scope; box && box !== page?.parentElement; box = box.parentElement) boxes.push(box);
      const before = new Set(scope && !within && !fromStart ? usable(page ?? scope) : []);
      const ask = askFocus();
      // After the whole commit: what replaces the line is not in the page yet.
      queueMicrotask(() => {
        ask.give(() => {
          const part = within ? scope?.querySelector(within) : boxes.find((box) => box.isConnected);
          // Never a button that starts something (`data-starts`): a second Enter would start it (#4963).
          const came = part?.isConnected ? usable(part).find((el) => !before.has(el) && !el.closest('[data-starts]')) : undefined;
          return came ?? otherwise?.() ?? row?.querySelector<HTMLElement>('[data-help-button]') ?? row ?? page;
        });
        ask.cancel();
      });
    };
  };
}
