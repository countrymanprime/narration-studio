import { useCallback, useEffect, useRef, useState } from 'react';
import { readableFailure } from '../../api/errorMessage';
import { useErrorToast } from '../../hooks/useErrorToast';
import { answerOrder } from '../../studio/answerOrder';
import { useBusyUntilAnswered } from '../layout/useBusyUntilAnswered';

/** One read's Retry: `unread` until the read works, `busy` while a press is out. The message's Retry and the page's are both `run`. */
export type ReadAgain = { unread: boolean; busy: boolean; run: () => boolean };

/**
 * A read of the host that says its own failure, "<what> could not be read: <why>", with a Retry, and stays `unread` until it works, so the page keeps
 * a Retry once the message has gone (#3850). `ask` reads, `show` takes the newest answer. `quiet` says nothing: the page says it in its own words.
 */
export function useToldRead<T>({ what, ask, show, quiet = false }: { what: string; ask: () => Promise<T>; show: (answer: T) => void; quiet?: boolean }): {
  read: () => Promise<void>;
  failure: string;
  again: ReadAgain;
} {
  const latest = useRef({ ask, show });
  latest.current = { ask, show };
  const [failure, setFailure] = useState('');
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
        setFailure('');
      };
    } catch (error) {
      take = () => setFailure(readableFailure(error, 'The host gave no reason.'));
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
    sayAgain();
  });
  const sayAgain = useErrorToast(quiet || !failure ? '' : `${what} could not be read: ${failure}`, run);
  return { read, failure, again: { unread: failure !== '', busy, run } };
}
