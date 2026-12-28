import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { describeApiError } from '../../api/errorMessage';
import { formatCount, plural, pluralWord } from '../../plural';
import { usePort } from '../../ports/usePort';
import type { GuideEntity } from '../../types';
import { Button } from '../primitives/Button';
import { ConfirmDialog } from '../primitives/ConfirmDialog';
import { IconButton } from '../primitives/IconButton';
import type { Notify } from '../primitives/Toast';
import { entryRowElement } from './entryRowElement';
import type { EntrySelection } from './useEntrySelection';
import { useSameQuestion } from '../../hooks/useSameQuestion';
import { useRequestOut } from '../../hooks/useRequestOut';

/**
 * Deleting the ticked entries of the Story Bible's list in one step (#3662), for when an import pulls in junk. Returns the bar that takes the table's header row while any entry is
 * ticked, and the confirmation it opens. The host has one delete, so this asks it once per entry, one after the other, and reads the list once at the end: a failure part way
 * leaves the entries before it deleted and says how many went and why the first failure did. A locked entry is never asked for (the host refuses it); the question says how many are kept.
 */
/** A bulk delete still out: it holds every entry it has not reached yet, too. */
const BULK = 'entry-delete-bulk';

export function useBulkDelete({
  entries,
  selection,
  openId,
  reload,
  notify,
  guarded,
}: {
  /** The entries as the list draws them. */
  entries: readonly GuideEntity[];
  selection: EntrySelection;
  /** The entry open beside the list: deleting it with unsaved changes in it asks about them first. */
  openId?: string;
  reload: () => Promise<void>;
  notify: Notify;
  guarded: (action: () => void) => void;
}): { bar: ReactNode; dialog: ReactNode } {
  const storyBible = usePort('storyBible');
  const [asking, setAsking] = useState(false);
  // Which question is up, and which one's deletion is out: a question closed while it ran leaves it running (#4913).
  const [question, setQuestion] = useState(0);
  const [sentBy, setSentBy] = useState<number>();
  const byId = useMemo(() => new Map(entries.map((entry) => [entry.id, entry])), [entries]);
  const ticked = useMemo(() => selection.ids.flatMap((id) => byId.get(id) ?? []), [selection.ids, byId]);
  const targets = useMemo(() => ticked.filter((entry) => !entry.locked), [ticked]);
  const kept = ticked.length - targets.length;

  const sameQuestion = useSameQuestion(asking);
  const requests = useRequestOut(storyBible);
  const ask = () => {
    setQuestion((current) => current + 1);
    setAsking(true);
  };
  // The question is dropped when nothing is ticked any more, so the next tick does not bring it back unasked.
  const anyTicked = ticked.length > 0;
  useEffect(() => {
    if (!anyTicked) setAsking(false);
  }, [anyTicked]);
  // Deleting the open entry with unsaved changes in it asks about them only once the delete itself is confirmed, so Cancel on either question keeps the edit.
  const confirm = () => {
    if (openId !== undefined && targets.some((entry) => entry.id === openId)) {
      setAsking(false);
      guarded(() => void run());
    } else void run();
  };
  const run = () => requests.during(BULK, deleteTargets);
  const deleteTargets = async () => {
    const stillAsked = sameQuestion();
    setSentBy(question);
    let done = 0;
    let failed = 0;
    let why: string | undefined;
    for (const entry of targets) {
      try {
        await requests.during(`entry-delete:${entry.id}`, () => storyBible.guideDelete(entry.id));
        done += 1;
      } catch (error) {
        failed += 1;
        why ??= describeApiError(error);
      }
    }
    try {
      await reload();
    } finally {
      setSentBy(undefined);
      // Left while it ran: the ticks may be new ones, and another question may be up.
      if (stillAsked()) {
        selection.clear();
        setAsking(false);
      }
    }
    if (failed === 0) notify(`Deleted ${plural(done, 'entry', 'entries')}.`);
    else notify(`Deleted ${formatCount(done)} of ${plural(targets.length, 'entry', 'entries')}; ${formatCount(failed)} could not be deleted: ${why}`, 'error');
  };

  // A delete sent before this question was asked, by an entry's own button or an earlier bulk delete, holds it. It only lifts when that ends: what
  // was sent is not what this question asks, so the question stays to be answered (with nothing left ticked it goes, above).
  const held = asking && sentBy !== question ? [BULK, ...targets.map((entry) => `entry-delete:${entry.id}`)].filter(requests.isOut) : [];

  if (ticked.length === 0) return { bar: null, dialog: null };
  const bar = (
    <div className="flex min-w-0 items-center justify-center gap-1 normal-case">
      <span className="shrink-0 whitespace-nowrap text-[var(--text)]">
        {formatCount(ticked.length)}
        <span className="@max-sm:sr-only"> selected</span>
      </span>
      <Button
        variant="danger"
        size="sm"
        className="shrink-0 whitespace-nowrap"
        disabledReason={targets.length === 0 ? 'Every ticked entry is locked. Unlock an entry to delete it.' : undefined}
        onClick={ask}
      >
        Delete {plural(targets.length === 0 ? ticked.length : targets.length, 'entry', 'entries')}
      </Button>
      <IconButton action="clearSelection" label="Clear the selection" size="sm" onClick={selection.clear} />
    </div>
  );
  const dialog = asking ? (
    <ConfirmDialog
      title={`Delete ${plural(targets.length, 'entry', 'entries')}`}
      body={`Delete the ${plural(targets.length, 'entry', 'entries')} you ticked, with ${targets.length === 1 ? 'its' : 'their'} aliases, evidence, and relationships? This cannot be undone.${
        kept > 0 ? ` ${plural(kept, 'locked entry', 'locked entries')} ${pluralWord(kept, 'is', 'are')} kept.` : ''
      }`}
      confirmLabel={`Delete ${plural(targets.length, 'entry', 'entries')}`}
      confirmVariant="danger"
      pending={sentBy === question}
      blocked={held.length > 0 ? 'Another deletion is still running.' : ''}
      confirm={confirm}
      cancel={() => setAsking(false)}
      returnFocus={() => (openId ? entryRowElement(openId) : null)}
    />
  ) : null;
  return { bar, dialog };
}
