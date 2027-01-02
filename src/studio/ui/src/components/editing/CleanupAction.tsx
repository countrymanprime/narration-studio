import { leftOutSentence, nothingChangedSentence } from './levelMatchWords';
import type { Notify } from '../primitives/Toast';
import { useState } from 'react';
import { useOwnToasts } from '../../hooks/useErrorToast';
import { saveOrAsk } from '../layout/saveOrAsk';
import { overlay } from '../../overlay/overlayService';
import { usePort } from '../../ports/usePort';
import { useJournalOrOwn } from '../../studio/StudioProvider';
import { levelMatchCommand } from './levelMatchCommand';
import { useApi } from '../../api/ApiContext';
import { apiErrorMessage } from '../../api/errorMessage';
import { usePendingAction } from '../../hooks/usePendingAction';
import { useCapability } from '../../useCapability';
import type { LevelMatchPreviewResult } from '../../types';
import { Button } from '../primitives/Button';
import { CapabilityGate } from '../primitives/CapabilityGate';
import { ConfirmDialog } from '../primitives/ConfirmDialog';
import { keepUnits } from './editingCheckText';
import { plural } from '../../plural';
import { useCloseWhenEnded, useRequestOut } from '../../hooks/useRequestOut';
import { LEVELS_STILL_OUT, levelMatchKey } from './levelMatchKey';
import { useChapterTrackProject } from '../chapterTracks/ChapterTrackState';

/**
 * Item gain: the editing check's row for `bridge.LevelMatchClient` (src/studio/desktop/internal/bridge/levelnormalize.go). It previews the items
 * through the host before offering Match in a `ConfirmDialog`, and is gated behind its own `CapabilityGate` so the control is visible,
 * disabled with the host's sentence, while the DAW cannot do it. Silence trim moved to the Editing
 * page's Clean up tab (SN-E9); the research mock has no item-gain row, so this one stays as built (D98).
 */

/** The level-match target this action offers (no per-narrator target setting exists yet). ACX's own RMS window is -23 to -18 dBFS;
 * the middle of that range is a reasonable default match target until a narrator can choose one. */
const LEVEL_MATCH_METRIC = 'rms_dbfs' as const;
const LEVEL_MATCH_TARGET_DB = -20;
const LEVEL_MATCH_TOLERANCE_DB = 2;

const ALREADY_LEVEL = keepUnits(
  `Every item on this chapter's linked track is already within ${LEVEL_MATCH_TOLERANCE_DB} dB of ${LEVEL_MATCH_TARGET_DB} dBFS RMS.`,
);

function LevelMatchAction({ chapterId, notify }: { chapterId: string; notify: Notify }) {
  const api = useApi();
  const capability = useCapability('item_gain');
  const action = usePendingAction();
  const journal = useJournalOrOwn();
  const daw = usePort('daw');
  const undoSupport = useCapability('undo_last');
  const requests = useRequestOut(api);
  const { alive } = useOwnToasts();
  const applyKey = levelMatchKey(useChapterTrackProject(), chapterId);
  const [preview, setPreview] = useState<LevelMatchPreviewResult>();

  const held = preview && !action.isPending('gain-apply') && requests.isOut(applyKey) ? [applyKey] : [];
  // However the first run ended, this preview was read before it: asked afresh.
  useCloseWhenEnded(requests, held, () => setPreview(undefined), true);

  // Listing needs the DAW and changes nothing, so it may be asked again: once by itself, then in a dialog (#5046).
  const openPreview = (): Promise<void> =>
    action.run('gain-preview', async () => {
      await saveOrAsk(overlay, {
        of: `level-preview:${chapterId}`,
        failed: 'The levels could not be read',
        wanted: () => alive.current,
        save: async () => {
          const found = await api.levelMatchPreview(chapterId, LEVEL_MATCH_METRIC, LEVEL_MATCH_TARGET_DB, LEVEL_MATCH_TOLERANCE_DB);
          // Nothing to match is the answer "already level", with no dialog to confirm an empty change.
          if (found.candidates.length === 0) notify(nothingChangedSentence(found) ?? ALREADY_LEVEL, 'info');
          else setPreview(found);
        },
      });
    });

  /** Through the journal, as Normalise is: both leave the same undo point in the DAW, so each needs an entry of its own. */
  const apply = () =>
    action.run('gain-apply', async () => {
      const canUndo = undoSupport.available;
      const matched = (n: number) => `Matched levels on ${plural(n, 'item')}`;
      let unchanged: 'info' | 'error' = 'error';
      const result = await journal.act(
        levelMatchCommand({
          apply: () => requests.during(applyKey, () => api.levelMatchApply(chapterId, LEVEL_MATCH_METRIC, LEVEL_MATCH_TARGET_DB, LEVEL_MATCH_TOLERANCE_DB)),
          label: matched,
          touches: ['takes'],
          unchanged: (found) => {
            // The host measures again on apply: an item that moved on since the preview is left as it is, and a run that changed nothing is not a success.
            if (found.stale.length === 0) unchanged = 'info';
            const reason = found.stale.length
              ? `No item's level was changed. ${plural(found.stale.length, 'item')} changed in REAPER since the preview. Match levels again to read them afresh.`
              : (nothingChangedSentence(found) ?? ALREADY_LEVEL);
            return { ok: false, refusal: { code: 'unchanged', reason } };
          },
          failed: (reason) => `The levels were not matched: ${apiErrorMessage(reason)}`,
          dawName: 'REAPER',
          takeBack: canUndo ? { undoLast: daw.undoLast.bind(daw) } : undefined,
        }),
      );
      setPreview(undefined);
      if (!result.ok) return notify(result.refusal.reason, unchanged);
      const { id, value } = result.value;
      const said = `${matched(value.changed.length)}.`;
      if (canUndo) overlay.toastUndo(said, () => journal.undo(id), { entry: id });
      else notify(said, 'info');
    });

  return (
    <>
      <CapabilityGate capability={capability}>
        <Button
          variant="secondary"
          onClick={() => void openPreview()}
          pending={action.isPending('gain-preview')}
          disabled={action.isBlockedFor('gain-preview')}
        >
          Match levels…
        </Button>
      </CapabilityGate>
      {/* The gate's reason, in view rather than only in the hint (alignment audit R3PR1-23). */}
      {!capability.available && capability.message && (
        <p className="basis-full text-xs" style={{ color: 'var(--text-muted)' }}>
          {capability.message}
        </p>
      )}
      {preview && (
        <ConfirmDialog
          title="Match levels"
          confirmLabel="Match"
          confirm={() => void apply()}
          cancel={() => setPreview(undefined)}
          pending={action.isPending('gain-apply')}
          blocked={held.length > 0 ? LEVELS_STILL_OUT : ''}
          body={
            <div className="space-y-2">
              <p>
                {keepUnits(
                  `${plural(preview.candidates.length, 'item')} on this chapter's linked track ${preview.candidates.length === 1 ? 'differs' : 'differ'} from ${LEVEL_MATCH_TARGET_DB} dBFS RMS by more than ${LEVEL_MATCH_TOLERANCE_DB} dB.`,
                )}
              </p>
              {leftOutSentence(preview) && <p>{leftOutSentence(preview)}</p>}
              <p>Matching sets each item's volume in REAPER to bring it onto target, in one undo step. A volume you set on it by hand is replaced.</p>
            </div>
          }
        />
      )}
    </>
  );
}

export function CleanupAction({ chapterId, notify }: { chapterId: string; notify: Notify }) {
  return (
    <div className="flex flex-wrap gap-2">
      {/* Keyed by the chapter: a preview of one chapter is never applied to another, and a late preview for the old chapter has no dialog to open. */}
      <LevelMatchAction key={chapterId} chapterId={chapterId} notify={notify} />
    </div>
  );
}
