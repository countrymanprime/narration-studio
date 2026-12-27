import { useState } from 'react';
import { askFocus } from '../../hooks/focusIsLost';
import { IconButton } from '../primitives/IconButton';

const CONTROLS = 'a[href], button, input, select, textarea, [tabindex]';
const usable = (scope: ParentNode): HTMLElement[] =>
  [...scope.querySelectorAll<HTMLElement>(CONTROLS)].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled, [aria-disabled="true"]') && !el.closest('[inert]'),
  );

/**
 * A `ref` for the line's Retry, which goes with the line once the read answers. If it still has focus then, focus moves to the first
 * control that came in (`fromStart`: the first control beside the line, come in or not), else the Settings row's "?", the row, the page.
 * As `keepFocusOnRemoval` does, it acts on removal and not on the press, so a failed read leaves focus on the button.
 */
function focusWhatCameIn(fromStart: boolean) {
  return (button: HTMLButtonElement | null) => {
    if (!button) return undefined;
    return () => {
      if (document.activeElement !== button) return;
      const scope = button.closest('[data-unread-line]')?.parentElement;
      const row = button.closest<HTMLElement>('[data-row]');
      const page = button.closest<HTMLElement>('[role="dialog"], main');
      const before = new Set(scope ? usable(scope) : []);
      const ask = askFocus();
      // After the whole commit: what replaces the line is not in the page yet.
      queueMicrotask(() => {
        ask.give(() => {
          const came = scope?.isConnected ? usable(scope).find((el) => fromStart || !before.has(el)) : undefined;
          return came ?? row?.querySelector<HTMLElement>('[data-help-button]') ?? row ?? page;
        });
        ask.cancel();
      });
    };
  };
}

/**
 * The line of a part of a page that has nothing to show: still reading, or the read failed and Retry reads again. The failure itself is
 * the caller's toast. It is as tall as the Retry whether that is there or not, so a failed read moves nothing.
 */
export function UnreadLine({
  failed,
  reading,
  unread,
  retry,
  fromStart = false,
}: {
  failed: boolean;
  /** What the line says while the read is out. */
  reading: string;
  /** What it says once the read failed. */
  unread: string;
  /** Reads again; the Retry is busy until it settles. */
  retry: () => Promise<unknown>;
  /** After the read, focus the first control beside the line even if it was there already. */
  fromStart?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [ref] = useState(() => focusWhatCameIn(fromStart));
  // A caller may clear its failure while it reads again: the line keeps its Retry, busy, so the keyboard stays on it.
  const shown = failed || busy;
  return (
    <div data-unread-line className="flex min-h-8 items-center gap-2">
      <span role="status" className="text-[0.8125rem] text-[var(--text-muted)]">
        {shown ? unread : reading}
      </span>
      {shown && (
        <IconButton
          ref={ref}
          action="retry"
          size="sm"
          pending={busy}
          onClick={() => {
            setBusy(true);
            void Promise.resolve(retry()).finally(() => setBusy(false));
          }}
        />
      )}
    </div>
  );
}
