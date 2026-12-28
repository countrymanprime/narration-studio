import { useCallback, useEffect, useRef, useState } from 'react';
import { notifyCleanupChanged } from '../cleanup/cleanupChanged';
import type { DawBackup, DawCapabilities, DawResult } from '../../../api/contracts/daw';
import { useOwnToasts } from '../../../hooks/useErrorToast';
import { overlay } from '../../../overlay/overlayService';
import { retryAction } from '../../primitives/Toast';
import type { DawClient } from '../../../ports/daw';
import { usePort } from '../../../ports/usePort';
import type { Command, Journal } from '../../../studio/journal/createJournal';
import { restoredText } from './backupsText';
import { useDawCapabilities } from '../../../hooks/useDawCapabilities';
import { isolatedIfRtl } from '../../../visibleText';

/** Whether the DAW can back up and restore now, and its own sentence when it cannot. */
export type BackupsGate = { ok: true } | { ok: false; reason: string };

function gateOf(caps: DawCapabilities | null): BackupsGate {
  const support = caps?.capabilities['backups'];
  if (support?.available) return { ok: true };
  return { ok: false, reason: support?.message ?? '' };
}

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const failed = (e: unknown): DawResult => ({ ok: false, changed: false, message: why(e), undoSteps: 0, refused: why(e) });

/**
 * Puts a backup's audio back in the DAW as one history entry. The DAW makes it one undo step of its own; the app cannot take it back (the
 * undo-inverse table, row 1), so the entry has no inverse and says where to undo it. A refusal journals nothing.
 */
function restoreCommand(daw: Pick<DawClient, 'restoreBackup'>, backup: DawBackup, dawName: string): Command<DawResult> {
  return {
    // The whole backup label is isolated left to right: the host kept it plain (no isolate marks), so a chain name in it could otherwise reorder this sentence.
    label: `Put back ${isolatedIfRtl(backup.label ?? 'a backup', 'ltr')}`,
    touches: [`daw/backups/${backup.id}`],
    daw: true,
    async run() {
      const res = await daw.restoreBackup(backup.id).catch(failed);
      if (!res.ok) return { ok: false, refusal: { code: res.code ?? 'daw_refused', reason: res.refused ?? res.message } };
      return { ok: true, value: res };
    },
    notUndoableReason: `Undo it in ${dawName}.`,
  };
}

export interface BackupsState {
  /** This chapter's backups, newest first. */
  list: readonly DawBackup[];
  gate: BackupsGate;
  /** Backups the DAW refused to put back because it no longer holds them. */
  missing: ReadonlySet<string>;
  restore: (id: string) => Promise<void>;
  /** Reads the table again, for after the host pruned it. */
  reload: () => void;
  /** Reads a table that was never read, and settles once it has answered; absent once it has been, or while the first read is out. */
  reread?: () => Promise<void>;
}

/**
 * The chapter's backups from the DAW's table, and Restore. Reading the table never prunes it: the host drops the backups older than the
 * retention setting, with their clones, when the project opens and when a shorter retention is saved (reload reads the table again then).
 */
export function useBackups(journal: Pick<Journal, 'act'>, chapterId: string): BackupsState {
  const daw = usePort('daw');
  const { caps } = useDawCapabilities();
  const [rows, setRows] = useState<readonly DawBackup[]>([]);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [version, setVersion] = useState(0);
  const ownToasts = useOwnToasts();
  // Whether a read has ever answered, and whether one failed before any did.
  const read = useRef(false);
  const [unread, setUnread] = useState(false);
  // Only the newest read's answer counts.
  const reads = useRef(0);

  const load = useCallback((): Promise<void> => {
    const mine = ++reads.current;
    return daw.backups().then(
      (all) => {
        if (mine !== reads.current) return;
        setRows(all.filter((b) => b.chapterId === chapterId));
        overlay.dismissTopic(ownToasts.topic);
        const first = !read.current;
        read.current = true;
        setUnread(false);
        // The tab's count was read apart: it reads again with this one.
        if (first) notifyCleanupChanged();
      },
      (e) => {
        if (mine !== reads.current || !ownToasts.alive.current) return;
        setUnread(!read.current);
        // Reading the table changes nothing, so Retry reads it again (issue #2919).
        overlay.toast(`The backups could not be read: ${why(e)}`, { tone: 'error', topic: ownToasts.topic, action: retryAction(() => void load()) });
      },
    );
  }, [daw, chapterId, ownToasts]);
  useEffect(() => {
    void load();
  }, [load, version]);

  const gate = gateOf(caps);
  const dawName = caps?.daw ?? 'the DAW';

  const restore = useCallback(
    async (id: string) => {
      const backup = rows.find((b) => b.id === id);
      if (!backup) return;
      const done = await journal.act(restoreCommand(daw, backup, dawName));
      if (done.ok) {
        overlay.toast(restoredText(done.value.value.message, dawName));
      } else {
        // A DAW that did not answer in time may still have put it back, so that is not said, nor the backup marked as gone.
        const unknown = done.refusal.code === 'unconfirmed';
        const what = unknown ? 'It is not known whether the backup was put back' : 'The backup was not put back';
        overlay.toast(`${what}: ${done.refusal.reason}`, { tone: 'error' });
        if (gate.ok && !unknown) setMissing((m) => new Set(m).add(id));
      }
      setVersion((v) => v + 1);
    },
    [daw, journal, rows, dawName, gate.ok],
  );

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  return { list: rows, gate, missing, restore, reload, reread: unread ? load : undefined };
}
