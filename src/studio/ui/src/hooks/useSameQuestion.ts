import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * For an answer that may come after its question was left (a `ConfirmDialog` can be closed once its answer is overdue, #4913). Call what this returns
 * before the request; what that returns says whether the same question is still up, so a late answer does not close the next one, or a panel the
 * narrator has since opened. `question` is whatever is being asked, and changes when the question does.
 */
export function useSameQuestion(question: unknown): () => () => boolean {
  const generation = useRef(0);
  useLayoutEffect(
    () => () => {
      generation.current += 1;
    },
    [question],
  );
  return useCallback(() => {
    const asked = generation.current;
    return () => generation.current === asked;
  }, []);
}
