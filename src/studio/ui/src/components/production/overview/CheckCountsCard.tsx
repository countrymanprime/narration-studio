import { CheckRecordingsButton } from '../../recordingcheck/CheckRecordingsButton';
import { Panel } from '../../primitives/Panel';
import { ChapterNames } from '../ChapterNames';
import type { CheckCounts } from './overviewFigures';

type Props = {
  counts: CheckCounts;
  /** A chapter id's name for the lists. */
  nameOf: (chapterId: string) => string;
};

function Row({ label, ids, nameOf, warn }: { label: string; ids: readonly string[]; nameOf: (id: string) => string; warn?: boolean }) {
  return (
    <ChapterNames
      title={label}
      summary={
        <b className="font-mono text-[0.875rem] text-[var(--text)]" style={ids.length && warn ? { color: 'var(--warn-text)' } : undefined}>
          {ids.length}
        </b>
      }
      names={ids.map(nameOf)}
      listLabel={`${label} chapters`}
    />
  );
}

/** "Recording check": how many narration chapters are checked as of the last save, out of date, or never checked; the icon starts the check. */
export function CheckCountsCard({ counts, nameOf }: Props) {
  const needs = [...counts.stale, ...counts.never];
  const reason = needs.length ? undefined : 'Every chapter is checked as of the last save';
  return (
    <Panel
      title="Recording check"
      className="min-w-0"
      // The one Check recordings (#2833), an icon button here for want of room: its DAW gate is shared, the card's own reason is that nothing needs checking.
      actions={<CheckRecordingsButton variant="icon" chapterIds={needs} reason={reason} />}
    >
      <div className="flex flex-col gap-1">
        <Row label="Checked, as of last save" ids={counts.current} nameOf={nameOf} />
        <Row label="Out of date" ids={counts.stale} nameOf={nameOf} warn />
        <Row label="Not checked yet" ids={counts.never} nameOf={nameOf} />
      </div>
    </Panel>
  );
}
