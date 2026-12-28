/** Whether focus has fallen to the page: the control that had it was removed or switched off, so a page's single keys would take the next press. */
export function focusIsLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected;
}

/**
 * Focuses a stand-in for a control that has gone, on a page where a letter saves a decision: until focus leaves it, it holds the page's keys
 * (`data-owns-keys`), so the next letter typed without aiming does nothing. Where the narrator puts focus themselves, the keys work as before.
 */
export function focusHoldingKeys(element: HTMLElement | null | undefined): void {
  if (!element) return;
  element.setAttribute('data-owns-keys', '');
  const release = () => {
    // The window losing focus blurs the control too, and gives it back with the window: it still holds the keys then.
    if (document.activeElement === element) return;
    element.removeAttribute('data-owns-keys');
    element.removeEventListener('blur', release);
  };
  element.addEventListener('blur', release);
  element.focus();
}

/** A focus asked for now and given later: only if the narrator has not moved on in between. */
export type AskedFocus = {
  /**
   * Focuses `target`, looked up now, unless the narrator has moved on since the ask or it is no longer on the page. Focus on nothing, where it was at
   * the ask, or in a menu, popover or message that was open at the ask or is closing is not moved on (one opened since is); `also` adds places the
   * caller knows the same of. Answers what was focused. It may be asked again (a layer that closes late can take the keyboard back) until `cancel`,
   * after which it gives nothing. A wait that has ended stays ended, and a target that is switched off or hidden gets nothing.
   */
  give(
    target: () => HTMLElement | null | undefined,
    options?: {
      /** Lets the page scroll the target into view; without it nothing moves. */
      quiet?: boolean;
      scroll?: boolean;
      also?: (at: Element) => boolean;
      /** Gives after a key that ended the wait, when the control it was pressed on has since gone and left the keyboard on nothing. */
      whenLost?: boolean;
    },
  ): HTMLElement | null;
  /** Whether `give` would go ahead now, for a caller that has something to do first (open what it will focus). */
  stands(options?: { also?: (at: Element) => boolean }): boolean;
  /** Ends the wait and its listeners. Every ask is cancelled, given or not. */
  cancel(): void;
};

const MODIFIER_KEYS = ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'];
/** Where a layer that is going leaves the keyboard. */
const CLOSING_LAYERS = '[data-popover-popup], [role="menu"], [data-toast-region]';
/** An ask nothing cancels ends by itself: longer than any host answer is waited for. */
const ASK_ENDS_MS = 60_000;

/** Whether the keyboard is on nothing in particular: the page, or its main area. */
export const onNothing = (): boolean => focusIsLost() || document.activeElement?.tagName === 'MAIN';

/**
 * Asks for a focus to be given later (#4685). The narrator moving on ends it: a pointer press, or a key pressed on something. The repeats of a held
 * key, a lone modifier and whatever `echo` names (the answer that asked, still arriving) do not. A key with the focus nowhere keeps the wait unless
 * it takes the focus somewhere. Call it from the press that asks, not from the answer: a narrator goes on while the host is still working.
 */
export function askFocus({
  press = 'pointerdown',
  echo,
  onMovedOn,
  anyKeyEnds,
  handBack,
}: {
  /** `mousedown` for a caller whose `echo` reads a click count. */
  press?: 'pointerdown' | 'mousedown';
  echo?: (event: Event) => boolean;
  /** The narrator's input that ended the wait, called while it is being dispatched. */
  onMovedOn?: (event: Event) => void;
  /** A key with the focus nowhere ends the wait too, at once: for a caller that acts on the typing itself (`onMovedOn`). */
  anyKeyEnds?: boolean;
  /** Where a closing menu or dialog gives the keyboard back: what has it `ms` after the ask, outside `outside`, counts as not moved on. */
  handBack?: { ms: number; outside: Element };
} = {}): AskedFocus {
  const from = document.activeElement;
  let givenBack: Element | null = null;
  let moved = false;
  // The control a key that ended the wait was pressed on.
  let keyedOn: Element | null = null;
  let over = false;
  const openAtAsk = new Set(document.querySelectorAll(CLOSING_LAYERS));
  let afterKey: ReturnType<typeof setTimeout> | undefined;
  const settle =
    handBack &&
    setTimeout(() => {
      if (!handBack.outside.contains(document.activeElement)) givenBack = document.activeElement;
    }, handBack.ms);
  const stopListening = () => {
    clearTimeout(settle);
    clearTimeout(afterKey);
    clearTimeout(ends);
    document.removeEventListener(press, onInput, true);
    document.removeEventListener('keydown', onInput, true);
  };
  const cancel = () => {
    over = true;
    stopListening();
  };
  const end = (event: Event) => {
    moved = true;
    keyedOn = event instanceof KeyboardEvent && !onNothing() ? document.activeElement : null;
    stopListening();
    onMovedOn?.(event);
  };
  function onInput(event: Event) {
    if (event instanceof KeyboardEvent) {
      if (event.repeat || MODIFIER_KEYS.includes(event.key)) return;
      if (echo?.(event)) return;
      if (anyKeyEnds || !onNothing()) return end(event);
      clearTimeout(afterKey);
      afterKey = setTimeout(() => !onNothing() && end(event));
      return;
    }
    if (!echo?.(event)) end(event);
  }
  const ends = setTimeout(cancel, ASK_ENDS_MS);
  document.addEventListener(press, onInput, true);
  document.addEventListener('keydown', onInput, true);
  const stands = ({ also, whenLost }: { also?: (at: Element) => boolean; whenLost?: boolean } = {}): boolean => {
    if (over) return false;
    if (moved && !(whenLost && keyedOn && !keyedOn.isConnected && onNothing())) return false;
    const at = document.activeElement;
    const layer = at?.closest(CLOSING_LAYERS);
    const going = !!layer && (openAtAsk.has(layer) || layer.matches('[data-ending-style], [data-closed]'));
    return onNothing() || at === from || at === givenBack || going || Boolean(also?.(at!));
  };
  return {
    stands,
    give(target, { scroll, quiet, also, whenLost } = {}) {
      if (!stands({ also, whenLost })) return null;
      const element = target();
      if (!element?.isConnected || element.matches(':disabled') || element.closest('[hidden], [inert]')) return null;
      // `quiet`: no focus ring, for text the narrator did not move to.
      const options: FocusOptions & { focusVisible?: boolean } = { preventScroll: !scroll, ...(quiet ? { focusVisible: false } : {}) };
      element.focus(options);
      return document.activeElement === element ? element : null;
    },
    cancel,
  };
}
