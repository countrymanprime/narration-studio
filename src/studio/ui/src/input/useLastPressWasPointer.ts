import { useCallback, useEffect, useRef } from 'react';

/**
 * Whether what the narrator did last was a press of the mouse (or a finger or pen), not the keyboard. Enter and Space on a control, a key the
 * page binds, and a screen reader's own press (a click with no pointer behind it, `detail` 0) all count as the keyboard.
 */
export function useLastPressWasPointer(): () => boolean {
  const pointer = useRef(false);
  useEffect(() => {
    const down = () => (pointer.current = true);
    const key = () => (pointer.current = false);
    const click = (event: MouseEvent) => event.detail === 0 && (pointer.current = false);
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('click', click, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('click', click, true);
    };
  }, []);
  return useCallback(() => pointer.current, []);
}
