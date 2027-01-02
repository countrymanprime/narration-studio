import { useState } from 'react';
import { focusWhatCameIn } from './focusWhatCameIn';
import { IconButton } from '../primitives/IconButton';
import { useBusyUntilAnswered } from './useBusyUntilAnswered';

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
  otherwise,
  busy: readingElsewhere = false,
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
  /** Where the keyboard goes when the read brought in no control. */
  otherwise?: () => HTMLElement | null;
  /** A read the line did not ask for is out (the app's own): the Retry shows it. */
  busy?: boolean;
}) {
  const { busy, run } = useBusyUntilAnswered(retry);
  const [ref] = useState(() => focusWhatCameIn({ fromStart, otherwise }));
  // A caller may clear its failure while it reads again: the line keeps its Retry, busy, so the keyboard stays on it.
  const shown = failed || busy;
  return (
    <div data-unread-line className="flex min-h-8 items-center gap-2">
      <span role="status" className="text-[0.8125rem] text-[var(--text-muted)]">
        {shown ? unread : reading}
      </span>
      {shown && <IconButton ref={ref} action="retry" size="sm" pending={busy || readingElsewhere} onClick={run} />}
    </div>
  );
}
