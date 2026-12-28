/** A queue: each call starts when the one before it has answered or failed, and the caller gets its own answer. */
export function createInOrder() {
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(call: () => Promise<T>): Promise<T> => {
    const run = queue.then(call, call);
    queue = run.catch(() => undefined);
    return run;
  };
}
