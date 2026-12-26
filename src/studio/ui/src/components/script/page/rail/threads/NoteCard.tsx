import { plural } from '../../../../../plural';
import { pressIsClickThrough } from '../../../../primitives/echoGuard';
import { useRowRemoval } from '../../../../../hooks/useRowRemoval';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Mark, MarkThreadAuthor, MarkType } from '../../../../../api/contracts/marks';
import { withoutSent } from '../../../../../studio/drafts/withoutSent';
import { shortName } from '../../../../../studio/drafts/draftSentence';
import { useSharedSave, useUnsavedDraft } from '../../../../../studio/drafts/unsavedDrafts';
import { overlay } from '../../../../../overlay/overlayService';
import { isolatedIfRtl } from '../../../../../visibleText';
import { Button } from '../../../../primitives/Button';
import { IconButton } from '../../../../primitives/IconButton';
import { Select } from '../../../../primitives/Select';
import { StatusBadge } from '../../../../primitives/StatusBadge';
import { Swatch } from '../../../../primitives/Swatch';
import { ToggleGroup } from '../../../../primitives/ToggleGroup';
import { markMessages } from '../../data/script.selectors';
import { markSwatch } from './markSwatch';
import { MessageEditor } from './MessageEditor';
import { NoteTextarea } from './NoteTextarea';

/** What a card does to its mark. Each call names the mark; the ones that write answer whether the host took the change. */
export type NoteActions = {
  onType: (id: string, type: string) => unknown;
  onShow: (id: string) => void;
  onCopy: (mark: Mark) => unknown;
  onDelete: (id: string) => unknown;
  onReply: (id: string, who: MarkThreadAuthor, text: string) => Promise<boolean>;
  onResolve: (id: string, who: MarkThreadAuthor, text: string) => Promise<boolean>;
  onReopen: (id: string) => unknown;
  onEdit: (id: string, index: number) => void;
  onCancelEdit: () => void;
  onSaveEdit: (id: string, index: number, text: string) => Promise<boolean>;
  onDeleteMessage: (id: string, index: number) => unknown;
};

const WHO_LABEL: Record<MarkThreadAuthor, string> = { you: 'You', author: 'Author', proofer: 'Proofer' };

/** The host's UTC time as the narrator reads it; a time that does not parse shows nothing. */
function when(at: string): string {
  const date = new Date(at);
  return at && !Number.isNaN(date.getTime()) ? date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
}

/**
 * A note and a query are the same thing: a thread on a passage. A query also tracks the author's reply and can be resolved.
 * The reply box and the who-select are the card's own; everything that changes the mark goes out through `actions`.
 */
export function NoteCard({
  mark,
  types,
  asks,
  line,
  active,
  editing,
  actions,
  remove,
}: {
  mark: Mark;
  types: readonly MarkType[];
  asks: boolean;
  /** Where the mark is, as the page says it ("Chapter 3 · ¶ 4"). */
  line: string;
  /** The mark the reader selected. */
  active: boolean;
  /** The narrator's request to edit one of this card's messages, "<index>:<n>" (-1 is the opening message; n is new for each request), or null. The index is where the message
   * stood when it was asked for: the card holds the open editor by the message's own key and ignores the index after that (#3458, round 3). */
  editing: string | null;
  actions: NoteActions;
  /** The list's one remove rule (`useRowRemoval`). */
  remove: ReturnType<typeof useRowRemoval>['remove'];
}) {
  const [reply, setReply] = useState('');
  // Only a question has an author to answer it: any other note is the narrator's own, whatever was chosen while the mark asked (#4696). The
  // card is kept through a change of type, so the choice is read with the type, and a new question starts on the author.
  const [chosen, setWho] = useState<MarkThreadAuthor | null>(null);
  const who: MarkThreadAuthor = asks ? (chosen ?? 'author') : 'you';
  const ref = useRef<HTMLElement>(null);
  // The messages are a list of their own inside the card: after the last one, focus stays here, on the reply box (#4466).
  const { remove: removeMessage } = useRowRemoval(ref, 'message');
  const type = types.find((row) => row.key === mark.type);
  const resolved = mark.status === 'resolved';
  const messages = markMessages(mark);
  // A message keeps its list item, and an editor open on it keeps the text typed in it, when one above it is deleted and its index moves up, or when the host rebuilds the
  // thread (a Type change gives the note a new id and every reply a new time): it is told apart by who wrote it and what it says, and the order among those that say the same,
  // never by where it stands or by a time the host writes again (#3400, qa-breaker on #3458, rounds 2 and 4).
  const sameMessage = new Map<string, number>();
  const messageKey = new Map<number, string>();
  for (const message of messages) {
    const identity = message.index < 0 ? 'opening' : `${message.who}|${message.text}`;
    const nth = sameMessage.get(identity) ?? 0;
    sameMessage.set(identity, nth + 1);
    messageKey.set(message.index, `${identity}#${nth}`);
  }
  // The message being edited is held by its key, not by its index: a delete above it, its Undo or a new message before it moves the index, and an editor re-pointed at
  // that moment would be rebuilt with the text typed in it gone. The index in `editing` is read once per request, when the narrator asks to edit (#3458, round 3).
  const editedKey = useRef<string | null>(null);
  const editLiKey = useRef('');
  const lastRequest = useRef<string | null>(null);
  if (editing === null) {
    editedKey.current = null;
    lastRequest.current = null;
  } else if (editing !== lastRequest.current) {
    lastRequest.current = editing;
    editedKey.current = messageKey.get(Number(editing.slice(0, editing.indexOf(':')))) ?? null;
    // The editor's list item keeps this key for as long as the edit lasts, even when the message's own key moves up (a twin above it deleted): a changed key would remount it.
    editLiKey.current = `edit:${editedKey.current}`;
  }
  const isEdited = (message: { index: number }) => editedKey.current !== null && messageKey.get(message.index) === editedKey.current;
  // A twin (the same words from the same author) above the edited message was deleted: its ordinal moved up, so the edit follows the twin that is left.
  if (editedKey.current !== null && ![...messageKey.values()].includes(editedKey.current)) {
    const at = editedKey.current.lastIndexOf('#');
    const identity = editedKey.current.slice(0, at);
    const left = [...messageKey.values()].filter((key) => key.slice(0, key.lastIndexOf('#')) === identity).length;
    if (left > 0 && identity !== 'opening') editedKey.current = `${identity}#${Math.min(Number(editedKey.current.slice(at + 1)), left - 1)}`;
  }
  // The edited message is gone (deleted, or Undo not yet back): the editor closes, and the page is told so it holds no edit.
  const editedGone = editedKey.current !== null && ![...messageKey.values()].includes(editedKey.current);
  const [, redraw] = useState(0);
  // The edit was discarded in place (Discard & continue over another message's delete): the row shows its message again; the page's own request stays as it was.
  const endEdit = useCallback(() => {
    editedKey.current = null;
    redraw((n) => n + 1);
  }, []);
  const { onCancelEdit } = actions;
  useEffect(() => {
    if (editedGone) onCancelEdit();
  }, [editedGone, onCancelEdit]);
  const quote = mark.quote.trim();

  useEffect(() => {
    if (active) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  // A reply goes to the note's id, and changing the Type gives the note a new one: while a reply is on its way the Type stays (#3458, round 3).
  const sending = useRef(false);
  const send = async (act: NoteActions['onReply']) => {
    const text = reply;
    sending.current = true;
    let sent: boolean;
    try {
      sent = await act(mark.id, who, text.trim());
    } finally {
      sending.current = false;
    }
    // Only what was sent is cleared: text typed while the save was in flight stays in the box (#3400).
    // Only what was sent goes: text typed while the save was in flight stays, without the part already sent (a reply is not sent twice) (#3400).
    if (sent) setReply((now) => withoutSent(now, text));
    return sent;
  };
  const sendReply = useSharedSave(() => send(actions.onReply));
  // A reply typed and not yet added is held text: leaving the page asks first (#3400).
  useUnsavedDraft(`script-note-reply-${mark.id}`, {
    notYet: 'Your reply is not sent yet.',
    dirty: reply.trim() !== '',
    label: `your reply on “${isolatedIfRtl(shortName(quote || line, 18))}”`,
    brief: 'your reply',
    kind: 'script-note-reply',
    many: (n) => `${plural(n, 'reply', 'replies')} you are writing`,
    save: sendReply,
    discard: () => setReply(''),
  });
  // Deleting the note takes the reply typed under it along (Undo brings the note back, not the text), so it asks first when a reply is typed (#3400).
  // The same goes for an edit of one of its messages being typed in the card: the deleted note is not that text (#3400).
  const editDirty = useRef(false);
  const onEditDirty = useCallback((dirty: boolean) => {
    editDirty.current = dirty;
  }, []);
  const deleteNote = async () => {
    const typedReply = reply.trim() !== '';
    if (typedReply || editDirty.current) {
      const confirmed = await overlay.confirm({
        title: 'Delete the note?',
        body: typedReply ? 'The reply you typed under it is not added yet and goes with it.' : 'The edit you typed is not saved yet and goes with the note.',
        confirmLabel: 'Delete the note',
        // The red destructive style and the focus on the way out, like every other delete question (the word for staying is the primitive's own Cancel).
        confirmVariant: 'danger',
        safeDefault: true,
      });
      if (!confirmed) return;
    }
    void actions.onDelete(mark.id);
  };
  // A message's bin going moves Reply and Mark resolved up under the pointer: the second click of that double click sends nothing (#4466).
  const pressReply = () => {
    if (pressIsClickThrough()) return;
    addReply();
  };
  const pressResolve = () => {
    if (pressIsClickThrough()) return;
    void send(actions.onResolve);
  };
  const addReply = () => {
    if (!reply.trim()) {
      overlay.toast('Write the reply or note first.');
      return;
    }
    void sendReply();
  };

  return (
    <article
      ref={ref}
      aria-label={`${type?.name ?? 'Note'}: ${quote || line}`}
      aria-current={active ? 'true' : undefined}
      data-mark={mark.id}
      className={`${active ? 'a-active border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border)] bg-[var(--surface)]'} flex flex-col gap-2 rounded-lg border p-3`}
    >
      <div className="flex items-center gap-1.5">
        {type && <Swatch colour={markSwatch(type.colour)} size={14} />}
        <Select
          label="Type"
          className="min-w-0 flex-1"
          value={mark.type}
          onChange={(value) => {
            if (sending.current) {
              overlay.toast('Wait until your reply is added to change the type.');
              return;
            }
            void actions.onType(mark.id, value);
          }}
          options={types.map((row) => ({ value: row.key, label: row.name }))}
        />
        {asks && <StatusBadge tone={resolved ? 'success' : 'warning'} label={resolved ? 'Resolved' : 'Open'} />}
        <IconButton action="locate" size="sm" onClick={() => actions.onShow(mark.id)} />
        {asks && <IconButton action="copyQuery" size="sm" onClick={() => void actions.onCopy(mark)} />}
        <IconButton action="deleteNote" size="sm" variant="danger" data-row-remove onClick={(event) => remove(event, () => void deleteNote())} />
      </div>
      <blockquote className="m-0 font-serif text-[0.88rem] text-[var(--text)]">{quote ? `“${quote}”` : null}</blockquote>
      <div className="text-[0.8rem] text-[var(--text-muted)]">{line}</div>
      {messages.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {messages.map((message) => (
            <li
              key={isEdited(message) ? editLiKey.current : messageKey.get(message.index)}
              className="flex flex-col gap-0.5 rounded-md bg-[var(--bg)] px-2 py-1.5 text-[0.88rem]"
            >
              {isEdited(message) ? (
                <MessageEditor
                  initial={message.text}
                  onDirtyChange={onEditDirty}
                  onDiscarded={endEdit}
                  onCancel={actions.onCancelEdit}
                  onSave={(text) => actions.onSaveEdit(mark.id, message.index, text)}
                />
              ) : (
                <>
                  <span className="text-[0.72rem] font-semibold text-[var(--text-muted)] uppercase">{WHO_LABEL[message.who]}</span>
                  <span className="[overflow-wrap:anywhere] whitespace-pre-wrap">{message.text}</span>
                  <span className="flex items-center justify-between gap-1 text-[0.75rem] text-[var(--text-muted)]">
                    {when(message.at)}
                    <span className="flex gap-0.5">
                      <IconButton action="editMessage" size="sm" onClick={() => actions.onEdit(mark.id, message.index)} />
                      <IconButton
                        action="deleteMessage"
                        size="sm"
                        variant="danger"
                        data-row-remove="message"
                        onClick={(event) => removeMessage(event, () => void actions.onDeleteMessage(mark.id, message.index))}
                      />
                    </span>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {asks && resolved ? (
        <div data-row-add className="flex">
          <Button variant="secondary" size="sm" onClick={() => void actions.onReopen(mark.id)}>
            Reopen
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {asks && (
            <ToggleGroup
              label="Who wrote this"
              look="segmented"
              value={who}
              onChange={(value) => setWho(value as MarkThreadAuthor)}
              options={[
                { value: 'author', label: 'Author replied' },
                { value: 'you', label: 'My note' },
              ]}
            />
          )}
          <NoteTextarea
            data-row-add
            aria-label={asks ? 'Reply or note' : 'Add to this note'}
            placeholder={asks ? 'Paste the reply, or add a note' : messages.length ? 'Add to this note' : 'Write a note'}
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            save={addReply}
          />
          <div className="flex gap-1.5">
            <Button variant="secondary" size="sm" onClick={pressReply}>
              Reply
            </Button>
            {asks && (
              <Button size="sm" onClick={pressResolve}>
                Mark resolved
              </Button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
