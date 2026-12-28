// Every hint popup (a tooltip, or the popup behind an info icon) carries this attribute, so a dialog can tell that Escape
// is meant for the hint that is showing and not for the dialog it sits in.
export const HINT_POPUP_ATTRIBUTE = 'data-hint-popup';
const HINT_POPUP_SELECTOR = `[${HINT_POPUP_ATTRIBUTE}]`;

// The control each hint belongs to, so a dialog can tell whose Escape it is: a tooltip left over from the control that opened the dialog (it stays in the page for a
// moment after focus moves away: the opener's blur starts a zero-delay timer that closes it and it leaves the page a little later: about 25 ms at normal speed, longer on a slow machine, #3509) is behind the dialog and
// does not take the dialog's Escape (#3500). A `note` is what an info icon opens: asked for, so it goes before the dialog however it was opened. A tooltip goes
// before the dialog only while the keyboard is on its control; one that shows because the mouse rests there goes with the dialog (#3502).
type Hint = { host: Element; note: boolean };
const hints = new WeakMap<Element, Hint>();
export function rememberHintHost(popup: Element | null, host: Element | null, note = false): void {
  if (popup && host) hints.set(popup, { host, note });
}

function hintShowing(dialog: Element | null, takes: (hint: Hint) => boolean): boolean {
  for (const popup of document.querySelectorAll(HINT_POPUP_SELECTOR)) {
    const hint = hints.get(popup);
    if (!hint) return true;
    if ((!dialog || dialog.contains(hint.host)) && takes(hint)) return true;
  }
  return false;
}

/** Whether a hint showing now is the one Escape is meant for inside `dialog`: a note or a focused control's hint in it, or a hint whose owner is not known. */
export function hintOwnsEscape(dialog: Element | null): boolean {
  return hintShowing(dialog, (hint) => hint.note || hint.host.contains(document.activeElement));
}

/** Whether any hint on something inside `panel` is showing, however it was brought up: an Escape that closes the Booth's side drawer over one is often pressed twice (#4941). */
export function hintShowingIn(panel: Element | null): boolean {
  return hintShowing(panel, () => true);
}

// Everything a hint looks like: one place, so a tooltip and an info-icon popup cannot drift apart.
export const HINT_POPUP_CLASSES =
  'w-max max-w-60 motion-ok:animate-[tooltip-in_var(--motion-fast)_var(--ease-enter)] rounded-[0.4rem] bg-[var(--text)] px-[0.65rem] py-2 text-[0.78rem] leading-[1.35] text-[var(--bg)] shadow-[var(--shadow-lg)]';
