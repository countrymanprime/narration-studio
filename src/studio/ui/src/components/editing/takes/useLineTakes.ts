import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOwnToasts } from '../../../hooks/useErrorToast';
import { overlay } from '../../../overlay/overlayService';
import type { EditingKeyHandlers } from '../keys/useEditingKeys';
import type { LinePassage, LineTake } from './types';

export interface LineTakesState {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  /** The take the keys are on, or null. */
  onTake: string | null;
  /** The keys the Editing page binds: T and Shift+T walk the takes, Enter keeps the one the keys are on. */
  handlers: Required<Pick<EditingKeyHandlers, 'takes' | 'keep'>>;
}

const noTakes = 'This line has no takes.';

/** What the page knows of a line's takes: `read` unless they are still being read or could not be (`say` then says so, with its Retry; `hush` takes that down while a new read is out). */
export interface TakesRead {
  state: 'reading' | 'unread' | 'read';
  say: () => void;
  hush: () => void;
}
const READ: TakesRead = { state: 'read', say: () => {}, hush: () => {} };

/**
 * The open/closed state of a line's takes and the take the keys are on. T opens the takes and puts the keys on the active take; each T after moves
 * on and Shift+T goes back, round the ring. Enter keeps the take the keys are on (`keep`), or says it is kept already.
 */
export function useLineTakes(
  passage: LinePassage | null,
  keep: (passage: LinePassage, take: LineTake) => Promise<void>,
  { state, say, hush }: TakesRead = READ,
): LineTakesState {
  const [open, setOpen] = useState(false);
  const [onTake, setOnTake] = useState<string | null>(null);
  const takes = useMemo(() => passage?.takes ?? [], [passage]);
  // Goes with the page (#4963).
  const { topic: readingTopic } = useOwnToasts();

  const walk = useCallback(
    (d: 1 | -1) => {
      if (takes.length < 1) {
        // "None" only once they were read and there are none (#4963).
        if (state === 'reading') {
          // The last read's failure would stay over this and contradict it.
          hush();
          overlay.toast('The takes are still being read.', { topic: readingTopic });
        } else if (state === 'unread') say();
        else overlay.toast(noTakes);
        return;
      }
      if (!open) {
        setOpen(true);
        setOnTake((takes.find((t) => t.active) ?? takes[0]).id);
        return;
      }
      // One take has no other to move to: T folds the takes again, as it does the other way round.
      if (takes.length === 1) {
        setOpen(false);
        return;
      }
      const at = takes.findIndex((t) => t.id === onTake);
      setOnTake(takes[(at + d + takes.length) % takes.length].id);
    },
    [takes, open, onTake, state, say, hush, readingTopic],
  );
  // Read, or failed: "still being read" is no longer true.
  useEffect(() => {
    if (state !== 'reading') overlay.dismissTopic(readingTopic);
  }, [state, readingTopic]);
  const keepOnKeys = useCallback(() => {
    if (!passage) return;
    const take = takes.find((t) => t.id === onTake) ?? takes.find((t) => t.active) ?? takes[0];
    if (take) void keep(passage, take);
  }, [passage, takes, onTake, keep]);

  return {
    open,
    setOpen,
    toggle: () => setOpen((o) => !o),
    onTake: open ? onTake : null,
    handlers: { takes: walk, keep: keepOnKeys },
  };
}
