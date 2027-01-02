// The journalled bookmark commands: add, set the stopping place, edit and remove, each with the host command that takes it back.
// They take the port and the store as arguments, so a page calls them with `usePort('bookmarks')`, `useJournal()` and
// `useStoreHandle()` and writes no journalling of its own. They send ids, offsets and plain text only. A host refusal comes back
// as the host's own sentence and journals nothing. After each command and each undo the `bookmarks` slot is loaded, and once more if that read fails.

import { readChapterText } from '../readChapterText';
import type { Bookmark, BookmarksApi } from '../../api/contracts/bookmarks';
import type { ManuscriptApi } from '../../api/contracts/manuscript';
import { headingName } from '../../chapterHeading';
import { bookmarkSnippet } from '../../bookmarkSnippet';
import type { Command, Journal, Result } from '../journal/createJournal';
import type { StudioRegistry } from '../slots';
import type { StudioStore } from '../store/createStudioStore';
import { hasVisibleText, isolatedIfRtl } from '../../visibleText';
import { named, type Named } from './named';
import { currentId, firstId, goneForGood, renamed } from './renames';

export type BookmarkEnv = {
  journal: Pick<Journal, 'act'>;
  port: BookmarksApi;
  /** Read for the words a bookmark with no label sits on, so the change can name it (#4777). */
  manuscript: Pick<ManuscriptApi, 'manuscriptParagraphs'>;
  store: Pick<StudioStore<StudioRegistry>, 'getState' | 'load' | 'ensure' | 'keyed'>;
};

/** A spot in the manuscript: a line and a UTF-16 offset in its text. */
export type BookmarkSpot = { chapterId: string; paragraphId: string; offset: number };

export type AddedBookmark = { bookmark: Bookmark; created: boolean };

const refuse = (code: string, reason: string): Result<never> => ({ ok: false, refusal: { code, reason } });

/** The host's sentence as the refusal; the mock and the Wails client both throw an `Error` carrying it. */
const refused = (error: unknown): Result<never> => refuse('host-refused', error instanceof Error ? error.message : 'The host refused that change.');

const sameSpot = (a: BookmarkSpot, b: BookmarkSpot): boolean => a.chapterId === b.chapterId && a.paragraphId === b.paragraphId && a.offset === b.offset;

/** The chapter's stopping place in a list, if it has one. */
const stopOf = (list: readonly Bookmark[], chapterId: string): Bookmark | undefined =>
  list.find((bookmark) => bookmark.kind === 'stop' && bookmark.chapterId === chapterId);

/**
 * Loads the slot, and once more in the background when the read after a change fails; a failed load is recorded by the store (once no older read can still answer), and the change that was made stands. After a command or an undo
 * (`afterWrite`) the read starts after the write and supersedes the reads before it: no event announces the write, so a read that began before it (a focus
 * refresh, the mount's) must not be taken for the answer, whether the new read answers or fails.
 */
const reload = (env: BookmarkEnv, afterWrite = true): Promise<void> =>
  env.store.load('bookmarks', { afterWrite }).catch(() => {
    // The list on screen is from before the change: ask once more, without holding up the caller, so one failed read does not leave the ribbons stale.
    // A plain load: the failed read already superseded every read from before the change, and superseding again would throw away a good answer that is still out.
    if (afterWrite) void env.store.load('bookmarks').catch(() => undefined);
  });

/** Runs a host call and answers its result, or the host's sentence when it refuses. */
async function attempt<T>(call: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await call() };
  } catch (error) {
    return refused(error);
  }
}

/** The bookmark as the slot holds it; the slot is read first when nothing has loaded it yet. */
async function bookmarkFromSlot(env: BookmarkEnv, id: string): Promise<Bookmark | null> {
  if (!env.store.getState().slots.bookmarks) await reload(env, false);
  return env.store.getState().slots.bookmarks?.find((bookmark) => bookmark.id === id) ?? null;
}

type NamedBookmark = Pick<Bookmark, 'chapterId' | 'paragraphId' | 'offset' | 'stale' | 'label'>;
type Verb = 'Added' | 'Edited' | 'Deleted';

/** " in Chapter 1: …" from the list in hand; empty while it is not read. */
function inChapter(env: BookmarkEnv, chapterId: string): string {
  const chapter = env.store.getState().slots.chapters?.find((row) => row.id === chapterId);
  return chapter ? ` in ${isolatedIfRtl(headingName(chapter))}` : '';
}

/** "Added the bookmark “…”", or "Added a bookmark in Chapter 1: …" where it has no words. */
const bookmarkName = (env: BookmarkEnv, verb: Verb, bookmark: NamedBookmark, words = bookmark.label): Named =>
  named(words, (quoted) => `${verb} the bookmark ${quoted}`, `${verb} a bookmark${inChapter(env, bookmark.chapterId)}`);

/** "Set the stopping place in Chapter 1: …". */
const stopName = (env: BookmarkEnv, verb: 'Set' | 'Cleared', chapterId: string): Named => ({ label: `${verb} the stopping place${inChapter(env, chapterId)}` });

/**
 * Names the change with what is in hand, then with what the host's reads add (the chapter list, the words a bookmark with no label sits on) once
 * they answer. No change waits for them: a slow read must never hold one back, or an undo pressed meanwhile takes back the change before.
 */
function nameChange(env: BookmarkEnv, command: Command<unknown>, name: () => Named, bookmark?: NamedBookmark): void {
  const say = () => Object.assign(command, name());
  say();
  void env.store.ensure('chapters').then(say, () => undefined);
  if (!bookmark || hasVisibleText(bookmark.label)) return;
  void readChapterText(env.store, env.manuscript, bookmark.chapterId).then(
    (lines) => {
      const text = lines.find((line) => line.id === bookmark.paragraphId)?.text;
      const words = bookmarkSnippet(bookmark, () => text, 200);
      // The book's own words are cut in the history as in the message: only a label is the narrator's, and kept whole.
      name = () => ({ label: bookmarkName(env, command.label.split(' ')[0] as Verb, bookmark, words).label, detail: undefined });
      say();
    },
    () => undefined,
  );
}

const GONE = 'That bookmark is no longer there.';
const gone = (): Result<never> => refuse('bookmark-gone', GONE);

/** Whether the list still has a bookmark: the slot's word for yes, the host's before saying no. A list that cannot be read counts as yes. */
async function exists(env: BookmarkEnv, id: string): Promise<boolean> {
  const has = (list: readonly Bookmark[] | undefined) => list?.some((bookmark) => bookmark.id === id) ?? false;
  if (has(env.store.getState().slots.bookmarks)) return true;
  const listed = await attempt(() => env.port.bookmarksList());
  return !listed.ok || has(listed.value);
}

/** Runs the command through the journal and reloads the slot after the change; the inverse reloads it after the undo. */
async function journalled<R>(env: BookmarkEnv, command: Command<R>): Promise<Result<{ id: number; value: R }>> {
  const result = await env.journal.act(command);
  await reload(env);
  return result;
}

/**
 * Marks a spot. A spot that already has a bookmark returns it with `created: false` and journals nothing, so Undo can never
 * delete a bookmark the narrator made earlier (the host returns the existing one for the same spot).
 */
export async function addBookmark(env: BookmarkEnv, spot: BookmarkSpot): Promise<Result<AddedBookmark & { entryId: number | null }>> {
  const listed = await attempt(() => env.port.bookmarksList());
  if (!listed.ok) return listed;
  const existing = listed.value.find((bookmark) => bookmark.kind === 'spot' && sameSpot(bookmark, spot));
  if (existing) return { ok: true, value: { bookmark: existing, created: false, entryId: null } };
  // The id is known once the add returns; until then the command claims the whole domain.
  const touches = ['bookmarks'];
  const command: Command<Bookmark> = {
    label: 'Added a bookmark',
    touches,
    async run() {
      const added = await attempt(() => env.port.bookmarksAdd(spot.chapterId, spot.paragraphId, spot.offset));
      if (added.ok) touches[0] = `bookmarks/${added.value.id}`;
      return added;
    },
    async undo(bookmark: Bookmark) {
      const now = currentId(env.journal, bookmark.id);
      // The host removes a bookmark it does not have without a word, which would spend the step on nothing (#4684).
      const removed = (await exists(env, now)) ? await attempt(() => env.port.bookmarksRemove(now)) : goneForGood(GONE);
      await reload(env);
      return removed;
    },
  };
  const spotted: NamedBookmark = { ...spot, stale: false, label: '' };
  nameChange(env, command, () => bookmarkName(env, 'Added', spotted), spotted);
  const result = await journalled<Bookmark>(env, command);
  return result.ok ? { ok: true, value: { bookmark: result.value.value, created: true, entryId: result.value.id } } : result;
}

export type SetStop = { stop: Bookmark; replaced: Bookmark | null; entryId: number | null };

/** Runs BookmarksSetStop and answers the chapter's stop in the list it returns. */
async function placeStop(env: BookmarkEnv, spot: BookmarkSpot): Promise<Result<Bookmark>> {
  const placed = await attempt(() => env.port.bookmarksSetStop(spot.chapterId, spot.paragraphId, spot.offset));
  if (!placed.ok) return placed;
  const stop = stopOf(placed.value, spot.chapterId);
  return stop ? { ok: true, value: stop } : refuse('stop-missing', 'The stopping place was not kept.');
}

/** Puts a stop back at its spot with its label and note. */
async function restoreStop(env: BookmarkEnv, old: Bookmark): Promise<Result<Bookmark>> {
  const placed = await placeStop(env, old);
  if (!placed.ok || (old.label === '' && old.note === '')) return placed;
  return attempt(() => env.port.bookmarksUpdate(placed.value.id, old.label, old.note));
}

/**
 * Makes a spot the chapter's stopping place ("Read to here"), replacing the stop the chapter had. It only marks the place. The spot the stop
 * already holds journals nothing. Undo puts the old stop back (with its label and note) or removes the new one, and is refused once the
 * chapter's stop has changed since, so it never undoes a stop the narrator set later.
 */
export async function setStop(env: BookmarkEnv, spot: BookmarkSpot): Promise<Result<SetStop>> {
  const listed = await attempt(() => env.port.bookmarksList());
  if (!listed.ok) return listed;
  const before = stopOf(listed.value, spot.chapterId) ?? null;
  if (before && sameSpot(before, spot)) return { ok: true, value: { stop: before, replaced: null, entryId: null } };
  const first = (id: string) => `bookmarks/${firstId(env.journal, id)}`;
  const touches = before ? [first(before.id)] : ['bookmarks'];
  const command: Command<Bookmark> = {
    label: 'Set the stopping place',
    touches,
    async run() {
      const placed = await placeStop(env, spot);
      if (placed.ok) touches.splice(0, touches.length, first(placed.value.id), ...(before ? [first(before.id)] : []));
      return placed;
    },
    async undo(stop: Bookmark) {
      const now = await attempt(() => env.port.bookmarksList());
      if (!now.ok) return now;
      const current = currentId(env.journal, stop.id);
      const there = stopOf(now.value, spot.chapterId);
      // No stopping place at all: the step can never run, so it goes (#4684).
      if (!there) return goneForGood(GONE);
      if (there.id !== current) {
        return refuse('stop-changed', 'The stopping place has changed since, so it was left where it is.');
      }
      const undone = before ? await restoreStop(env, before) : await attempt(() => env.port.bookmarksRemove(current));
      // The old stop is back, under whatever name the host gave it: the steps about it follow.
      if (before && undone.ok) renamed(env.journal, currentId(env.journal, before.id), (undone.value as Bookmark).id);
      await reload(env);
      return undone;
    },
  };
  nameChange(env, command, () => stopName(env, 'Set', spot.chapterId));
  const result = await journalled<Bookmark>(env, command);
  return result.ok ? { ok: true, value: { stop: result.value.value, replaced: before, entryId: result.value.id } } : result;
}

/** Replaces a bookmark's label and note. The inverse puts back the text the slot held. */
export async function editBookmark(env: BookmarkEnv, id: string, label: string, note: string): Promise<Result<{ bookmark: Bookmark; entryId: number }>> {
  const before = await bookmarkFromSlot(env, id);
  if (!before) return gone();
  const command: Command<Bookmark> = {
    label: 'Edited a bookmark',
    touches: [`bookmarks/${firstId(env.journal, id)}`],
    run: () => attempt(() => env.port.bookmarksUpdate(id, label, note)),
    async undo() {
      const now = currentId(env.journal, id);
      const restored = await attempt(() => env.port.bookmarksUpdate(now, before.label, before.note));
      await reload(env);
      // Refused because it is not there: the step can never run, so it goes, with the host's sentence.
      return restored.ok || (await exists(env, now)) ? restored : goneForGood(restored.refusal.reason);
    },
  };
  nameChange(env, command, () => bookmarkName(env, 'Edited', before), before);
  const result = await journalled<Bookmark>(env, command);
  return result.ok ? { ok: true, value: { bookmark: result.value.value, entryId: result.value.id } } : result;
}

/**
 * Deletes a bookmark. The inverse adds it again at the same spot and restores its text; the host gives the recreated bookmark
 * a new id and the entry is spent once it is undone (docs/architecture/ui-state-and-journal.md#the-journal-and-undo), so a second Undo of it is refused by the journal. A spot that has a bookmark again is refused, so
 * Undo never overwrites the text of one the narrator made since.
 */
export async function removeBookmark(env: BookmarkEnv, id: string): Promise<Result<{ entryId: number; kind: Bookmark['kind'] }>> {
  const old = await bookmarkFromSlot(env, id);
  if (!old) return gone();
  const command: Command<null> = {
    label: old.kind === 'stop' ? 'Cleared the stopping place' : 'Deleted a bookmark',
    touches: [`bookmarks/${firstId(env.journal, id)}`],
    async run() {
      const removed = await attempt(() => env.port.bookmarksRemove(id));
      return removed.ok ? { ok: true, value: null } : removed;
    },
    async undo() {
      const recreated = await recreate(env, old);
      if (recreated.ok) renamed(env.journal, id, recreated.value.id);
      await reload(env);
      return recreated;
    },
  };
  if (old.kind === 'stop') nameChange(env, command, () => stopName(env, 'Cleared', old.chapterId));
  else nameChange(env, command, () => bookmarkName(env, 'Deleted', old), old);
  const result = await journalled<null>(env, command);
  return result.ok ? { ok: true, value: { entryId: result.value.id, kind: old.kind } } : result;
}

async function recreate(env: BookmarkEnv, old: Bookmark): Promise<Result<Bookmark>> {
  const listed = await attempt(() => env.port.bookmarksList());
  if (!listed.ok) return listed;
  if (old.kind === 'stop') {
    if (stopOf(listed.value, old.chapterId)) return refuse('stop-taken', 'This chapter has a stopping place again, so the cleared one was left off.');
    return restoreStop(env, old);
  }
  if (listed.value.some((bookmark) => bookmark.kind === 'spot' && sameSpot(bookmark, old))) {
    return refuse('spot-taken', 'That spot has a bookmark again, so the deleted one was left off.');
  }
  const added = await attempt(() => env.port.bookmarksAdd(old.chapterId, old.paragraphId, old.offset));
  if (!added.ok) return added;
  return attempt(() => env.port.bookmarksUpdate(added.value.id, old.label, old.note));
}
