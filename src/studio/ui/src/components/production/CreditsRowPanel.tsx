import { creditsFixAnchor } from '../../creditsFix';
import { Link } from 'react-router-dom';
import type { ChapterStatus } from '../../types';
import { STATUS_LABELS, STATUS_ORDER } from '../../chapterStatus';
import { CheckRecordingsButton } from '../recordingcheck/CheckRecordingsButton';
import { UnreadLine } from '../layout/UnreadLine';
import { HIT_AREA } from '../primitives/hitArea';
import { SectionLabel } from '../primitives/SectionLabel';
import { Select } from '../primitives/Select';
import { SlideOver } from '../primitives/SlideOver';
import type { CreditsRow } from '../credits/useCreditsRows';
import { addressPath } from '../../navigation/address';
import { clock } from '../../clock';
import { plural } from '../../plural';
import { destinationFor } from '../engine/destination';
import { useVoiceLayout } from '../engine/voiceLayout';

const MUTED = { color: 'var(--text-muted)' };

// Why a row has no Recorded length, in the panel's own words (mirrors productionFormat.ts's UNRECORDED, actual-
// 's reasons).
const unrecordedText = (reason: NonNullable<CreditsRow['recordedUnavailable']>, noun: string): string =>
  ({
    unlinked: `No ${noun} linked yet`,
    multiple_tracks: `Linked to more than one ${noun}`,
    track_missing: `Linked ${noun} is missing`,
    no_project: 'No REAPER project open',
  })[reason];

// A single unresolved token reads as its own name; several as a count and list.
const unresolvedWarning = (unresolved: string[]): string | undefined => {
  if (unresolved.length === 0) return undefined;
  if (unresolved.length === 1) return `${unresolved[0]} not filled in`;
  return `${plural(unresolved.length, 'token')} not filled in: ${unresolved.join(', ')}`;
};

/**
 * An Opening or Closing credits row's slide-over on the Production board (a kind with no template has no row, so there is always one): its template, words and estimated length, the
 * tokens still to fill in, and its status. The credits are chapters of the board; this panel holds what only they have. Without a `row` (still being read,
 * or it could not be) it says so in their place, with the Retry (#3850).
 */
export function CreditsRowPanel({
  open,
  row,
  failed,
  retry,
  label,
  onStatus,
  onClose,
  returnFocus,
}: {
  open: boolean;
  row: CreditsRow | undefined;
  failed: boolean;
  retry: () => Promise<unknown>;
  label: string;
  onStatus: (status: ChapterStatus) => void;
  onClose: () => void;
  /** Where focus goes on close when what opened it is gone (the row menu's item): the chapter's row. */
  returnFocus?: () => HTMLElement | null;
}) {
  return (
    <SlideOver open={open} title={label} onClose={onClose} returnFocus={returnFocus}>
      <div className="space-y-4 text-sm">
        {row ? (
          <CreditsRowDetails row={row} label={label} onStatus={onStatus} onClose={onClose} />
        ) : (
          <UnreadLine failed={failed} reading="Reading the credits…" unread="The credits could not be read." retry={retry} />
        )}
      </div>
    </SlideOver>
  );
}

function CreditsRowDetails({
  row,
  label,
  onStatus,
  onClose,
}: {
  row: CreditsRow;
  label: string;
  onStatus: (status: ChapterStatus) => void;
  onClose: () => void;
}) {
  const noun = destinationFor(useVoiceLayout()).noun;
  const warning = unresolvedWarning(row.unresolved);
  return (
    <>
      <p>
        <span className="font-semibold">{row.template?.name}</span> · {(row.words ?? 0).toLocaleString()} words ·{' '}
        {/* "about 0:03" stays on one line (XPR1-25). */}
        <span className="whitespace-nowrap">about {clock(row.estimatedSeconds ?? 0)}</span>
      </p>
      {warning && (
        // The values are filled in on Settings' Credits section, so the warning says where (R3PR1-10).
        <p role="alert" style={{ color: 'var(--danger-text)' }}>
          {warning}.{' '}
          <Link className={`font-semibold underline ${HIT_AREA}`} to={addressPath({ page: 'settings', anchor: creditsFixAnchor(row.unresolved) })}>
            Fill in under Settings &gt; {creditsFixAnchor(row.unresolved) === 'narrator' ? 'Narrator name' : 'Credits'}
          </Link>
        </p>
      )}
      <div className="space-y-1.5">
        <SectionLabel as="div">Status</SectionLabel>
        <Select
          label={`${label} status`}
          value={row.status}
          options={STATUS_ORDER.map((status) => ({ value: status, label: STATUS_LABELS[status] }))}
          onChange={(value) => onStatus(value as ChapterStatus)}
        />
      </div>
      <p style={MUTED}>
        Recorded: {row.recordedSeconds === undefined ? unrecordedText(row.recordedUnavailable ?? 'unlinked', noun) : clock(row.recordedSeconds)}
      </p>
      {/* The two ways on, on one row and apart: a link beside the status select touched it (XPR1-25). The check stays offered with no
            track linked, because its refusal is where the row is linked to one. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <CheckRecordingsButton variant="icon" chapterIds={[`credits-${row.kind}`]} onOpen={onClose} />
        <Link className={`font-semibold underline ${HIT_AREA}`} to={addressPath({ page: 'script', credits: row.kind })}>
          Open in Script
        </Link>
      </div>
    </>
  );
}
