import { useEffect } from 'react';
import { onTab } from '../input/onTab';
import { lastInputWasKeyboard } from '../components/primitives/inputModality';
import { askFocus, focusIsLost, onNothing } from './focusIsLost';

/** What a press is meant to click: not a slider, a text field, a list's option or anything meant to be dragged. */
const CLICKED =
  'button, summary, a[href], [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], input[type="checkbox"], input[type="radio"]';
/** What a label can be the words of, and be pressed for. */
const TICKED = '[role="switch"], [role="checkbox"], [role="radio"], input[type="checkbox"], input[type="radio"]';
/** Of those, what keeps the keyboard anyway: a drop-down's trigger, a button that acts while it is held (`data-acts-on-press`), a thing being dragged. */
const KEEPS = '[role="slider"], [role="combobox"], [data-acts-on-press], [draggable="true"]';

/** How long after a finger is lifted a click may still come. */
const NO_CLICK_MS = 400;

/** The control a press on `target` is meant to click: itself, one around it, or the tick box or radio whose words it is. */
function pressed(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const own = target.closest<HTMLElement>(CLICKED);
  if (own) return own;
  const label = target.closest('label');
  return label && (label.control?.matches(TICKED) || label.querySelector(TICKED)) ? label : null;
}

/** The pages whose key strip says that Space plays (#4932). */
const SPACE_PLAYS = /^\/(editing|proof)(\/|$)/;
/** On those, what keeps the keyboard after a click: what opens something, or is set rather than pressed, or sends the keyboard somewhere itself. */
const KEEPS_AFTER_CLICK = '[aria-haspopup], [data-keeps-after-click], [role="checkbox"], [role="switch"], [role="radio"], input, a[href], label, summary';
/** Where a button belongs to something open over the page, which has its own rule. */
const LAYERS = '[role="dialog"], [role="alertdialog"], [role="menu"], #drawer';

/** Whether a click on `control` leaves it the keyboard: not one of the page's own buttons on a page where Space plays. */
/**
 * The drawer `el` is in, where it lies over the page's text. It holds the keyboard there, so a click on a button outside it gives the keyboard
 * back to the drawer itself, not to one of its buttons: Space still plays, Escape closes it and Tab stays in it (#5001).
 */
const drawerOverText = (el: Element): HTMLElement | null => {
  const slot = el.closest<HTMLElement>('[data-drawer-slot]');
  return slot && window.getComputedStyle(slot).position === 'absolute' ? slot : null;
};

const keepsAfterClick = (control: HTMLElement): boolean =>
  !SPACE_PLAYS.test(window.location.pathname) || !control.closest('main') || control.matches(KEEPS_AFTER_CLICK) || !!control.closest(LAYERS);

/** The button just clicked whose press leaves the keyboard with the page (#4932), until the keyboard goes somewhere else or a key is pressed. */
let clickedAway: Element | null = null;
export const clickGivesThePageTheKeyboard = (): boolean => clickedAway !== null && !lastInputWasKeyboard();

/**
 * A mouse press that starts on a control and is dragged off it does nothing, yet leaves the keyboard on the control, where the next key presses it
 * (#4867, #4891). The keyboard goes back to where it was before the press, or to the page where nothing had it. Once for the whole app.
 *
 * On a page where Space plays, a click on one of the page's buttons gives it back too, so Space plays rather than pressing the button again: to
 * the text, waveform, list or box it was in, and otherwise to the page (#4932). A press with a key or a screen reader leaves it on the button.
 */
export function useGiveBackUnclickedPress(): void {
  useEffect(() => {
    // Which press is the latest: a wait for an earlier one's menu ends with the next.
    let latest = 0;
    let timer = 0;
    const leaveListButton = (press: number) => {
      let tries = 20;
      const take = () => {
        // A key or another press meanwhile: the narrator has gone on.
        if (press !== latest || lastInputWasKeyboard()) return;
        const at = document.activeElement;
        if (at instanceof HTMLElement && at.matches('[data-chapter-picker]')) at.blur();
        else if (tries-- > 0) timer = window.setTimeout(take, 50);
      };
      timer = window.setTimeout(take, 50);
    };
    const focused = (event: FocusEvent) => {
      // The page itself taking the keyboard (a chapter with no notes on Proof) is still the page having it.
      if (event.target !== clickedAway && !(event.target instanceof HTMLElement && event.target.tagName === 'MAIN')) clickedAway = null;
    };
    // Tab goes on from the clicked button. The browser forgets the place when what a press did moved the button or drew it again.
    const stopTab = onTab(() => {
      if (!clickedAway || !onNothing()) return;
      const label = clickedAway.getAttribute('aria-label');
      const again = clickedAway.isConnected || !label ? clickedAway : document.querySelector(`main [aria-label="${CSS.escape(label)}"]`);
      if (again instanceof HTMLElement && again.isConnected) again.focus({ preventScroll: true });
    });
    const down = (event: PointerEvent) => {
      const press = ++latest;
      clickedAway = null;
      // A chapter picked from the list: the list hands the keyboard back to its button as it closes, and the page takes it from there.
      const row = event.target instanceof Element ? event.target.closest('[data-chapter-list] [role="menuitemradio"]') : null;
      if (row && event.button === 0 && SPACE_PLAYS.test(window.location.pathname)) return leaveListButton(press);
      const control = pressed(event.target);
      if (!control || event.button !== 0) return;
      const stays = keepsAfterClick(control);
      clickedAway = stays ? null : control;
      // A button that acts while it is held has done its job by the release, clicked or not: on a page where Space plays it gives the keyboard back.
      const held = control.matches('[data-acts-on-press]');
      if (control.matches(KEEPS) && !(held && !stays)) return;
      const before = document.activeElement;
      // It has the keyboard already, so there is nothing to give back (unless the click itself is to give it up).
      if (before === control && stays) return;
      const expanded = () => control.getAttribute('aria-expanded') === 'true';
      const open = expanded();
      let clicked = false;
      // A finger's or a pen's release comes ahead of the click, which only then gives the button the keyboard: what is to run once it is heard.
      const byFinger = !!event.pointerType && event.pointerType !== 'mouse';
      let heardClick: (() => void) | undefined;
      // Heard at the window, ahead of anything that stops a click on its way (a second press of a double click, ignored). A release that picks
      // a row of the menu the press opened has done something too.
      const click = (heard: Event) => {
        if (clicked || !(heard.target instanceof Element)) return;
        clicked = control.contains(heard.target) || !!heard.target.closest('[role^="menuitem"], [role="option"]');
        if (clicked) heardClick?.();
      };
      // After a click: what the keyboard was reading or typing in, else the page. Never another button.
      const giveUp = () => {
        // The button may have gone with what it did (Play the selection closes its own bar), leaving the keyboard on nothing.
        const gone = !control.isConnected && focusIsLost();
        if ((document.activeElement !== control && !gone) || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
        // A button that removes its own row leaves the page the keyboard: nobody was typing for it (#4961).
        // Else never another button: from one in a drawer over the text, the drawer.
        const removes = control.matches('[data-row-remove]');
        const had = !removes && before instanceof HTMLElement && before.isConnected && before !== document.body ? before : null;
        const back = had && (had.matches(CLICKED) ? drawerOverText(had) : had);
        if (back) {
          const ask = askFocus();
          ask.give(() => back);
          ask.cancel();
          // What it went back to can go with what the press did (a note's box, at a chapter step): the keyboard is still the page's then.
          clickedAway = control;
        }
        if (document.activeElement === control) control.blur();
      };
      const giveBack = () => {
        // Where the press took the keyboard: to the control or, from a label's words, to the page or whatever holds them.
        const at = document.activeElement;
        if (at === before || !(at === control || !at || at === document.body || at.contains(control))) return;
        if (before instanceof HTMLElement && before.isConnected && before !== document.body) {
          const ask = askFocus();
          ask.give(() => before);
          ask.cancel();
        }
        // What had it is gone, or takes it no longer: the page has it, not the button.
        const left = document.activeElement;
        if (left instanceof HTMLElement && (left === control || (before === document.body && left !== document.body))) left.blur();
      };
      const end = (release: Event) => {
        // A menu that the press opened, read at the release, before the release closes it again.
        const opened = !open && expanded();
        document.removeEventListener('pointerup', end, true);
        document.removeEventListener('pointercancel', end, true);
        // Still open after letting go, the menu keeps the keyboard; closed again with nothing chosen, the press did nothing.
        let waits = 20;
        const settle = () => {
          // A key or another press meanwhile: the narrator has gone on, and nothing moves.
          if (press !== latest || lastInputWasKeyboard()) return window.removeEventListener('click', click, true);
          if (clicked || held) {
            window.removeEventListener('click', click, true);
            // A menu the press opened keeps it; so does a button that opened something or says where the keyboard goes.
            if (!stays && !control.matches(KEEPS_AFTER_CLICK)) giveUp();
            return;
          }
          if (opened && (expanded() || document.activeElement?.closest('[role="menu"]'))) {
            if (waits-- > 0) timer = window.setTimeout(settle, 50);
            else window.removeEventListener('click', click, true);
            return;
          }
          window.removeEventListener('click', click, true);
          giveBack();
        };
        // A mouse's click follows its release in the same task. A finger's comes a moment later, if it comes at all (not after a long press).
        if (!byFinger || clicked || release.type === 'pointercancel') {
          timer = window.setTimeout(settle);
          return;
        }
        timer = window.setTimeout(settle, NO_CLICK_MS);
        heardClick = () => {
          window.clearTimeout(timer);
          timer = window.setTimeout(settle);
        };
      };
      window.addEventListener('click', click, true);
      document.addEventListener('pointerup', end, true);
      document.addEventListener('pointercancel', end, true);
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('focusin', focused, true);
    return () => {
      stopTab();
      document.removeEventListener('focusin', focused, true);
      clickedAway = null;
      document.removeEventListener('pointerdown', down, true);
      latest += 1;
      window.clearTimeout(timer);
    };
  }, []);
}
