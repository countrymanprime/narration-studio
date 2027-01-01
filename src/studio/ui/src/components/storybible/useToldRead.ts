import { useCallback, useEffect, useRef, useState } from 'react';
import { readableFailure } from '../../api/errorMessage';
import { answerOrder } from '../../studio/answerOrder';
import { untilAbandoned } from '../engine/useLiveTracks';
import { useBusyUntilAnswered } from '../layout/useBusyUntilAnswered';
import { useReadAgain } from '../layout/useReadAgain';

/** One read's Retry: `unread` until the read works, `busy` while a press is out. */
export type ReadAgain = {
  what: string;
  unread: boolean;
  /** Why the read failed, and which of the failures it is, in the order they came; none while it works. */
  failure?: { why: string; at: number };
  busy: boolean;
  /** Reads again; settles once that read has answered. Undefined while one is out: the press joins it. */
  run: () => Promise<void> | undefined;
};

let failures = 0;

/**
 * A read of the host that stays `unread` from a failure until it works, so the page keeps a Retry once the message has gone (#3850). `what` begins the
 * message (`useReadsMessage`), `ask` reads, `show` takes the newest answer. `of` is what the read is about, on a page that outlives it (a project switch):
 * once it changes, what was read or failed for the old one is neither shown nor said.
 */
export function useToldRead<T>({ what, ask, show, of = '' }: { what: string; ask: () => Promise<T>; show: (answer: T) => void; of?: string }): {
  read: () => Promise<void>;
  again: ReadAgain;
  /**
   * What is read was changed here: a read begun before answers for it as it was, so it is neither shown nor said. `known`: the change's own answer says
   * what it is now, as a read does; if not, it is read again.
   */
  changed: (known: boolean) => void;
} {
  const latest = useRef({ ask, show, of });
  latest.current = { ask, show, of };
  const [failed, setFailed] = useState<{ of: string } & NonNullable<ReadAgain['failure']>>();
  const failure = failed?.of === of ? failed : undefined;
  const [order] = useState(answerOrder);
  const alive = useRef(true);
  const left = useRef<AbortController>(undefined);
  useEffect(() => {
    alive.current = true;
    const leaving = (left.current = new AbortController());
    return () => {
      alive.current = false;
      leaving.abort();
    };
  }, []);
  // A Retry that is out ends once its read or a newer one has answered, or after the shared limit: a read that hangs keeps no button busy, and its answer still counts if it comes.
  const started = useRef(0);
  const waiting = useRef<{ read: number; done: () => void }[]>([]);
  const settle = useCallback((upTo: number) => {
    const done = waiting.current.filter((retry) => retry.read <= upTo);
    waiting.current = waiting.current.filter((retry) => retry.read > upTo);
    done.forEach((retry) => retry.done());
  }, []);
  const read = useCallback(async () => {
    const mine = ++started.current;
    const answer = order();
    const asked = latest.current.of;
    let take: () => void;
    try {
      const value = await latest.current.ask();
      take = () => {
        latest.current.show(value);
        setFailed(undefined);
      };
    } catch (error) {
      const why = readableFailure(error, 'The host gave no reason.');
      take = () =>
        setFailed((last) => {
          const was = last?.of === asked ? last : undefined;
          return was?.why === why ? was : { of: asked, why, at: was?.at ?? ++failures };
        });
    }
    if (!alive.current || asked !== latest.current.of || !answer.show()) return;
    take();
    settle(mine);
  }, [order, settle]);
  const changed = useCallback(
    (known: boolean) => {
      const mine = ++started.current;
      order().show();
      if (!known) return void read();
      setFailed(undefined);
      settle(mine);
    },
    [order, read, settle],
  );
  const answered = useRef<Promise<void>>(undefined);
  const { busy, run: press } = useBusyUntilAnswered(() => {
    void read();
    const answer = new Promise<void>((done) => waiting.current.push({ read: started.current, done }));
    return (answered.current = untilAbandoned(answer, left.current?.signal).catch(() => undefined));
  });
  const run = useCallback(() => (press() ? answered.current : undefined), [press]);
  return { read, changed, again: { what, unread: failure !== undefined, failure, busy, run } };
}

/**
 * The `reads` of a page or dialog that failed are read again by the app, together (`useReadAgain`, #5046). If they keep failing, one message with no button
 * says so: the only one by its name, several as parts of `whole`. Returns the Retry for the page's own button: it reads all that failed, and those of
 * `noticed`, which the page says in its own words.
 */
export function useReadsMessage(reads: readonly ReadAgain[], whole: string, noticed: readonly ReadAgain[] = []): () => Promise<void> | undefined {
  const failed = reads.filter((read) => read.failure).sort((a, b) => a.failure!.at - b.failure!.at);
  const unread = [...failed, ...noticed.filter((read) => read.failure)];
  const retry = () => {
    const out = unread.map((read) => read.run()).filter((read) => read !== undefined);
    return out.length === 0 ? undefined : Promise.all(out).then(() => undefined);
  };
  const [first] = failed;
  const name = failed.length > 1 ? `parts of ${whole}` : first && `${first.what.charAt(0).toLowerCase()}${first.what.slice(1)}`;
  useReadAgain(unread.length > 0, () => retry() ?? Promise.resolve(), { name, why: first?.failure!.why });
  return retry;
}
