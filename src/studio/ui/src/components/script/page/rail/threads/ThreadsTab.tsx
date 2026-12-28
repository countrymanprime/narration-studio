import { useEffect, useMemo, useRef } from 'react';
import type { Mark } from '../../../../../api/contracts/marks';
import { overlay } from '../../../../../overlay/overlayService';
import { useJournal } from '../../../../../studio/StudioProvider';
import { UnreadLine } from '../../../../layout/UnreadLine';
import { SAVE_LIMIT_MS, useGuardedAction, useUnsavedDrafts } from '../../../../../studio/drafts/unsavedDrafts';
import { useMarks, useScriptCommands, useScriptView } from '../../data/useScriptData';
import type { NoteActions } from './NoteCard';
import { copyQuery } from './copyQuery';
import { ThreadsPanel } from './ThreadsPanel';

export type ThreadsTabProps = {
  chapterId: string;
  /** Where a mark is, as the page says it ("Chapter 3 · ¶ 4"). */
  lineOf: (mark: Mark) => string;
  /** The reader scrolls to the mark. */
  /** The reader scrolls to the mark; `shownChapter` is the chapter the list is on, which is not the one in view while a typed reply keeps it where it was. */
  onShowInText: (id: string, shownChapter: string) => void;
};

/** The Notes tab of the Script rail: the chapter's marks, over the page's data layer. */
export function ThreadsTab({ chapterId, lineOf, onShowInText }: ThreadsTabProps) {
  const marks = useMarks();
  const box = useRef<HTMLDivElement>(null);
  const commands = useScriptCommands();
  const journal = useJournal();
  const [selectedId, update] = useScriptView((state) => state.sel);
  const editRequests = useRef(0);
  const deletingMessage = useRef(false);
  const [editing] = useScriptView((state) => state.aedit);
  // Editing another message replaces the editor that holds a typed edit, so it asks first (#3404).
  const guarded = useGuardedAction();

  // The list is the chapter in view, and the reader scrolling into the next one would unmount the card that holds a reply or an edit being typed. A chapter that
  // holds one stays the chapter shown until it is added, saved or discarded (#3400, qa-breaker on #3458).
  const drafts = useUnsavedDrafts();
  const holdsNote = drafts.heldNow().some((held) => held.kind === 'script-note-reply' || held.kind === 'script-note-edit');
  const lastShown = useRef(chapterId);
  const shownChapter = holdsNote ? lastShown.current : chapterId;
  lastShown.current = shownChapter;
  const shown = useMemo(() => marks.inChapter(shownChapter), [shownChapter, marks]);
  // Said once each time the list is held back, so a note marked in the chapter now in view is not mistaken for lost (#3458, qa-breaker).
  const toldAboutPin = useRef(false);
  useEffect(() => {
    if (shownChapter === chapterId) {
      toldAboutPin.current = false;
      return;
    }
    if (toldAboutPin.current) return;
    toldAboutPin.current = true;
    overlay.toast('The notes stay on the chapter you are typing in until you add or discard it.');
  }, [shownChapter, chapterId]);

  const openEdit = useRef(editing);
  openEdit.current = editing;

  const actions = useMemo<NoteActions>(
    () => ({
      onType: (id, type) => commands.setMarkType(id, type),
      onShow(id) {
        update({ sel: id });
        onShowInText(id, shownChapter);
      },
      onCopy: (mark) => copyQuery(lineOf(mark), mark),
      async onDelete(id) {
        if (!(await commands.removeMark(id))) return;
        // An edit open on it goes with it: an undo brings the note back under the same id, and must not open the editor again (#4696).
        // Only its own: another note's open edit, and what is typed in it, stay.
        if (openEdit.current?.startsWith(`${id}:`)) update({ aedit: null });
        // The data layer's removeMark does not offer Undo itself; the entry it just journalled is the newest.
        const entry = journal.newest();
        if (!entry) return;
        overlay.toastUndo(
          'Note deleted.',
          async () => {
            const undone = await journal.undo(entry.id);
            return undone.ok ? { ok: true } : undone;
          },
          { entry: entry.id },
        );
      },
      onReply: async (id, who, text) => (await commands.reply(id, who, text)) !== null,
      onResolve: (id, who, text) => commands.resolve(id, who, text),
      onReopen: (id) => commands.setStatus(id, 'open'),
      onEdit: (id, index) => guarded(() => update({ aedit: `${id}:${index}:${++editRequests.current}` })),
      onCancelEdit: () => update({ aedit: null }),
      async onSaveEdit(id, index, text) {
        const saved = await commands.editMessage(id, index, text);
        if (saved) update({ aedit: null });
        return saved;
      },
      // The editor of a message below the one deleted would sit on the next message with its typed text and Save onto it, so a delete above an edit being typed asks
      // first. The open edit is held by its message in the card, which follows it through the delete and its Undo (#3400, #3458).
      onDeleteMessage: (id, index) =>
        guarded(
          () => {
            // Two deletes in a row would name the second message by where it stood before the first one moved it.
            if (deletingMessage.current) {
              overlay.toast('Wait until the message is deleted.');
              return;
            }
            deletingMessage.current = true;
            // Released when the host answers, or at the save limit when it never does.
            const release = () => {
              deletingMessage.current = false;
              clearTimeout(timer);
            };
            const timer = setTimeout(release, SAVE_LIMIT_MS);
            void commands.deleteMessage(id, index).finally(release);
          },
          { before: 'the message is deleted' },
        ),
    }),
    [commands, journal, update, onShowInText, shownChapter, lineOf, guarded],
  );

  // Marks never read: an empty list would say there are no notes. The page's toast says why they could not be.
  if (marks.value === undefined && marks.status !== 'ready') {
    return (
      // The same box as the notes' below, so the Retry that brings them in can hand the keyboard to them.
      <div ref={box} tabIndex={-1} className="p-3">
        <UnreadLine
          failed={marks.status === 'error'}
          reading="Reading the notes…"
          unread="The notes could not be read."
          retry={() => Promise.resolve(marks.retry())}
          otherwise={() => box.current}
        />
      </div>
    );
  }
  const panel = <ThreadsPanel marks={shown} types={marks.types} selectedId={selectedId} editing={editing} lineOf={lineOf} actions={actions} />;
  // The list is held on another chapter than the one in view for as long as the typed text is: said on the list itself, not only in a toast that goes (#3458, round 3).
  return (
    <div ref={box} tabIndex={-1} className="flex flex-col gap-2">
      {/* A fixed slot: the line comes and goes with the held text and the list below does not move (rule 7). */}
      <p className="m-0 min-h-[1.25rem] text-[0.8rem] text-[var(--text-muted)]">{shownChapter !== chapterId ? 'Showing the chapter you are typing in.' : ''}</p>
      {panel}
    </div>
  );
}
