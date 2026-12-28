import { useLayoutEffect, useRef } from 'react';
import type { ExtractionSuggestion } from '../../../../api/contracts/extraction';
import { useRowRemoval } from '../../../../hooks/useRowRemoval';
import { holdFocusOnSecondButtonClick, isSecondClick, onButton } from '../../../primitives/echoGuard';
import { SectionLabel } from '../../../primitives/SectionLabel';
import { SuggestionRow, type SuggestionRowProps } from './SuggestionRow';
import { giveUndoFocus } from './undoFocus';

type ListProps = Omit<SuggestionRowProps, 'suggestion' | 'context'> & {
  title: string;
  suggestions: readonly ExtractionSuggestion[];
  /** What stands in the list's place when it is empty; without it an empty list draws nothing. */
  whenEmpty?: string;
  /** What the page knows about the entry a suggestion belongs to. */
  contextOf?: (suggestion: ExtractionSuggestion) => SuggestionRowProps['context'];
};

/** A list of suggestions with a heading and a count; an empty list draws `whenEmpty`, or nothing. */
export function SuggestionList({ title, suggestions, whenEmpty, contextOf, ...row }: ListProps) {
  // Accept and Reject take their row with them and the next one moves under the pointer (#4523). With no suggestion left, the entry's Edit.
  const list = useRef<HTMLDivElement>(null);
  const edit = (from: HTMLElement) => from.closest('section')?.querySelector<HTMLElement>('button[aria-label="Edit this entry"]') ?? null;
  const accepting = useRowRemoval(list, 'accept', undefined, edit);
  const rejecting = useRowRemoval(list, 'reject', undefined, edit);
  // A suggestion brought back by Undo takes the keyboard (#4620).
  useLayoutEffect(() => giveUndoFocus(list.current), [suggestions]);
  // The empty list keeps its place in the page, hidden, so the press that emptied it can still say where focus goes.
  if (!suggestions.length)
    return (
      <div ref={list} role="status" hidden={!whenEmpty} className="text-[0.8125rem] text-[var(--text-muted)]">
        {whenEmpty}
      </div>
    );
  return (
    // A row's buttons take each other's places (Save and accept where the pencil was, Reject where Discard edit was): the second click of a
    // double click presses nothing here (#4523).
    <div
      ref={list}
      className="flex flex-col gap-1.5"
      data-suggested
      onClickCapture={(event) => {
        if (!isSecondClick(event) || !onButton(event)) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onMouseDown={holdFocusOnSecondButtonClick}
    >
      <SectionLabel>
        {title} · {suggestions.length}
      </SectionLabel>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {suggestions.map((suggestion) => (
          <SuggestionRow
            key={suggestion.id}
            suggestion={suggestion}
            context={contextOf?.(suggestion)}
            onAccept={accepting.remove}
            onReject={rejecting.remove}
            {...row}
          />
        ))}
      </ul>
    </div>
  );
}
