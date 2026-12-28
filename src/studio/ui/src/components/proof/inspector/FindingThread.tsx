import { named } from '../../../studio/commands/named';
import { plural } from '../../../plural';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useSharedSave, useUnsavedDraft } from '../../../studio/drafts/unsavedDrafts';
import { MAX_REVIEW_NOTE_LENGTH, type FindingThreadAuthor, type FindingThreadChange, type FindingThreadMessage } from '../../../api/contracts/findings';
import { describeApiError } from '../../../api/errorMessage';
import { usePendingAction } from '../../../hooks/usePendingAction';
import { useOverlay } from '../../../overlay/OverlayProvider';
import { useJournalOrOwn } from '../../../studio/StudioProvider';
import type { Finding, NarrationApi } from '../../../types';
import { Button } from '../../primitives/Button';
import { Field } from '../../primitives/Field';
import { IconButton } from '../../primitives/IconButton';
import { SectionLabel } from '../../primitives/SectionLabel';
import { ToggleGroup } from '../../primitives/ToggleGroup';
import { formatDecidedAt } from '../findingFormat';
import { useRowRemoval } from '../../../hooks/useRowRemoval';
import { focusIsLost } from '../../../hooks/focusIsLost';

/** The one host call the thread makes. */
export type FindingThreadApi = Pick<NarrationApi, 'findingsThread'>;

const WHO_LABEL: Record<FindingThreadAuthor, string> = { you: 'You', proofer: 'Proofer' };

/** When a note was written, as the narrator reads it: the same stamp as a decision's and the check card's "as of" (R3PF-14). */
const when = (at: string): string => formatDecidedAt(at) ?? at;

function Message({
  message,
  disabled,
  onEdit,
  onDelete,
  onRemoval,
}: {
  message: FindingThreadMessage;
  disabled: boolean;
  onEdit: (text: string) => Promise<boolean>;
  onDelete: () => void;
  onRemoval: ReturnType<typeof useRowRemoval>['remove'];
}) {
  const [draft, setDraft] = useState<string>();
  const saveEdit = useSharedSave(async () => {
    if (draft === undefined) return true;
    const sent = draft;
    const saved = await onEdit(sent);
    // Only what was sent is done with: text typed while the save was out stays in the box as an edit still to save, against the message as it now reads (#3459 round 8).
    if (saved) setDraft((now) => (now === sent ? undefined : now));
    return saved;
  });
  // An edit not yet saved is held text: leaving the page asks first (#3400). An edit put back as it was holds nothing.
  useUnsavedDraft(`finding-note-edit-${message.id}`, {
    // An edit cleared to nothing is still held text, with nothing to save (a note cannot be empty): the question offers Keep editing and Discard only (#3400 L2).
    dirty: draft !== undefined && draft !== message.text,
    label: `your edit of ${message.who === 'you' ? 'your' : 'the proofer’s'} note`,
    brief: 'your note edit',
    kind: 'finding-note-edit',
    many: (n) => `${plural(n, 'note edit')}`,
    save: draft !== undefined && draft.trim() === '' ? undefined : saveEdit,
    discard: () => setDraft(undefined),
  });
  // Save and Discard go with the editor: focus returns to the message's Edit button, so the page's single keys do not take the next press (#4493).
  const box = useRef<HTMLDivElement>(null);
  const wasEditing = useRef(false);
  useLayoutEffect(() => {
    const editing = draft !== undefined;
    if (wasEditing.current && !editing && focusIsLost()) box.current?.querySelector<HTMLElement>('[data-note-edit]')?.focus();
    wasEditing.current = editing;
  }, [draft]);
  if (draft !== undefined)
    return (
      <div className="flex flex-col gap-1.5">
        <Field label="Edit note" textarea autoFocus value={draft} onChange={(value) => setDraft([...value].slice(0, MAX_REVIEW_NOTE_LENGTH).join(''))} />
        <div className="flex gap-1.5">
          <IconButton action="cancelEdit" label="Discard edit" size="sm" onClick={() => setDraft(undefined)} />
          <IconButton
            action="saveNote"
            size="sm"
            variant="primary"
            disabledReason={disabled ? 'Not available right now' : draft.trim() === '' ? 'Write the note first' : undefined}
            onClick={() => void saveEdit()}
          />
        </div>
      </div>
    );
  return (
    // A header line (who, when, edit and delete) over the message at the card's full width (alignment audit XPF-5).
    <div
      ref={box}
      data-message={message.id}
      className={`flex flex-col gap-1 rounded-[var(--radius-card)] border px-2.5 py-1.5 text-sm ${message.who === 'proofer' ? 'border-transparent bg-[var(--info-soft)]' : 'border-[var(--border)] bg-[var(--surface)]'}`}
    >
      <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
        <span className="font-semibold tracking-widest uppercase">{WHO_LABEL[message.who]}</span>
        <span className="min-w-0 flex-1 truncate" title={`${when(message.at)}${message.edited_at ? ' · edited' : ''}`}>
          {when(message.at)}
          {message.edited_at ? ' · edited' : ''}
        </span>
        <IconButton action="edit" label="Edit this note" size="sm" disabled={disabled} data-note-edit onClick={() => setDraft(message.text)} />
        <IconButton action="delete" label="Delete note" size="sm" disabled={disabled} data-row-remove onClick={(event) => onRemoval(event, onDelete)} />
      </div>
      <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">{message.text}</p>
    </div>
  );
}

/**
 * "Notes on this finding" (mock Inspector thread, PF-1 part 7): the conversation about this spot, between the narrator and a proofer
 * or with themselves. A note is added as "My note" or "Proofer replied" (a reply pasted in), and each can be edited or deleted; a
 * delete offers Undo, which restores it in place. Every change is one append-only line on the host (`findingsThread`), so the thread
 * is kept with the decisions, is not a decision itself, and outlives a re-check. `onChanged` hands the page the finding as stored.
 */
export function FindingThread({ finding, api, onChanged }: { finding: Finding; api: FindingThreadApi; onChanged: (finding: Finding) => void }) {
  const overlay = useOverlay();
  const journal = useJournalOrOwn();
  const action = usePendingAction();
  // Pasting the proofer's reply is the common case (mock `who: 'proofer'`).
  const [who, setWho] = useState<FindingThreadAuthor>('proofer');
  const [reply, setReply] = useState('');
  const [failure, setFailure] = useState<string>();
  // With the mouse the page keeps the keyboard after a delete, so Space plays; with a key it goes on to a row or the reply box (#4961).
  const removal = useRowRemoval<HTMLElement>(undefined, undefined, undefined, undefined, () => null);
  const thread = finding.review.thread ?? [];

  const send = async (change: FindingThreadChange): Promise<boolean> => {
    setFailure(undefined);
    try {
      onChanged(await api.findingsThread(finding.id, change));
      return true;
    } catch (error) {
      setFailure(`Not saved: ${describeApiError(error)}`);
      return false;
    }
  };
  const saveReplyNow = async (): Promise<boolean> => {
    const sent = reply;
    const saved = await send({ op: 'add', who, text: sent });
    // Only what was sent is cleared: text typed while the save was in flight stays in the box (#3400 L6).
    if (saved) {
      setReply((now) => (now === sent ? '' : now));
      // Said for every way of saving it, "Save & continue" included (#4892).
      overlay.announce('Note added.');
    }
    return saved;
  };
  const saveReply = useSharedSave(saveReplyNow);
  // Add note switches itself off once the box is empty, which drops focus to the page, where the next letter would decide the finding: it
  // goes back to the box for a second note. A failed save keeps the text and the button, and focus stays on it (#4493).
  const movedToBox = useRef(false);
  const add = async (button: Element) => {
    if (!(await action.run('add', saveReply))) return;
    if (!focusIsLost() && document.activeElement !== button) return;
    movedToBox.current = true;
    removal.ref.current?.querySelector<HTMLElement>('[data-row-add] textarea')?.focus();
  };
  // An Enter still held from the press on Add note must not type blank lines into the box it moved to.
  const dropHeldEnter = (event: KeyboardEvent) => {
    if (!event.repeat) movedToBox.current = false;
    else if (movedToBox.current && event.key === 'Enter') event.preventDefault();
  };
  // A note typed and not yet added is held text: leaving the page asks first (#3400).
  useUnsavedDraft('finding-note-reply', {
    notYet: 'Your reply is not sent yet.',
    dirty: reply.trim() !== '',
    label: 'the note you are writing',
    brief: 'your new note',
    kind: 'finding-note-reply',
    many: (n) => `${plural(n, 'note')} you are writing`,
    save: saveReply,
    discard: () => setReply(''),
  });
  const remove = (message: FindingThreadMessage) =>
    action.run(`delete-${message.id}`, async () => {
      // A deleted note is one journal entry, so Ctrl+Z and History bring it back as the toast's Undo does. `send` has already said why when it fails.
      const done = await journal.act<null>({
        ...named(message.text, (quoted) => `Deleted the note ${quoted}`, 'Deleted a note'),
        touches: [`proof/finding/${finding.id}`],
        run: async () =>
          (await send({ op: 'delete', messageId: message.id }))
            ? { ok: true, value: null }
            : { ok: false, refusal: { code: 'host_refused', reason: 'Not saved.' } },
        undo: async () => {
          try {
            onChanged(await api.findingsThread(finding.id, { op: 'restore', messageId: message.id }));
            return { ok: true, value: null };
          } catch (error) {
            return { ok: false, refusal: { code: 'host_refused', reason: describeApiError(error) } };
          }
        },
      });
      if (!done.ok) return;
      const entry = done.value.id;
      overlay.toastUndo(
        'Deleted the note',
        async () => {
          const undone = await journal.undo(entry);
          return undone.ok ? { ok: true } : undone;
        },
        { entry },
      );
    });

  return (
    <section ref={removal.ref} aria-label="Notes on this finding" className="flex flex-col gap-2">
      <SectionLabel>Notes on this finding</SectionLabel>
      {thread.length ? (
        <div className="flex flex-col gap-1.5">
          {thread.map((message) => (
            <Message
              key={message.id}
              message={message}
              disabled={action.isPending(`delete-${message.id}`)}
              onEdit={(text) => send({ op: 'edit', messageId: message.id, text })}
              onDelete={() => void remove(message)}
              onRemoval={removal.remove}
            />
          ))}
        </div>
      ) : (
        <p className="text-sm text-[var(--text-muted)]">No notes yet.</p>
      )}
      <ToggleGroup
        label="Who wrote this"
        look="segmented"
        value={who}
        onChange={(value) => setWho(value as FindingThreadAuthor)}
        options={[
          { value: 'proofer', label: 'Proofer replied' },
          { value: 'you', label: 'My note' },
        ]}
      />
      {/* Add note sits on the box's bottom line, next to where the typing ends (alignment audit XPF-6). The textarea is inline, so it
          sits on a text baseline with a descender's gap under it: `align-bottom` closes that gap. */}
      <div className="flex items-end gap-2">
        <div data-row-add onKeyDown={dropHeldEnter} className="min-w-0 flex-1 [&_textarea]:align-bottom">
          <Field
            label="Add a note"
            labelHidden
            compact
            textarea
            placeholder="Add a note or paste the proofer’s reply"
            value={reply}
            onChange={(value) => setReply([...value].slice(0, MAX_REVIEW_NOTE_LENGTH).join(''))}
          />
        </div>
        <Button
          variant="secondary"
          size="sm"
          disabled={reply.trim() === ''}
          pending={action.isPending('add')}
          onClick={(event) => void add(event.currentTarget)}
        >
          Add note
        </Button>
      </div>
      {failure && (
        <p role="alert" className="text-sm text-[var(--danger-text)]">
          {failure}
        </p>
      )}
    </section>
  );
}
