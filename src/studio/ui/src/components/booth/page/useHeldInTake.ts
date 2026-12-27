import { useRef } from 'react';

/** `value`, except that during a take it stays what it was when the take began: what is read meanwhile is drawn once the take ends, so nothing on the page comes or goes under the narrator. */
export function useHeldInTake<T>(taking: boolean, value: T): T {
  const held = useRef(value);
  if (!taking) held.current = value;
  return held.current;
}
