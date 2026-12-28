/**
 * Keeps the answers of one repeated read in order: each request takes its number as it starts, and an answer older than one
 * already shown is dropped. Answers come back in any order, and a late one would put an old value back.
 */
export function answerOrder() {
  let started = 0;
  let shown = 0;
  return () => {
    const mine = ++started;
    const late = () => mine < shown;
    /** True when this answer is to be shown; from then on every older one is late. */
    const show = () => {
      if (late()) return false;
      shown = mine;
      return true;
    };
    return { late, show };
  };
}
