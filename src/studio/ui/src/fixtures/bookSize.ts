import type { TrackMapping } from '../api/contracts/chapterTrackMap';
import type { TracksProject } from '../api/contracts/tracks';
import type { ManuscriptChapter, ManuscriptParagraph } from '../types';
import { makeChapters } from './chapters';
import { sampleSpeakers } from './speakers';

// A book of a given length for the performance benchmark (`?mockBookHours=17`, scripts/dev/page-bench.mjs). Narration runs at about 9,000
// words an hour; a chapter is about 3,500 words and a paragraph about 90, which is what the imports of real novels produce. Pure and
// deterministic: no clock, no random value.

const WORDS_PER_HOUR = 9000;
const WORDS_PER_CHAPTER = 3500;
const WORDS_PER_PARAGRAPH = 90;

export function bookOfHours(hours: number): { chapters: ManuscriptChapter[]; paragraphs: ManuscriptParagraph[] } {
  const chapterCount = Math.max(1, Math.round((hours * WORDS_PER_HOUR) / WORDS_PER_CHAPTER));
  const perChapter = Math.round(WORDS_PER_CHAPTER / WORDS_PER_PARAGRAPH);
  const chapters = makeChapters({ shape: 'titleAndSubtitle', count: chapterCount }).map((chapter) => ({ ...chapter, wordCount: WORDS_PER_CHAPTER }));
  const paragraphs = chapters.flatMap((chapter, c) =>
    Array.from({ length: perChapter }, (_, local): ManuscriptParagraph => {
      const index = c * perChapter + local;
      const speaker = sampleSpeakers[index % sampleSpeakers.length];
      const words = Array.from({ length: WORDS_PER_PARAGRAPH }, (_w, w) => `word${(index * 7 + w) % 997}${(w + 1) % 12 === 0 ? '.' : ''}`);
      return {
        id: `p-${index + 1}`,
        chapterId: chapter.id,
        chapter: chapter.title,
        index: local,
        sourceLine: 10 + index,
        text: `“${words.join(' ')}” said ${speaker.name}.`,
        entityIds: [speaker.id],
      };
    }),
  );
  return { chapters, paragraphs };
}

const ITEMS_PER_TRACK = 100;
const SECONDS_PER_WORD = 3600 / WORDS_PER_HOUR;

/**
 * The saved REAPER project of that book, for the same benchmark: one track a chapter holding `itemsPerTrack` takes laid end to end over the chapter's narrated
 * length (the size of the seeded books of scripts/dev/host-read-bench.mjs: 100 takes a chapter), and each chapter linked to its track. Without it the benchmark's
 * tracks answers are the five-track Alice project whatever the book's size, and the pages' reads of the tracks cost nothing at 40 hours.
 */
export function bookTracks(
  chapters: readonly ManuscriptChapter[],
  itemsPerTrack = ITEMS_PER_TRACK,
): { tracksProject: TracksProject; chapterTrackMappings: TrackMapping[] } {
  const take = (chapter: number, at: number) => `${String(chapter).padStart(4, '0')}${String(at).padStart(4, '0')}`;
  const tracksProject: TracksProject = {
    path: 'C:/Projects/Bench-Book/Bench.rpp',
    tracks: chapters.map((chapter, c) => {
      const length = (chapter.wordCount * SECONDS_PER_WORD) / itemsPerTrack;
      return {
        guid: `{B0000000-0000-4000-8000-${String(c + 1).padStart(12, '0')}}`,
        index: c,
        name: chapter.title,
        color: '',
        muted: false,
        soloed: false,
        depth: 0,
        isFolder: false,
        items: Array.from({ length: itemsPerTrack }, (_, i) => ({
          guid: `{B1${take(c + 1, i + 1)}-0000-4000-8000-000000000000}`,
          position: i * length,
          length,
          name: `ch${c + 1}_take${i + 1}.wav`,
          sourceKind: 'WAVE',
          sourceFile: `C:/Projects/Bench-Book/media/ch${c + 1}_take${i + 1}.wav`,
          sourceAvailable: true,
          supported: true,
          takeGuid: `{B2${take(c + 1, i + 1)}-0000-4000-8000-000000000000}`,
          sourceStart: 0,
          playRate: 1,
        })),
      };
    }),
  };
  const chapterTrackMappings: TrackMapping[] = chapters.map((chapter, c) => ({
    trackGuid: tracksProject.tracks[c].guid,
    chapterId: chapter.id,
    chapterTitle: chapter.title,
    confirmedAt: '2026-09-01T12:00:00Z',
  }));
  return { tracksProject, chapterTrackMappings };
}
