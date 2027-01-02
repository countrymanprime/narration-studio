/** What says the narrator is at work on a page: a key, a press or a scroll. It only watches: nothing is run or prevented. */
const AT_WORK = ['keydown', 'pointerdown', 'wheel', 'touchstart'] as const;

/** Calls `onWork` on each sign of the narrator at work, until the returned function is called. */
export function listenForWork(onWork: () => void): () => void {
  for (const name of AT_WORK) window.addEventListener(name, onWork, true);
  return () => {
    for (const name of AT_WORK) window.removeEventListener(name, onWork, true);
  };
}
