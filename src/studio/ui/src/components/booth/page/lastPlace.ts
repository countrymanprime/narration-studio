// Where the narrator left the Booth, per project: the chapter and the place in it. Opening the Booth with no chapter asked for returns to it.
// The chapter is the project's one last chapter (`sharedChapter.ts`), shared by every page that works in a chapter; the Booth keeps only
// the place in each chapter here (`loadChapterPlace`), so a chapter the narrator comes back to opens where they left that chapter, not at its top,
// when nothing recorded says further (resume/resumeStart.ts).
// A per-viewer convenience in browser storage, never a host field (docs/reference/data-files.md has no row for it, as for the Script reader's
// position and the project's last chapter). The chapter is written only when it was chosen (`saveLastPlace`'s `keepChapter`), never for the chapter the Booth fell back to. Storage can be missing, full or blocked, so every access is guarded and the Booth then opens as it
// would have without it.

import { readProjectStorage, writeProjectStorage, type LegacyEntry } from '../../../projectFolder';
import { loadSharedChapter, saveSharedChapter } from '../../../sharedChapter';

export type LastPlace = { chapterId: string; paragraphId: string; word: number };

const PROJECT_KEY_CHAPTER_PLACES = 'booth.chapterPlaces';

const parseObject = (raw: string | null): Record<string, unknown> | null => {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
const atOf = (value: unknown): number => {
  const at = (value as { at?: unknown } | null)?.at;
  return typeof at === 'number' && Number.isFinite(at) ? at : 0;
};

/** Two old spellings both hold chapter places: merged chapter by chapter, the place left most recently (the larger `at`) winning, the first spelling on a tie. */
function mergedChapterPlaces(entries: LegacyEntry[]): string {
  const merged: Record<string, unknown> = {};
  for (const entry of entries) {
    for (const [chapterId, value] of Object.entries(parseObject(entry.value) ?? {})) {
      if (!(chapterId in merged) || atOf(value) > atOf(merged[chapterId])) merged[chapterId] = value;
    }
  }
  return Object.keys(merged).length > 0 ? JSON.stringify(merged) : entries[0]!.value;
}

/** Where the narrator was last, in the project's last chapter: null when no chapter is kept. The paragraph is the one kept for that chapter, empty when none is. */
export function loadLastPlace(projectFolder: string): LastPlace | null {
  const chapterId = loadSharedChapter(projectFolder);
  if (!chapterId) return null;
  const kept = loadChapterPlace(projectFolder, chapterId);
  return { chapterId, paragraphId: kept?.paragraphId ?? '', word: kept?.word ?? 0 };
}

/**
 * The rule for which chapter a page opens on when none is asked: the kept place, when its chapter is still in the list (`chapterIds`, undefined until the
 * list is read), else null (nothing kept, a chapter that is gone, the list not read yet). The Booth and the Companion both ask it, so what is remembered
 * wins the same way in both; when it says null, both follow the DAW's chapter (`useFollowDawOnOpen`).
 */
export function keptChapterIn(place: LastPlace | null, chapterIds: readonly string[] | undefined): LastPlace | null {
  return place && chapterIds?.includes(place.chapterId) ? place : null;
}

/**
 * Which chapter on screen is the project's last chapter, and which of those is a choice: a link's (an address without the Booth's own mark) or the narrator's own pick, by the id they picked, is
 * a choice; the kept chapter is only opened on; anything else (the DAW's chapter, the first) is neither and is never written.
 */
export function chapterChoice(input: { askedByLink: boolean; kept: string | undefined; narratorChose: string | null; shown: string }): {
  keep: boolean;
  choice: boolean;
} {
  const choice = input.askedByLink || (input.narratorChose !== null && input.narratorChose === input.shown);
  return { keep: choice || input.kept === input.shown, choice };
}

/**
 * Keeps the place in a chapter, and the chapter as the project's last when `keepChapter` says it was chosen or kept (`chapterChoice`); the chapter is written as opened on, never as a choice (the Booth announces a choice once, in `useChapterResume`). The chapter the
 * Booth fell back to (the DAW's, the first) is nobody's choice and is not written: opening a page never overwrites the project's chapter (#4099).
 */
export function saveLastPlace(projectFolder: string, place: LastPlace, keepChapter: boolean): void {
  if (keepChapter) saveSharedChapter(projectFolder, place.chapterId); // unavailable storage: the Booth then opens on the DAW's chapter or the first, as it did
  saveChapterPlace(projectFolder, place);
}

/** A place in one chapter: the paragraph and the word in it. */
export type ChapterPlace = { paragraphId: string; word: number };

/** How many chapters' places a project keeps; the ones left longest ago go first. */
export const CHAPTER_PLACES_KEPT = 400;

type KeptPlaces = Record<string, ChapterPlace & { at: number }>;

function readChapterPlaces(projectFolder: string): KeptPlaces {
  try {
    const raw = readProjectStorage(PROJECT_KEY_CHAPTER_PLACES, projectFolder, mergedChapterPlaces);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const places: KeptPlaces = {};
    for (const [chapterId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== 'object' || value === null) continue;
      const { paragraphId, word, at } = value as Record<string, unknown>;
      if (typeof paragraphId !== 'string' || paragraphId === '') continue;
      places[chapterId] = {
        paragraphId,
        word: typeof word === 'number' && Number.isFinite(word) && word > 0 ? Math.floor(word) : 0,
        at: typeof at === 'number' && Number.isFinite(at) ? at : 0,
      };
    }
    return places;
  } catch {
    return {};
  }
}

function saveChapterPlace(projectFolder: string, place: LastPlace): void {
  if (!place.paragraphId) return;
  const places = readChapterPlaces(projectFolder);
  const latest = Math.max(0, ...Object.values(places).map((kept) => kept.at)) + 1;
  places[place.chapterId] = { paragraphId: place.paragraphId, word: place.word, at: latest };
  const kept = Object.entries(places)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, CHAPTER_PLACES_KEPT);
  writeProjectStorage(PROJECT_KEY_CHAPTER_PLACES, projectFolder, JSON.stringify(Object.fromEntries(kept))); // unavailable storage: a chapter then opens where its recording ends, or at its top
}

/** Where the narrator last was in `chapterId` of this project, or null when the Booth keeps nothing for it. */
export function loadChapterPlace(projectFolder: string, chapterId: string): ChapterPlace | null {
  const kept = readChapterPlaces(projectFolder)[chapterId];
  return kept ? { paragraphId: kept.paragraphId, word: kept.word } : null;
}
