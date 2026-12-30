import { useRef } from 'react';
import { CheckRecordingsButton } from '../../recordingcheck/CheckRecordingsButton';
import { Panel } from '../../primitives/Panel';
import { Icon } from '../../primitives/Icon';
import { Skeleton } from '../../primitives/Skeleton';
import { CHEVRON_CLASS, ChapterNames } from '../ChapterNames';
import { useKeepFocusInside } from '../../../hooks/useKeepFocusInside';
import type { CheckCounts } from './overviewFigures';

type Props = {
  counts: CheckCounts;
  /** A chapter id's name for the lists. */
  nameOf: (chapterId: string) => string;
  /** The checks are not answered yet: no count is claimed. */
  reading?: boolean;
};

/** A state's label and count, as This week's figures read. A state with chapters is the button that lists them; with none it is plain text. */
function Row({
  label,
  ids,
  nameOf,
  warn,
  reading,
}: {
  label: string;
  ids: readonly string[];
  nameOf: (id: string) => string;
  warn?: boolean;
  reading?: boolean;
}) {
  const count = (
    <b className="font-mono" style={ids.length && warn ? { color: 'var(--warn-text)' } : undefined}>
      {reading ? (
        // Over an unseen digit, so the row keeps its line height and baseline and nothing moves when the count arrives.
        <span className="relative inline-block">
          <span className="invisible" aria-hidden="true">
            0
          </span>
          <Skeleton className="absolute inset-x-0 top-1/2 h-3! w-4 -translate-y-1/2" />
          <span className="sr-only">Reading…</span>
        </span>
      ) : (
        ids.length
      )}
    </b>
  );
  if (ids.length) return <ChapterNames label={label} value={count} names={ids.map(nameOf)} listLabel={`${label} chapters`} />;
  return (
    <div className="flex items-baseline justify-between gap-3 text-[0.875rem]">
      <span>{label}</span>
      <span className="flex items-baseline gap-1.5">
        {count}
        {/* The chevron's room, so the counts line up down the card. */}
        <span className={`invisible ${CHEVRON_CLASS}`}>
          <Icon name="openMenu" />
        </span>
      </span>
    </div>
  );
}

/** "Recording check": how many narration chapters are checked as of the last save, out of date, or never checked; the icon starts the check. */
export function CheckCountsCard({ counts, nameOf, reading = false }: Props) {
  const needs = reading ? [] : [...counts.stale, ...counts.never];
  // A check running in the background empties a state, and its button with it.
  const card = useRef<HTMLDivElement>(null);
  // A narrator who scrolled away stays there when the card takes the keyboard back.
  useKeepFocusInside(card, { preventScroll: true });
  const reason = reading ? 'Reading the recording checks…' : needs.length ? undefined : 'Every chapter is checked as of the last save';
  return (
    <Panel
      title="Recording check"
      className="min-w-0"
      // The one Check recordings (#2833), an icon button here for want of room: its DAW gate is shared, the card's own reason is that nothing needs checking.
      actions={<CheckRecordingsButton variant="icon" chapterIds={needs} reason={reason} />}
    >
      <div ref={card} tabIndex={-1} className="flex flex-col gap-2">
        <Row label="Checked, as of last save" ids={reading ? [] : counts.current} reading={reading} nameOf={nameOf} />
        <Row label="Out of date" ids={reading ? [] : counts.stale} reading={reading} nameOf={nameOf} warn />
        <Row label="Not checked yet" ids={reading ? [] : counts.never} reading={reading} nameOf={nameOf} />
      </div>
    </Panel>
  );
}
