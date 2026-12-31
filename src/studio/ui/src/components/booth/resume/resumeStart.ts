import type { RecordedThrough } from '../../../api/contracts/manuscript';
import type { ReadingParagraph } from '../reading/boothUnits';
import type { ChapterPlace, ChosenStart } from '../page/lastPlace';
import type { OpenedResume } from './resumeOfferModel';
import { clamp } from '../../../clamp';

/**
 * Why the Booth opened a chapter where it did: a target the narrator came with (a pickup line, a flagged line, a go-to link, Start
 * from here), the word after the last one recorded, the place the narrator last read to in the chapter, or its top.
 */
type ResumeReason = 'explicit' | 'chosen' | 'recorded' | 'kept' | 'start';

export type ResumeStart = { place: ChapterPlace | null; reason: ResumeReason };

const wordsOf = (text: string): string[] => text.match(/\S+/g) ?? [];

/** The place, kept inside the paragraph when the text has shortened since; null when the paragraph is gone. */
function within(paragraphs: readonly ReadingParagraph[], place: ChapterPlace): ChapterPlace | null {
  const paragraph = paragraphs.find((item) => item.id === place.paragraphId);
  if (!paragraph) return null;
  return { paragraphId: paragraph.id, word: clamp(place.word, 0, wordsOf(paragraph.text).length - 1) };
}

/** The word after `place`: the next in its paragraph, or the next paragraph's first; the place itself at the chapter's last word. */
function after(paragraphs: readonly ReadingParagraph[], place: ChapterPlace): ChapterPlace {
  const index = paragraphs.findIndex((item) => item.id === place.paragraphId);
  const count = wordsOf(paragraphs[index]?.text ?? '').length;
  if (place.word + 1 < count) return { paragraphId: place.paragraphId, word: place.word + 1 };
  const next = paragraphs.slice(index + 1).find((item) => wordsOf(item.text).length > 0);
  return next ? { paragraphId: next.id, word: 0 } : place;
}

/** The word after the last one recorded: where a chapter's recording ends (`recordedThrough`, the host's one value); null when the text no longer has it. */
export function afterRecorded(paragraphs: readonly ReadingParagraph[], recorded: RecordedThrough): ChapterPlace | null {
  const last = within(paragraphs, recorded);
  return last ? after(paragraphs, last) : null;
}

/**
 * Where the Booth opens a chapter (the owner's order, #2251): an explicit target always wins and is placed by its own code; then a start
 * the narrator chose by hand in a chapter with nothing recorded, while its paragraph's words are as they were (#3858); then the
 * word after the last one the recording reaches (`recordedThrough`, the host's one value), so a half-recorded chapter reopens at the
 * half; a chapter the host is sure has nothing recorded opens at its top (#3858); else the place the narrator last read to in this chapter (kept
 * per project and chapter); then the top. A complete chapter has
 * nothing left to record, so it opens where the narrator left it, else at the top. A recorded or kept paragraph the text no longer has
 * (the script was edited) is passed over rather than guessed at.
 */
export function resumeStart(args: {
  paragraphs: readonly ReadingParagraph[];
  explicit?: boolean;
  recorded?: RecordedThrough;
  kept?: ChapterPlace | null;
  /** The word the narrator chose to start at, in a chapter with nothing recorded. */
  chosen?: ChosenStart | null;
  /** The host is sure the chapter has no recording (`nothingRecorded`); false when it has one or cannot say. */
  nothingRecorded?: boolean;
}): ResumeStart {
  const { paragraphs, explicit, recorded, kept, chosen, nothingRecorded } = args;
  if (explicit) return { place: null, reason: 'explicit' };
  if (!recorded && chosen && paragraphs.some((item) => item.id === chosen.paragraphId && item.text === chosen.paragraph)) {
    return { place: { paragraphId: chosen.paragraphId, word: chosen.word }, reason: 'chosen' };
  }
  const end = recorded && !recorded.complete ? afterRecorded(paragraphs, recorded) : null;
  if (end) return { place: end, reason: 'recorded' };
  // With nothing recorded the chapter starts at its beginning, wherever it was last read (#3858). Where the host cannot say, the kept place stands.
  const left = kept && !nothingRecorded ? within(paragraphs, kept) : null;
  if (left) return { place: left, reason: 'kept' };
  return { place: null, reason: 'start' };
}

/**
 * The start as the resume line offers it back (`OpenedResume`): the one place the two vocabularies meet, so a reason added above is
 * mapped here and nowhere else. Null when the chapter opened at its top or at a target the narrator came with: nothing to offer back.
 */
export function openedResume(start: ResumeStart): OpenedResume | null {
  if (!start.place) return null;
  return { ...start.place, why: start.reason === 'recorded' ? 'recording' : 'left' };
}
