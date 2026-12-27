import { useCallback, useEffect, useRef, useState } from 'react';
import { readableFailure } from '../../api/errorMessage';
import { useErrorToast } from '../../hooks/useErrorToast';
import { answerOrder } from '../../studio/answerOrder';
import { useBusyUntilAnswered } from '../layout/useBusyUntilAnswered';

/** One read's Retry: `unread` until the read works, `busy` while a press is out. */
export type ReadAgain = {
  what: string;
  unread: boolean;
  /** Why the read failed, and which of the failures it is, in the order they came; none while it works. */
  failure?: { why: string; at: number };
  busy: boolean;
  run: () => boolean;
};

let failures = 0;

/**
 * A read of the host that stays `unread` from a failure until it works, so the page keeps a Retry once the message has gone (#3850). `what` begins the
 * message (`useReadsMessage`), `ask` reads, `show` takes the newest answer.
 */
export function useToldRead<T>({ what, ask, show }: { what: string; ask: () => Promise<T>; show: (answer: T) => void }): {
  read: () => Promise<void>;
  again: ReadAgain;
} {
  const latest = useRef({ ask, show });
  latest.current = { ask, show };
  const [failure, setFailure] = useState<ReadAgain['failure']>();
  const [order] = useState(answerOrder);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  // A Retry that is out ends once its read or a newer one has answered: a read that hangs keeps no button busy.
  const started = useRef(0);
  const waiting = useRef<{ read: number; done: () => void }[]>([]);
  const read = useCallback(async () => {
    const mine = ++started.current;
    const answer = order();
    let take: () => void;
    try {
      const value = await latest.current.ask();
      take = () => {
        latest.current.show(value);
        setFailure(undefined);
      };
    } catch (error) {
      const why = readableFailure(error, 'The host gave no reason.');
      take = () => setFailure((was) => (was?.why === why ? was : { why, at: was?.at ?? ++failures }));
    }
    if (!alive.current || !answer.show()) return;
    take();
    const answered = waiting.current.filter((retry) => retry.read <= mine);
    waiting.current = waiting.current.filter((retry) => retry.read > mine);
    answered.forEach((retry) => retry.done());
  }, [order]);
  const { busy, run } = useBusyUntilAnswered(async () => {
    void read();
    await new Promise<void>((done) => waiting.current.push({ read: started.current, done }));
  });
  return { read, again: { what, unread: failure !== undefined, failure, busy, run } };
}

/**
 * One message for the `reads` of a page or dialog that failed: the only one by its name, several as parts of `whole` with the reason of the first. It
 * is rewritten as they fail and work, and goes with the last. `run` is the Retry the page keeps.
 */
export function useReadsMessage(reads: readonly ReadAgain[], whole: string, run: () => void): void {
  const failed = reads.filter((read) => read.failure).sort((a, b) => a.failure!.at - b.failure!.at);
  const [first] = failed;
  const sayAgain = useErrorToast(first && `${failed.length > 1 ? `Parts of ${whole}` : first.what} could not be read: ${first.failure!.why}`, run);
  // A press that was answered and failed with the same words is said again.
  const out = reads.filter((read) => read.busy).length;
  const were = useRef(out);
  useEffect(() => {
    if (out < were.current) sayAgain();
    were.current = out;
  }, [out, sayAgain]);
}
