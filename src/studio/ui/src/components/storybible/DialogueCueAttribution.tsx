import { NARRATION_PICK } from '../../api/contracts/storyBible';
import { useCallback, useEffect, useState } from 'react';
import { describeApiError } from '../../api/errorMessage';
import { useApi } from '../../api/ApiContext';
import { cueSuggestionReason, suggestionReasonLine } from '../manuscript/dialogueCues.selectors';
import { UNKNOWN_SPEAKER, type CueToCorrect } from '../../studio/commands/attributeCue';
import { answerOrder } from '../../studio/answerOrder';
import { useJournalOrOwn } from '../../studio/StudioProvider';
import { usePort } from '../../ports/usePort';
import type { GuideDialogueCue, GuideEntity, GuideType, ManuscriptParagraph } from '../../types';
import { InsetCard } from '../primitives/InsetCard';
import { CueSpeakerPicker } from './CueSpeakerPicker';
import type { ChapterRef } from './appearsInModel';

/** A speaker chosen for a cue in an entry's edit: the cue as it stood, for Undo, and who it goes to. */
export type CuePicks = Record<string, { from: CueToCorrect; to: string }>;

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
  types,
  chapters = [],
  readOnly = false,
  picked = {},
  onPick,
  busy = false,
}: {
  entity: GuideEntity;
  entities: GuideEntity[];
  /** Whether an entry of this category can speak, by its type's Can speak flag: only those are offered as a cue's speaker. */
  canSpeak: (category: string) => boolean;
  types: readonly GuideType[];
  /** The manuscript's chapters: a cue's chapter heading names who is in it. */
  chapters?: readonly ChapterRef[];
  /** The speakers chosen in the entry's edit and not saved yet, by cue id (#3447): the entry's Save writes them, Cancel drops them. */
  picked?: CuePicks;
  onPick?: (cue: GuideDialogueCue, speakerEntityId: string) => void;
  /** A save is out: a pick waits, or it would be judged against the speaker the save is replacing. */
  busy?: boolean;
  /** An entry's read view shows who each cue is attributed to; changing it comes with Edit. */
  readOnly?: boolean;
}) {
  const api = useApi();
  const journal = useJournalOrOwn();
  const manuscript = usePort('manuscript');
  // Each chapter's text, for who it names: read as the editor shows its lines, so a speaker list has it when it opens (#4258).
  const [texts, setTexts] = useState<Record<string, ManuscriptParagraph[]>>({});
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

  // A line that is narration is nobody's.
  const relevant = (cues ?? []).filter((cue) => cue.speaker_source !== 'narration' && (cue.speaker_entity_id === entity.id || cue.speaker_entity_id === null));
  const chapterIds = readOnly ? '' : [...new Set(relevant.map((cue) => cue.chapterId))].join('\n');
  useEffect(() => {
    let current = true;
    // A failed read leaves that chapter's list with those given a line there under In this chapter.
    for (const id of chapterIds.split('\n').filter(Boolean))
      manuscript.manuscriptParagraphs(id).then(
        (next) => current && setTexts((read) => ({ ...read, [id]: next })),
        () => undefined,
      );
    return () => {
      current = false;
    };
  }, [manuscript, chapterIds]);

  if (loadError)
    return (
      <p className="text-sm" style={{ color: 'var(--danger-text)' }}>
        {loadError}
      </p>
    );

  const speakerOptions = [
    ...entities.filter((row) => canSpeak(row.category)).map((row) => ({ value: row.id, label: row.canonical_name })),
    { value: NARRATION_PICK, label: 'Narration' },
    { value: UNKNOWN_SPEAKER, label: 'Unknown' },
  ];

  if (relevant.length === 0) return null;

  return (
    <div>
      <div className="mb-1.5 text-[0.82rem] font-medium text-[var(--text-muted)]">Dialogue cues</div>
      <ul className="space-y-1.5">
        {relevant.map((cue) => {
          // A reason explains a suggested speaker: none for a line whose entry is gone or no longer speaks.
          const held = picked[cue.id];
          // Nor for one the narrator has just given to someone else.
          const reason =
            (!held || held.to === cue.speaker_entity_id) && speakerOptions.some((option) => option.value === cue.speaker_entity_id)
              ? cueSuggestionReason(cue)
              : undefined;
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
                  <CueSpeakerPicker
                    cue={cue}
                    value={held?.to ?? cue.speaker_entity_id ?? UNKNOWN_SPEAKER}
                    held={held !== undefined}
                    paragraphs={texts[cue.chapterId]}
                    entities={entities}
                    types={types}
                    cues={cues ?? []}
                    own={entity.id}
                    heading={chapters.find((chapter) => chapter.id === cue.chapterId)}
                    busy={busy}
                    onPick={(value) => onPick?.(cue, value)}
                  />
                )}
                {!readOnly && held && (
                  <span role="status" className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Not saved yet
                  </span>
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
