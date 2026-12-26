import { plural } from '../../../../plural';
import { confirmDiscard } from '../../../../studio/drafts/confirmDiscard';
import { useUnsavedDraft } from '../../../../studio/drafts/unsavedDrafts';
import { useEffect, useRef, useState } from 'react';
import type { ExtractionDecision, ExtractionSuggestion } from '../../../../api/contracts/extraction';
import { Icon } from '../../../primitives/Icon';
import { IconButton } from '../../../primitives/IconButton';
import { handFocusAfterPress } from '../../../primitives/echoGuard';
import { InsetCard } from '../../../primitives/InsetCard';
import { SectionLabel } from '../../../primitives/SectionLabel';
import { StatusBadge } from '../../../primitives/StatusBadge';
import { TextField } from '../../../primitives/TextField';
import { ConfidenceChip } from './ConfidenceChip';
import { Quotes, type EvidenceLinks } from './Quotes';
import { extractionSourceIcon } from './sourceIcons';
import { editableText, kindLabel, summaryOf, withText, type ConfidenceContext } from './selectors';
import { useSuggestionDecisions } from './useSuggestionDecisions';

/** A source the host lists: its id and the label to show. */
export type ExtractionSourceInfo = { id: string; label: string };

/** Where a suggestion came from: the source's icon and the label from the host's list (the id itself for a source the list lacks). */
function SourceMark({ id, sources }: { id: string; sources: readonly ExtractionSourceInfo[] }) {
  const label = sources.find((source) => source.id === id)?.label ?? id;
  return (
    <span className="whitespace-nowrap" data-source={id}>
      <Icon name={extractionSourceIcon(id)} /> {label}
    </span>
  );
}

export type SuggestionRowProps = EvidenceLinks & {
  suggestion: ExtractionSuggestion;
  /** The host's source list. */
  sources: readonly ExtractionSourceInfo[];
  /** What the page knows about the entry, for the chip's explanation. */
  context?: ConfidenceContext;
  /** Hears every decision and every undo of one. */
  onChanged?: (decision: ExtractionDecision) => void;
  /** The list's one rule for a button whose row leaves as it is pressed (`useRowRemoval`, #4523); without a list, the press is made. */
  onAccept?: (event: { detail: number; currentTarget: Element }, act: () => void) => void;
  onReject?: (event: { detail: number; currentTarget: Element }, act: () => void) => void;
};

const pressNow = (_event: unknown, act: () => void) => act();

/** One suggestion that has to be verified or was accepted automatically: what it says, how sure the source was, the quote it rests on, and Accept / Edit / Reject. */
export function SuggestionRow({
  suggestion,
  sources,
  context,
  onGoToEvidence,
  lineLabel,
  onChanged,
  onAccept = pressNow,
  onReject = pressNow,
}: SuggestionRowProps) {
  const decisions = useSuggestionDecisions(onChanged);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const verify = suggestion.status === 'needs-verification';
  const kind = kindLabel(suggestion.payload);

  useEffect(() => {
    // A second Enter of the press that opened the box must not save it unread (#4523).
    if (editing && input.current) handFocusAfterPress(input.current);
  }, [editing]);

  // One decision at a time: the pressed button is busy and the others ignore a press until the host answers.
  const decide = async (run: () => Promise<boolean>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const done = await run();
      if (done) setEditing(false);
      return done;
    } finally {
      setBusy(false);
    }
  };
  const editButton = useRef<HTMLButtonElement>(null);
  const refocusEdit = useRef(false);
  useEffect(() => {
    if (editing || !refocusEdit.current) return;
    refocusEdit.current = false;
    if (editButton.current) handFocusAfterPress(editButton.current);
  }, [editing]);
  // What the decision is called in the history and its messages (#4726).
  const named = (payload = suggestion.payload) => ({ what: summaryOf(payload), entry: suggestion.entryId ? context?.entryName : undefined });
  const saveEdit = (): Promise<boolean> =>
    text.trim() ? decide(() => decisions.accept(suggestion.id, named(withText(suggestion.payload, text)), text)) : Promise.resolve(false);
  const save = (): void => void saveEdit();
  // An edit not yet accepted is held text: leaving the page asks first (#3400). An edit put back as it was holds nothing.
  useUnsavedDraft(`suggestion-edit-${suggestion.id}`, {
    dirty: editing && text.trim() !== '' && text !== editableText(suggestion.payload),
    label: `your edit of the ${kind.toLowerCase()} suggestion`,
    brief: 'a suggestion edit',
    needs: 'you to press Save and accept',
    kind: 'suggestion-edit',
    many: (n) => `${plural(n, 'edit')} of suggestions`,
    // Saving the edit is Save and accept, a decision the narrator makes with that button: the question cannot make it, so it only offers to keep or drop the edit.
    discard: () => setEditing(false),
  });

  return (
    <li data-sug={suggestion.id} data-status={suggestion.status}>
      <InsetCard fill frame="snug" tone={verify ? 'warn' : 'neutral'} className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <SectionLabel>{kind}</SectionLabel>
          {editing ? (
            <div className="min-w-0 flex-1 basis-48">
              <TextField
                ref={input}
                label={`Edit ${kind.toLowerCase()}`}
                value={text}
                onChange={setText}
                onKeyDown={(event) => {
                  // Pressed as the button, so focus goes on as it does from a click.
                  if (event.key === 'Enter' && !event.defaultPrevented)
                    event.currentTarget.closest('[data-sug]')?.querySelector<HTMLElement>('[data-sug-save]')?.click();
                  if (event.key === 'Escape') {
                    event.stopPropagation();
                    // The box goes with the edit: focus goes back to Edit, as after Discard edit (#4620).
                    const leave = () => {
                      refocusEdit.current = true;
                      setEditing(false);
                    };
                    // Escape is a way out: with the text changed it asks. The cancel button is the narrator discarding (#3457).
                    if (text.trim() !== '' && text !== editableText(suggestion.payload)) void confirmDiscard('your edit').then((discard) => discard && leave());
                    else leave();
                  }
                }}
              />
            </div>
          ) : (
            <span className="min-w-0 flex-1 basis-48 text-sm break-words">{summaryOf(suggestion.payload)}</span>
          )}
          {/* The confidence and the decisions are one group at the card's end, at one gap, the mock's 36 px buttons (SBX-14). */}
          <span className="ml-auto inline-flex items-center gap-2">
            <ConfidenceChip suggestion={suggestion} context={context} />
            <span className="inline-flex gap-1.5">
              {editing ? (
                <>
                  <IconButton action="saveAndAccept" pending={busy} data-sug-save data-row-remove="accept" onClick={(event) => onAccept(event, save)} />
                  <IconButton
                    action="cancelEdit"
                    label="Discard edit"
                    onClick={() => {
                      // The button goes with the edit: focus goes back to Edit (#4468).
                      refocusEdit.current = true;
                      setEditing(false);
                    }}
                  />
                </>
              ) : (
                <>
                  {verify ? (
                    <IconButton
                      action="accept"
                      pending={busy}
                      data-sug-accept
                      data-row-remove="accept"
                      onClick={(event) => onAccept(event, () => void decide(() => decisions.accept(suggestion.id, named())))}
                    />
                  ) : (
                    <IconButton
                      action="markReviewed"
                      label="Mark this suggestion reviewed"

                      pending={busy}
                      data-sug-reviewed
                      data-row-remove="accept"
                      onClick={(event) => onAccept(event, () => void decide(() => decisions.review(suggestion.id, named())))}
                    />
                  )}
                  <IconButton
                    ref={editButton}
                    action="editSuggestion"

                    data-sug-edit
                    onClick={() => {
                      setText(editableText(suggestion.payload));
                      setEditing(true);
                    }}
                  />
                  <IconButton
                    action="reject"
                    variant="danger"

                    pending={busy}
                    data-sug-reject
                    data-row-remove="reject"
                    onClick={(event) => onReject(event, () => void decide(() => decisions.reject(suggestion.id, named())))}
                  />
                </>
              )}
            </span>
          </span>
        </div>
        <Quotes suggestion={suggestion} onGoToEvidence={onGoToEvidence} lineLabel={lineLabel} />
        {suggestion.flag === 'duplicate' ? (
          <span className="flex flex-wrap items-center gap-1.5 text-sm text-[var(--text-muted)]" data-sug-dup>
            <StatusBadge tone="warning" label="Possible duplicate" /> {suggestion.note}
          </span>
        ) : null}
        <span className="text-sm text-[var(--text-muted)]" data-sug-reason={verify ? '' : undefined}>
          {verify ? `Needs verifying: ${suggestion.reason ?? 'under 75%'}` : 'Accepted automatically'} · <SourceMark id={suggestion.source} sources={sources} />
        </span>
      </InsetCard>
    </li>
  );
}
