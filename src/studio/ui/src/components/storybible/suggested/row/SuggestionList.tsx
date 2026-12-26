import { useLayoutEffect, useRef } from 'react';
import type { ExtractionSuggestion } from '../../../../api/contracts/extraction';
import { focusIsLost } from '../../../../hooks/focusIsLost';
import { useRowRemoval } from '../../../../hooks/useRowRemoval';
import { holdFocusOnSecondButtonClick, isSecondClick, onButton } from '../../../primitives/echoGuard';
import { SectionLabel } from '../../../primitives/SectionLabel';
import { SuggestionRow, type SuggestionRowProps } from './SuggestionRow';

type ListProps = Omit<SuggestionRowProps, 'suggestion' | 'context'> & {
  title: string;
  suggestions: readonly ExtractionSuggestion[];
  /** What the page knows about the entry a suggestion belongs to. */
  contextOf?: (suggestion: ExtractionSuggestion) => SuggestionRowProps['context'];
};

/** A list of suggestions with a heading and a count; nothing is drawn for an empty list. */
export function SuggestionList({ title, suggestions, contextOf, ...row }: ListProps) {
  // Accept and Reject take their row with them and the next one moves under the pointer (#4523). With no suggestion left, the entry's Edit.
  const list = useRef<HTMLDivElement>(null);
  const edit = (from: HTMLElement) => from.closest('section')?.querySelector<HTMLElement>('button[aria-label="Edit this entry"]') ?? null;
  const accepting = useRowRemoval(list, 'accept', undefined, edit);
  const rejecting = useRowRemoval(list, 'reject', undefined, edit);
  // A suggestion that left and is back was undone: focus goes to it (#4620), unless the narrator has put it somewhere else since.
  const seen = useRef(new Set<string>());
  const shown = useRef<readonly string[]>([]);
  useLayoutEffect(() => {
    const now = suggestions.map((suggestion) => suggestion.id);
    const back = now.find((id) => seen.current.has(id) && !shown.current.includes(id));
    shown.current = now;
    now.forEach((id) => seen.current.add(id));
    const at = document.activeElement;
    if (!back || !(focusIsLost() || list.current?.contains(at) || at?.closest('[data-toast-region]'))) return;
    [...(list.current?.querySelectorAll<HTMLElement>('[data-sug]') ?? [])]
      .find((row) => row.dataset.sug === back)
      ?.querySelector<HTMLElement>('[data-sug-reject]')
      ?.focus();
  }, [suggestions]);
  // The empty list keeps its place in the page, hidden, so the press that emptied it can still say where focus goes.
  if (!suggestions.length) return <div ref={list} hidden />;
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
