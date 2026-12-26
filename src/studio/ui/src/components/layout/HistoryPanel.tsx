import { useEffect, useId, useRef } from 'react';
import { JOURNAL_LIMIT, type Journal } from '../../studio/journal/createJournal';
import { useOverlay } from '../../overlay/OverlayProvider';
import { UNDO_REFUSED_TOPIC, type OverlayService } from '../../overlay/overlayService';
import { Button } from '../primitives/Button';
import { IconButton } from '../primitives/IconButton';
import { ECHO_WINDOW_MS, pressAgeMs } from '../primitives/echoGuard';
import { KeyChord } from '../primitives/KeyCap';
import { TooltipTarget } from '../primitives/Tooltip';
import { StatusBadge } from '../primitives/StatusBadge';
import { useRowRemoval } from '../../hooks/useRowRemoval';
import { useJournalEntries, type JournalRow } from './useJournalEntries';

type HistoryJournal = Pick<Journal, 'entries' | 'shown' | 'forget' | 'subscribe' | 'undo'>;

export const HISTORY_TITLE = 'Undo history';

/** Opens the panel as a slide-over titled "Undo history"; returns the close function. */
export function openHistoryPanel(
  overlay: OverlayService,
  journal: HistoryJournal,
  dawName: () => string,
  /** In the Booth, where the take keys win over a focused button and the drawer covers the footer that says so: the keys that press it. */
  pressFocused?: string[],
): () => void {
  return overlay.open({
    kind: 'slideOver',
    title: HISTORY_TITLE,
    render: () => <HistoryPanel journal={journal} dawName={dawName()} pressFocused={pressFocused} />,
  });
}

/**
 * The undo history (mock `history.tsx`): the journal's entries newest first, each with its label, a pill naming the DAW or
 * "App", and Undo. A row the journal would refuse shows the journal's own sentence and its Undo is off.
 */
function HistoryPanel({ journal, dawName, pressFocused }: { journal: HistoryJournal; dawName: string; pressFocused?: string[] }) {
  const overlay = useOverlay();
  const rows = useJournalEntries(journal);
  const listId = useId();

  // When the last row was removed. The next row then slides under the pointer and takes the focus, so the second half of a double press
  // would act on a change nobody aimed at: for a moment the rows' buttons take no press.
  const removedWhen = useRef(-Infinity);
  const isEcho = () => Date.now() - pressAgeMs() - removedWhen.current < ECHO_WINDOW_MS;

  const undo = async (row: JournalRow) => {
    if (isEcho()) return;
    const result = await journal.undo(row.id);
    if (result.ok) overlay.sayUndone(row.label, row.id);
    else overlay.sayUndoRefused(result.refusal.reason);
  };

  // The one rule for a row's remove button (#4466). Its `ref` is left off: the next row may offer Undo, so focus is placed below.
  const removal = useRowRemoval();

  // Where a removed row stood, so the keyboard goes on to the button of the row that took its place; with none to take, to the panel.
  // shortcut: a button the DAW's answer disables a moment later still drops the focus, as an ordinary Undo does here.
  const removedAt = useRef<number | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (removedAt.current === null) return;
    const items = list.current?.querySelectorAll('li') ?? [];
    const next = items[Math.min(removedAt.current, items.length - 1)]?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    (next ?? root.current?.closest<HTMLElement>('[role="dialog"]'))?.focus();
    removedAt.current = null;
  }, [rows]);

  const forget = (row: JournalRow) => {
    if (isEcho()) return;
    removedWhen.current = Date.now() - pressAgeMs();
    removedAt.current = rows?.findIndex((r) => r.id === row.id) ?? null;
    journal.forget(row.id);
    // Its "did not confirm" message is about a row that is gone.
    overlay.dismissTopic(UNDO_REFUSED_TOPIC);
    overlay.toast(`Removed from the history. Nothing changed in ${dawName}.`);
  };

  return (
    // What there is comes first (the empty sentence or the list), the key that undoes the newest change last, in key caps as everywhere
    // else (alignment audit R4SM-19, XSL-13).
    <div ref={root} className="flex flex-col gap-3">
      {rows && rows.length === 0 ? <p>Nothing to undo yet.</p> : null}
      {rows && rows.length >= JOURNAL_LIMIT ? <p className="text-[var(--text-muted)]">{`History keeps the newest ${JOURNAL_LIMIT} changes.`}</p> : null}
      {rows && rows.length > 0 ? (
        <ul ref={list} aria-label="Changes, newest first" className="flex flex-col gap-3">
          {rows.map((row) => {
            const sentenceId = `${listId}-${row.id}`;
            return (
              <li key={row.id}>
                {/* The label has the panel's width, and the Undo sits on its own line, so its busy state moves nothing. */}
                {row.detail ? (
                  <TooltipTarget text={row.detail}>
                    {/* Reached by keyboard too, and read whole by a screen reader. */}
                    <span tabIndex={0} aria-label={row.detail} className="block rounded-sm">
                      {row.label}
                    </span>
                  </TooltipTarget>
                ) : (
                  <p>{row.label}</p>
                )}
                <div className="mt-1 flex items-center gap-2">
                  <time dateTime={new Date(row.at).toISOString()} className="text-[length:var(--font-size-sm)] text-[var(--text-muted)]">
                    {new Date(row.at).toLocaleTimeString()}
                  </time>
                  <StatusBadge tone={row.daw ? 'success' : 'neutral'} label={row.daw ? dawName : 'App'} />
                  <span className="ml-auto">
                    {row.removable ? (
                      <IconButton
                        action="remove"
                        label="Remove from history"
                        size="sm"
                        data-row-remove
                        aria-describedby={sentenceId}
                        onClick={(event) => removal.remove(event, () => forget(row))}
                      />
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={row.refusal !== null && !row.running}
                        pending={row.running}
                        aria-describedby={row.refusal !== null ? sentenceId : undefined}
                        onClick={() => void undo(row)}
                      >
                        Undo
                      </Button>
                    )}
                  </span>
                </div>
                {row.refusal !== null ? (
                  <p id={sentenceId} className="mt-1 text-[length:var(--font-size-sm)] text-[var(--text-muted)]">
                    {row.refusal}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <p className="flex flex-wrap items-center gap-1.5 text-[length:var(--font-size-sm)] text-[var(--text-muted)]">
        {pressFocused ? (
          <>
            <KeyChord keys={pressFocused} />
            presses the focused button ·
          </>
        ) : null}
        <KeyChord keys={['Ctrl', 'Z']} />
        undoes the newest change
      </p>
    </div>
  );
}
