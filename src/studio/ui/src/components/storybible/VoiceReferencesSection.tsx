import { useCallback, useEffect, useState } from 'react';
import { useUnsavedDraft } from '../../studio/drafts/unsavedDrafts';
import { describeApiError } from '../../api/errorMessage';
import { useApi } from '../../api/ApiContext';
import { usePendingAction } from '../../hooks/usePendingAction';
import type { ApprovedCharacterReference, CharacterRegion } from '../../types';
import { Button } from '../primitives/Button';
import { InsetCard } from '../primitives/InsetCard';
import { Select } from '../primitives/Select';
import { StatusBadge } from '../primitives/StatusBadge';
import { TextField } from '../primitives/TextField';
import type { Notify } from '../primitives/Toast';
import { clockRangeShown } from '../../clock';
import { useReportRead, type ReadReport } from './useEntryReads';

/**
 * One character's (or Narration's) approved voice references: the region list to approve one from, and the
 * approved list with revoke (non-acoustic only: every acoustic-drift binding is benched, so there is no drift
 * comparison or audition here, only approval).
 * Self-fetching (the pattern of the Story Bible's other sections): its own data source, independent of the entity edit form.
 */
export function VoiceReferencesSection({
  characterId,
  characterLabel,
  notify,
  readOnly = false,
  onRead,
}: {
  characterId: string;
  characterLabel: string;
  notify: Notify;
  /** An entry's read view lists the approved clips only; Revoke and the approve row come with Edit. */
  readOnly?: boolean;
  onRead?: ReadReport;
}) {
  const api = useApi();
  const mutation = usePendingAction();
  const [regions, setRegions] = useState<CharacterRegion[]>();
  const [references, setReferences] = useState<ApprovedCharacterReference[]>();
  const [loadError, setLoadError] = useState<string>();
  const [regionGuid, setRegionGuid] = useState('');
  const [note, setNote] = useState('');
  // The note an Approve is sending: it is being saved, so it is not a draft; only what is typed after it is.
  const [sending, setSending] = useState<string | null>(null);
  // A note typed beside a region waits for Approve, which is the narrator's decision: the question cannot make it, so it only offers to keep editing or discard it (#3400).
  useUnsavedDraft('approval-note', {
    dirty: !readOnly && note.trim() !== '' && note !== sending,
    label: 'your approval note',
    brief: 'an approval note',
    needs: 'you to press Approve as reference',
    discard: () => setNote(''),
  });

  const load = useCallback(async () => {
    try {
      const [nextRegions, nextReferences] = await Promise.all([api.characterListRegions(), api.characterReferences()]);
      setRegions(nextRegions);
      setReferences(nextReferences);
      setLoadError(undefined);
    } catch (error) {
      setLoadError(describeApiError(error));
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  useReportRead(onRead, references !== undefined || loadError !== undefined);

  const ownReferences = (references ?? []).filter((reference) => reference.characterId === characterId);

  const approve = () =>
    mutation.run('approve', async () => {
      if (!regionGuid) return;
      const sent = note;
      setSending(sent);
      try {
        await api.characterApprove(characterId, regionGuid, sent.trim() || undefined);
        setRegionGuid('');
        // Only what was sent goes: a note typed while the approval was running is the next one, and stays (#3457).
        setNote((now) => (now === sent ? '' : now.startsWith(sent) ? now.slice(sent.length) : now));
        notify('Reference approved.');
        await load();
      } catch (error) {
        notify(describeApiError(error), 'error');
      } finally {
        setSending(null);
      }
    });
  const revoke = (reference: ApprovedCharacterReference) =>
    mutation.run(`revoke:${reference.id}`, async () => {
      try {
        await api.characterRevoke(reference.id);
        notify('Reference revoked.');
        await load();
      } catch (error) {
        notify(describeApiError(error), 'error');
      }
    });

  if (loadError)
    return (
      <p className="text-sm" style={{ color: 'var(--danger-text)' }}>
        {loadError}
      </p>
    );

  return (
    <div>
      <div className="mb-1.5 text-[0.82rem] font-medium text-[var(--text-muted)]">Reference clips</div>
      {ownReferences.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          No reference clips approved yet.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {ownReferences.map((reference) => (
            <InsetCard as="li" key={reference.id} className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium" title={reference.snapshot.name}>
                  {reference.snapshot.name}
                </div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {clockRangeShown(reference.snapshot.start, reference.snapshot.end)}
                  {reference.note ? ` · ${reference.note}` : ''}
                </div>
              </div>
              {reference.changedSinceApproval && <StatusBadge tone="warning" label="Changed since approval" />}
              {!readOnly && (
                <Button variant="secondary" pending={mutation.isPending(`revoke:${reference.id}`)} onClick={() => void revoke(reference)}>
                  Revoke
                </Button>
              )}
            </InsetCard>
          ))}
        </ul>
      )}
      {/* One row where there is room (the region 14 rem, the note the rest, then the button), else the three stacked at one width,
          never a staircase of three widths (SBX-11). */}
      {!readOnly && (
        <div className="@container mt-2">
          <div className="grid grid-cols-1 items-end gap-2 @min-[36rem]:grid-cols-[14rem_minmax(0,1fr)_auto]">
            <Select
              fullWidth
              label={`Approve a region for ${characterLabel}`}
              value={regionGuid}
              onChange={setRegionGuid}
              options={[
                { value: '', label: 'Choose a region…' },
                ...(regions ?? []).map((region) => ({ value: region.guid, label: region.name || `Region ${region.index}` })),
              ]}
            />
            <TextField label="Note (optional)" value={note} onChange={setNote} placeholder="e.g. anchor take, chapter 1" />
            <Button
              variant="secondary"
              disabledReason={regionGuid ? '' : 'Choose a region to approve first.'}
              pending={mutation.isPending('approve')}
              onClick={() => void approve()}
            >
              Approve as reference
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
