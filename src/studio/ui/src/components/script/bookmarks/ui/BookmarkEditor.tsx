import { useContext, useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { askFocus, type AskedFocus } from '../../../../hooks/focusIsLost';
import { BOOKMARK_LABEL_MAX, BOOKMARK_NOTE_MAX, type Bookmark } from '../../../../api/contracts/bookmarks';
import { IconButton } from '../../../primitives/IconButton';
import { Popover, POPOVER_POPUP_SELECTOR } from '../../../primitives/Popover';
import { TextField } from '../../../primitives/TextField';
import { KeyHint } from '../../../primitives/KeyHint';
import { EditorKeysContext } from '../../../../input/editorKeys';

export type BookmarkEditorProps = {
  bookmark: Bookmark;
  /** The words the mark sits on, shown above the fields. */
  snippet: string;
  /** The element that opens the editor (a ribbon, or a row's pencil). It takes the focus back when the editor closes. */
  trigger: ReactElement;
  /** Saves label and note as one change. Called once per edit, and never when nothing changed. */
  onUpdate: (id: string, label: string, note: string) => unknown;
  /** `ask` is the focus asked at the Delete press, for a delete that waits for a save first. */
  onRemove: (id: string, ask?: AskedFocus) => unknown;
};

/** A counter shows from here to the limit, so the narrator sees the end coming. */
const NEAR = 0.8;

function Count({ length, max }: { length: number; max: number }) {
  if (length < max * NEAR) return null;
  return <span className="block text-right text-xs text-[var(--text-muted)]">{`${length}/${max}`}</span>;
}

/**
 * The editor of one bookmark in a popover: its words, a delete icon, a label (up to 60) and a note (up to 500). Typing is a draft; it
 * is saved as one change when a field loses focus or the popover closes, so one edit is one undo step. Enter in the label closes.
 */
export function BookmarkEditor({ bookmark, snippet, trigger, onUpdate, onRemove }: BookmarkEditorProps) {
  const [open, setOpen] = useState(false);
  // Opened over a text being read, where the room above the reading line can be small.
  const [lower, setLower] = useState(false);
  const [label, setLabel] = useState(bookmark.label);
  const [note, setNote] = useState(bookmark.note);
  // In the Booth the take keys win over the fields and the delete button, so the editor says so.
  const booth = useContext(EditorKeysContext);
  const keysId = useId();
  // During the DAW's own take the app cannot stop it, so Enter in a box only saves, with no word about the take (#4796).
  const enterSaves = booth?.startedInDaw ?? false;
  const [take, ...alsoTake] = enterSaves ? [['Enter']] : (booth?.take ?? []);
  const deleteLabel = bookmark.kind === 'stop' ? 'Clear stopping place' : 'Delete bookmark';
  // What the host holds now, so a blur followed by a close saves once.
  const saved = useRef({ label: bookmark.label, note: bookmark.note });
  const draft = useRef({ label, note });
  draft.current = { label, note };
  // Set while the delete icon is pressed, so the blur it causes does not save a draft of a bookmark that is going.
  const deleting = useRef(false);
  // Whether a key has gone down in the editor since it opened: before that, a repeat is of the key that opened it (a held B).
  const pressed = useRef(false);

  // The bookmark changed under the open editor (an undo by key, #4694): a box still holding what was saved takes the new text, and only what the
  // narrator typed since is theirs to save, so closing never writes the undone text back.
  useEffect(() => {
    const was = saved.current;
    if (draft.current.label === was.label) setLabel(bookmark.label);
    if (draft.current.note === was.note) setNote(bookmark.note);
    saved.current = { label: bookmark.label, note: bookmark.note };
  }, [bookmark.label, bookmark.note]);

  const save = (): unknown => {
    const next = draft.current;
    if (deleting.current) return;
    if (next.label === saved.current.label && next.note === saved.current.note) return;
    saved.current = next;
    return onUpdate(bookmark.id, next.label, next.note);
  };

  const reading = booth?.reading ?? false;
  const change = (next: boolean): void => {
    if (next) {
      saved.current = { label: bookmark.label, note: bookmark.note };
      setLabel(bookmark.label);
      setNote(bookmark.note);
      deleting.current = false;
      pressed.current = false;
      setLower(reading);
    } else {
      save();
    }
    setOpen(next);
  };

  // A take or cold read that starts under the open editor closes it and saves (#4742): the text is read now, not noted. The one exception (#4796) is
  // a take started in the DAW while the keyboard is in here: the editor stays, so typing is not cut off and the next letters do not reach the page.
  // With the window not in front (Record was pressed in the DAW) nobody is typing, so it is placed again, above the line being read.
  const [placedAgain, setPlacedAgain] = useState(0);
  const fields = useRef<HTMLDivElement>(null);
  const wasReading = useRef(reading);
  useEffect(() => {
    if (reading && !wasReading.current && open) {
      const inside = fields.current?.closest(POPOVER_POPUP_SELECTOR)?.contains(document.activeElement);
      if (!(booth?.startedInDaw && inside)) change(false);
      else if (!document.hasFocus()) {
        setLower(true);
        setPlacedAgain((count) => count + 1);
      }
    }
    wasReading.current = reading;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs as a take or cold read starts, with what the editor holds then
  }, [reading]);

  // What is typed is kept first, so the delete's Undo brings it back: a press on the icon takes the field's blur before it saves (#4677).
  const remove = async (): Promise<void> => {
    // Asked at the press: the save before the delete can be slow, and a narrator who goes on keeps the keyboard.
    const ask = askFocus();
    deleting.current = false;
    const kept = save();
    deleting.current = true;
    setOpen(false);
    await kept;
    await onRemove(bookmark.id, ask);
  };

  return (
    <Popover
      trigger={trigger}
      label={bookmark.kind === 'stop' ? 'Edit stopping place' : 'Edit bookmark'}
      describedBy={booth ? keysId : undefined}
      side="bottom"
      align="start"
      open={open}
      onOpenChange={change}
      stayPut={booth?.place}
      placeKey={placedAgain}
    >
      <div
        ref={fields}
        className="flex w-[min(20rem,calc(100vw-3rem))] flex-col gap-2"
        onKeyDownCapture={(event) => {
          if (!event.repeat) pressed.current = true;
          else if (!pressed.current) event.preventDefault();
        }}
      >
        <div className="flex items-center gap-2">
          <span
            className="min-w-0 flex-1 truncate font-serif text-[0.8rem] text-[var(--text-muted)] italic"
            title={snippet ? `“${snippet}”` : 'This line has changed'}
          >
            {snippet ? `“${snippet}”` : 'This line has changed'}
          </span>
          <IconButton
            action="deleteBookmark"
            label={deleteLabel}
            keyboardHint={booth ? `${deleteLabel} (${booth.press.label})` : undefined}
            aria-keyshortcuts={booth?.press.aria}
            variant="danger"
            size="sm"
            onPointerDown={() => (deleting.current = true)}
            onPointerLeave={() => (deleting.current = false)}
            onClick={() => void remove()}
          />
        </div>
        <div data-enter-saves={enterSaves ? '' : undefined}>
          <TextField
            label="Label"
            placeholder="Label"
            maxLength={BOOKMARK_LABEL_MAX}
            value={label}
            onChange={setLabel}
            onBlur={save}
            onKeyDown={(event) => {
              // An Enter that confirms an input method's word is that word's.
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                change(false);
              }
            }}
          />
          <Count length={label.length} max={BOOKMARK_LABEL_MAX} />
        </div>
        <div data-enter-saves={enterSaves ? '' : undefined}>
          {/* native-control-ok: Field's textarea has no length limit or blur-to-save, and no primitive offers a bare textarea */}
          <textarea
            aria-label="Note"
            placeholder="Note"
            maxLength={BOOKMARK_NOTE_MAX}
            autoFocus
            rows={lower ? 2 : 4}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            onBlur={save}
            onKeyDown={(event) => {
              if (enterSaves && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                change(false);
              }
            }}
            className={`box-border ${lower ? 'min-h-10' : 'min-h-20'} w-full rounded-[var(--control-radius)] border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-[0.6rem] text-[0.88rem] leading-[1.35] text-[var(--text)]`}
          />
          <Count length={note.length} max={BOOKMARK_NOTE_MAX} />
        </div>
        {booth && (
          <div id={keysId} className="grid grid-cols-[fit-content(60%)_minmax(0,1fr)] items-center gap-x-[0.625rem] gap-y-1">
            {take && (
              <KeyHint column keys={take} also={alsoTake.length > 0 ? alsoTake : undefined} action={enterSaves ? 'Save' : 'Save, and start or stop the take'} />
            )}
            <KeyHint column keys={booth.press.label.split('+')} action="New line in Note" />
          </div>
        )}
      </div>
    </Popover>
  );
}
