import { isolatedIfRtl } from '../../../visibleText';
/**
 * How long the Booth waits between asking a listening session to pause or resume and the sound starting or the listening coming back: one capture chunk of
 * the speech recognizer (0.32 s, `CHUNK_SECONDS` in the teleprompter sidecar), which is how often it reads the control file, and a little more. The
 * phase 5 spike in docs/prds/character-voice-samples.prd.md explains it.
 */
export const PAUSE_GRACE_MS = 350;

export const CANT_TELL_START = "Can't tell whether a take is recording";

/** What the Booth says when the DAW has gone quiet, so it cannot tell whether a take is recording. */
export function cantTellSentence(checkedAt: number | null, now: number): string {
  const heard = checkedAt === null ? 'not heard yet' : `last heard ${Math.max(0, Math.round((now - checkedAt) / 1000))} s ago`;
  return `${CANT_TELL_START} (${heard}).`;
}

/** The speaker label of a phrase nobody speaks in quotes: Narration, whose samples are kept under the character id `narration`. */
export const NARRATION_SPEAKER = 'Narration';

/** What the Booth says when a speaker has no voice sample to play. */
export const noSampleSentence = (speaker: string): string => `No voice sample for ${isolatedIfRtl(speaker)} yet. Mark one in Editing.`;

/** Why a voice with samples in the project has none to play here: the list could not be read. */
export const SAMPLES_UNREAD = 'The voice samples were not read.';
