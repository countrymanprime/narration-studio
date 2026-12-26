import { useCallback, useEffect, useState } from 'react';
import { describeApiError } from '../../api/errorMessage';
import { useApi } from '../../api/ApiContext';
import { cueSuggestionReason, suggestionReasonLine } from '../manuscript/dialogueCues.selectors';
import { attributeCue, UNKNOWN_SPEAKER } from '../../studio/commands/attributeCue';
import { answerOrder } from '../../studio/answerOrder';
import { useJournalOrOwn } from '../../studio/StudioProvider';
import { usePendingAction } from '../../hooks/usePendingAction';
import type { GuideDialogueCue, GuideEntity } from '../../types';
import { InsetCard } from '../primitives/InsetCard';
import { Select } from '../primitives/Select';
import type { Notify } from '../primitives/Toast';

/**
 * Dialogue cues attributed to this speaker, or left unknown, with a correction control
 * (attribution correction, via the guide's correct_cue). A rebuild
 * never overwrites a correction (src/studio/sidecars/manuscript-guide/core/manuscript_guide.py's lock guard, applied to a cue). Self-fetching, like
 * VoiceReferencesSection - its own data source, independent of the entity edit form.
 */
export function DialogueCueAttribution({
  entity,
  entities,
  canSpeak,
  notify,
  readOnly = false,
}: {
  entity: GuideEntity;
  entities: GuideEntity[];
  /** Whether an entry of this category can speak, by its type's Can speak flag: only those are offered as a cue's speaker. */
  canSpeak: (category: string) => boolean;
  notify: Notify;
  /** An entry's read view shows who each cue is attributed to; changing it comes with Edit. */
  readOnly?: boolean;
}) {
  const api = useApi();
  const journal = useJournalOrOwn();
  const mutation = usePendingAction();
  const [cues, setCues] = useState<GuideDialogueCue[]>();
  const [loadError, setLoadError] = useState<string>();

  // Every read takes its place in one order: a late answer never puts an undone speaker back.
  const [cueOrder] = useState(answerOrder);
  const load = useCallback(
    async (quiet = false) => {
      const asked = cueOrder();
      try {
        const next = await api.guideDialogueCues();
        if (!asked.show()) return;
        setCues(next);
        setLoadError(undefined);
      } catch (error) {
        // A failed re-read in the background keeps the list the narrator is looking at.
        if (!quiet && !asked.late()) setLoadError(describeApiError(error));
      }
    },
    [api, cueOrder],
  );
  useEffect(() => {
    void load();
  }, [load]);
  // An Undo changes a line without this section asking: read again, so the next change records the line as it is now.
  useEffect(() => journal.subscribe(() => void load(true)), [journal, load]);

  const correct = (cue: GuideDialogueCue, speakerEntityId: string) =>
    mutation.run(`correct:${cue.id}`, async () => {
      try {
        const done = await attributeCue(journal, api, cue, speakerEntityId);
        if (!done.ok) return notify(done.refusal.reason, 'error');
        notify(speakerEntityId === UNKNOWN_SPEAKER ? 'Cue cleared to unknown.' : 'Cue attribution corrected.');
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

  const relevant = (cues ?? []).filter((cue) => cue.speaker_entity_id === entity.id || cue.speaker_entity_id === null);
  const speakerOptions = [
    { value: UNKNOWN_SPEAKER, label: 'Unknown' },
    ...entities.filter((row) => canSpeak(row.category)).map((row) => ({ value: row.id, label: row.canonical_name })),
  ];

  if (relevant.length === 0) return null;

  return (
    <div>
      <div className="mb-1.5 text-[0.82rem] font-medium text-[var(--text-muted)]">Dialogue cues</div>
      <ul className="space-y-1.5">
        {relevant.map((cue) => {
          // A reason explains a suggested speaker: none for a line whose entry is gone or no longer speaks.
          const reason = speakerOptions.some((option) => option.value === cue.speaker_entity_id) ? cueSuggestionReason(cue) : undefined;
          return (
            <InsetCard as="li" key={cue.id}>
              <p className="text-sm">“{cue.quote_text}”</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {cue.corrected ? 'Corrected' : cue.speaker_source === 'unknown' ? 'Unattributed' : 'Attributed'}
                </span>
                {readOnly ? (
                  cue.speaker_entity_id && (
                    <span className="text-sm">
                      {speakerOptions.find((option) => option.value === (cue.speaker_entity_id ?? UNKNOWN_SPEAKER))?.label ?? 'Unknown'}
                    </span>
                  )
                ) : (
                  <Select
                    label={`Speaker for “${cue.quote_text}”`}
                    value={cue.speaker_entity_id ?? UNKNOWN_SPEAKER}
                    disabled={mutation.isBusy}
                    onChange={(value) => void correct(cue, value)}
                    options={speakerOptions}
                  />
                )}
              </div>
              {reason && (
                <p className="mt-1 text-xs break-words" style={{ color: 'var(--text-muted)' }}>
                  {suggestionReasonLine(reason)}
                </p>
              )}
            </InsetCard>
          );
        })}
      </ul>
    </div>
  );
}
