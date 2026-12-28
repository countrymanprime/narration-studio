import { NARRATION_PICK } from '../../api/contracts/storyBible';
import { apiErrorMessage } from '../../api/errorMessage';
import type { GuideDialogueCue, StoryBibleApi } from '../../api/contracts/storyBible';
import type { Command, Journal, Result } from '../journal/createJournal';

/** The speaker a cue has when nobody is chosen, as the host spells it. */
export const UNKNOWN_SPEAKER = 'unknown';

/** A cue as the correction needs it: its id and how it stands now. With only the id (a cue the page has not read) Undo can only clear it. */
export type CueToCorrect = { id: string; speaker_entity_id?: string | null } & Partial<Pick<GuideDialogueCue, 'speaker_source' | 'corrected' | 'evidence'>>;

export type CueApi = Pick<StoryBibleApi, 'guideCorrectCue' | 'guideRestoreCue'>;

/**
 * The one command that says who speaks a quoted line (audit cluster 12, docs/research/ui-function-audit.md): Script, the Story Bible's cue list and the Booth
 * all attribute a cue through it, so each is one journal entry ("Confirmed a speaker") that Undo reverses, and a correction reads the same everywhere.
 * Undo puts the line back as it was, a suggestion as a suggestion (#4765).
 */
export function attributeCueCommand(storyBible: CueApi, cue: CueToCorrect, speakerEntityId: string): Command<null> {
  const attempt = async (call: () => Promise<void>): Promise<Result<null>> => {
    try {
      await call();
      return { ok: true, value: null };
    } catch (error) {
      return { ok: false, refusal: { code: 'host-refused', reason: apiErrorMessage(error) } };
    }
  };
  const { speaker_source: source, corrected, evidence } = cue;
  return {
    label:
      speakerEntityId === NARRATION_PICK
        ? 'Set a line to narration'
        : speakerEntityId === UNKNOWN_SPEAKER
          ? 'Set a line’s speaker to unknown'
          : 'Confirmed a speaker',
    touches: [`storyBible/cues/${cue.id}`],
    run: () => attempt(() => storyBible.guideCorrectCue(cue.id, speakerEntityId)),
    undo: () =>
      attempt(() =>
        source === undefined || corrected === undefined
          ? storyBible.guideCorrectCue(cue.id, cue.speaker_entity_id ?? UNKNOWN_SPEAKER)
          : storyBible.guideRestoreCue(cue.id, {
              speakerEntityId: cue.speaker_entity_id ?? null,
              speakerSource: source,
              corrected,
              reason: evidence?.reason,
            }),
      ),
  };
}

/** Attributes the cue through the journal. */
export const attributeCue = (journal: Pick<Journal, 'act'>, storyBible: CueApi, cue: CueToCorrect, speakerEntityId: string) =>
  journal.act<null>(attributeCueCommand(storyBible, cue, speakerEntityId));
