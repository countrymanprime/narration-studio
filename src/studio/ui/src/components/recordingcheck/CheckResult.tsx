import { useEffect, useRef, type ReactNode } from 'react';
import { useDawCapabilities } from '../../hooks/useDawCapabilities';
import { canSaveFromApp, useSaveInDaw } from '../editing/page/useSaveInDaw';
import { Button } from '../primitives/Button';
import { GuardedLink } from '../../studio/drafts/unsavedDrafts';
import { EnginePanelLink } from '../engine/EnginePanelContext';
import { useOverlay } from '../../overlay/OverlayProvider';
import type { CoverageReason, CoverageResult } from '../../api/contracts/coverage';
import { keepFocusOnRemoval } from '../layout/keepFocusOnRemoval';
import { UnreadLine } from '../layout/UnreadLine';
import { ChapterTrackLinkFix } from '../mapping/ChapterTrackLinkFix';
import { InsetCard } from '../primitives/InsetCard';
import { RecordingCheckReport } from '../production/RecordingCheckReport';
import { COVERAGE_REASON_TEXT, LINK_REASONS, REASON_PAGE, formatWhen, recheckLabel } from '../production/recordingCheckText';
import type { ChapterWithLines } from '../../api/contracts/manuscript';

/**
 * One chapter's stored recording check, read out in Check recordings after a single chapter's run or from a row's Show result: the
 * saved-project basis, why a result cannot be trusted with the way to fix it, which models made it, and the full report (`RecordingCheckReport`:
 * the verdict, the figures, the pickups with Go to paragraph and Open in Editing). `actions` (Check again) sits with the report's figures.
 */
export function CheckResult({
  chapter,
  result,
  loadError,
  retry,
  goToParagraph,
  openWorkspace,
  onNavigate,
  actions,
  recheck,
}: {
  chapter: ChapterWithLines;
  result?: CoverageResult;
  loadError: string;
  retry: () => Promise<void>;
  goToParagraph: (index: number) => void;
  openWorkspace?: () => void;
  /** Runs as a link in the result (Open Proof, Open pickups, a fix link) is followed: the dialog closes, so the page is not under it. */
  onNavigate?: () => void;
  actions: ReactNode;
  /** Starts the check again; left out where one cannot be started now. */
  recheck?: () => void;
}) {
  if (loadError) return <UnreadLine failed reading="Reading the last check…" unread={loadError} retry={retry} />;
  if (!result) return <p role="status">Reading the last check…</p>;
  return (
    <div className="space-y-4 text-sm">
      {result.basis && <p style={{ color: 'var(--text-muted)' }}>Based on the saved REAPER project, file modified {formatWhen(result.basis.modifiedAt)}.</p>}
      {result.basis?.stale && <StaleSave retry={retry} recheck={recheck} />}
      {result.state === 'never' && (
        <>
          <p>
            Not checked yet. A check transcribes this chapter&rsquo;s audio from the saved project and compares it with the text, so you can see what is still
            to record. It changes nothing in the project.
          </p>
          {result.reasons.length > 0 && (
            <ReasonBlock tone="note" title="Before checking" reasons={result.reasons} chapter={chapter} onLinked={retry} onNavigate={onNavigate} />
          )}
          {actions}
        </>
      )}
      {result.state === 'stale' && (
        <ReasonBlock
          tone="note"
          title="This result is out of date"
          reasons={result.reasons}
          chapter={chapter}
          onLinked={retry}
          onNavigate={onNavigate}
          footer={result.record ? `Checked ${formatWhen(result.record.completedAt)}. The counts below are from then; check again to update them.` : undefined}
        />
      )}
      {result.state === 'current' && result.record && (
        <p style={{ color: 'var(--text-muted)' }}>
          Checked {formatWhen(result.record.completedAt)}
          {result.result ? ` with the ${result.result.model} model` : ''}
          {result.result && recheckLabel(result.result) ? `; ${recheckLabel(result.result)}` : ''}.
        </p>
      )}
      {result.result && (
        <RecordingCheckReport
          chapter={chapter}
          report={result.result}
          judgement={result.judgement}
          goToParagraph={goToParagraph}
          actionsSlot={actions}
          openWorkspace={openWorkspace}
          onNavigate={onNavigate}
        />
      )}
      {result.state === 'stale' && !result.result && actions}
    </div>
  );
}

/**
 * The saved project is older than the recording: the app saves it from here and checks again (#5053). Only the narrator's own press starts
 * that check; a save made another way (Ctrl+S) does not. A DAW that cannot save from the app is named in the sentence instead.
 */
function StaleSave({ retry, recheck }: { retry: () => Promise<void>; recheck?: () => void }) {
  const { caps } = useDawCapabilities();
  const pressed = useRef(false);
  const save = useSaveInDaw(() => {
    if (!pressed.current) return void retry();
    pressed.current = false;
    (recheck ?? retry)();
  });
  // A refused save ends the press.
  useEffect(() => {
    if (!save.saving) pressed.current = false;
  }, [save.saving]);
  const older = 'The saved file is older than the recorded audio';
  // Until the DAW has said what it can do, the result says only what is known: it never sends the narrator there on a guess (#5053).
  if (!caps) return <p className="text-[var(--text-muted)]">{older}.</p>;
  if (!canSaveFromApp(caps)) return <p className="text-[var(--text-muted)]">{`${older}: save the project in your DAW, then check again.`}</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-[var(--text-muted)]">{older}.</p>
      <Button
        // The button goes with the old basis, so the keyboard stays in the dialog.
        ref={keepFocusOnRemoval}
        data-starts={recheck ? true : undefined}
        variant="secondary"
        size="sm"
        pending={save.saving}
        onClick={() => {
          pressed.current = true;
          save.onSave();
        }}
      >
        {recheck ? `Save in ${caps.daw} and check again` : `Save in ${caps.daw}`}
      </Button>
    </div>
  );
}

/** Why a check was refused or a result cannot be trusted, in plain words, with the way to fix it where there is one. */
export function ReasonBlock({
  tone,
  title,
  reasons,
  detail,
  footer,
  chapter,
  onLinked,
  onNavigate,
}: {
  tone: 'alert' | 'note';
  title: string;
  reasons: CoverageReason[];
  /** The host's own sentence, which can name a file or an item; shown small under the plain one. */
  detail?: string;
  footer?: string;
  chapter: ChapterWithLines;
  onLinked: () => Promise<void>;
  /** Runs as a fix link leaves for its page: Check recordings closes, so the page is not under it. */
  onNavigate?: () => void;
}) {
  const overlay = useOverlay();
  const unique = [...new Set(reasons)];
  const link = unique.some((reason) => LINK_REASONS.has(reason));
  const pages = [...new Map(unique.flatMap((reason) => (REASON_PAGE[reason] ? [[REASON_PAGE[reason]!.label, REASON_PAGE[reason]!]] : []))).values()];
  return (
    <InsetCard role={tone === 'alert' ? 'alert' : undefined} tone={tone === 'alert' ? 'danger' : 'neutral'} fill className="space-y-2">
      <p className="font-semibold" style={tone === 'alert' ? { color: 'var(--danger-text)' } : undefined}>
        {title}
      </p>
      <ul className="list-disc space-y-1 pl-5">
        {unique.map((reason) => (
          <li key={reason}>{COVERAGE_REASON_TEXT[reason] ?? reason}</li>
        ))}
      </ul>
      {/* A refusal that only wants the track link says so in the bullet and asks for it right under it; the host's own sentence
          would say it a second time, so it is shown only when some other reason needs its detail (a file, an item). */}
      {detail && !unique.every((reason) => LINK_REASONS.has(reason)) && (
        <p className="text-xs break-words" style={{ color: 'var(--text-muted)' }}>
          Details: {detail}
        </p>
      )}
      {footer && <p style={{ color: 'var(--text-muted)' }}>{footer}</p>}
      {link && (
        <ChapterTrackLinkFix
          chapter={chapter}
          notify={(text, tone) => overlay.toast(text, tone ? { tone } : undefined)}
          onLinked={onLinked}
          onNavigate={onNavigate}
        />
      )}
      {pages.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {pages.map((page) =>
            'engine' in page ? (
              <EnginePanelLink key={page.label} className="text-sm font-semibold" onOpen={onNavigate}>
                {page.label}
              </EnginePanelLink>
            ) : (
              <GuardedLink key={page.label} to={page.path} onNavigate={onNavigate} className="text-sm font-semibold underline">
                {page.label}
              </GuardedLink>
            ),
          )}
        </div>
      )}
    </InsetCard>
  );
}
