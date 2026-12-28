import type { DawBackup } from '../../../api/contracts/daw';
import { UnreadLine } from '../../layout/UnreadLine';
import { drawerTab } from '../drawer/focusDrawerTab';
import { IconButton } from '../../primitives/IconButton';
import { StatusBadge } from '../../primitives/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../primitives/Table';
import { clockRangeShown } from '../../../clock';
import { BACKUPS_TEXT, dayOf, putBackOn } from './backupsText';
import type { BackupsGate } from './useBackups';

/** The box in the list's place while it has no row, one height whether the table is empty or was not read, so the settings below stay. */
const NOTHING_LISTED = 'flex min-h-[5.875rem] flex-col items-center justify-center rounded-[var(--radius-card)] border border-[var(--border)] px-3 text-center';

function Status({ backup, missing }: { backup: DawBackup; missing: boolean }) {
  if (missing) return <StatusBadge tone="danger" label={BACKUPS_TEXT.missing} />;
  if (backup.restored) return <StatusBadge tone="success" label={putBackOn(dayOf(backup.restored))} />;
  return <StatusBadge tone="neutral" label={BACKUPS_TEXT.kept} />;
}

/** The audio cloned before punches and edits in this chapter, newest first: when, what for, the stretch it covers, and Put this back. */
export function BackupsList({
  list,
  gate,
  missing,
  selectedId,
  onSelect,
  onRestore,
  reread,
}: {
  list: readonly DawBackup[];
  gate: BackupsGate;
  missing: ReadonlySet<string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRestore: (id: string) => void;
  /** Set while the table could not be read: the list's place says so and reads again. */
  reread?: () => Promise<void>;
}) {
  if (reread) {
    return (
      <div data-backups-slot className={NOTHING_LISTED}>
        <UnreadLine failed reading="Reading the backups…" unread="The backups could not be read." retry={reread} otherwise={drawerTab} />
      </div>
    );
  }
  if (!list.length) {
    return (
      <div data-backups-slot className={NOTHING_LISTED}>
        <h3 className="m-0 font-['Barlow_Condensed',sans-serif] text-xl font-semibold">{gate.ok ? BACKUPS_TEXT.none : gate.reason || BACKUPS_TEXT.off}</h3>
      </div>
    );
  }
  const reason = gate.ok ? undefined : gate.reason || BACKUPS_TEXT.off;
  return (
    <Table label="Backups of this chapter">
      <TableHead>
        <TableRow>
          <TableHeader>Made</TableHeader>
          <TableHeader>What</TableHeader>
          <TableHeader>Covers</TableHeader>
          <TableHeader>Status</TableHeader>
          <TableHeader hiddenLabel="Put back" />
        </TableRow>
      </TableHead>
      <TableBody>
        {list.map((b) => (
          <TableRow key={b.id} selected={b.id === selectedId} onActivate={() => onSelect(b.id)}>
            <TableCell numeric align="left">
              {dayOf(b.createdAt)}
            </TableCell>
            <TableCell>{b.label ?? ''}</TableCell>
            <TableCell numeric align="left">
              {clockRangeShown(b.start, b.end, { full: true })}
            </TableCell>
            <TableCell>
              <Status backup={b} missing={missing.has(b.id)} />
            </TableCell>
            <TableCell>
              <IconButton action="undo" label={BACKUPS_TEXT.restore} size="sm" data-bkrestore={b.id} disabledReason={reason} onClick={() => onRestore(b.id)} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
