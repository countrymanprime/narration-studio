import { useCallback, useEffect, useMemo } from 'react';
import { readableFailure } from '../../../../api/errorMessage';
import { askFocus, type AskedFocus } from '../../../../hooks/focusIsLost';
import type { Bookmark } from '../../../../api/contracts/bookmarks';
import { overlay } from '../../../../overlay/overlayService';
import { usePort } from '../../../../ports/usePort';
import { useJournal, useStoreGeneration, useStoreHandle, useStudio } from '../../../../studio/StudioProvider';
import { addBookmark, editBookmark, removeBookmark, type BookmarkSpot } from '../../../../studio/commands/bookmarks';
import type { Result } from '../../../../studio/journal/createJournal';

/** What is said where the list could not be read, before the host's reason. */
export const BOOKMARKS_UNREAD = 'The bookmarks could not be read';

/** The toasts about a bookmark, and those about the stopping place: a newer one takes the place of the one before, so "added" and "deleted" never stand together. */
export const BOOKMARK_TOPIC = 'bookmark';
export const STOP_TOPIC = 'stopping-place';

export type BookmarksFailure = { message: string; retry: () => Promise<void> };

export type BookmarksModel = {
  /** The host's list in reading order; undefined until the first read lands. */
  bookmarks: Bookmark[] | undefined;
  /** Bookmarks a spot and says so in a toast. A spot that has one answers it, says it is already there and journals nothing. Null when the host refused (its sentence is a toast). */
  add: (spot: BookmarkSpot, options?: { undo?: boolean }) => Promise<Bookmark | null>;
  /** Saves label and note as one journal entry. */
  update: (id: string, label: string, note: string) => Promise<boolean>;
  /** Deletes a bookmark, or clears a stopping place, and says so with an Undo. `restored` is called once that Undo has brought it back. */
  remove: (id: string, restored?: (ask: AskedFocus) => void, undoKey?: UndoKey) => Promise<boolean>;
  /** Set while the list could not be read and none is held: what to say instead of "no bookmarks", and the read again (#4608). */
  failure: BookmarksFailure | undefined;
};

/** The narrator's Undo key, shown beside a toast's Undo (`ToastAction.keys`, `shortcut`). */
export type UndoKey = { keys?: readonly string[]; shortcut?: string };

/** A refusal is the host's own sentence in a toast; nothing was journalled. */
function said<T>(result: Result<T>): T | null {
  if (result.ok) return result.value;
  overlay.toast(result.refusal.reason, { tone: 'error' });
  return null;
}

/**
 * The narrator's bookmarks: read through the studio store's `bookmarks` slot, changed through the journalled commands of
 * `studio/commands/bookmarks` (SN-S72), which reload the slot after each change and each undo.
 */
export function useBookmarks(): BookmarksModel {
  const port = usePort('bookmarks');
  const manuscript = usePort('manuscript');
  const journal = useJournal();
  const store = useStoreHandle();
  const bookmarks = useStudio((s) => s.slots.bookmarks);
  const env = useMemo(() => ({ journal, port, store, manuscript }), [journal, port, store, manuscript]);

  // A mount reads the list now (a re-import may have changed it). A read that fails is recorded in the store's `errors` and said by `failure`.
  useEffect(() => {
    void store.load('bookmarks').catch(() => undefined);
  }, [store]);
  // The store was emptied (an attach, or the bootstrap naming the project) with this hook mounted: ask again (#4194). Not after a failure, so a host that is down is not read in a loop.
  const generation = useStoreGeneration(store);
  const held = bookmarks !== undefined;
  const error = useStudio((s) => s.errors.bookmarks);
  const failed = error !== undefined;
  const failure = useMemo<BookmarksFailure | undefined>(
    () =>
      error && !held
        ? {
            message: [BOOKMARKS_UNREAD, readableFailure(error, '')].filter(Boolean).join(': '),
            retry: () => store.load('bookmarks').catch(() => undefined),
          }
        : undefined,
    [error, held, store],
  );
  useEffect(() => {
    if (!held && !failed) void store.ensure('bookmarks').catch(() => undefined);
  }, [store, generation, held, failed]);

  const add = useCallback(
    async (spot: BookmarkSpot, { undo = true }: { undo?: boolean } = {}) => {
      const added = said(await addBookmark(env, spot));
      if (!added) return null;
      // A press says what it did: a new bookmark (with Undo), or that the spot already had one, which a second press never toggles off.
      // A caller that opens the bookmark's editor straight away asks for no Undo: the next journal entry would be the typing in it.
      if (added.created && added.entryId !== null && undo) {
        const { entryId } = added;
        overlay.toastUndo('Bookmark added.', () => journal.undo(entryId), { entry: entryId, topic: BOOKMARK_TOPIC });
      } else if (added.created) overlay.toast('Bookmark added.', { topic: BOOKMARK_TOPIC, entry: added.entryId ?? undefined });
      else overlay.toast('That spot is already bookmarked.');
      return added.bookmark;
    },
    [env, journal],
  );
  const update = useCallback(async (id: string, label: string, note: string) => said(await editBookmark(env, id, label, note)) !== null, [env]);
  const remove = useCallback(
    async (id: string, restored?: (ask: AskedFocus) => void, undoKey?: UndoKey) => {
      const removed = said(await removeBookmark(env, id));
      if (!removed) return false;
      const { entryId, kind } = removed;
      overlay.toastUndo(
        kind === 'stop' ? 'Stopping place cleared.' : 'Bookmark deleted.',
        async () => {
          // Asked at the press: a narrator who goes on while the host answers keeps the keyboard.
          const ask = restored && askFocus();
          let handed = false;
          try {
            const undone = await journal.undo(entryId);
            if (undone.ok && ask) {
              handed = true;
              restored(ask);
            }
            return undone;
          } finally {
            if (!handed) ask?.cancel();
          }
        },
        { entry: entryId, topic: kind === 'stop' ? STOP_TOPIC : BOOKMARK_TOPIC, ...undoKey },
      );
      return true;
    },
    [env, journal],
  );

  return { bookmarks, add, update, remove, failure };
}
