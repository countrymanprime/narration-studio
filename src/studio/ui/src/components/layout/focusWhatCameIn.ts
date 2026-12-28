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
export function focusWhatCameIn({ fromStart = false, within }: { fromStart?: boolean; within?: string }) {
  return (button: HTMLButtonElement | null) => {
    if (!button) return undefined;
    return () => {
      if (document.activeElement !== button) return;
      const scope = within ? button.closest('section, [role="dialog"]') : button.closest('[data-unread-line]')?.parentElement;
      const row = button.closest<HTMLElement>('[data-row]');
      const page = button.closest<HTMLElement>('[role="dialog"], main');
      const before = new Set(scope && !within && !fromStart ? usable(scope) : []);
      const ask = askFocus();
      // After the whole commit: what replaces the line is not in the page yet.
      queueMicrotask(() => {
        ask.give(() => {
          const part = within ? scope?.querySelector(within) : scope;
          const came = part?.isConnected ? usable(part).find((el) => !before.has(el)) : undefined;
          return came ?? row?.querySelector<HTMLElement>('[data-help-button]') ?? row ?? page;
        });
        ask.cancel();
      });
    };
  };
}
