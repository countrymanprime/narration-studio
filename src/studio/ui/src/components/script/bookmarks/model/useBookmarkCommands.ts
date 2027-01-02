import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BOOKMARKS_UNREAD, type BookmarksFailure } from './useBookmarks';
import type { BookmarkSpot } from '../../../../studio/commands/bookmarks';
import { useOwnToasts } from '../../../../hooks/useErrorToast';
import { useBoothReadAgain } from '../../../booth/useBoothReadAgain';
import { overlay } from '../../../../overlay/overlayService';
import type { Bookmark } from '../../../../api/contracts/bookmarks';
import { EDITABLE } from '../../../../input/targets';
import { useCommand } from '../../../../input/useCommand';
import { useCommandProvider, type ProvidedCommand } from '../../../../input/commandProviders';
import { useSearchSource, type SearchHit, type SearchSource } from '../../../../registries/search';
import { bookmarkListTitle, bookmarkMenuLabel, bookmarkSnippet, nowhereToGo, stepBookmarksWrapped, type LineText, type Spot } from './selectors';

const BOOKMARKS_GROUP = 'Bookmarks';
/** The one topic of everything a bookmark step says: each replaces the one before (#4788). */
export const BOOKMARK_STEP_TOPIC = 'bookmark-step';

const NONE: readonly Bookmark[] = [];

export type BookmarkCommandsOptions = {
  /** Undefined until the first read lands. */
  bookmarks: readonly Bookmark[] | undefined;
  chapters: readonly { id: string; name: string }[];
  lineText: LineText;
  /** Opens a bookmark where the page shows it (the page owns scrolling and the Booth owns its reading position). */
  onGoTo: (bookmark: Bookmark) => void;
  /** Bookmark where the page is. Absent when the page has no such place: then no "Bookmark here" and no `B` key. */
  onHere?: () => void;
  /**
   * The line `onHere` would mark now, and marking a line: so a `B` pressed while the list is not read marks that line when the press's own read works
   * (#5046). `quiet`: the narrator has pressed something else since, so nothing is opened and the keyboard stays where it is.
   */
  spotHere?: () => BookmarkSpot | null;
  markAt?: (spot: BookmarkSpot, quiet: boolean) => void;
  /** Where stepping starts: the line the page says the narrator is on. */
  stepFrom?: () => Spot | null;
  /** The list could not be read: the keys and the jump menu say so, in place of acting on an empty list. */
  failure?: BookmarksFailure;
  /** A take starts, runs or is being told: the app's own message about a failed read waits (the Booth's). */
  hush?: boolean;
  /** Told why a step has nowhere to go, as the sentence to show. */
  onNone?: (sentence: string) => void;
  /** Said when a step went round the book: past the last bookmark to the first (`1`), or back from the first to the last (`-1`). */
  onWrapped?: (dir: 1 | -1) => void;
};

/**
 * What a page that has bookmarks registers: the keys `B`, `]` and `[` (catalogue rows, so they never fire while a field has focus),
 * the jump menu's "Bookmark: …" entries and actions, and the search source. The actions and keys exist only while the page gave
 * the handlers for them.
 */
export function useBookmarkCommands(options: BookmarkCommandsOptions): void {
  const { bookmarks: read, chapters, lineText, onGoTo, onHere, stepFrom, onNone, onWrapped, failure, hush = false, spotHere, markAt } = options;
  const bookmarks = read ?? NONE;
  const canStep = stepFrom !== undefined;
  const ownToasts = useOwnToasts();
  // A failed read is read again by the app, and said with no button if it keeps failing (#5046).
  const { press: readNow } = useBoothReadAgain(Boolean(failure), () => failure?.retry(), {
    name: 'the bookmarks',
    why: failure?.message.replace(`${BOOKMARKS_UNREAD}: `, ''),
    hush,
  });
  // A press reads again and says the one message if that fails too. During a take that message waits, so the press is answered by a plain one.
  const sayFailure = useCallback(() => {
    if (!failure) return Promise.resolve();
    if (hush) overlay.toast(failure.message, { tone: 'error', topic: ownToasts.topic });
    return readNow();
  }, [failure, hush, readNow, ownToasts]);
  // The list was read: a message still up saying it could not be goes.
  useEffect(() => {
    if (!failure || !hush) overlay.dismissTopic(ownToasts.topic);
  }, [failure, hush, ownToasts]);

  // A bookmark added or deleted makes what a step said before it ("No bookmarks yet.", "your only bookmark") untrue. Only a change of the count
  // does: the first read, and a page drawn again for another chapter (the Booth), keep what a step has just said (#4824).
  const count = useRef(read?.length);
  useEffect(() => {
    if (read === undefined) return;
    if (count.current !== undefined && count.current !== read.length) overlay.dismissTopic(BOOKMARK_STEP_TOPIC);
    count.current = read.length;
  }, [read]);

  // The last press made while the list was not read. Only its own read carries it out: a later read must not act on a press the narrator has left behind.
  type Held = { chapterId: string | undefined; go: (pressedSince: boolean) => void; pressedSince: boolean; stop: () => void };
  const held = useRef<Held>(undefined);
  const [answered, setAnswered] = useState<Held>();
  const latest = useRef<{ step: (dir: 1 | -1, from: Spot | null) => void; markAt?: (spot: BookmarkSpot, quiet: boolean) => void }>({ step: () => {} });
  const hold = useCallback(
    (go: (pressedSince: boolean) => void) => {
      held.current?.stop();
      const pressed = () => void (press.pressedSince = true);
      const events = ['pointerdown', 'keydown'] as const;
      const press: Held = {
        chapterId: stepFrom?.()?.chapterId,
        go,
        pressedSince: false,
        stop: () => events.forEach((name) => window.removeEventListener(name, pressed, true)),
      };
      held.current = press;
      // Added while the key that made the press is being handled, so that key does not count.
      events.forEach((name) => window.addEventListener(name, pressed, true));
      void sayFailure().then(() => setAnswered(press));
    },
    [stepFrom, sayFailure],
  );
  useEffect(() => () => held.current?.stop(), []);
  useEffect(() => {
    if (!answered || held.current !== answered) return;
    held.current = undefined;
    answered.stop();
    if (!failure && read !== undefined && answered.chapterId === stepFrom?.()?.chapterId) answered.go(answered.pressedSince);
    // Judged once, when the press's own read has answered.
  }, [answered]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = useCallback(
    (dir: 1 | -1, at?: Spot | null) => {
      const from = at === undefined ? (stepFrom?.() ?? null) : at;
      if (failure) return hold((pressedSince) => void (pressedSince || latest.current.step(dir, from)));
      const found = stepBookmarksWrapped(bookmarks, chapters, dir, from);
      if (!found) {
        const { sentence, goTo } = nowhereToGo(bookmarks);
        if (goTo) onGoTo(goTo);
        return onNone?.(sentence);
      }
      onGoTo(found.bookmark);
      // An ordinary step says nothing, and what the one before said is no longer about where the narrator is.
      if (found.wrapped) onWrapped?.(dir);
      else overlay.dismissTopic(BOOKMARK_STEP_TOPIC);
    },
    [bookmarks, chapters, stepFrom, onGoTo, onNone, onWrapped, failure, hold],
  );
  latest.current = { step, markAt };

  // The router keeps a plain key out of a field; Alt+[ and Alt+] carry a modifier, so the check is repeated here.
  const typing = (target: EventTarget | null): boolean => target instanceof Element && target.closest(EDITABLE) !== null;
  const here = useMemo(() => {
    if (!onHere || !failure) return onHere;
    return () => {
      const spot = spotHere?.();
      if (spot) hold((quiet) => latest.current.markAt?.(spot, quiet));
      else void sayFailure();
    };
  }, [onHere, failure, spotHere, hold, sayFailure]);
  useCommand('bookmark.here', (e) => !typing(e.target) && here?.(), onHere !== undefined);
  useCommand('bookmark.next', (e) => !typing(e.target) && step(1), canStep);
  useCommand('bookmark.prev', (e) => !typing(e.target) && step(-1), canStep);

  const chapterName = useCallback((id: string) => chapters.find((c) => c.id === id)?.name ?? '', [chapters]);

  const provider = useMemo(
    () => (): ProvidedCommand[] => {
      const out: ProvidedCommand[] = bookmarks.map((b) => ({
        id: `bookmark.go.${b.id}`,
        group: BOOKMARKS_GROUP,
        label: bookmarkMenuLabel(b, lineText, chapterName(b.chapterId)),
        hint: `${b.note} ${chapterName(b.chapterId)}`.trim().toLowerCase(),
        run: () => onGoTo(b),
      }));
      if (failure)
        out.push({ id: 'bookmark.menu.retry', group: BOOKMARKS_GROUP, label: BOOKMARKS_UNREAD, sub: 'Retry', staysOpen: 'Reading…', run: failure.retry });
      if (here) out.push({ id: 'bookmark.menu.here', group: BOOKMARKS_GROUP, label: 'Bookmark here', hint: 'add', run: here });
      if (canStep) {
        out.push(
          { id: 'bookmark.menu.next', group: BOOKMARKS_GROUP, label: 'Next bookmark', run: () => step(1) },
          { id: 'bookmark.menu.prev', group: BOOKMARKS_GROUP, label: 'Previous bookmark', run: () => step(-1) },
        );
      }
      return out;
    },
    [bookmarks, lineText, chapterName, onGoTo, here, canStep, step, failure],
  );
  useCommandProvider(provider);

  const source = useMemo<SearchSource>(
    () => (term) => {
      const needle = term.toLowerCase();
      return bookmarks.flatMap((b): SearchHit[] => {
        const title = bookmarkListTitle(b, lineText, chapterName(b.chapterId));
        const words = bookmarkSnippet(b, lineText);
        const sub = [b.note.trim(), chapterName(b.chapterId)].filter(Boolean).join(' · ');
        // "bookmark" itself finds every one, as it does in the whole jump menu (`Ctrl+K`).
        const haystack = `bookmark ${title} ${b.note} ${words} ${chapterName(b.chapterId)}`.toLowerCase();
        return haystack.includes(needle) ? [{ group: BOOKMARKS_GROUP, title, sub: sub || undefined, pageOnly: true, run: () => onGoTo(b) }] : [];
      });
    },
    [bookmarks, lineText, chapterName, onGoTo],
  );
  useSearchSource(source);
}
