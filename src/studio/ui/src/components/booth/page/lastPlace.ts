// Where the narrator left the Booth, per project: the chapter and the place in it. Opening the Booth with no chapter asked for returns to it.
// The chapter is the project's one last chapter (`sharedChapter.ts`), shared by every page that works in a chapter; the Booth keeps only
// the place in each chapter here (`loadChapterPlace`), so a chapter the narrator comes back to opens where they left that chapter, not at its top,
// when nothing recorded says further (resume/resumeStart.ts).
// A per-viewer convenience in browser storage, never a host field (docs/reference/data-files.md has no row for it, as for the Script reader's
// position and the project's last chapter). Storage can be missing, full or blocked, so every access is guarded and the Booth then opens as it
// would have without it.

import { projectStorageKey, readProjectStorage, writeProjectStorage, type LegacyEntry } from '../../../projectFolder';
import { loadSharedChapter } from '../../../sharedChapter';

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

const tookKey = (projectFolder: string, chapterId: string): string => projectStorageKey(`booth.took.${chapterId}`, projectFolder);

const chosenKey = (projectFolder: string, chapterId: string): string => projectStorageKey(`booth.chosen.${chapterId}`, projectFolder);

/**
 * A start the narrator chose, with what it was chosen against: the paragraph's words and where the recording ended then. Record punches over
 * the audio at the chosen word, so a change to either drops the choice (resume/resumeStart.ts).
 */
export type ChosenStart = ChapterPlace & { paragraph: string; through: string };

/** What the chapter's recording is, as one comparable value (where it ends and how much audio the saved track holds); empty when nothing says any of it is recorded. */
export const recordingMark = (at: { through: ChapterPlace; seconds?: number } | undefined): string =>
  at ? `${at.through.paragraphId}:${at.through.word}:${at.seconds ?? ''}` : '';

/**
 * The word the narrator chose to start at and has not recorded from yet, kept for this run of the app so it is still chosen after they leave
 * the Booth (#3858); null lets it go.
 */
export function keepChosenStart(projectFolder: string, chapterId: string, place: ChosenStart | null): void {
  try {
    if (place) window.sessionStorage.setItem(chosenKey(projectFolder, chapterId), JSON.stringify(place));
    else window.sessionStorage.removeItem(chosenKey(projectFolder, chapterId));
  } catch {
    // Blocked storage keeps no place either: the chapter then opens as the recording and the kept place say.
  }
}

export function chosenStartOf(projectFolder: string, chapterId: string): ChosenStart | null {
  try {
    const kept = parseObject(window.sessionStorage.getItem(chosenKey(projectFolder, chapterId)));
    const { paragraphId, word, paragraph, through } = kept ?? {};
    return typeof paragraphId === 'string' && typeof word === 'number' && typeof paragraph === 'string' && typeof through === 'string'
      ? { paragraphId, word, paragraph, through }
      : null;
  } catch {
    return null;
  }
}

/** A take began in this chapter. The host's "nothing recorded" can be a read from before it, so for this run of the app the chapter is not one, and a chosen start is used up. */
export function noteTake(projectFolder: string, chapterId: string): void {
  keepChosenStart(projectFolder, chapterId, null);
  try {
    window.sessionStorage.setItem(tookKey(projectFolder, chapterId), '1');
  } catch {
    // Blocked storage keeps no place either, so there is none to hold on to.
  }
}

export function tookThisRun(projectFolder: string, chapterId: string): boolean {
  try {
    return window.sessionStorage.getItem(tookKey(projectFolder, chapterId)) !== null;
  } catch {
    return false;
  }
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
 * Keeps the narrator's place in a chapter (the paragraph and the word), which is all the Booth keeps by itself: the project's last chapter is written only at the narrator's own action, in
 * `choose` and at the click of a link (`navigation/openChapterIn.ts`), never from opening or from the address (#4099).
 */
export function saveLastPlace(projectFolder: string, place: LastPlace): void {
  saveChapterPlace(projectFolder, place);
}

/** A place in one chapter: the paragraph and the word in it. */
export type ChapterPlace = { paragraphId: string; word: number };

/** How many chapters' places a project keeps; the ones left longest ago go first. */
export const CHAPTER_PLACES_KEPT = 400;

type KeptPlaces = Record<string, ChapterPlace & { at: number }>;

function readChapterPlaces(projectFolder: string, storageKey: string): KeptPlaces {
  try {
    const raw = readProjectStorage(storageKey, projectFolder, mergedChapterPlaces);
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

/** Keeps a place in one chapter. `storageKey` keeps another page's places apart from the Booth's (Editing's cursor, `editingPlace.ts`). */
export function saveChapterPlace(projectFolder: string, place: LastPlace, storageKey: string = PROJECT_KEY_CHAPTER_PLACES): void {
  if (!place.paragraphId) return;
  const places = readChapterPlaces(projectFolder, storageKey);
  const latest = Math.max(0, ...Object.values(places).map((kept) => kept.at)) + 1;
  places[place.chapterId] = { paragraphId: place.paragraphId, word: place.word, at: latest };
  const kept = Object.entries(places)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, CHAPTER_PLACES_KEPT);
  writeProjectStorage(storageKey, projectFolder, JSON.stringify(Object.fromEntries(kept))); // unavailable storage: a chapter then opens where its recording ends, or at its top
}

/** Where the narrator last was in `chapterId` of this project, or null when nothing is kept for it. */
export function loadChapterPlace(projectFolder: string, chapterId: string, storageKey: string = PROJECT_KEY_CHAPTER_PLACES): ChapterPlace | null {
  const kept = readChapterPlaces(projectFolder, storageKey)[chapterId];
  return kept ? { paragraphId: kept.paragraphId, word: kept.word } : null;
}
