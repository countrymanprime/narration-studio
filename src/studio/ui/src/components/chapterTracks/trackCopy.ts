// The copy of a project's tracks and chapter links the page keeps in browser storage, so a relaunch paints with the chapter list before the host answers (#4303).
// A per-viewer convenience, never a host field: it is only a cache of what the host last said, replaced whole by every real answer, and safe to delete.
// Two parts, each with the stamp taken before its read (`TracksStamp`): the links (with their detail) and the tracks as an outline with no items
// (a track's counts, never its items, which are up to several MB). The copy never reaches a media URL: `recordedEnd.sourceFile` in the detail is a name
// a screen shows, and playback reads items from a real read of this run only. Storage can be missing, full or blocked, so every access is guarded.

import { readProjectStorage, writeProjectStorage, projectStorageKey, folderKey } from '../../projectFolder';
import { trackCopySchema } from '../../api/schemas/trackCopy';
import { TRACK_COPY_SCHEMA, type TrackCopy } from '../../api/contracts/trackCopy';

/** The storage name of one project's copy (`narration.chapterTracks.copy.<folderKey>`). */
export const PROJECT_KEY_COPY = 'chapterTracks.copy';
/** The key of the list of projects that hold a copy, newest first, so the oldest can be removed. */
export const TRACK_COPY_INDEX_KEY = 'narration.chapterTracks.index';
/** How many projects keep a copy; writing a fifth removes the oldest. */
export const TRACK_COPY_MAX_PROJECTS = 4;
/** The links' detail is left out of a copy when it is longer than this many characters (a 5000-chapter book): the links alone still paint. */
export const TRACK_COPY_MAX_DETAIL_CHARS = 1_500_000;

/** Removes a stored key; false when storage refused (blocked), in which case the key stays and a later write overwrites it. Never throws. */
const removeKey = (key: string): boolean => {
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
};

/** What every copy's storage key starts with: the only keys this file ever removes, whatever an index says. */
const COPY_KEY_PREFIX = projectStorageKey(PROJECT_KEY_COPY, '');

/** The index's entries that name a copy; anything else in a damaged or foreign index is not ours and is left in storage. */
function readIndex(): string[] {
  try {
    const raw = window.localStorage.getItem(TRACK_COPY_INDEX_KEY);
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string' && key.startsWith(COPY_KEY_PREFIX)) : [];
  } catch {
    return [];
  }
}

function writeIndex(keys: string[]): boolean {
  try {
    window.localStorage.setItem(TRACK_COPY_INDEX_KEY, JSON.stringify(keys));
    return true;
  } catch {
    return false;
  }
}

function readItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** How far past now a copy's read time may be before it counts as from the future (clocks differ a little). */
const TRACK_COPY_CLOCK_SLACK_MS = 60_000;

/**
 * This project's copy, or undefined when there is none or it cannot be trusted: another schema (a newer or older build's), another folder, another manuscript
 * document (its links belong to the one the app has now), or not what the schema says (removed, so it is not read again). Never throws.
 */
export function readTrackCopy(projectFolder: string, documentId: string): TrackCopy | undefined {
  if (!projectFolder || !documentId) return undefined;
  const raw = readProjectStorage(PROJECT_KEY_COPY, projectFolder);
  if (raw === null) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value === 'object' && value !== null && 'schema' in value && value.schema !== TRACK_COPY_SCHEMA) return undefined;
    const parsed = trackCopySchema.safeParse(value);
    if (!parsed.success) throw new Error('not a copy');
    const copy: TrackCopy = parsed.data;
    // A copy read after the clock now (the clock was set back since it was written) cannot say how old it is: it is not shown.
    const latest = Date.now() + TRACK_COPY_CLOCK_SLACK_MS;
    if ([copy.writtenAt, copy.links?.readAt, copy.tracks?.readAt].some((at) => at !== undefined && at > latest)) return undefined;
    return copy.folder === folderKey(projectFolder) && copy.documentId === documentId ? copy : undefined;
  } catch {
    removeKey(projectStorageKey(PROJECT_KEY_COPY, projectFolder));
    return undefined;
  }
}

/**
 * Keeps `copy` for this project (the links' detail dropped when the whole copy is past TRACK_COPY_MAX_DETAIL_CHARS) and the copy index, with at most TRACK_COPY_MAX_PROJECTS
 * projects: the oldest others are removed. A full storage makes room by removing the oldest other copy and tries once more; when even that does not make room the other copy is put
 * back, this project's own older copy (now stale) is removed so none is left that the index does not name, and the write is given up silently: the page paints from the host as
 * it did before the copy.
 */
export function writeTrackCopy(projectFolder: string, copy: TrackCopy): void {
  const own = projectStorageKey(PROJECT_KEY_COPY, projectFolder);
  let text = JSON.stringify(copy);
  if (copy.links?.details && text.length > TRACK_COPY_MAX_DETAIL_CHARS) text = JSON.stringify({ ...copy, links: { ...copy.links, details: undefined } });
  const others = readIndex().filter((key) => key !== own);
  for (const old of others.slice(TRACK_COPY_MAX_PROJECTS - 1)) removeKey(old);
  const kept = others.slice(0, TRACK_COPY_MAX_PROJECTS - 1);
  if (writeProjectStorage(PROJECT_KEY_COPY, projectFolder, text)) {
    writeIndex([own, ...kept]);
    return;
  }
  const oldest = kept.at(-1);
  if (oldest !== undefined) {
    const saved = readItem(oldest);
    removeKey(oldest);
    if (writeProjectStorage(PROJECT_KEY_COPY, projectFolder, text)) {
      writeIndex([own, ...kept.slice(0, -1)]);
      return;
    }
    // Removing it did not make room: it stays as it was.
    if (saved !== null) {
      try {
        window.localStorage.setItem(oldest, saved);
      } catch {
        kept.pop();
      }
    }
  }
  removeKey(own);
  writeIndex(kept);
}

/** Runs `work` when the browser is idle (a timeout otherwise), so a write of a large copy never lands in the middle of a read's answer. */
function whenIdle(work: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(work, { timeout: 2000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(work, 0);
  return () => window.clearTimeout(id);
}

/**
 * The page's one writer of its project's copy: `set` takes a part when it differs from the last one written (a stamp check that finds nothing changed writes
 * nothing) and writes the whole copy in an idle callback; `flush` writes what is waiting now (the project closing).
 */
export function createCopyWriter(projectFolder: string, documentId: string, initial?: TrackCopy) {
  let current: TrackCopy | undefined = initial;
  const same = (value: object | undefined) => JSON.stringify(value ? { ...value, readAt: 0 } : null);
  let serialized = { links: same(initial?.links), tracks: same(initial?.tracks) };
  let cancel: (() => void) | undefined;
  const flush = () => {
    cancel?.();
    cancel = undefined;
    if (current) writeTrackCopy(projectFolder, { ...current, writtenAt: Date.now() });
  };
  return {
    set<P extends 'links' | 'tracks'>(part: P, value: NonNullable<TrackCopy[P]>): void {
      // The read time is not part of what is compared: a read that found the same answer writes nothing.
      const text = JSON.stringify({ ...value, readAt: 0 });
      if (serialized[part] === text) return;
      serialized = { ...serialized, [part]: text };
      current = { schema: TRACK_COPY_SCHEMA, folder: folderKey(projectFolder), documentId, writtenAt: 0, ...current, [part]: value };
      cancel?.();
      cancel = whenIdle(() => {
        cancel = undefined;
        flush();
      });
    },
    flush: () => {
      if (cancel) flush();
    },
  };
}
