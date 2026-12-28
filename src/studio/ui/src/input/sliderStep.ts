/** What a key asks of a slider the app draws itself: which way, whether by the large step, and whether all the way. */
export type SliderStep = { dir: -1 | 1; big: boolean; toEnd: boolean };

const UP = ['ArrowRight', 'ArrowUp', 'PageUp', 'End'];
const DOWN = ['ArrowLeft', 'ArrowDown', 'PageDown', 'Home'];

/**
 * The slider's keys (`SLIDER_KEYS`, #4762): the arrows step (Shift for a large step), Page Up and Page Down step large, Home and End go to the lowest
 * and highest value. Null for any other key. With Ctrl, Alt or Meta only Left and Right are the slider's: Alt+Up and Alt+Down stay the chapter's.
 */
export function sliderStep(event: { key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }): SliderStep | null {
  const up = UP.includes(event.key);
  if (!up && !DOWN.includes(event.key)) return null;
  const sideways = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
  if (!sideways && (event.altKey || event.ctrlKey || event.metaKey)) return null;
  return { dir: up ? 1 : -1, big: event.shiftKey || event.key.startsWith('Page'), toEnd: event.key === 'Home' || event.key === 'End' };
}
