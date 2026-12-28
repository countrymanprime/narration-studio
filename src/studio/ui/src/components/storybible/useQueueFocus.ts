// Working through Needs verification by keyboard (#4727): when a decision takes the open row out of the queue, the next row is opened and
// gets the keyboard; after the last row, the one before; with the queue empty, the Clear beside "No entries match".
import { useCallback, useEffect, useRef, type FormEvent, type MouseEvent } from 'react';
import { askFocus, type AskedFocus } from '../../hooks/focusIsLost';
import { handFocusAfterPress } from '../primitives/echoGuard';

export type QueueRow = { id: string; loose: boolean };

const DECIDES = '[data-sug-accept], [data-sug-reject], [data-sug-save], [data-sug-reviewed]';
const keyOf = (row: QueueRow) => `${row.loose ? 'loose' : 'entry'}:${row.id}`;
const takesText = (element: Element) => element.matches('input, textarea, select, [contenteditable="true"]');
const TYPED_IN = 'textarea, input:not([type]), input[type="text"], input[type="search"], [contenteditable="true"]';
const holds = (box: HTMLElement) => ((box as HTMLInputElement).value ?? box.textContent ?? '').trim() !== '';

export function useQueueFocus({
  queue,
  current,
  version,
  open,
  detail,
  held,
}: {
  /** The rows of the queue as listed, or null when the queue is not what is on screen. */
  queue: readonly QueueRow[] | null;
  /** The row the detail shows. */
  current: QueueRow | undefined;
  /** Changes with each answer to a decision. */
  version: unknown;
  /** Opens a row and then gives it the keyboard; it may ask about held text first, and does neither when the narrator stays. */
  open: (row: QueueRow) => void;
  detail: { current: HTMLElement | null };
  /** Whether the page holds text that is not saved: the queue then stays on the open entry (#4751). */
  held: () => boolean;
}) {
  const pending = useRef<{ key: string; index: number; version: unknown; ask: AskedFocus } | null>(null);
  const drop = useCallback(() => {
    pending.current?.ask.cancel();
    pending.current = null;
  }, []);
  useEffect(() => drop, [drop]);
  const boxes = useRef<HTMLElement[]>([]);
  /** On the detail's input: the boxes the narrator typed in, latest last, to give the keyboard back to. */
  const typed = (event: FormEvent) => {
    const box = event.target as HTMLElement;
    if (box.matches(TYPED_IN)) boxes.current = [...boxes.current.filter((other) => other !== box && other.isConnected), box];
  };
  /** The latest box typed in that is still there with text in it, else the entry's first one: held text can also come from a picker. */
  const textBox = () =>
    [...boxes.current].reverse().find((box) => box.isConnected && holds(box)) ??
    detail.current?.querySelector<HTMLElement>('textarea:enabled') ??
    detail.current?.querySelector<HTMLElement>(TYPED_IN) ??
    null;

  /** On the detail's clicks, before the button: a decision is being made on the open row. */
  const pressed = (event: MouseEvent) => {
    if (!(event.target as Element).closest(DECIDES) || !queue || !current) return;
    const index = queue.findIndex((row) => keyOf(row) === keyOf(current));
    if (index < 0) return;
    drop();
    // A second click of the same press is the decision still arriving, not the narrator moving on.
    pending.current = { key: keyOf(current), index, version, ask: askFocus({ press: 'mousedown', echo: (e) => (e as { detail?: number }).detail! > 1 }) };
  };

  const listed = queue?.map(keyOf).join('\n');
  useEffect(() => {
    const waiting = pending.current;
    if (!waiting || !queue) return;
    if (queue.some((row) => keyOf(row) === waiting.key)) {
      // Answered, and the row still has something to decide: the list of suggestions places focus itself.
      if (version !== waiting.version) drop();
      return;
    }
    const next = queue[waiting.index] ?? queue[waiting.index - 1];
    // In the detail the keyboard may have been handed to another control as the row went; out of a text box it is never taken.
    const also = (at: Element) => !takesText(at) && Boolean(detail.current?.contains(at));
    if (held()) {
      // The decision counts and the entry stays open: no question the narrator did not ask for, and the keyboard goes to the text.
      const given = waiting.ask.give(textBox, { scroll: true, also });
      if (given) handFocusAfterPress(given);
    } else if (next) {
      if (waiting.ask.stands({ also })) open(next);
    } else {
      const given = waiting.ask.give(() => document.querySelector<HTMLElement>('[data-queue-clear]'), { scroll: true, also });
      // A second Enter of the press that decided presses nothing on what has just taken the keyboard.
      if (given) handFocusAfterPress(given);
    }
    drop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- looked at when the queue or an answer changes it.
  }, [listed, version]);

  return { pressed, typed };
}
