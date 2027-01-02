import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Bookmark } from '../../../api/contracts/bookmarks';
import { useOverlay } from '../../../overlay/OverlayProvider';
import { usePort } from '../../../ports/usePort';
import { NOT_WHILE_RECORDING } from '../../voicesamples/samplePlayerStore';
import { HELD_TOPIC } from '../record/useRecordControl';
import { useJournal, useStoreHandle } from '../../../studio/StudioProvider';
import { addBookmark, setStop, type BookmarkSpot } from '../../../studio/commands/bookmarks';
import type { ContextMenuItem } from '../../primitives/ContextMenu';
import { BOOKMARK_STEP_TOPIC, useBookmarkCommands } from '../../script/bookmarks/model/useBookmarkCommands';
import { BOOKMARK_TOPIC, STOP_TOPIC, useBookmarks, type UndoKey } from '../../script/bookmarks/model/useBookmarks';
import { askFocus, focusIsLost, type AskedFocus } from '../../../hooks/focusIsLost';
import { handFocusAfterPress } from '../../primitives/echoGuard';
import { flagAfter, flagInSight } from './bookmarkFocus';
import { pagePlace } from '../../primitives/focusReturn';
import type { LineText, Spot } from '../../script/bookmarks/model/selectors';
import type { BoothUnit, ReadingParagraph } from '../reading/boothUnits';
import type { ReadingPosition } from '../reading/readingPosition';
import { positionOfBookmark, spotAtPosition, spotOfWord } from './boothSpot';

/** How long the ribbon of a bookmark just gone to pulses, as the Script's. */
const FLASH_MS = 1600;
/** By when a closing editor or menu has given the keyboard back, as the Script's delete waits. */
const CLOSED_MS = 300;

const sameMark = (a: Bookmark, b: Bookmark): boolean =>
  a.chapterId === b.chapterId && a.paragraphId === b.paragraphId && a.offset === b.offset && a.kind === b.kind;

export type BoothBookmarksOptions = {
  /** The narrator's Undo key, shown on the bookmark messages as "Take saved" shows it (#4686). */
  undoKey?: UndoKey;
  chapterId: string;
  /** The chapter the page is on, the credits too (they have no paragraphs, so `chapterId` is empty there): where a step starts with no word to start at. */
  openChapterId?: string;
  /** The chapters in book order, for stepping across chapters and naming a bookmark's chapter. */
  chapters: readonly { id: string; name: string }[];
  paragraphs: readonly ReadingParagraph[];
  units: readonly BoothUnit[];
  /** Where the narrator is reading; left out before there is one. */
  position: ReadingPosition | undefined;
  /** A take is running: the chapter cannot change. */
  recording: boolean;
  /** A take starts, runs or is being told: a failed read is not said meanwhile. */
  hush?: boolean;
  /** Why a bookmark in another chapter is not gone to while a take records (a take the DAW started is stopped there); absent, "Not while recording. Stop the take first.". */
  whileRecording?: string;
  /** A paragraph's manuscript index (`ManuscriptParagraph.index`), which orders a spot against the host's bookmarks; null when unknown. */
  paragraphIndex: (paragraphId: string) => number | null;
  /** Puts the reading position on a word of this chapter. */
  seek: (paragraphId: string, word: number) => void;
  /** True (having said why) while a press is under way: a jump changes nothing. */
  blocked?: () => boolean;
  /** Opens another chapter at a bookmark's place (the page changes its address; the Booth starts there). */
  goToChapter: (chapterId: string, at: { paragraphId: string; offset: number }) => void;
};

export type BoothBookmarks = {
  /** The host's list in reading order; undefined until the first read lands. */
  bookmarks: Bookmark[] | undefined;
  /** The bookmark just gone to, for its ribbon to pulse. */
  flashId: string | null;
  add: (spot: BookmarkSpot) => Promise<Bookmark | null>;
  /** Makes a spot the chapter's stopping place ("Read to here"), replacing the old one, with an Undo. It only marks the place. */
  readToHere: (spot: BookmarkSpot) => Promise<Bookmark | null>;
  update: (id: string, label: string, note: string) => Promise<boolean>;
  /** Deletes, and gives the keyboard the next flag in sight or the page. `ask` is the focus asked at the press that deletes. */
  remove: (id: string, ask?: AskedFocus) => Promise<boolean>;
  /**
   * Items for the page's right-click menu: Bookmark here and Read to here on a word, Read to here on a page marker (at the page's first
   * word), Edit and Delete on a ribbon, nothing elsewhere.
   */
  menuItems: (target: Element) => ContextMenuItem[];
};

/**
 * What the Booth does with bookmarks: `B` bookmarks the word being read (with an Undo), `]` and `[` move the reading position between
 * bookmarks (changing chapter when needed, never during a take), and the right-click items. It registers the catalogue's bookmark
 * commands, so the keys, the jump menu and the help sheet come from there. The page passes what it knows and mounts the ribbons.
 */
export function useBoothBookmarks(options: BoothBookmarksOptions): BoothBookmarks {
  const {
    chapterId,
    openChapterId = chapterId,
    chapters,
    paragraphs,
    units,
    position,
    recording,
    whileRecording,
    paragraphIndex,
    seek,
    goToChapter,
    blocked,
    undoKey,
  } = options;
  const overlay = useOverlay();
  const journal = useJournal();
  const store = useStoreHandle();
  const port = usePort('bookmarks');
  const manuscript = usePort('manuscript');
  const model = useBookmarks();
  const { bookmarks, update, remove } = model;
  const env = useMemo(() => ({ journal, port, store, manuscript }), [journal, port, store, manuscript]);

  // What was deleted, by the place it marked: an Undo makes it again under a new id.
  const gone = useRef<Bookmark[]>([]);
  // Marks a spot: with an Undo when it is new, and a sentence when the word already has one.
  const mark = useCallback(
    async (spot: BookmarkSpot): Promise<Bookmark | null> => {
      // A mark made again on a deleted one's place is a new one, not its Undo.
      gone.current = gone.current.filter((d) => d.chapterId !== spot.chapterId || d.paragraphId !== spot.paragraphId || d.offset !== spot.offset);
      const added = await addBookmark(env, spot);
      if (!added.ok) {
        overlay.toast(added.refusal.reason, { tone: 'error' });
        return null;
      }
      const { bookmark, created, entryId } = added.value;
      if (created && entryId !== null) overlay.toastUndo('Bookmark added.', () => journal.undo(entryId), { entry: entryId, topic: BOOKMARK_TOPIC, ...undoKey });
      else overlay.toast('That word is already bookmarked.');
      return bookmark;
    },
    [env, journal, overlay, undoKey],
  );

  // Marks the chapter's stopping place: never a seek, a pause or a stop of the take.
  const readToHere = useCallback(
    async (spot: BookmarkSpot): Promise<Bookmark | null> => {
      const set = await setStop(env, spot);
      if (!set.ok) {
        overlay.toast(set.refusal.reason, { tone: 'error' });
        return null;
      }
      const { stop, replaced, entryId } = set.value;
      if (entryId !== null)
        overlay.toastUndo(replaced ? 'Stopping place moved.' : 'Stopping place marked.', () => journal.undo(entryId), {
          entry: entryId,
          topic: STOP_TOPIC,
          ...undoKey,
        });
      else overlay.toast('Your stopping place is already there.');
      return stop;
    },
    [env, journal, overlay, undoKey],
  );

  const [flashId, setFlashId] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  const lineText = useMemo<LineText>(() => (bookmark) => paragraphs.find((p) => p.id === bookmark.paragraphId)?.text, [paragraphs]);

  const onGoTo = useCallback(
    (bookmark: Bookmark) => {
      if (blocked?.()) return;
      if (bookmark.chapterId !== chapterId) {
        if (recording) return overlay.toast(whileRecording ?? NOT_WHILE_RECORDING, { topic: HELD_TOPIC });
        return goToChapter(bookmark.chapterId, { paragraphId: bookmark.paragraphId, offset: bookmark.offset });
      }
      const at = positionOfBookmark(paragraphs, bookmark);
      if (!at) return;
      seek(at.paragraphId, at.word);
      setFlashId(bookmark.id);
      clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlashId(null), FLASH_MS);
    },
    [chapterId, recording, whileRecording, overlay, goToChapter, paragraphs, seek, blocked],
  );

  const here = useMemo(() => spotAtPosition(chapterId, paragraphs, position), [chapterId, paragraphs, position]);
  // The chapter heading is no manuscript paragraph (`spotAtPosition`): B there says so rather than doing nothing.
  const onHeading = !!position && !!paragraphs.find((paragraph) => paragraph.id === position.paragraphId)?.heading;
  const onHere = useCallback(() => {
    if (here) void mark(here);
    else if (onHeading) overlay.toast('A bookmark goes on a line of the text, not on the chapter title.');
  }, [here, mark, onHeading, overlay]);

  const stepFrom = useCallback((): Spot | null => {
    // On a chapter's title or in the credits (#4824): from the beginning of where the narrator is, which sorts before that chapter's paragraphs.
    if (!here) return { chapterId: openChapterId, paragraph: null, offset: 0 };
    return { chapterId, paragraph: paragraphIndex(here.paragraphId), offset: here.offset };
  }, [here, chapterId, openChapterId, paragraphIndex]);

  useBookmarkCommands({
    bookmarks,
    failure: model.failure,
    hush: options.hush,
    chapters,
    lineText,
    onGoTo,
    onHere,
    spotHere: () => here,
    markAt: (spot) => void mark(spot),
    stepFrom,
    onNone: (sentence) => overlay.toast(sentence, { topic: BOOKMARK_STEP_TOPIC }),
    onWrapped: (dir) =>
      overlay.toast(dir > 0 ? 'That was the last bookmark: back to the first.' : 'That was the first bookmark: on to the last.', {
        topic: BOOKMARK_STEP_TOPIC,
      }),
  });

  // A deleted bookmark takes its flag, and the keyboard with that (#4686): it goes to the next flag in sight, never by scrolling, else to the page.
  // Left alone when the narrator has gone on.
  const removeHere = useCallback(
    async (id: string, ask: AskedFocus = askFocus()): Promise<boolean> => {
      const next = flagAfter(id);
      const deleted = bookmarks?.find((bookmark) => bookmark.id === id);
      if (deleted) gone.current.push(deleted);
      const removed = await remove(id, undefined, undoKey);
      if (!removed) {
        ask.cancel();
        return removed;
      }
      // During a take the keyboard goes to no other flag, only to the page when it would be on nothing.
      // Held as a pressed button's replacement is (#4523): the second Shift+Enter of a double press must not open the next flag's editor.
      let held: HTMLElement | null = null;
      const give = () => {
        const got = ask.give(() => (recording ? undefined : next()) ?? pagePlace(), { whenLost: true });
        if (got && got !== held) handFocusAfterPress((held = got));
      };
      // At once, so a key pressed straight after goes on from there; and again once the editor or menu has gone.
      window.setTimeout(give);
      window.setTimeout(() => {
        give();
        ask.cancel();
      }, CLOSED_MS);
      return true;
    },
    [bookmarks, remove, recording, undoKey],
  );
  // A flag can also go with no delete here (the Undo of "Bookmark added."): a keyboard left on nothing by it goes to the page.
  const count = useRef(0);
  useEffect(() => {
    const fewer = (bookmarks?.length ?? 0) < count.current;
    count.current = bookmarks?.length ?? 0;
    if (!fewer) return;
    window.setTimeout(() => {
      if (!focusIsLost()) return;
      const ask = askFocus();
      ask.give(pagePlace);
      ask.cancel();
    });
  }, [bookmarks]);
  // Brought back by an Undo, its message's or the key's, the flag takes the keyboard again if it is in sight and the narrator has not gone elsewhere.
  useEffect(() => {
    gone.current = gone.current.filter((deleted) => {
      const back = bookmarks?.find((bookmark) => bookmark.id !== deleted.id && sameMark(bookmark, deleted));
      if (!back) return true;
      if (recording) return false;
      // Once the flag is drawn and placed.
      window.setTimeout(() => {
        const at = document.activeElement;
        if (!focusIsLost() && !at?.matches('main, [data-bm]') && !at?.closest('[data-toast-region]')) return;
        const ask = askFocus();
        ask.give(() => flagInSight(back.id) ?? (focusIsLost() ? pagePlace() : undefined));
        ask.cancel();
      });
      return false;
    });
  }, [bookmarks, recording]);

  const menuItems = useCallback(
    (target: Element): ContextMenuItem[] => {
      const ribbon = target.closest<HTMLElement>('[data-bm]');
      if (ribbon?.dataset.bm !== undefined) {
        const id = ribbon.dataset.bm;
        const stop = ribbon.dataset.bmKind === 'stop';
        return [
          { key: 'bookmark-edit', label: stop ? 'Edit stopping place' : 'Edit bookmark', onSelect: () => ribbon.click() },
          { key: 'bookmark-delete', label: stop ? 'Clear stopping place' : 'Delete bookmark', onSelect: () => void removeHere(id) },
        ];
      }
      const page = target.closest<HTMLElement>('[data-page-break]');
      if (page?.dataset.paragraphId !== undefined) {
        const spot = { chapterId, paragraphId: page.dataset.paragraphId, offset: Number(page.dataset.offset) };
        return [{ key: 'read-to-here', label: 'Read to here', onSelect: () => void readToHere(spot) }];
      }
      const spot = spotOfWord(chapterId, paragraphs, units, target);
      return spot
        ? [
            { key: 'bookmark-here', label: 'Bookmark here', onSelect: () => void mark(spot) },
            { key: 'read-to-here', label: 'Read to here', onSelect: () => void readToHere(spot) },
          ]
        : [];
    },
    [chapterId, paragraphs, units, mark, readToHere, removeHere],
  );

  return { bookmarks, flashId, add: mark, readToHere, update, remove: removeHere, menuItems };
}
