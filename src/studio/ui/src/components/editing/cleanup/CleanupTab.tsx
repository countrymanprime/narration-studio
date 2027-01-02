import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import type { Finding } from '../../../api/contracts/findings';
import { overlay, pressError } from '../../../overlay/overlayService';
import { usePort } from '../../../ports/usePort';
import type { Journal } from '../../../studio/journal/createJournal';
import { useDawKind } from '../../../useDawKind';
import { applyCleanupCommand, outcomeSentence, previewOf, type CleanupDeps, type CleanupPreview } from './cleanupApply';
import { initialParams, opSpec, type CleanupKind, type CleanupParams, type Level, type ParamKey } from './cleanupOps';
import { useAppliedRows } from './appliedRows';
import { countsOf, noiseFloorOf, proposals, selectedRows, type CleanupRow } from './cleanupRows';
import { notifyCleanupChanged } from './cleanupChanged';
import { CleanupHeader } from './CleanupHeader';
import { CleanupInspector, CleanupKindHeading } from './CleanupInspector';
import { CleanupList } from './CleanupList';
import { NO_PLAYBACK, usePreviewPlay, windowOf, type PreviewPlayback } from './usePreviewPlay';
import { useDawCapabilities } from '../../../hooks/useDawCapabilities';
import { RepairInReaperButton } from '../../engine/RepairInReaperButton';
import { focusIsLost } from '../../../hooks/focusIsLost';
import { drawerTab, focusDrawerTab } from '../drawer/focusDrawerTab';
import { useReadAgain } from '../../layout/useReadAgain';
import { UnreadLine } from '../../layout/UnreadLine';

const NO_TRIM = 'The DAW cannot trim ranges here yet.';

export interface CleanupTabProps {
  chapterId: string;
  journal: Pick<Journal, 'act' | 'undo'>;
  /** The DAW's range cut and the cuts port, lent by the page. Without it Apply stays off with the reason. */
  deps?: CleanupDeps;
  /** The page's playback, the one the take's Play uses, lent for Preview. Without it Preview lists and says it cannot play. */
  playback?: PreviewPlayback;
}

/** The Clean up tab: the operation filter, the findings of the chosen one, and the inspector with its thresholds, Preview and Apply. */
export function CleanupTab({ chapterId, journal, deps, playback }: CleanupTabProps) {
  const findingsPort = usePort('findings');
  const editing = usePort('editing');
  const dawName = useDawKind() ?? 'the DAW';
  const [findings, setFindings] = useState<Finding[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  // Whether a read has ever answered: until one has, a list drawn empty would say there is nothing to clean up.
  const [read, setRead] = useState(false);
  const reads = useRef(0);
  const [op, setOp] = useState<CleanupKind>('gaps');
  const [params, setParams] = useState(initialParams);
  const [skip, setSkip] = useState<string[]>([]);
  const [advanced, setAdvanced] = useState(false);
  const [preview, setPreview] = useState<CleanupPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const previewPlay = usePreviewPlay(playback);

  const readFindings = useCallback(() => {
    // Only the newest read's answer counts.
    const mine = ++reads.current;
    return Promise.all([findingsPort.findingsList({ chapterId }), editing.editingCandidates(chapterId)])
      .then(([page, candidates]) => {
        if (mine !== reads.current) return;
        const seen = new Set<string>();
        setFindings([...page.findings, ...candidates].filter((f) => !seen.has(f.id) && !!seen.add(f.id)));
        setReadError(null);
        setRead(true);
      })
      .catch((reason: unknown) => {
        if (mine === reads.current) setReadError(apiErrorMessage(reason));
      });
  }, [findingsPort, editing, chapterId]);
  useEffect(() => {
    void readFindings();
  }, [readFindings, version]);
  // A failed read is read again by the app, and said with no button if it keeps failing (#5046); the line's Retry reads now.
  const again = useReadAgain(readError !== null, readFindings, { name: 'the findings', why: readError ?? undefined });
  // One line while the first read is out and once it failed, so the failure moves nothing below it.
  const unread = !read;

  // What the DAW can do for the chosen operation is the inspector's to say; here only whether it is running.
  const { caps: dawCaps, failed: dawFailed } = useDawCapabilities();
  const dawReason = dawFailed
    ? 'The DAW did not answer.'
    : dawCaps && !dawCaps.reachable
      ? `${dawCaps.daw === 'none' ? 'The DAW' : dawCaps.daw} is not running.`
      : null;

  const trimmed = deps?.trimmed;
  const { fixed: isFixed, mark, choose: chooseSound } = useAppliedRows(journal);
  const rows = useMemo(() => proposals(findings, op, params[op], trimmed, isFixed), [findings, op, params, trimmed, isFixed]);
  const counts = useMemo(() => countsOf(findings, params, trimmed, isFixed), [findings, params, trimmed, isFixed]);
  const on = selectedRows(rows, skip);
  const fixed = rows.filter((r) => r.done).length;

  const choose = (next: CleanupKind) => {
    previewPlay.stop();
    setOp(next);
    setPreview(null);
  };
  const setLevel = (level: Level) => {
    setParams((p) => ({ ...p, [op]: { ...opSpec(op).levels[level] } }));
    setPreview(null);
  };
  const setParam = (key: ParamKey, value: number) => {
    setParams((p) => ({ ...p, [op]: { ...p[op], [key]: value } as CleanupParams }));
    setPreview(null);
  };
  const toggle = useCallback((keys: string[], include: boolean) => {
    setSkip((s) => (include ? s.filter((k) => !keys.includes(k)) : [...new Set([...s, ...keys])]));
    setPreview(null);
  }, []);

  // Once everything chosen is applied, Apply has nothing left and switches off: focus goes to the drawer's tab (#4513). The findings are read
  // again after the answer, so this waits for the selection to empty; a failure keeps it, and focus stays on Apply.
  const applied = useRef(false);
  useEffect(() => {
    if (!applied.current || busy || on.length > 0) return;
    applied.current = false;
    if (focusIsLost() || document.activeElement?.matches(':disabled')) focusDrawerTab();
  }, [busy, on.length]);

  const apply = async () => {
    if (!deps) return;
    applied.current = false;
    setBusy(true);
    const result = await journal.act(applyCleanupCommand(op, on, params[op], chapterId, deps, dawName, mark));
    setBusy(false);
    setPreview(null);
    if (!result.ok) {
      overlay.toast(result.refusal.reason, pressError(result.refusal.code));
      return;
    }
    applied.current = true;
    const outcome = result.value.value;
    const said = outcomeSentence(op, outcome, params[op]);
    const { id } = result.value;
    // An apply that stopped half way still offers to take back what it did.
    const tone = outcome.refused ? ('error' as const) : undefined;
    if ((op === 'gaps' || deps.takeBack?.canUndo) && deps.takeBack && outcome.applied.length) {
      overlay.toastUndo(said, () => journal.undo(id), { entry: id, tone });
    } else overlay.toast(said, tone ? { tone } : undefined);
    setVersion((v) => v + 1);
    notifyCleanupChanged();
  };

  return (
    // The div is not a control: it carries Escape from the focused Preview button to the preview.
    <div className="flex flex-col" onKeyDown={previewPlay.onKeyDown}>
      {/* The drawer's section owns the 12 px inset; the rule under the kinds runs to its edges (alignment audit XED-10). */}
      <div className="-mx-3 -mt-3 flex flex-col gap-2 border-b border-[var(--border)] p-3">
        <span className="font-['Barlow_Condensed',sans-serif] text-[11px] font-semibold tracking-[var(--tracking-button)] text-[var(--text-muted)] uppercase">
          In the audio
        </span>
        <CleanupHeader counts={counts} op={op} onOp={choose} />
      </div>
      {unread ? (
        <div className="pt-3">
          <UnreadLine
            failed={readError !== null}
            reading="Reading the findings…"
            unread="The findings could not be read."
            retry={again.press}
            otherwise={drawerTab}
          />
        </div>
      ) : (
        <>
          <CleanupKindHeading kind={op} open={rows.length - fixed} fixed={fixed} />
          <CleanupList
            kind={op}
            rows={rows}
            params={params[op]}
            skip={skip}
            onToggle={(k, c) => {
              // Ticking a Fixed sound opens it again; unticking it before an Apply leaves it Fixed.
              const row = rows.find((r) => r.key === k);
              if (row) chooseSound(row.sound, c);
              toggle([k], c);
            }}
            onToggleAll={toggle}
            playReason={NO_PLAYBACK}
            {...(playback ? { onPlay: (r: CleanupRow) => playback.playFrom(...windowOf(r)) } : {})}
          />
        </>
      )}
      <CleanupInspector
        kind={op}
        params={params[op]}
        open={rows.length - fixed}
        fixed={fixed}
        selected={on.length}
        advanced={advanced}
        onAdvanced={setAdvanced}
        onLevel={setLevel}
        onParam={setParam}
        noiseFloor={noiseFloorOf(findings)}
        dawReason={dawReason ?? (deps ? null : NO_TRIM)}
        repairTools={op === 'clicks' || op === 'breaths' || op === 'plosives' ? <RepairInReaperButton /> : undefined}
        preview={preview}
        onPreview={() => {
          setPreview(previewOf(op, on, params[op], dawName, deps?.takeBack?.canUndo));
          previewPlay.start(on, on.length);
        }}
        previewNote={
          previewPlay.status ? { text: previewPlay.status, playing: true } : previewPlay.reason ? { text: previewPlay.reason, playing: false } : null
        }
        onStopPreview={previewPlay.stop}
        onApply={() => void apply()}
        busy={busy}
      />
    </div>
  );
}
