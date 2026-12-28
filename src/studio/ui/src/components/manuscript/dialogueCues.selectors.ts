// The one rule every page (Script, Booth, Editing) draws a quoted line's speaker chip by: who it can name, and whether it is solid
// (confirmed) or dashed (suggested). Pure; types only.
import type { GuideDialogueCue, GuideEntity, GuideType } from '../../types';
import { isCharacter } from '../../storyBibleTypes.selectors';

/** How a quoted line's speaker chip is drawn: `confirmed` (solid) once the narrator confirmed or picked the speaker, `suggested`
 * (dashed) for any speaker found automatically, `unknown` ("?") for nobody. */
/** `narration`: the narrator said the line is not speech (#4257); it has no speaker and is not one still to be found. */
export type CueSpeakerState = 'confirmed' | 'suggested' | 'unknown' | 'narration';

/** Whether the narrator chose this line's speaker: a correction. Every other speaker is a suggestion. */
export const cueIsConfirmed = (cue: Pick<GuideDialogueCue, 'corrected' | 'speaker_source'>): boolean => cue.corrected || cue.speaker_source === 'correction';

/** The chip state of a line whose speaker is `speaker` (null for nobody the page can name). */
export const cueSpeakerState = (cue: Pick<GuideDialogueCue, 'corrected' | 'speaker_source'>, speaker: unknown): CueSpeakerState =>
  cue.speaker_source === 'narration' ? 'narration' : !speaker ? 'unknown' : cueIsConfirmed(cue) ? 'confirmed' : 'suggested';

/** A line set to narration that stands in no quotation marks: it is plain text again, with no chip. A quotation's offsets take in its
 * two marks and its `quote_text` does not, so anything else is not one. */
export const isPlainNarration = (cue: Pick<GuideDialogueCue, 'speaker_source' | 'quote_start' | 'quote_end' | 'quote_text'>): boolean =>
  cue.speaker_source === 'narration' && cue.quote_end - cue.quote_start !== [...cue.quote_text].length + 2;

/** The entries a line's chip can name: every character (`isCharacter`: a speaking type, or a Needs Review or Draft entry not yet
 * filed), the same list the speaker picker offers. A line given to any other entry (a place, an item) has no speaker. */
export function cueSpeakerEntries<E extends Pick<GuideEntity, 'category'>>(entries: readonly E[], types: readonly GuideType[]): E[] {
  return entries.filter((entry) => isCharacter(types, entry.category));
}

/** The sentence a local model gave for the speaker it suggested, for a line still showing that suggestion; nothing for any other
 * line. It is the model's own words: draw it as plain text, never as markup. */
export const cueSuggestionReason = (cue: Pick<GuideDialogueCue, 'corrected' | 'speaker_source' | 'evidence'>): string | undefined =>
  !cueIsConfirmed(cue) && cue.speaker_source === 'local-model' ? cue.evidence.reason?.trim() || undefined : undefined;

/** What every page calls a speaker the local model suggested: a chip's tooltip, and the start of the reason's line. */
export const SUGGESTED_BY_MODEL = 'Suggested by the local model';

/** The one line every page shows for a local model's reason (`cueSuggestionReason`). */
export const suggestionReasonLine = (reason: string): string => `${SUGGESTED_BY_MODEL}: ${reason}`;
