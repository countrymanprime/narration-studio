import { useId, type ReactNode } from 'react';
import type { PickupItem } from '../../../api/contracts/pickups';
import type { Measured } from '../../../api/schemas/base';
import { useOverlay } from '../../../overlay/OverlayProvider';
import { Button } from '../../primitives/Button';
import { IconButton } from '../../primitives/IconButton';
import { Panel } from '../../primitives/Panel';
import { AddMarkersButton } from '../../engine/AddMarkers';
import { Skeleton } from '../../primitives/Skeleton';
import { TooltipTarget } from '../../primitives/Tooltip';
import { formatCount } from '../../../plural';
import { NOT_MEASURED, sessionMinutes } from '../../production/measured/measured.selectors';
import { pickupScript, sessionPickups, type ChapterRef } from './pickupRows';

/** What the DAW's capability setup says about one thing the panel does (`useCapability('markers')`): whether it can, and the host's sentence when it cannot. */
export type Gate = { available: boolean; message?: string };

/**
 * The "Pickup session" side panel (mock): how many open, included lines the next Booth session takes, about how long that is (only from a
 * sourced figure), open them in the Booth, add them as markers in the DAW, or copy the pickup script.
 */
export function SessionPanel({
  pickups,
  chapters,
  seconds,
  unreadable = false,
  loading = false,
  dawName,
  markers,
  onOpenInBooth,
  onMarkersAdded,
  emptyChapter,
}: {
  /** The chapter in view, when it has no lines and other chapters do: an empty session then says it is this chapter's. */
  emptyChapter?: string;
  /** The pickups in view; the session is the open ones among them that are not left out. */
  pickups: readonly PickupItem[];
  chapters: readonly ChapterRef[];
  /** The recording time those lines take, from the measurements, or the reason there is none. */
  seconds: Measured<number>;
  /** The list could not be read: the session is unknown, not empty. */
  unreadable?: boolean;
  /** The list is still being read for the first time: the session is unknown, not empty, so the figures are blocks. The table's own region announces the read. */
  loading?: boolean;
  /** The DAW's name for the marker icon's tip. */
  dawName: string;
  markers: Gate;
  onOpenInBooth: (pickups: PickupItem[]) => void;
  /** The markers were written: the page reads its list again, which the DAW's markers decide. The button itself makes the call (`AddMarkersButton`). */
  onMarkersAdded: () => void;
}) {
  const overlay = useOverlay();
  const picked = sessionPickups(pickups);
  const minutes = sessionMinutes(seconds);
  const count = picked.length;
  /* The count is known once the list is read; until then the buttons name no number (R3PK-3, XPK-15). */
  const known = !loading && !unreadable;

  /* Why the session is empty, said for what is true: nothing listed, nothing readable, all recorded, or all left out. */
  const showEmptyReason = count === 0 && !loading;
  const emptyReason = unreadable
    ? 'The list could not be read, so the session is not known yet.'
    : pickups.length === 0
      ? emptyChapter
        ? `No pickups in ${emptyChapter}.`
        : 'There are no pickups to include yet.'
      : pickups.every((pickup) => pickup.done)
        ? 'Every line in view is recorded.'
        : 'No lines in the session: tick a line to include it.';
  /* A button that is off stays focusable and names its reason, so the keyboard reaches the why as well as the sighted. */
  const emptyId = useId();

  const copy = async () => {
    if (picked.length === 0) {
      overlay.toast(unreadable ? 'The list could not be read, so there is nothing to copy yet.' : 'No lines in the session to copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(pickupScript(picked, chapters));
      overlay.toast('Copied.');
    } catch {
      overlay.toast('The script could not be copied: this window may not allow the clipboard. Try again after clicking in the page.', { tone: 'error' });
    }
  };

  return (
    <Panel
      title="Pickup session"
      band
      actions={<IconButton action="copy" label="Copy the pickup script" onClick={() => void copy()} />}
      className="min-w-0 min-[1180px]:sticky min-[1180px]:top-0 min-[1180px]:h-full min-[1180px]:max-h-[var(--page-area-height)]"
    >
      {/* Above the list (600 to 1179 px) the same parts run along one row; narrower, they stack. */}
      <div
        className="flex flex-col gap-3 min-[600px]:max-[1180px]:flex-row min-[600px]:max-[1180px]:flex-wrap min-[600px]:max-[1180px]:items-center min-[600px]:max-[1180px]:gap-x-6"
        aria-busy={loading || undefined}
      >
        <SessionRow label="Lines">
          {loading ? <Skeleton className="w-10" /> : unreadable ? <Said>not known</Said> : <Figure>{formatCount(count)}</Figure>}
        </SessionRow>
        {/* In the band the value keeps the longest reading's width, so the row wraps at the same window width with lines and without. */}
        <SessionRow label="Length" valueClass="min-[600px]:max-[1180px]:min-w-[8.5rem]">
          {loading ? (
            <Skeleton className="w-14" />
          ) : !known || count === 0 ? (
            <Said>{count === 0 && known ? 'no lines' : NOT_MEASURED}</Said>
          ) : minutes.ok ? (
            <Figure>about {formatCount(minutes.value)} min</Figure>
          ) : (
            <TooltipTarget text={minutes.reason}>
              <Said>{NOT_MEASURED}</Said>
            </TooltipTarget>
          )}
        </SessionRow>
        {/* The hint on "not measured yet" opens under the mouse only, so its reason is in the page for a screen reader too. */}
        {known && count > 0 && !minutes.ok && <p className="sr-only">Length not measured: {minutes.reason}</p>}
        {/* The Booth button and the markers button share a row (XPK-4). An empty session's Booth button is outlined, not a faded fill,
            so its label keeps its contrast (R3PK-3). */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <Button
            variant={count === 0 ? 'secondary' : 'primary'}
            data-pickup-session-open=""
            aria-disabled={count === 0 || undefined}
            aria-describedby={showEmptyReason ? emptyId : undefined}
            disabledReason={showEmptyReason ? emptyReason : ''}
            onClick={() => count > 0 && onOpenInBooth(picked)}
          >
            {known ? `Open ${formatCount(count)} in Booth` : 'Open in Booth'}
          </Button>
          <AddMarkersButton
            target={{ kind: 'pickups', pickups: picked }}
            gate={markers}
            reason={!known ? 'The list could not be read, so there is nothing to add yet.' : count === 0 ? emptyReason : undefined}
            dawName={dawName}
            countKnown={known}
            describedBy={showEmptyReason && markers.available ? emptyId : undefined}
            onDone={onMarkersAdded}
          />
        </div>
        {/* Above the list (below 1180 px) the reason is on the two buttons only: a line that comes and goes would push the chapter arrows from under the
            narrator's next click (#4645).
            `text-pretty`: a note never ends on one word alone (R3PK-6). */}
        {showEmptyReason && (
          <p id={emptyId} className="text-[0.8125rem] text-pretty text-[var(--text-muted)] max-[1180px]:hidden">
            {emptyReason}
          </p>
        )}
      </div>
    </Panel>
  );
}

/** A label and its value on one line, the value at the right. */
function SessionRow({ label, valueClass, children }: { label: string; valueClass?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span>{label}</span>
      {valueClass ? <span className={valueClass}>{children}</span> : children}
    </div>
  );
}

/** A number: bold mono, as the mock draws it. */
function Figure({ children }: { children: ReactNode }) {
  return <b className="font-['IBM_Plex_Mono',ui-monospace,monospace]">{children}</b>;
}

/** A status in words ("not measured yet", "not known"): muted and regular, so it does not shout like a number (XPK-14). */
function Said({ children }: { children: ReactNode }) {
  return <span className="text-[var(--text-muted)]">{children}</span>;
}
