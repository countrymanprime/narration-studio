import { useEffect, useState, type MouseEvent } from 'react';
import { useInRouterContext } from 'react-router-dom';
import { GuardedLink } from '../../../studio/drafts/unsavedDrafts';
import type { CardFinding } from './cardSelectors';
import { Button } from '../../primitives/Button';
import { statusTone } from '../../../kinds/statusTone';
import { KindChip } from '../../primitives/KindChip';
import { StatusBadge } from '../../primitives/StatusBadge';
import { TooltipTarget } from '../../primitives/Tooltip';
import { clock } from '../../../clock';
import { headQuote } from '../findingFormat';

/**
 * One finding of the check: its kind, where, what, the decision it would start with, and Accept / Ignore (or the decision made). A line said
 * twice links to Editing, where its second take is (`editing`); outside a router (a story, a unit test) no link is drawn.
 */
export function FindingRow({
  finding,
  resolved,
  busy,
  editing,
  onAccept,
  onIgnore,
}: {
  finding: CardFinding;
  /** Where the finding is fixed on Editing, for a line said twice. */
  editing?: string;
  /** The resolution word the accepted note started with, when the host answered one. */
  resolved?: string;
  busy: boolean;
  onAccept: (event: MouseEvent<HTMLButtonElement>) => void;
  onIgnore: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  // The pressed button stays focusable while the decision is saved, so a save that fails leaves focus on it (#4513).
  const [pressed, setPressed] = useState<'accept' | 'ignore'>();
  useEffect(() => {
    if (!busy) setPressed(undefined);
  }, [busy]);
  const inRouter = useInRouterContext();
  const linked = editing && inRouter ? editing : undefined;
  const at = finding.seconds === null ? '—' : clock(finding.seconds, { full: true });
  const what = `${finding.type} at ${at}`;
  return (
    <li
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--border)] py-2 text-sm"
      data-finding={finding.id}
      data-status={finding.status}
    >
      <KindChip kind={finding.count} label={finding.type} />
      <span className="font-mono text-[var(--text-muted)] tabular-nums">{at}</span>
      <span className="min-w-0 flex-1">
        {finding.full ? (
          <>
            <TooltipTarget text={headQuote(finding.full)}>
              <span tabIndex={0} className="rounded-sm">
                {finding.text}
              </span>
            </TooltipTarget>
            <span className="sr-only"> The whole quotation: {finding.full}</span>
          </>
        ) : (
          finding.text
        )}
      </span>
      {/* Beside the link too there is no width left for the sentence, so there the row's controls take the line under it (#5150). */}
      <span className={linked ? 'flex basis-full flex-wrap items-center justify-end gap-x-3 gap-y-1' : 'contents'}>
        {linked ? (
          <GuardedLink className="font-semibold underline" to={linked} aria-label={`Open in Editing: ${what}`}>
            Open in Editing
          </GuardedLink>
        ) : null}
        <span className="text-[var(--text-muted)]">Suggested</span>
        <StatusBadge tone={statusTone(finding.suggested === 'Needs pickup' ? 'pickup' : 'edit')} label={resolved ?? finding.suggested} />
        {finding.status === 'todo' ? (
          <span className="flex gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              data-row-remove="accept"
              pending={busy && pressed === 'accept'}
              disabled={busy && pressed !== 'accept'}
              aria-label={`Accept ${what}`}
              onClick={(event) => {
                setPressed('accept');
                onAccept(event);
              }}
            >
              Accept
            </Button>
            <Button
              variant="secondary"
              size="sm"
              data-row-remove="ignore"
              pending={busy && pressed === 'ignore'}
              disabled={busy && pressed !== 'ignore'}
              aria-label={`Ignore ${what}`}
              onClick={(event) => {
                setPressed('ignore');
                onIgnore(event);
              }}
            >
              Ignore
            </Button>
          </span>
        ) : (
          <StatusBadge tone={statusTone(finding.status === 'accepted' ? 'accepted' : 'waive')} label={finding.status === 'accepted' ? 'Accepted' : 'Ignored'} />
        )}
      </span>
    </li>
  );
}
