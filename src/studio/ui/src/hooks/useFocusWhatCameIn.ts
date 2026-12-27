import { useEffect, useRef, type RefObject } from 'react';
import { handFocusAfterPress } from '../components/primitives/echoGuard';
import { askFocus, type AskedFocus } from './focusIsLost';

/**
 * For a press whose answer replaces the pressed control: `ask` at the press, and once `now` reads what was asked for, the first input or button in
 * `box` takes the keyboard, unless the narrator has gone on (`askFocus`). Pressing the busy control again is not going on.
 */
export function useFocusWhatCameIn(box: RefObject<HTMLElement | null>, now: string | undefined) {
  const asked = useRef<{ ask: AskedFocus; want: string }>(undefined);
  const cancel = () => {
    asked.current?.ask.cancel();
    asked.current = undefined;
  };
  useEffect(() => {
    if (!asked.current || asked.current.want !== now) return;
    const given = asked.current.ask.give(() => box.current?.querySelector<HTMLElement>('input, button'));
    // The second Enter of a double press must not press what came in.
    if (given) handFocusAfterPress(given);
    cancel();
  }, [box, now]);
  useEffect(() => cancel, []);
  return {
    ask(want: string, pressed: Element | null) {
      cancel();
      asked.current = { ask: askFocus({ echo: (event) => Boolean(pressed?.contains(event.target as Node)) }), want };
    },
    cancel,
  };
}
