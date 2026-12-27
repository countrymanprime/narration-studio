// Whether the last thing the user did was press a key, as opposed to pointing. Focus that arrives by keyboard shows a hint
// at once; focus that follows a mouse click does not (the pointer already told the user what they clicked). `:focus-visible`
// answers the same question but its state is engine-specific, so this tracks the two kinds of input directly. It starts as
// keyboard, like a page that has had no input yet.
let keyboard = true;
// A click with no pointer behind it (`detail` 0): a screen reader's own press, or a press the app makes for a key.
let scripted = false;

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', () => ((keyboard = true), (scripted = false)), true);
  for (const type of ['pointerdown', 'mousedown', 'touchstart']) document.addEventListener(type, () => ((keyboard = false), (scripted = false)), true);
  document.addEventListener('click', (event) => event instanceof MouseEvent && event.detail === 0 && (scripted = true), true);
}

export const lastInputWasKeyboard = (): boolean => keyboard;

/** Whether what is happening now is a press of the mouse (or a finger or pen): a click a key or a screen reader made is not. */
export const lastPressWasPointer = (): boolean => !keyboard && !scripted;
