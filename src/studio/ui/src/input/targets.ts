/**
 * Elements that already own a keystroke before any command sees it (docs/architecture/studio-shell-and-registries.md, moved here from
 * `useFollowCursor.ts`): a field, a widget Space activates, or an ARIA role whose arrow keys move a
 * selection or a value rather than the page. `useFollowCursor.ts` re-exports these three so `isScrollKey` and its
 * tests keep working unchanged.
 */
export const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
/** An element that scrolls its own content and keeps every plain key for that: the toast's text while it overflows (arrows, Page Up/Down, Home/End and Space scroll it; none reaches the page's commands). */
export const OWNS_KEYS = '[data-owns-keys]';
export const SPACE_ACTIVATES = 'button, a[href], summary, [role="button"], [role="checkbox"], [role="switch"]';
export const KEY_WIDGET_ROLES = new Set([
  'combobox',
  'grid',
  'listbox',
  'menu',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'radiogroup',
  'slider',
  'spinbutton',
  'tab',
  'tablist',
  'textbox',
  'tree',
  'treeitem',
]);

/** A slider by role (the waveform's and the range's handles), or the design system's `Slider`, whose own field is a range input. */
const SLIDER = '[role="slider"], input[type="range"]';
/** The keys a slider uses. Every other plain key with one focused is the page's, Space included (#4762): it plays or decides as from anywhere else. */
export const SLIDER_KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
export const isSlider = (target: EventTarget | null): boolean => target instanceof Element && target.matches(SLIDER);

/**
 * Whether the element's own role makes it a widget that keeps the keys. A read-only textbox holds no text to edit, so its arrows,
 * Delete and Space are the page's: the Editing script is one (`role="textbox" aria-readonly="true"`, so a screen reader reads it as text).
 */
export function ownsKeysByRole(element: Element): boolean {
  const role = element.getAttribute('role');
  if (!role || !KEY_WIDGET_ROLES.has(role)) return false;
  return !(role === 'textbox' && element.getAttribute('aria-readonly') === 'true');
}

/**
 * Whether a gesture's target already owns the key: a field, a widget Space activates, or a `KEY_WIDGET_ROLES` role.
 * The router (`router.tsx`) applies this only to a gesture with no modifier held (Solution Detail, "Router"); a
 * modified gesture like Alt+ArrowLeft reaches its command regardless of target, matching `App.tsx`'s nav shortcuts
 * today. This is the same check the old Booth control bar's `isWidgetTarget` and `useFollowCursor`'s `isScrollKey`
 * made by hand. With the key's `code`, a slider owns only its `SLIDER_KEYS`.
 */
export function isGuardedTarget(target: EventTarget | null, code?: string): boolean {
  if (!(target instanceof Element)) return false;
  if (code !== undefined && isSlider(target)) return SLIDER_KEYS.has(code);
  if (target.closest(EDITABLE) || target.closest(SPACE_ACTIVATES) || target.closest(OWNS_KEYS)) return true;
  return ownsKeysByRole(target);
}

/**
 * A popup that owns the keyboard while it shows: a popover, a menu, a list of choices, a dialog or an alert dialog (a Base UI
 * popover's popup is a `dialog`). A tooltip is not one: it is a read-only note and never takes the keys.
 */
const KEY_LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-popover-popup]';
const KEY_LAYER_CANDIDATES = '[role], [data-popover-popup]';

const HIDDEN = '[hidden], [inert], [aria-hidden="true"]';
// A Base UI popup stays in the page, marked `data-ending-style`, until its exit has run, and the exit waits for a frame (late on a loaded machine). The
// popup that closed on a key still owns that key (the take key closes it and must not also reach the page), but a key pressed after it has closed
// owns nothing: it belongs to the page, and focus is still on a control inside the popup until the popup is gone (#3906, #3931).
const CLOSING = '[data-ending-style]';
// What the live checks below skip: hidden, or already closing. The take keys (`takeKeys.ts`) and the router must agree on whether a popup is still there:
// the router reads what the key met when it began and ignores a closing popup, so a take key that counted it would toggle the take and the router would too (#3976).
const GONE = `${HIDDEN}, ${CLOSING}`;

/**
 * Whether such a popup is in the page at all, one that is still closing included: its hand-back of the focus is still to come. For what must not
 * open over a popup (a question that opens by itself); what a key press meets is `keyLayerOpen`.
 */
export function keyLayerPresent(root: ParentNode = document): boolean {
  return Array.from(root.querySelectorAll(KEY_LAYER_CANDIDATES)).some(
    (layer) => layer.matches(KEY_LAYER) && (!!layer.closest(CLOSING) || !layer.closest(HIDDEN)),
  );
}

/** Whether a popup that owns the keyboard is on screen (not hidden, inert, aria-hidden or closing). */
export function keyLayerOpen(root: ParentNode = document): boolean {
  // Every keydown asks this of the whole page, a chapter of 300,000 nodes included. A selector list is searched part by part (in jsdom each part walks the whole
  // tree, #4191), so one broad search finds the few candidates and `matches` sorts them.
  return Array.from(root.querySelectorAll(KEY_LAYER_CANDIDATES)).some((layer) => layer.matches(KEY_LAYER) && !layer.closest(GONE));
}

/** The popup on top of those that own the keyboard, or null: they are portaled, so a later one in the document is above. */
export function topKeyLayer(root: ParentNode = document): Element | null {
  return (
    Array.from(root.querySelectorAll(KEY_LAYER_CANDIDATES))
      .filter((layer) => layer.matches(KEY_LAYER) && !layer.closest(GONE))
      .pop() ?? null
  );
}

/** What a keydown met when it began, before anything it triggered could close a popup: whether a popup that has not begun closing owns the keys, and whether its target is inside one that has. */
export type KeyContext = { layerOpen: boolean; targetClosing: boolean };

const keyContexts = new WeakMap<Event, KeyContext>();
let watching = false;

/** Notes each keydown's `KeyContext` at the window's capture phase, ahead of every listener that could close a popup. Once; a no-op without a window. */
export function watchKeyContext(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.addEventListener(
    'keydown',
    (event) => {
      const target = event.target;
      const open = keyLayerOpen();
      keyContexts.set(event, { layerOpen: open, targetClosing: target instanceof Element && target.closest(CLOSING) !== null });
    },
    true,
  );
}

/** The `KeyContext` noted for a keydown, or undefined for one the watch did not see. */
export function keyContextOf(event: Event): KeyContext | undefined {
  return keyContexts.get(event);
}

const SOFT_LAYER = '[role="menu"], [data-popover-popup]';
// A popup a take key closes before it acts (`takeKeys.ts`): a menu or popover, the slide-over (the engine panel), which is a dialog the narrator opened to look at something, not a question, and a dialog marked
// `data-take-key` (the shortcut sheet: information, closed and then the take acts; "Stop recording?": the Escape `closeTopLayer` sends answers it as Keep recording, which closes it, and then the take stops, so no question is left behind).
const CLOSABLE_LAYER = `${SOFT_LAYER}, [data-slide-over], [data-take-key]`;
// A question the narrator has to answer: an alert dialog, or a dialog that is neither a popover's popup nor a slide-over, and that no take key answers (`data-take-key`: the sheet is closed by one, "Stop recording?" is answered by
// stopping the take). It keeps Enter, and Space with it (`takeKeys.ts`).
const QUESTION_LAYER = '[role="alertdialog"]:not([data-take-key]), [role="dialog"]:not([data-popover-popup]):not([data-slide-over]):not([data-take-key])';
// Base UI aria-hides what is outside a popover only when the popover has a Popover.Close part: if one is ever added, `openModalLayer()` returns null while the popover is open, and the toast region's Tab routing and the hand-back's dialog filter stop filtering.
const MODAL_LAYER = '[role="alertdialog"], [role="dialog"]:not([data-popover-popup])';

// A picker: a popup the narrator chooses in (a menu, a list, or a popover built round a list: the chapter, voice and speaker lists). A popover of settings (Text settings, Record options) is not one,
// since nothing in it is highlighted for Enter to choose; nor is the slide-over, a question, the shortcut sheet or a tooltip. A popover's list keeps counting while its search matches nothing.
const PICKER_LAYER = '[role="menu"], [role="listbox"], [data-popover-popup]:has([role="combobox"], [role="listbox"], [role="tree"])';

/** Whether a picker is on screen and not closing. */
export function pickerOpen(root: ParentNode = document): boolean {
  return Array.from(root.querySelectorAll(PICKER_LAYER)).some((layer) => !layer.closest(GONE));
}

/** Whether `target` is inside a picker that is on screen and not closing. */
export function insidePicker(target: EventTarget | null): boolean {
  const layer = target instanceof Element ? target.closest(PICKER_LAYER) : null;
  return layer !== null && !layer.closest(GONE);
}

/** Whether a menu, a popover, the slide-over or a dialog marked `data-take-key` (the shortcut sheet, "Stop recording?": a layer a take key closes before it acts) is on screen and not closing. */
export function closableLayerOpen(root: ParentNode = document): boolean {
  return Array.from(root.querySelectorAll(CLOSABLE_LAYER)).some((layer) => !layer.closest(GONE));
}

/** Whether a menu or a popover (a picker's list included) is on screen and not closing. */
export function softLayerOpen(root: ParentNode = document): boolean {
  return Array.from(root.querySelectorAll(SOFT_LAYER)).some((layer) => !layer.closest(GONE));
}

/** Whether a menu or a popover is still on the page, one that is leaving included. */
export const softLayerShown = (root: ParentNode = document): boolean => root.querySelector(SOFT_LAYER) !== null;

/** Whether a question the narrator has to answer (an alert dialog, a dialog that is not a popover or the slide-over) is on screen and not closing; a dialog marked `data-take-key` is not one, since the take key answers or closes it. */
export function questionLayerOpen(root: ParentNode = document): boolean {
  return Array.from(root.querySelectorAll(QUESTION_LAYER)).some((layer) => !layer.closest(GONE));
}

/** Whether `target` is inside the question that is open (the layer `questionLayerOpen` found), as the control that has focus there is. */
export function insideQuestionLayer(target: EventTarget | null, root: ParentNode = document): boolean {
  if (!(target instanceof Element)) return false;
  const layer = target.closest(QUESTION_LAYER);
  return layer !== null && !layer.closest(GONE) && root.contains(layer);
}

/** The topmost dialog or alert dialog on screen (not hidden, inert, aria-hidden or closing), or null. */
export function openModalLayer(root: ParentNode = document): HTMLElement | null {
  return (
    Array.from(root.querySelectorAll<HTMLElement>(MODAL_LAYER))
      .filter((layer) => !layer.closest(GONE))
      .pop() ?? null
  );
}

/** Whether a dialog or an alert dialog, a question the narrator has to answer, is on screen. */
export function modalLayerOpen(root: ParentNode = document): boolean {
  return openModalLayer(root) !== null;
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password']);

/** Whether the element takes typed text, so a Space on it is a space in the text. A select, a slider, a checkbox or a button does not. */
export function takesTypedText(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(target.type);
  return target.isContentEditable || target.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}

/** Fields that hold no typing, so they have no undo of their own: the undo key takes back the last change from them (#4695). */
const NO_TYPING = 'select, input[type="checkbox"], input[type="radio"], input[type="range"], input[type="color"], input[type="button"]';

/** What each box held after the narrator's own last typing in it. */
const typedValues = new WeakMap<EventTarget, string>();
let watchingTyping = false;

/** Counts what a box holds now as the narrator's own: for emptying it by a clear button or Escape, which sends no input event (#4766). */
export function noteTyped(box: HTMLInputElement | HTMLTextAreaElement): void {
  typedValues.set(box, box.value);
}

/** Notes what the narrator types, on the window after the field's own handlers have had the value. Once; a no-op without a window. */
export function watchTyping(): void {
  if (watchingTyping || typeof window === 'undefined') return;
  watchingTyping = true;
  window.addEventListener('input', (event) => {
    const box = event.target;
    if (box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement) typedValues.set(box, box.value);
  });
}

/**
 * Whether a field keeps the undo key for its own undo (#4695). A box does while it holds what the narrator typed, typing taken back to the start
 * included; one never typed in, or since changed by the app (a reply box emptied by Add), does not, and neither does a field with no typing at all.
 * A field in a question or a dialog keeps it whatever it holds, so the key never changes what is behind them.
 */
export function fieldKeepsUndo(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const field = target.closest(EDITABLE);
  if (!field) return false;
  if (insideQuestionLayer(field)) return true;
  if (field.matches(NO_TYPING)) return false;
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) return typedValues.get(field) === field.value;
  return true;
}
