import { activates, HeldKeys, KEY_LIVE_MS, keyOf } from '../../input/heldKeys';
import { openModalLayer, takesTypedText } from '../../input/targets';
import { isSecondClick } from './echoGuard';
import { HIT_AREA } from './hitArea';
import { clamp } from '../../clamp';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { StatusBadge } from './StatusBadge';
import { TooltipTarget } from './Tooltip';
import { Kbd } from './Kbd';
import { TOAST_COMPACT_HEIGHT_REM, TOAST_GAP_REM, TOAST_HEIGHT_REM, TOASTS_WAIT, useToastPlacement } from './toastPlacement';
import { formatCount, plural } from '../../plural';
import { textDirection } from '../../visibleText';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import { faCircleExclamation, faXmark } from '@fortawesome/free-solid-svg-icons';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { outOfTabSight, tabbables } from './tabbables';

export type ToastTone = 'info' | 'error';
/**
 * A toast's one action (for example Undo): its own label, run when pressed, which also dismisses the toast. `keys` are the caps of a shortcut that does the same from
 * anywhere (Editing's delete toast shows Ctrl Z beside its Undo, #4246), drawn after the button and given to it as `aria-keyshortcuts`.
 */
export type ToastAction = {
  label: string;
  onAction: () => void;
  keys?: readonly string[];
  /** The same key as an `aria-keyshortcuts` value ("Control+Z"). */ shortcut?: string;
};
/** The Retry a failure toast carries where repeating the action is safe (a start that the host guards or an idempotent save). */
export const retryAction = (retry: () => void): ToastAction => ({ label: 'Retry', onAction: retry });
/** `durationMs` is how long a message stays when it needs a different time than its tone's (an Undo the narrator may want ten seconds for); `toastLifetimeMs` bounds it. */
export type ToastMessage = {
  id: number;
  text: string;
  tone: ToastTone;
  action?: ToastAction;
  icon?: IconDefinition;
  topic?: string;
  durationMs?: number;
  /** The answer to what the narrator just asked for (an undo): it stands in front of every other message, at once (#4781). */
  answer?: boolean;
  /** An answer to a press on a message's own button: the pointer rests on the stack only because of that press, so it does not hold the answer off. */
  pressed?: boolean;
  /** The journal entry a message with no Undo reports: it goes when that entry is undone. */
  about?: number;
  /** Set on an Undo toast by the overlay service: the toast offers to take a change back, and goes when that change is no longer there to take back. */
  undo?: {
    entry?: number;
    /** How many more moves (a page or chapter change that dismisses Undo toasts) the toast outlives. */ survives?: number;
    /** A newer change was made: the Undo key would take that one back, so the key is not drawn or named; its room stays (#4740). */ keyGone?: boolean;
    /** The topics of the toasts about the change it undoes ("Check this recording…" after a take): they go when it is undone (#4246). */ clears?: readonly string[];
  };
  /** The message this one took the place of (the same sentence raised again): a toast that was showing goes on showing as this one, focus included. */
  replaces?: number;
  /** The first of a run of identical messages, each in the last one's place: they are drawn as one toast, so a press on its button that began before the newest still lands (#4295). */
  sameAs?: number;
};
/** How a page or a component tells the narrator something. An error is announced at once and stays until it is dismissed or `TOAST_ERROR_MS` has passed.
 * `action` adds one button (for example Undo) before the dismiss button; pressing it runs the action and dismisses the toast.
 * `icon` leads an information message with the glyph of what it is about (the track glyph for a chapter sync); an error always
 * leads with its warning glyph. */
export type Notify = (text: string, tone?: ToastTone, action?: ToastAction, icon?: IconDefinition, durationMs?: number, topic?: string) => void;

/** How long an information message stays. */
export const TOAST_INFO_MS = 5_000;
/** How long an error stays: longer than an information message, so it can be read and its Retry reached, but not for ever. */
export const TOAST_ERROR_MS = 20_000;
/** The longest any toast stays, whatever `durationMs` asks for. */
export const TOAST_MAX_MS = 60_000;
/** How long an information message stays when its button is the only way to what it announces (the scan's Show them): longer than a keyboard user needs to Tab to it. */
export const TOAST_ACTION_MS = 12_000;
const FADE_MS = 150;
/** The time-left bar's look, one for the animated bar and the stepped one drawn under reduced motion so they cannot drift (#3667). */
const COUNTDOWN_BAR = 'pointer-events-none absolute right-0 bottom-0 h-[3px] origin-left bg-[color-mix(in_srgb,var(--toast-text)_55%,transparent)]';
/** How often the time-left bar steps under reduced motion (#3667): the one exception to the motion rule, a timer shown without moving. */
const TOAST_STEP_MS = 1000;
/** How long an action has to put focus where it wants (the Schedule's restored row, after its Undo resolves) before focus is handed back to where it was. */
// shortcut: a fixed wait, not the action's own promise (`onAction` returns nothing); upgrade when an action reports when it is done.
export const ACTION_FOCUS_MS = 250;

/** How long a message stays: its tone's time, or the `durationMs` it asked for when that is a positive number (an error is never shorter than its own default), and never more than `TOAST_MAX_MS`. Every toast has a timer, so none is made without a bounded lifetime. */
export function toastLifetimeMs(message: Pick<ToastMessage, 'tone' | 'durationMs'>): number {
  const asked = message.durationMs;
  const base = message.tone === 'error' ? TOAST_ERROR_MS : TOAST_INFO_MS;
  const own = typeof asked === 'number' && Number.isFinite(asked) && asked > 0 ? asked : base;
  // An error is never shorter than its default, whatever a caller asks: it stays longer than an information message.
  return Math.min(message.tone === 'error' ? Math.max(own, base) : own, TOAST_MAX_MS);
}

// The cue that the text has more above or below, in the toast's own colours, drawn only while the text scrolls (on text that fits it left two grey blocks in the scrollbar gutter).
// Builds new because (b): `SCROLL_CUE` (scrollCue.ts) is a mask driven by its box's `data-more-below` bookkeeping and fades the bottom only; reusing it here would turn it into a
// both-ends cue for text on an inverted surface, a new purpose.
const TEXT_SCROLL_CUE =
  '[background:linear-gradient(var(--toast-bg)_30%,transparent)_center_top/100%_1rem_no-repeat_local,linear-gradient(to_top,var(--toast-bg)_30%,transparent)_center_bottom/100%_1rem_no-repeat_local,linear-gradient(color-mix(in_srgb,var(--toast-text)_40%,transparent),transparent)_center_top/100%_0.5rem_no-repeat_scroll,linear-gradient(to_top,color-mix(in_srgb,var(--toast-text)_40%,transparent),transparent)_center_bottom/100%_0.5rem_no-repeat_scroll]';

/** One hand-back in progress: the keys it still waits for, what starts its timer once they are up, and whether focus has been taken meanwhile (then it will hand nothing, and holds no key). */
type HandBackWait = { codes: Set<string>; run: () => void; taken: () => boolean };

/**
 * What a press or a focused toast leaves waiting (a hand-back's timer and its wait for a key, the fallback for a toast removed with focus inside it, the document listeners that swallow a held key's repeats)
 * belongs to the region, not the module: it goes with the region (#4103).
 * A test's `cleanup()` unmounts the region but not a timer, and a timer left over moved focus in whatever ran next. A closed owner cancels what it is handed at once; React's development remount closes and reopens it
 * before anything is held.
 */
class HandBacks {
  /** How long each of the region's toasts has shown, by id, across being sent back to wait and drawn again (`ToastItem`'s timer). */
  readonly shownMs = new Map<number, number>();
  private cancels = new Set<() => void>();
  private open = true;
  /** The keys held since a press on a toast's button: a window that loses focus leaves them held (`onBlur: 'keep'`). A key let go ends what waited for it. */
  private keys = new HeldKeys({ onBlur: 'keep', onUp: (code) => this.keyUp(code) });
  private waiting = new Set<HandBackWait>();
  private keysCancel: (() => void) | null = null;
  private pressKey: string | null = null;
  private graceTimer: number | undefined;
  /** Whether a keyboard dismissal is in progress or has just handed focus back: a fresh Enter or Space is consumed, so it presses neither what focus went to nor what the page does with the key (#4125). */
  private grace = false;
  hold(cancel: () => void): void {
    if (this.open) this.cancels.add(cancel);
    else cancel();
  }
  release(cancel: () => void): void {
    this.cancels.delete(cancel);
  }
  close(): void {
    this.open = false;
    window.clearTimeout(this.graceTimer);
    this.grace = false;
    this.waiting.clear();
    const all = [...this.cancels];
    this.cancels.clear();
    for (const cancel of all) cancel();
  }
  reopen(): void {
    this.open = true;
  }
  /**
   * A key went down on a toast's button. Its repeats, and only its, must press nothing (they would press the button again, or what the press hands focus to) until it comes up (#4063).
   */
  keyDown(code: string, activating = false): void {
    if (!this.open) return;
    this.keys.hold(code);
    if (activating) this.pressKey = code;
    this.listen();
  }
  /** One set of document listeners for every key held at once and every hand-back in progress, ended when the last of them is over. */
  private listen(): void {
    if (this.keysCancel || !this.open) return;
    const swallow = (event: KeyboardEvent) => {
      const code = keyOf(event);
      // A fresh Enter or Space from the moment a keyboard dismissal begins until a moment after it has handed focus back is not a press: it would press the control focus goes to (the next row's Remove) or run the page's
      // own command (Space plays, Enter keeps a take). It is held, so its repeats are cancelled until its keyup, which (a button is clicked by Enter's keydown and by Space's keyup) a cancelled keydown never arms.
      // Not a chord (Ctrl+Enter is a dialog's own), not a composition, and not a Space typed into a field (the space in the text).
      if (
        this.grace &&
        !event.repeat &&
        activates(event) &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.isComposing &&
        !(event.code === 'Space' && takesTypedText(event.target))
      ) {
        // A code already held is a fresh press whose keyup was lost (the rule below): it is held again, with every hand-back that is not past it, which waits for the new press's keyup.
        this.keys.hold(code);
        for (const wait of this.waiting) if (!wait.taken()) wait.codes.add(code);
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const own = this.keys.isHeld(code);
      // A fresh press of a held code means its keyup was lost: it is let go, so its next repeats (an Enter held down in a field) are the field's own. A hand-back that was waiting for it is not let run under the new
      // press: the next rule holds the code again for every hand-back whose focus is not taken, and a hand-back's timer waits for the keys then held (`waitsForKeys`).
      if (own && !event.repeat) this.keys.release(code);
      // An Enter or a Space that goes down while a hand-back is in progress (on <body>, where the press left focus) would press the control focus is handed to, by its repeats and its keyup: the hand-back waits for it
      // too, and its repeats are cancelled. A hand-back whose focus has been taken (a field, a dialog: the key goes to what has focus) will hand nothing, so holds no key.
      const live = [...this.waiting].filter((wait) => !wait.taken());
      if (!event.repeat && live.length > 0 && activates(event)) {
        this.keys.hold(code);
        for (const wait of live) wait.codes.add(code);
        return;
      }
      // Only the held key's repeats: another key's (a Backspace held in a field) are its own, even while a held key's keyup is lost.
      this.keys.swallowRepeat(event);
    };
    // The window lost focus or the page was hidden: the keyup may never come, so the waits end and focus is handed back, but the keys stay held (`HeldKeys`).
    const detach = this.keys.attach(swallow, () => this.endWaits());
    const cancel = () => {
      detach();
      this.keysCancel = null;
    };
    this.keysCancel = cancel;
    this.hold(cancel);
  }
  /**
   * The key a press that has just been made is waiting for: the one that last activated a toast's button, if it is still held. Forgotten when the waits end (a window that lost focus), so a click that comes much
   * later with no key (a screen reader's) does not wait for a keyup that has gone.
   */
  pressKeyHeld(): string | null {
    const key = this.pressKey;
    this.pressKey = null;
    return key !== null && this.keys.isHeld(key) ? key : null;
  }
  /**
   * A hand-back begins, from the press's key (`key`, if still held). `run` starts its timer, once, when the keys it waits for are up (at once when there are none); it is called again if a key goes down while that
   * timer runs and comes up (`waitsForKeys` says whether the timer's end must wait). The listeners stay while it is in progress, so a key that goes down during the timer is seen. `stop` ends it.
   */
  beginHandBack(key: string | null, run: () => void, taken: () => boolean): { stop: () => void; waitsForKeys: () => boolean } {
    const wait: HandBackWait = { codes: new Set(key === null ? [] : [key]), run, taken };
    this.waiting.add(wait);
    this.listen();
    if (wait.codes.size === 0) run();
    return {
      stop: () => {
        this.waiting.delete(wait);
        this.endKeysIfIdle();
      },
      waitsForKeys: () => wait.codes.size > 0,
    };
  }
  /**
   * A keyboard dismissal begins: a fresh Enter, NumpadEnter or Space is consumed (`listen`) until `endGrace`, so a double press does not press what focus goes to (#4125). Not for ever: a dismissing key whose keyup never
   * comes keeps the hand-back waiting, so the grace ends `KEY_LIVE_MS` after the dismissal at the latest (the time a key stays held with no repeat), and a fresh press is then the rule of a lost keyup.
   */
  startGrace(): void {
    if (!this.open) return;
    this.graceFor(KEY_LIVE_MS);
  }
  /** The dismissal has handed focus back (`handed`) or has nothing to hand: the grace runs `ACTION_FOCUS_MS` more, or ends now. */
  endGrace(handed: boolean): void {
    if (handed && this.open) this.graceFor(ACTION_FOCUS_MS);
    else this.graceOver();
  }
  private graceFor(ms: number): void {
    window.clearTimeout(this.graceTimer);
    this.grace = true;
    this.listen();
    this.graceTimer = window.setTimeout(() => this.graceOver(), ms);
  }
  private graceOver(): void {
    window.clearTimeout(this.graceTimer);
    this.grace = false;
    this.endKeysIfIdle();
  }
  /** A press with the pointer on a toast lets go of a held key that repeated and then went silent (its keyup was lost), see `HeldKeys.releaseLost`. */
  endLost(): void {
    this.keys.releaseLost();
  }
  /** A held key is up (let go): the hand-backs that waited for it start their timers once every key they waited for is up. */
  private keyUp(code: string): void {
    for (const wait of [...this.waiting]) {
      if (wait.codes.delete(code) && wait.codes.size === 0) wait.run();
    }
    this.endKeysIfIdle();
  }
  private endWaits(): void {
    this.pressKey = null;
    for (const wait of [...this.waiting]) {
      if (wait.codes.size === 0) continue;
      wait.codes.clear();
      wait.run();
    }
  }
  private endKeysIfIdle(): void {
    if (this.keys.size > 0 || this.waiting.size > 0 || this.grace) return;
    const cancel = this.keysCancel;
    if (!cancel) return;
    this.release(cancel);
    cancel();
  }
}

/** Whether focus has moved since now, to anywhere (a dialog or menu that opened, a field): then it is theirs, and a hand-back leaves it. */
function watchFocusTaken(): { taken: () => boolean; stop: () => void } {
  let taken = false;
  const watch = () => {
    taken = true;
  };
  document.addEventListener('focusin', watch, true);
  return { taken: () => taken, stop: () => document.removeEventListener('focusin', watch, true) };
}

/**
 * Where focus goes when a toast hands it on: the control that had it before the toast took it, else the Dismiss of a toast still showing, else the page's <main> (the app's `#main-content`, the project picker's
 * too), the first of them that takes focus. A dialog that is open keeps what lies behind it: only a target inside it or among the toasts counts, so with an origin that is gone, `<main>` is left alone. When none takes focus,
 * nothing is handed on and focus stays where it is, possibly <body>. Both ways a toast hands focus on, a press (`settle`) and a removal with focus inside it (the fallback), look here.
 */
function handBackTargets(origin: HTMLElement | null, retried = false): HTMLElement[] {
  const layer = openModalLayer();
  // A toast reached from another toast (F6 or Tab down the stack) hands back to where focus was before the stack, not to the toast that went before it (keyboard
  // walkthrough of #4253: after two dismissals focus fell to <main>).
  const back = revived(origin) ?? revived(cameFrom);
  // Back into a question, focus goes to its safe answer, never to the destructive one that may have had it (screen-reader walkthrough of #4253: "Delete 3 words and audio").
  const stay = back?.closest('[role="dialog"], [role="alertdialog"]')?.querySelector<HTMLElement>('[data-stay-button]:not([disabled])') ?? null;
  const found = [
    (retried && retryHome(back)) || (stay ?? back),
    document.querySelector<HTMLElement>('[data-toast-region] [data-toast-dismiss]'),
    document.getElementById('main-content'),
  ];
  return found.filter((el): el is HTMLElement => el !== null && el.isConnected && (!layer || layer.contains(el) || el.closest('[data-toast-region]') !== null));
}

/**
 * A Retry never hands the keyboard to a button that starts something (`data-starts`): a second Enter would start it (#4963). The dialog it is in names
 * where it goes instead (`data-retry-home`, the first control in it or itself), else the dialog takes it.
 */
function retryHome(back: HTMLElement | null): HTMLElement | null {
  if (!back?.matches('[data-starts]')) return null;
  const layer = back.closest<HTMLElement>('[role="dialog"], [role="alertdialog"], main');
  const home = layer?.querySelector<HTMLElement>('[data-retry-home]');
  return home?.querySelector<HTMLElement>('[role="checkbox"], button, input') ?? home ?? layer ?? null;
}

/**
 * The control that had focus, or the one that stands in its place once the page has drawn it again: an Undo re-renders the page it undoes (the Booth's Record after a take
 * is taken back), so the origin is often gone by the time focus is handed back, and focus fell to `<main>` where Dismiss and Escape went back to Record (#4246). Found by its
 * id only: a name is not an identity (two rows each with "Remove": focus went to row 1's, TypeScript review of #4253).
 */
function revived(origin: HTMLElement | null): HTMLElement | null {
  if (!origin || origin.isConnected) return origin;
  return origin.id ? document.getElementById(origin.id) : null;
}

/**
 * Gives focus to the control it came from (or the one drawn in its place) once that takes it, while focus is still on nothing or on `<main>` where the hand-back left it:
 * an Undo pressed from the keyboard sent focus to `<main>` because the Booth's Record was off until the take was gone, where Ctrl+Z left it on Record (screen-reader
 * walkthrough of #4253). Gives up after `ORIGIN_WAIT_MS`.
 */
function focusOriginWhenReady(origin: HTMLElement | null): void {
  if (!origin) return;
  const until = Date.now() + ORIGIN_WAIT_MS;
  const tick = () => {
    const back = revived(origin);
    const active = document.activeElement;
    if (!back || back === active) return;
    if (active && active !== document.body && active.id !== 'main-content') return;
    if (openModalLayer() && !openModalLayer()?.contains(back)) return;
    back.focus();
    if (document.activeElement !== back && Date.now() < until) window.setTimeout(tick, ORIGIN_POLL_MS);
  };
  window.setTimeout(tick, ORIGIN_POLL_MS);
}

/** How long the count of waiting toasts must stay the same before it is read out. */
export const WAITING_SAY_MS = 300;

/** How many toasts' shown time a region keeps (`HandBacks.shownMs`). */
const SHOWN_MS_KEPT = 200;
/** The least time a toast drawn again has before it fades. */
const TOAST_LAST_LOOK_MS = 1000;

/** How long a toast's read-out line stays once the toast has shown: long enough for a screen reader to take it, then it goes so its text is not in the page twice. */
export const LINE_KEEP_MS = 1500;
/** How long the hand-back waits for the control focus came from to take it again, and how often it tries. */
const ORIGIN_WAIT_MS = 3000;
const ORIGIN_POLL_MS = 100;
/** A message that ends a sentence already: no full stop is added for a screen reader. */
const ENDS_SENTENCE = /[.!?…:)]$/;

/** Focuses the first candidate that takes it (a disabled or hidden one does not); false when none did. */
function focusFirst(candidates: HTMLElement[]): boolean {
  for (const candidate of candidates) {
    candidate.focus();
    if (document.activeElement === candidate) return true;
  }
  return false;
}

/** The selector of a toast's Dismiss. */
const DISMISS = '[data-toast-dismiss]';

function ToastItem({
  message,
  dismiss,
  owner,
  more = 0,
  place = 0,
  focusKeys,
  reachShortcut,
  focusKeysHidden = false,
  compact = false,
  regionHeld = false,
  showKeys = true,
  showAction = true,
}: {
  message: ToastMessage;
  dismiss: (id: number) => void;
  owner: HandBacks;
  more?: number;
  /** Focus or a moving pointer is somewhere in the stack: this toast's time is held too. */
  regionHeld?: boolean;
  /** Whether the action's key caps show (`ToastAction.keys`): only while the key does what the action does. */
  showKeys?: boolean;
  /** Whether the action shows: an Undo toast offers it only while its change is the newest. */
  showAction?: boolean;
  /** Where the toast stands in the stack, top first (`data-toast-place`): what F6, Shift+F6 and Tab walk. */
  place?: number;
  /** The caps of the key that brings focus to the toasts, drawn on the top toast (`setToastFocusKeys`). */
  focusKeys?: readonly string[];
  /** That key as an `aria-keyshortcuts` value, on the toast's first button: a screen reader says how to reach it (screen-reader walkthrough of 2145a9bfe). */
  reachShortcut?: string;
  /** Focus is in the stack: the caps keep their room but are not drawn, so nothing moves under a press (a click on Dismiss focused it, the caps went, Dismiss moved
   * out from under the pointer and the click landed on nothing). */
  focusKeysHidden?: boolean;
  /** Drawn on one line, its text cut short with an ellipsis (whole on hover, on focus and in the live region): where no full toast has a clear spot (`fitToastStack`). */
  compact?: boolean;
}) {
  // A message of more than two lines is read by scrolling its text, which then needs the keyboard too: the text takes focus only while it overflows (#2793).
  const text = useRef<HTMLSpanElement>(null);
  const [scrolls, setScrolls] = useState(false);
  // Whether the F6 caps fit beside the text; once they did not, they stay off this toast.
  const [capsFit, setCapsFit] = useState(true);
  const measureAgain = useRef<(() => void) | null>(null);
  useEffect(() => {
    const el = text.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    // Measured with the scrollbar's gutter out of the way: a box that scrolls loses the gutter's width to it, so its text wraps to one more line than it would without, and a box measured while it scrolls
    // stays overflowing after the font it was first laid out in (a fallback, wider) has loaded (#4112). The gutter (`styles.css` keeps one on every auto-scrolling box, and it outlives `overflow: hidden`) is what
    // matters; the overflow is switched off with it as a precaution (a browser that draws the gutter only for a scrolling box), and both are put back, even if the read throws.
    const measure = () => {
      const { overflowY, scrollbarGutter } = el.style;
      // Toggling the gutter widens the box, which can clamp the scroll position: the narrator's place in the text is put back.
      const top = el.scrollTop;
      let overflows: boolean;
      try {
        el.style.overflowY = 'hidden';
        el.style.scrollbarGutter = 'auto';
        overflows = el.scrollHeight > el.clientHeight + 1;
      } finally {
        el.style.overflowY = overflowY;
        el.style.scrollbarGutter = scrollbarGutter;
        if (top !== 0) el.scrollTop = top;
      }
      // The text is a Tab stop only while it scrolls: if it had focus when it stops, focus goes to the toast's Dismiss, never to its action (the text owned the keys that page it, so the next Space the narrator
      // presses would run an action they never chose), and never to <body> (focus is never left on <body>).
      if (!overflows && document.activeElement === el) el.closest<HTMLElement>('[data-tone]')?.querySelector<HTMLElement>(DISMISS)?.focus();
      // The F6 caps give way to the text: a sentence that fits two lines without them is never pushed to a third (the Booth's sentences stay on two lines, #3322).
      if (overflows && el.closest('[data-tone]')?.querySelector('[data-toast-focus-key]')) setCapsFit(false);
      else setScrolls(overflows);
    };
    measure();
    measureAgain.current = measure;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    // A toast raised before the web font arrives is laid out in the fallback font; the text is measured again when the fonts have loaded.
    const fonts = document.fonts;
    fonts?.addEventListener?.('loadingdone', measure);
    let live = true;
    // A rejected `ready` (it does not reject in a browser) leaves the listener and the observer to do the work.
    fonts?.ready?.then(
      () => live && measure(),
      () => undefined,
    );
    return () => {
      live = false;
      fonts?.removeEventListener?.('loadingdone', measure);
      watch.disconnect();
    };
  }, [message.text]);
  // Measured again once the caps have given way (`capsFit`), by the same measure.
  useEffect(() => {
    if (!capsFit) measureAgain.current?.();
  }, [capsFit]);
  // A compact toast's text is cut short: its buttons show the whole of it on hover and on focus (`compact`).
  const [leaving, setLeaving] = useState(false);
  const isError = message.tone === 'error';
  const { id } = message;
  // The text describes the toast's buttons, so a screen reader tells one Undo or Dismiss from another (#4246).
  const textId = `toast-text-${id}`;
  const stays = toastLifetimeMs(message);
  // A pointer resting on the toast or focus inside it holds the timer; leaving starts the full time again, so a message is never taken from under a hand or a key.
  const hover = useRef(false);
  const focused = useRef(false);
  const [ownHold, setHeld] = useState(false);
  // Focus or a pointer anywhere in the stack holds every toast in it (#4246): a screen-reader user on one toast's Dismiss, on the way to the next one's Undo, loses neither.
  const held = ownHold || regionHeld;
  // The same message said again is this toast with its time started over (`sameAs`): a press or a fade of the last one is not its own.
  const [saidId, setSaidId] = useState(id);
  if (saidId !== id) {
    setSaidId(id);
    setLeaving(false);
  }
  const hold = () => setHeld(hover.current || focused.current);
  // A key held down repeats, and the repeats must not press the button again, nor press what focus is handed to (#4063). The owner knows which keys are held, and which one last activated a toast's button (Enter or
  // Space): the hand-back after a press waits for that one to come up. Another key pressed on the button meanwhile (a Shift) is held and has its repeats cancelled, but is not what the press waits for.
  const onButtonKey = (event: { repeat: boolean; code: string; key: string; preventDefault: () => void }) => {
    if (event.repeat) event.preventDefault();
    else {
      owner.keyDown(keyOf(event), activates(event));
    }
  };
  // A toast under a pointer that is not moving is not hovered, however it came there (it appeared under the button that raised it, another toast above it went, it came back after a
  // dialog): the browser says the pointer entered, but the narrator did not reach for it, and holding it would keep it up for ever. Only a pointer that moves over the toast holds it (#4063).
  const pointerOn = () => {
    hover.current = true;
    hold();
  };
  // The time gone, in whole seconds, for the stepped bar drawn under reduced motion (below): it starts again from nothing whenever the hold changes, as the timers do.
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    setElapsedMs(0);
    if (held) return;
    const from = Date.now();
    const tick = window.setInterval(() => setElapsedMs(Math.min(stays, Math.floor((Date.now() - from) / TOAST_STEP_MS) * TOAST_STEP_MS)), TOAST_STEP_MS);
    return () => window.clearInterval(tick);
  }, [held, stays, id]);
  // The control that had focus before the toast took it: where focus goes back once the toast is gone and no other toast is to take it.
  const origin = useRef<HTMLElement | null>(null);
  // A press (a click or a key on the toast's own buttons) hands focus on by itself (`settle`); a toast that goes any other way with focus inside it (the same message raised again, replacing it) hands it on here the same way (`handBackTargets`), so focus does not fall to <body> unless a dialog keeps everything else behind it.
  const pressed = useRef(false);
  const lastId = useRef(id);
  useLayoutEffect(() => {
    if (lastId.current === id) return;
    lastId.current = id;
    pressed.current = false;
    // The second press of the same action is answered: the toast comes in again, though its node stays.
    const toast = text.current?.closest<HTMLElement>('[data-tone]');
    if (!toast) return;
    toast.style.animation = 'none';
    void toast.offsetWidth;
    toast.style.animation = '';
  }, [id]);
  const answered = message.answer === true;
  // Which of the toast's own buttons has focus (its action's label, or 'Dismiss message'): the toast that replaces this one in place has the same control, and focus stays on that.
  const focusedButton = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (pressed.current || !focused.current) return;
      const name = focusedButton.current;
      const timer = window.setTimeout(() => {
        owner.release(cancel);
        const active = document.activeElement;
        if (active && active !== document.body) return;
        // Only the toast that took this one's place (the same message raised again) has the same control: another toast's Dismiss is not where the narrator was (#4246).
        const next = [...document.querySelectorAll<HTMLElement>(`[data-toast-region] [data-toast-replaces="${id}"] button`)];
        // From an undo's answer to the message of a newer change, the keyboard goes to that message's first button, its Undo (#4817).
        const fromAnswer = answered && next[0] && !next[0].closest('[data-toast-answer]');
        const same = name === null ? null : fromAnswer ? next[0] : next.find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name);
        if (same) same.focus();
        else focusFirst(handBackTargets(origin.current));
      }, 0);
      const cancel = () => window.clearTimeout(timer);
      owner.hold(cancel);
    },
    [owner, id, answered],
  );
  // `act` is the press's action, run once the watch for focus moving is up, so focus the action moves itself is seen by it.
  const settle = (always: boolean, act?: () => void, grace = always) => {
    pressed.current = true;
    // The toast that takes this one's place in the stack (the one below, else the one above): a keyboard dismissal goes there while any remain (keyboard walkthrough of #4253).
    const stack = stackInPlace();
    const at = stack.findIndex((toast) => toast.dataset.toastId === String(id));
    const neighbour = at < 0 ? undefined : (stack[at + 1] ?? stack[at - 1])?.dataset.toastId;
    // Focus that something took since the press (a dialog or menu opened, a field was reached, even if it has closed since) is theirs: nothing is handed back (#4103).
    const focus = watchFocusTaken();
    try {
      act?.();
    } catch (error) {
      // An action that throws leaves no watch behind (the toast stays, as when it threw before the watch existed).
      focus.stop();
      throw error;
    }
    dismiss(id);
    // A dismissal's focus is handed at once, so an Enter or Space pressed again meanwhile would press what has it: they are consumed from now until a moment after (`HandBacks.startGrace`).
    if (grace) owner.startGrace();
    let timer: number | undefined;
    const cancel = () => {
      window.clearTimeout(timer);
      wait.stop();
      focus.stop();
      owner.release(cancel);
    };
    // Only focus that is on nothing is handed back: an action that opened a dialog or moved focus keeps what it did.
    const hand = () => {
      // A key that went down while the timer ran is waited for as the press's own key was: its keyup starts the timer again.
      if (wait.waitsForKeys()) return;
      const active = document.activeElement;
      const taken = focus.taken();
      cancel();
      if (taken) {
        if (grace) owner.endGrace(false);
        return;
      }
      // Looked up when it is handed over: after a dismissal the toast that took its place, then the control focus came from, the Dismiss of a toast still showing, <main>
      // once the origin is gone, none of them behind an open dialog.
      // A toast that came out of waiting as this one went counts too: over a dialog, focus went into the dialog while one showed, and the next Escape closed the dialog
      // (keyboard walkthrough of #4253).
      const next = always
        ? ((neighbour ? document.querySelector<HTMLElement>(`[data-toast-region] [data-toast-id="${neighbour}"] button`) : null) ??
          document.querySelector<HTMLElement>(`[data-toast-region] [data-toast-id]:not([data-toast-id="${id}"]) button`))
        : null;
      // An action that says its own message again (a Retry) leaves focus on this toast's button, where it would hold the toast: it goes back as from a toast that went.
      const onSame = active?.closest(`[data-toast-region] [data-toast-replaces="${id}"]`) != null;
      const retried = !always && message.action?.label === 'Retry';
      const handed =
        (always || onSame || !active || active === document.body || !active.isConnected) &&
        focusFirst([...(next ? [next] : []), ...handBackTargets(origin.current, retried)]);
      if (grace) owner.endGrace(handed);
      // The control focus came from may still be off while the action runs (the Booth's Record while a take is taken back): it gets focus once it takes it.
      if (!next && !(retried && retryHome(origin.current))) focusOriginWhenReady(origin.current);
    };
    const start = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(hand, always ? 0 : ACTION_FOCUS_MS);
    };
    // The key that pressed, still held down, would repeat on whatever gets focus: wait for that key (not another) to come up. The wait ends too when the window loses focus or the page is hidden (`HandBacks`),
    // where its keyup may never come.
    const wait = owner.beginHandBack(owner.pressKeyHeld(), start, () => focus.taken());
    owner.hold(cancel);
  };
  // Whether a hold has come since the timer last ran (`shownMs` is forgotten then).
  const heldOnce = useRef(false);
  useEffect(() => {
    if (held) heldOnce.current = true;
  }, [held]);
  useEffect(() => {
    // A hold that starts in the fade brings the toast back: it was not taken away, and it gets its full time again on release.
    if (held) {
      setLeaving(false);
      return;
    }
    // A hold gives the toast its full time again on release, as it always has.
    if (heldOnce.current) {
      heldOnce.current = false;
      owner.shownMs.delete(id);
    }
    // A toast sent back to wait and drawn again goes on from the time it had shown, not from the start (qa-breaker B14 on #4253: "Saved part 2." showed for 10 s of its 5).
    const staysLeft = Math.max(FADE_MS + TOAST_LAST_LOOK_MS, stays - (owner.shownMs.get(id) ?? 0));
    const from = Date.now();
    const fade = window.setTimeout(() => setLeaving(true), staysLeft - FADE_MS);
    const remove = window.setTimeout(() => dismiss(id), staysLeft);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(remove);
      owner.shownMs.set(id, (owner.shownMs.get(id) ?? 0) + Date.now() - from);
      if (owner.shownMs.size > SHOWN_MS_KEPT) owner.shownMs.delete(owner.shownMs.keys().next().value!);
    };
  }, [dismiss, id, stays, held, owner]);
  // The message text's own attributes, the same full or compact (the compact text sits in a `TooltipTarget`).
  const textProps = {
    ref: text,
    id: textId,
    'data-toast-text': true,
    // While it scrolls it is a tab stop, and a tab stop is a named group, not a bare span. The text takes focus only while it scrolls, so the keyboard reaches all of it.
    role: scrolls ? 'group' : undefined,
    'aria-label': scrolls ? 'Message text' : undefined,
    // The app's own sentences are English: `dir="auto"` took the direction of the first strong character, so a sentence that began with a right-to-left chapter or track
    // name turned the whole line around and sent the full stop to the start (#4113). `textDirection` reads it left to right when the app's own words outnumber (or equal)
    // the right-to-left ones, outside the names the builders isolate, and leaves `auto` to a message that is mostly right to left (#2957).
    dir: textDirection(message.text),
    tabIndex: scrolls ? 0 : undefined,
    // Always set: the text keeps the keys that scroll it, so the page's shortcuts (Space starts a recording in the Booth) never fire from it (src/input/targets.ts).
    'data-owns-keys': '',
  } as const;
  return (
    <div
      data-tone={message.tone}
      data-toast-id={message.id}
      data-toast-replaces={message.replaces}
      data-toast-answer={message.answer ? '' : undefined}
      data-toast-compact={compact ? '' : undefined}
      data-toast-place={place}
      style={{ height: `${compact ? TOAST_COMPACT_HEIGHT_REM : TOAST_HEIGHT_REM}rem` }}
      // Escape with focus in a toast dismisses that toast and nothing else (#4246): it is stopped here, so the Booth does not leave for Script and a dialog behind does not close.
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        settle(true);
      }}
      onPointerMove={pointerOn}
      // A press with the pointer gives up on a held key whose keyup never came: its repeats are let through and any hand-back waiting for it goes ahead.
      onPointerDown={() => owner.endLost()}
      onPointerLeave={() => ((hover.current = false), hold())}
      onFocus={(event) => {
        focused.current = true;
        hold();
        const button = (event.target as HTMLElement).closest('button');
        focusedButton.current = button ? (button.getAttribute('aria-label') ?? button.textContent) : null;
        const from = event.relatedTarget;
        if (from instanceof HTMLElement && !event.currentTarget.contains(from)) origin.current = from;
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        focused.current = false;
        hold();
      }}
      // Inverted in both themes (src/studio/ui/src/styles.css's --toast-bg/--toast-text), 56 px tall (room for two lines of text) with a leading glyph, radius 6
      // (daw-chapter-track-auto-sync/03). An error's 4 px --danger edge is a strip inside the clipped box, not a border, so it runs straight
      // down the left and the box's corners clip it, rather than a border bending round the radius (alignment audit R3PF-4).
      className={`relative flex max-w-full items-center gap-[0.625rem] overflow-hidden rounded-[var(--radius-button)] bg-[var(--toast-bg)] ${compact ? 'py-0.5 pr-0.5' : 'py-1.5 pr-1.5'} pl-4 text-[0.85rem] text-[var(--toast-text)] shadow-[var(--shadow)] motion-ok:animate-[toast-in_var(--motion-fast)_var(--ease-enter)] motion-ok:transition-[opacity,transform] motion-ok:duration-(--motion-fast) motion-ok:ease-(--ease-exit) ${leaving ? 'translate-y-1 opacity-0' : 'opacity-100'}`}
    >
      {isError && <span data-toast-edge aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-[var(--danger)]" />}
      {/* The time left (#3667): a 3 px bar along the bottom edge inside the clipped box, so it takes no room and sits under no button (the buttons end 6 px above it). It shrinks over the
          same `stays` the timers above wait, from `held` the same way: a hold shows it whole and still, and leaving starts it again from the full width, as the timer starts again.
          Under reduced motion the animated bar is not drawn and a stepped one is: the same bar, redrawn once a second with no animation (`motion-still:`), so the owner and a narrator who asked
          for less motion still see the time go (the one exception to the motion rule, docs/design/motion-and-animation.md). An error's edge strip keeps its whole height. */}
      <span
        key={`countdown-${id}`}
        data-toast-countdown
        aria-hidden="true"
        style={held ? undefined : { animationDuration: `${stays}ms` }}
        className={`${COUNTDOWN_BAR} ${isError ? 'left-1' : 'left-0'} motion-still:hidden ${held ? '' : 'motion-ok:animate-[toast-countdown_linear_forwards]'}`}
      />
      <span
        data-toast-countdown-stepped
        aria-hidden="true"
        style={{ transform: `scaleX(${1 - elapsedMs / stays})` }}
        className={`${COUNTDOWN_BAR} ${isError ? 'left-1' : 'left-0'} hidden motion-still:block`}
      />
      {isError ? (
        <FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" />
      ) : (
        message.icon && <FontAwesomeIcon icon={message.icon} aria-hidden="true" className="flex-none" />
      )}
      {/* At most two lines (#4063, #2793): a long message (one word of 10,000 letters, a pasted error) wraps anywhere and scrolls inside the toast, which is a fixed height,
          so the stack never grows past its cap. Compact, it is one line cut with an ellipsis, whole in the tooltip (one tooltip mechanism, designer review of 63f4f82c4). */}
      {compact ? (
        <TooltipTarget text={message.text} className="min-w-0 flex-1">
          <span {...textProps} className="min-w-10 truncate leading-tight">
            {message.text}
          </span>
        </TooltipTarget>
      ) : (
        <span
          {...textProps}
          className={`max-h-[2.5em] min-w-0 grow leading-tight [overflow-wrap:anywhere] ${scrolls ? `overflow-y-auto ${TEXT_SCROLL_CUE}` : 'overflow-hidden'}`}
        >
          {message.text}
        </span>
      )}
      {/* The text takes the spare width in both forms, so the buttons stand at the right edge whatever its length (#5143): toasts in a stack are one width. */}
      {/* A full stop a screen reader pauses at between the message and its button ("Take saved" ran into "Undo", screen-reader walkthrough of #4253). */}
      {!ENDS_SENTENCE.test(message.text) && <span className="sr-only">.</span>}
      {more > 0 && (
        // The neutral status badge as a tag; the hint is for the pointer. A visual count only, hidden from a screen reader (#4246): it sat in the assertive region even when what
        // waits is information, and each waiting message is read out from its own line anyway.
        <TooltipTarget text={`${plural(more, 'more message')} waiting`}>
          <span data-toast-more aria-hidden="true" className="mx-1 flex-none">
            <StatusBadge tone="neutral" shape="tag" label={`${formatCount(more)} more`} />
          </span>
        </TooltipTarget>
      )}
      {showAction && message.action && (
        <button
          title={message.action.label}
          aria-describedby={textId}
          aria-keyshortcuts={[showKeys ? message.action.shortcut : undefined, reachShortcut].filter(Boolean).join(' ') || undefined}
          className={`min-h-6 ${compact ? 'max-w-[14ch]' : 'max-w-[40%]'} min-w-6 flex-none truncate py-0.5 text-left font-semibold underline underline-offset-2 ${HIT_AREA}`}
          onKeyDown={onButtonKey}
          onClick={(event) => {
            // When the first click dismissed this toast's neighbour, this one took its place under the pointer (#4063).
            if (isSecondClick(event)) return;
            pressed.current = true;
            const button = event.currentTarget;
            // Focus is handed back only when a key pressed the button (`detail` 0): a mouse press hands it nowhere, so focus the app moved is never a hold on a toast the narrator did not reach for (#4063).
            const had = event.detail === 0 && button.contains(document.activeElement);
            if (had) settle(false, () => message.action!.onAction());
            else {
              message.action!.onAction();
              dismiss(id);
              // A Retry that says its own message again keeps this button: focus left on it by the mouse would hold the toast for good (#4295, #4063).
              if (event.detail !== 0 && document.activeElement === button) button.blur();
            }
          }}
        >
          {message.action.label}
        </button>
      )}
      {showAction && message.action?.keys && (
        // The design system's key cap, hidden from a screen reader: the button says the same with `aria-keyshortcuts`. Not drawn, it keeps its room, so nothing moves (#4740).
        <span aria-hidden="true" className={`flex-none ${showKeys ? '' : 'invisible'}`}>
          <Kbd keys={[...message.action.keys]} />
        </span>
      )}
      {focusKeys && capsFit && !compact && (
        // The key that reaches the toasts (F6), on the top toast while focus is outside the stack: nothing said a keyboard could get here (keyboard walkthrough of #4253).
        // Hidden from a screen reader, which is told by the key sheet and Settings.
        <span data-toast-focus-key aria-hidden="true" className={`ml-2 flex-none ${focusKeysHidden ? 'invisible' : ''}`}>
          <Kbd keys={[...focusKeys]} />
        </span>
      )}
      {/* A 32 px square, the small IconButton's size, where the bare glyph was a 17 x 20 target (XBO-13, R3SE2-4, R3PF-4). */}
      {
        <button
          aria-label="Dismiss message"
          aria-keyshortcuts={(!(showAction && message.action) && reachShortcut) || undefined}
          aria-describedby={textId}
          data-toast-dismiss=""
          className="inline-flex size-[var(--button-height-sm)] flex-none items-center justify-center rounded-[var(--radius-button)] hover:opacity-75"
          onKeyDown={onButtonKey}
          onClick={(event) => {
            // When the first click dismissed this toast's neighbour, this one took its place under the pointer (#4063).
            if (isSecondClick(event)) return;
            pressed.current = true;
            // Dismissing the button that has focus must not drop focus on the page: it goes back to where it was before the toast, else to another toast's Dismiss, else to <main>.
            if (event.detail === 0 && document.activeElement === event.currentTarget) settle(true);
            else dismiss(id);
          }}
        >
          <FontAwesomeIcon icon={faXmark} />
        </button>
      }
    </div>
  );
}

// A dialog says it is open with `useToastsClearOfModal` (the count keeps two stacked dialogs from clearing it early): over a dialog one toast shows at a time, it keeps off
// the dialog's own controls (`useToastPlacement`), and Tab routes between the dialog and the toast (`routeTabAcrossToasts`).
const MODAL_OPEN_ATTRIBUTE = 'data-modal-open';
let openModals = 0;
export function useToastsClearOfModal(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    openModals += 1;
    document.documentElement.setAttribute(MODAL_OPEN_ATTRIBUTE, '');
    return () => {
      openModals -= 1;
      if (openModals === 0) document.documentElement.removeAttribute(MODAL_OPEN_ATTRIBUTE);
    };
  }, [active]);
}

/** How many toasts show at once with no dialog open; the rest wait their turn, counted in the top toast ("N more"). Over a dialog one shows. */
export const TOAST_STACK_MAX = 3;

/** Under this window height one toast shows at a time, as over a dialog. */
export const SHORT_WINDOW_PX = 500;

/** The heights pages asked for (`useOneToast`), on top of `SHORT_WINDOW_PX`: one entry per asking page, so two pages never clear each other's. */
const shortAsks: number[] = [];
const shortListeners = new Set<() => void>();
const shortBelow = () => Math.max(SHORT_WINDOW_PX, ...shortAsks);

/**
 * Whether the window is shorter than the height under which one toast shows at a time: `SHORT_WINDOW_PX`, or more where a page asks (`useOneToast`), followed as the window
 * is resized and as pages ask. The one reader of that height (qa-breaker B22 on #4253).
 */
function useShortWindow(): boolean {
  const [short, setShort] = useState(() => window.innerHeight < shortBelow());
  useEffect(() => {
    const read = () => setShort(window.innerHeight < shortBelow());
    read();
    window.addEventListener('resize', read);
    shortListeners.add(read);
    return () => {
      window.removeEventListener('resize', read);
      shortListeners.delete(read);
    };
  }, []);
  return short;
}

/** Whether a modal dialog is open (`data-modal-open` on the root), followed as dialogs open and close. */
function useModalOpen(): boolean {
  const [open, setOpen] = useState(() => document.documentElement.hasAttribute(MODAL_OPEN_ATTRIBUTE));
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setOpen(root.hasAttribute(MODAL_OPEN_ATTRIBUTE));
    read();
    const watch = new MutationObserver(read);
    watch.observe(root, { attributes: true, attributeFilter: [MODAL_OPEN_ATTRIBUTE] });
    return () => watch.disconnect();
  }, []);
  return open;
}

/**
 * Whether a layer the toasts wait behind is open (#4246): the jump menu keeps Tab and F6 inside itself, so a toast drawn above it would be out of reach; its time is held
 * and it is not drawn until the menu goes.
 */
function useToastsOutOfReach(active: boolean): boolean {
  const [out, setOut] = useState(false);
  useEffect(() => {
    // Watched only while there are toasts: nothing is held when nothing waits.
    if (!active) {
      setOut(false);
      return;
    }
    const root = document.documentElement;
    // Only a layer that is drawn: a dialog element left in the page but not shown (no box) holds nothing.
    const read = () => {
      const layer = document.querySelector<HTMLElement>(TOASTS_WAIT);
      setOut(layer !== null && layer.getClientRects().length > 0);
    };
    read();
    // The observer hands over a batch of changes at once, so this reads once per batch, not once per change.
    const watch = new MutationObserver(read);
    watch.observe(document.body, { childList: true, subtree: true });
    watch.observe(root, { attributes: true, attributeFilter: [MODAL_OPEN_ATTRIBUTE] });
    // A layer can close by an attribute (hidden, closing) and stay in the page, which the tree's changes do not show: it is looked at again every half second too.
    const again = window.setInterval(read, 500);
    return () => {
      watch.disconnect();
      window.clearInterval(again);
    };
  }, [active]);
  return out;
}

/**
 * Tab inside a modal that lets toasts show (see `useToastsClearOfModal`) goes on from the dialog's last control to the toasts' controls and
 * from the last of those back to the dialog's first, and Shift+Tab the reverse, so a toast's Retry is reachable without a pointer (#2949).
 * A dialog calls it from its popup's keydown; the toast region calls it from its own. Without toasts the trap is the library's, unchanged.
 */
export function routeTabAcrossToasts(event: { key: string; shiftKey: boolean; preventDefault: () => void }, popup: HTMLElement | null): void {
  if (event.key !== 'Tab' || !popup || !document.documentElement.hasAttribute(MODAL_OPEN_ATTRIBUTE)) return;
  const region = document.querySelector('[data-toast-region]');
  const toasts = region ? tabbables(region) : [];
  if (toasts.length === 0) return;
  const inside = tabbables(popup);
  const active = document.activeElement;
  const go = (el: HTMLElement | undefined) => {
    if (!el) return;
    event.preventDefault();
    el.focus();
  };
  if (region?.contains(active)) {
    if (!event.shiftKey && active === toasts[toasts.length - 1]) go(inside[0]);
    else if (event.shiftKey && active === toasts[0]) go(inside[inside.length - 1]);
  } else if (!event.shiftKey && (inside.length === 0 || active === inside[inside.length - 1])) go(toasts[0]);
  else if (event.shiftKey && (inside.length === 0 || active === inside[0] || active === popup)) go(toasts[toasts.length - 1]);
}

// The messages the app shows, in the order they were raised; the first few show. Neither region is atomic: a new message is read on its own, not every message again. Two live regions that are always mounted, so a screen reader hears a message that arrives
// later: errors interrupt (alert), everything else waits its turn (status). Base UI hides everything outside an open dialog from
// assistive technology except live regions carrying `aria-live`, and an error raised from inside a dialog is announced here.
/**
 * How a toast ranks for a place in the stack: an error, then an Undo, then information with another button (an offer), then a plain notice. An Undo toast whose change is
 * not the newest offers no Undo (only the newest change's does, qa-breaker B9), so it ranks as a plain notice: over a dialog, where one shows, the older one stood alone
 * with no Undo (`newestEntry`, the newest change any toast in the queue undoes).
 */
const toastRank = (message: ToastMessage, newestEntry: number): number =>
  message.answer ? 4 : message.tone === 'error' ? 3 : message.undo ? (message.undo.entry === newestEntry ? 2 : 0) : message.action ? 1 : 0;
/** The newest change an Undo toast in `queue` undoes. */
const newestEntryOf = (queue: readonly ToastMessage[]): number => Math.max(...queue.map((m) => m.undo?.entry ?? Number.NEGATIVE_INFINITY));
/** How the shown toasts stand, top first: by rank (an error, an Undo, an offer, a notice), the newest first within one. The Booth's "Take saved" stands above its "Check
 * this recording" offer whichever came first, so F6 reaches the take's result first (screen-reader walkthrough of #4253). */
const standOrderIn =
  (queue: readonly ToastMessage[]) =>
  (a: ToastMessage, b: ToastMessage): number => {
    const newest = newestEntryOf(queue);
    return toastRank(b, newest) - toastRank(a, newest) || b.id - a.id;
  };

/**
 * Which toasts show, in the order they stand, top first (#4246). The rule, by rank (an undo's answer, then an error, an Undo, an offer, a plain notice):
 * - A toast that is showing keeps its place against a toast of the same or a lower rank: a newer notice never pushes the Booth's "Check recordings" offer off.
 * - A waiting toast of a higher rank takes the place of the lowest-ranked one showing, the oldest of that rank, which waits again: an error over any information, the
 *   newest Undo over an older notice. Never the toast that has focus (`kept`).
 * - Fewer places (a dialog opening, a short window, no spot clear of the controls: a toast is never kept where it covers one) send the lowest back first.
 * - A free place goes to the highest-ranked waiting toast, the newest first within a rank.
 * - They stand errors above information, the newest on top within each.
 * - While the pointer is on the stack (`frozen`), nothing joins or takes a place: what shows stays where it is until the pointer leaves.
 * `showing` holds the ids on screen at the last draw; a message that replaced one of them (`replaces`) is that toast.
 */
export function pickShownToasts(
  queue: readonly ToastMessage[],
  fit: number,
  showing: ReadonlySet<number>,
  frozen = false,
  kept: ReadonlySet<number> = new Set(),
): ToastMessage[] {
  const newestFirst = (a: ToastMessage, b: ToastMessage) => b.id - a.id;
  const newest = newestEntryOf(queue);
  const rank = (m: ToastMessage) => toastRank(m, newest);
  const standOrder = standOrderIn(queue);
  const isShowing = (m: ToastMessage) => showing.has(m.id) || (m.replaces !== undefined && showing.has(m.replaces));
  // Fewer places keep the toast that has focus first (qa-breaker B16 on #4253: a shrinking window sent it back to waiting), then by rank.
  let shown = queue
    .filter(isShowing)
    .sort((a, b) => Number(kept.has(b.id)) - Number(kept.has(a.id)) || rank(b) - rank(a) || a.id - b.id)
    .slice(0, Math.max(0, fit));
  // While the pointer is on the stack nothing joins it or takes a place in it (#4246 qa-breaker B6): the toast under the hand stays where it is.
  // A frozen stack with nothing in it holds nothing: toasts join (qa-breaker B21 on #4253: with the jump menu up nothing showed, and after it nothing ever did).
  if (frozen && shown.length > 0) {
    // The one exception (#4781): the message whose button was pressed has gone and an older one slid under the pointer; the answer takes that place.
    const pressed = queue.find((m) => m.pressed && !shown.includes(m));
    if (!pressed) return shown.sort(standOrder);
    const under = shown.filter((m) => !kept.has(m.id)).sort((a, b) => rank(a) - rank(b) || a.id - b.id)[0];
    if (shown.length < fit) return [...shown, pressed].sort(standOrder);
    return (under ? [...shown.filter((m) => m !== under), pressed] : shown).sort(standOrder);
  }
  // With focus in the stack, toasts still join and leave, but only above the toast that has focus: the stack stands on its bottom edge, so that toast does not move
  // (qa-breaker B32 on f49600f8e: a focused Dismiss jumped as a toast joined under it). One that would stand below it waits until focus leaves.
  const focusedOnes = shown.filter((m) => kept.has(m.id));
  const standsAbove = (m: ToastMessage) => focusedOnes.every((f) => standOrder(m, f) < 0);
  const waiting = queue.filter((m) => !shown.includes(m) && standsAbove(m)).sort((a, b) => rank(b) - rank(a) || newestFirst(a, b));
  for (const message of waiting) {
    if (shown.length < fit) {
      shown.push(message);
      continue;
    }
    // A waiting toast of a higher rank takes the place of the lowest-ranked one showing, the oldest of that rank (an error over any information, the newest Undo over an
    // older notice: #4246 small-window N1, N2), but never of the toast that has focus (qa-breaker B7).
    const victim = shown.filter((m) => rank(m) < rank(message) && !kept.has(m.id) && standsAbove(m)).sort((a, b) => rank(a) - rank(b) || a.id - b.id)[0];
    if (victim) shown = [...shown.filter((m) => m !== victim), message];
  }
  return shown.sort(standOrder);
}

/** Whether `el` takes typed text: a plain F6 there is the field's (`CommandRouter`). */
const isTyping = (el: Element | null): boolean => el instanceof Element && takesTypedText(el);

/** Asks the region to draw a waiting toast for F6 (`focusToasts`). */
const TOASTS_REVEAL_EVENT = 'narration:toasts-reveal';

/** How long a closing menu takes to hand focus back to its opener, after which F6's toast takes it again. */
const MENU_RETURN_MS = 50;
/** Cancels the pending re-focus after F6 from a menu (`focusToasts`), if any. */
let stopMenuReturn: (() => void) | null = null;

/** The caps of the key that brings focus to the toasts (`toasts.focus`, F6 unless the narrator rebound it): the app sets it from the keymap (`setToastFocusKeys`). */
let focusKeysNow: readonly string[] = ['F6'];
/** The same key as an `aria-keyshortcuts` value. */
let focusAriaNow = 'F6';
const focusKeyListeners = new Set<() => void>();
const subscribeFocusKeys = (listener: () => void) => {
  focusKeyListeners.add(listener);
  return () => void focusKeyListeners.delete(listener);
};
/** Says which key brings focus to the toasts, drawn on the top toast; none when the narrator has no key for it. */
export function setToastFocusKeys(keys: readonly string[], aria = keys.join('+')): void {
  if (keys.join('+') === focusKeysNow.join('+') && aria === focusAriaNow) return;
  focusKeysNow = keys;
  focusAriaNow = aria;
  for (const listener of focusKeyListeners) listener();
}

/** Where focus was when `focusToasts` took it into the stack: `leaveToasts` and F6 past the last toast hand it back there. */
let cameFrom: HTMLElement | null = null;
/** The toasts F6 has been on since it took focus into the stack, by id: F6 visits each once, then goes back out. */
const visited = new Set<string>();

/**
 * F6 (`toasts.focus`, #4246): from outside the stack, focus goes to the top toast's first control (its action, else its Dismiss), the toast that stands on top, which is
 * the newest error, else the newest message; from inside, to the next toast down; past the last, back to where focus was. False when no toast shows.
 */
export function focusToasts(): boolean {
  const toasts = stackInPlace();
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (toasts.length === 0) {
    // Every toast waits (no clear spot): the region draws the top one and gives it focus. Not behind the jump menu: the key is left alone there, and nothing is asked
    // that would take focus once the menu closes (TypeScript review of 63f4f82c4).
    if (!document.querySelector('[data-toast-region][data-toasts-waiting]') || document.querySelector(TOASTS_WAIT)) return false;
    cameFrom = active && active !== document.body ? active : null;
    visited.clear();
    window.dispatchEvent(new Event(TOASTS_REVEAL_EVENT));
    return true;
  }
  const at = toasts.findIndex((toast) => toast.contains(active));
  if (at < 0) {
    cameFrom = active && active !== document.body ? active : null;
    visited.clear();
  } else visited.add(toasts[at]!.dataset.toastId ?? '');
  // An error that came in above while focus was in the stack is reached first (screen-reader walkthrough of #4253), then the next toast down.
  const unseenError = at < 0 ? undefined : toasts.find((toast, i) => i !== at && toast.dataset.tone === 'error' && !visited.has(toast.dataset.toastId ?? ''));
  const next = at < 0 ? toasts[0] : (unseenError ?? toasts.slice(at + 1).find((toast) => !visited.has(toast.dataset.toastId ?? '')));
  if (!next) return leaveToasts();
  const first = next.querySelector<HTMLElement>('button');
  stopMenuReturn?.();
  const fromMenu = active?.closest('[role="menu"], [role="listbox"], [data-popover-popup]') != null;
  first?.focus();
  // A menu or popover that closes as focus leaves it hands focus back to its opener a moment later: the toast takes it again (keyboard walkthrough of #4253). Only after F6
  // from a menu, once, and not after the narrator pressed a key or the pointer meanwhile (TypeScript review of ebc0c6ecb: it could pull back a deliberate move).
  if (first && fromMenu) {
    const timer = window.setTimeout(() => {
      stop();
      const now = document.activeElement;
      // Only from where a closing menu leaves focus (<body>, <main>, the control that opened it); never from a control the narrator or the page chose (TypeScript
      // review of 2145a9bfe: n29).
      const handedBack = !now || now === document.body || now.id === 'main-content' || now.matches('[aria-haspopup], [aria-expanded]');
      if (first.isConnected && handedBack && !first.closest('[data-toast-region]')?.contains(now)) first.focus();
    }, MENU_RETURN_MS);
    const stop = () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', stop, true);
      document.removeEventListener('pointerdown', stop, true);
      stopMenuReturn = null;
    };
    document.addEventListener('keydown', stop, true);
    document.addEventListener('pointerdown', stop, true);
    stopMenuReturn = stop;
  }
  return first !== null && document.activeElement === first;
}

/** Leaves the stack: focus goes back to where it was before F6 took it there (or where a toast hands focus back to). Tab past the last toast, and Shift+F6 from the top one (`focusPreviousToast`). False from outside. */
export function leaveToasts(): boolean {
  if (!document.activeElement?.closest('[data-toast-region]')) return false;
  stopMenuReturn?.();
  const handed = focusFirst(handBackTargets(cameFrom).filter((el) => !el.closest('[data-toast-region]')));
  cameFrom = null;
  return handed;
}

/**
 * Tab past the last toast: focus goes on to the control after the one it came from, as if the stack stood just after it in the page, so Tab keeps going round the page
 * (sidebar, project switcher, Jump) and does not fall back to that control again (keyboard walkthrough of f49600f8e: Tab looped between the last control and the toasts).
 * Past the last control of the page (or of an open dialog) it starts again at the first. False from outside the stack.
 */
export function leaveToastsForward(): boolean {
  if (!document.activeElement?.closest('[data-toast-region]')) return false;
  const back = handBackTargets(cameFrom).find((el) => !el.closest('[data-toast-region]'));
  if (!back) return leaveToasts();
  stopMenuReturn?.();
  // Where Tab goes with no message on screen: past what is scrolled out of sight where Tab never scrolls (#4623).
  const all = tabbables(openModalLayer() ?? document.body).filter((el) => !el.closest('[data-toast-region]') && el !== back && !outOfTabSight(el));
  const after = all.filter((el) => (back.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
  const handed = focusFirst([...after, ...all.filter((el) => !after.includes(el))]);
  cameFrom = null;
  return handed || leaveToasts();
}

/**
 * Shift+F6 (`toasts.leave`): from a toast below the top one, focus goes to the toast above it; from the top one, back to where it was before F6 (screen-reader
 * walkthrough of #4253: from the second toast it went straight to the page). False from outside the stack.
 */
export function focusPreviousToast(): boolean {
  const toasts = stackInPlace();
  const at = toasts.findIndex((toast) => toast.contains(document.activeElement));
  if (at < 0) return false;
  const above = at > 0 ? toasts[at - 1]!.querySelector<HTMLElement>('button') : null;
  if (!above) return leaveToasts();
  above.focus();
  return document.activeElement === above;
}

/** The toasts drawn, in the order they stand, top first (`data-toast-place`). */
const stackInPlace = (): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>('[data-toast-region] [data-tone]')].sort((a, b) => Number(a.dataset.toastPlace) - Number(b.dataset.toastPlace));

/** The id of the toast that holds `el`, or null. */
const focusedToastId = (el: EventTarget | Element | null): number | null => {
  const toast = el instanceof Element ? el.closest<HTMLElement>('[data-toast-region] [data-toast-id]') : null;
  return toast ? Number(toast.dataset.toastId) : null;
};

// A page that wants one toast at a time below a taller window than the app's (the Booth under 700 px: three stood over the line being read, small-window walkthrough of
// #4253) raises the height `useShortWindow` reads, while it is mounted.
export function useOneToast(belowHeight: number): void {
  useEffect(() => {
    shortAsks.push(belowHeight);
    for (const listener of shortListeners) listener();
    return () => {
      shortAsks.splice(shortAsks.indexOf(belowHeight), 1);
      for (const listener of shortListeners) listener();
    };
  }, [belowHeight]);
}

export function ToastRegion({
  messages: queued,
  dismiss,
  onShown,
}: {
  messages: readonly ToastMessage[];
  dismiss: (id: number) => void;
  /** Told the ids on screen after each draw: the overlay service never takes away a toast that is showing (#4246). */
  onShown?: (ids: readonly number[]) => void;
}) {
  const region = useRef<HTMLDivElement>(null);
  const [owner] = useState(() => new HandBacks());
  useEffect(() => {
    owner.reopen();
    return () => owner.close();
  }, [owner]);
  // A short stack floats over the page, bottom-centre, and takes no room from it (#4227): up to `TOAST_STACK_MAX` show (`pickShownToasts` says which), errors above
  // information and the newest on top, and the rest wait, counted in the top toast ("N more"). A waiting toast is not mounted, so its time starts when it shows and every toast
  // is on screen for its whole time; a waiting message is read out at once from a line of its own (`data-toast-announce`), kept while it is queued so it is read once.
  // Over a dialog one toast shows at a time. The stack stands where it covers no control: above the bars along the bottom of the page, and off any button, field, clickable
  // label or the control that raised it; where no spot holds the whole stack, fewer show and the rest wait (`useToastPlacement`).
  const modal = useModalOpen();
  const [hovered, setHovered] = useState(false);
  // The toast that has focus, by id: its place is never taken (`pickShownToasts`' `kept`).
  const [focusedToast, setFocusedToast] = useState<number | null>(null);
  const focusedIn = focusedToast !== null;
  const outOfReach = useToastsOutOfReach(queued.length > 0);
  const reachKeys = useSyncExternalStore(subscribeFocusKeys, () => focusKeysNow);
  const reachAria = useSyncExternalStore(subscribeFocusKeys, () => focusAriaNow);
  // Whether focus is in a text field, where a plain F6 is the field's (qa-breaker B30 on 2145a9bfe): the caps and the waiting line name no key there.
  const [typing, setTyping] = useState(() => isTyping(document.activeElement));
  useEffect(() => {
    const read = () => setTyping(isTyping(document.activeElement));
    document.addEventListener('focus', read, true);
    document.addEventListener('blur', read, true);
    return () => {
      document.removeEventListener('focus', read, true);
      document.removeEventListener('blur', read, true);
    };
  }, []);
  // In a window under `SHORT_WINDOW_PX` tall one toast shows, the rest counted: three took 184 of the Booth's 287 px of reading at 960x400 (#4246). A page that asks for one
  // (the Booth under 700 px, `useOneToast`) gets one. Over a layer the toasts cannot be reached over (the jump menu) none shows: they wait for it to close, held.
  const short = useShortWindow();
  const cap = outOfReach ? 0 : Math.min(queued.length, modal || short ? 1 : TOAST_STACK_MAX);
  // What showed at the last commit, and every toast ever drawn: written after the commit (below), read by the next render, so a render stays pure.
  const showing = useRef<ReadonlySet<number>>(new Set());
  // F6 with every toast waiting (no clear spot): the top one is drawn where it covers the least, compact, and takes focus, until focus leaves it (small-window walkthrough
  // of #4253: F6 could not reach a message that waited).
  const [revealing, setRevealing] = useState(false);
  const revealFocus = useRef(false);
  useEffect(() => {
    const reveal = () => {
      revealFocus.current = true;
      setRevealing(true);
    };
    window.addEventListener(TOASTS_REVEAL_EVENT, reveal);
    return () => window.removeEventListener(TOASTS_REVEAL_EVENT, reveal);
  }, []);
  // A layer the toasts wait behind ends any reveal F6 asked for.
  useEffect(() => {
    if (!outOfReach) return;
    revealFocus.current = false;
    setRevealing(false);
  }, [outOfReach]);
  const { fit, settled, compact } = useToastPlacement(region, cap, hovered, revealing, focusedIn);
  // Until placement has seen the new count, the toasts showing keep showing: a commit that drew fewer for a moment took one off and put it back, read again (the App's
  // rebuild notice when an error came in); and none joins or takes a place until then, so a toast of a higher rank does not take one off for a commit (a new take read
  // "Removed the last take." again, screen-reader walkthrough of #4253).
  const room = settled ? fit : clamp(showing.current.size, fit, cap);
  // The toast with focus is still that toast when its message has just been said again.
  const kept = focusedToast === null ? undefined : new Set(queued.filter((m) => m.id === focusedToast || m.replaces === focusedToast).map((m) => m.id));
  const shown = pickShownToasts(queued, room, showing.current, hovered || !settled, kept);
  const shownIds = shown.map((m) => m.id);
  // Every toast is read out once, from a line of its own added to the live region when it first comes, in the order toasts come, and never moved; the drawn toasts
  // stand outside the live regions, so a toast drawn, sent back to wait and drawn again, or drawn after it waited, is not read again, and nothing is hidden from the
  // reader and shown again (screen-reader walkthroughs of #4253: "Take saved" read twice sounded like a second take). A line goes `LINE_KEEP_MS` after its toast first
  // shows, so its text is not left in the page beside the drawn toast; a toast that waits keeps it while it waits.
  const shownKey = shownIds.join(',');
  const shownAt = useRef(new Map<number, number>());
  const [linesGone, setLinesGone] = useState<ReadonlySet<number>>(() => new Set());
  useLayoutEffect(() => {
    showing.current = new Set(shownKey === '' ? [] : shownKey.split(',').map(Number));
    const queuedIds = new Set(queued.map((m) => m.id));
    for (const id of shownAt.current.keys()) if (!queuedIds.has(id)) shownAt.current.delete(id);
    for (const id of showing.current) if (!shownAt.current.has(id)) shownAt.current.set(id, Date.now());
    if ([...linesGone].some((id) => !queuedIds.has(id))) setLinesGone(new Set([...linesGone].filter((id) => queuedIds.has(id))));
  }, [shownKey, queued, linesGone]);
  useEffect(() => {
    const due = [...shownAt.current].filter(([id]) => !linesGone.has(id));
    if (due.length === 0) return;
    const soonest = Math.min(...due.map(([, at]) => at)) + LINE_KEEP_MS - Date.now();
    const timer = window.setTimeout(
      () => setLinesGone((gone) => new Set([...gone, ...[...shownAt.current].filter(([, at]) => Date.now() - at >= LINE_KEEP_MS).map(([id]) => id)])),
      Math.max(0, soonest),
    );
    return () => window.clearTimeout(timer);
  }, [shownKey, linesGone]);
  // Under a resting pointer the count stays as it was: a new one widened the top toast and moved it (qa-breaker B12 on #4253).
  const liveWaiting = queued.length - shown.length;
  const [frozenWaiting, setFrozenWaiting] = useState(liveWaiting);
  useLayoutEffect(() => {
    if (!hovered) setFrozenWaiting(liveWaiting);
  }, [hovered, liveWaiting]);
  const waiting = hovered ? frozenWaiting : liveWaiting;
  // The shared debounce (`useDebouncedValue`, qa-breaker B34); counted only once placement has seen the queue, so the first draw (nothing placed yet) says nothing.
  const saidWaiting = useDebouncedValue(settled || cap === 0 ? waiting : 0, WAITING_SAY_MS);
  // A toast that goes with focus or the pointer on it fires no blur or leave: the stack's hold is looked at again whenever what shows changes, and a pointer that has
  // not moved since holds nothing (the rule each toast keeps for itself).
  // Whether the toasts were hidden behind the jump menu since the last draw (`setHovered` below).
  const hiddenByMenu = useRef(false);
  useEffect(() => {
    if (outOfReach) hiddenByMenu.current = true;
  }, [outOfReach]);
  useEffect(() => {
    setFocusedToast(focusedToastId(document.activeElement));
    // Still held while the pointer is over the stack after a toast went from under it (qa-breaker B13 on #4253); a stack that moved away from a still pointer holds nothing.
    // Hidden behind the jump menu, a hold stays: the toasts come back held under the pointer that rested on them (keyboard walkthrough of 63f4f82c4: their time ran on).
    // The first draw after the menu keeps it too: the pointer has not moved, and the browser has not yet said it is over the toasts again.
    const backFromMenu = hiddenByMenu.current && !outOfReach;
    if (!outOfReach) hiddenByMenu.current = false;
    setHovered((was) => was && (outOfReach || backFromMenu || (shownKey !== '' && (region.current?.matches(':hover') ?? false))));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- looked at again when what shows changes, not when the menu does
  }, [shownKey]);
  // A hold whose pointer has gone ends at the next move anywhere else: a stack that came back from behind the menu is held only while the pointer is still on it (B21).
  useEffect(() => {
    if (!hovered) return;
    const moved = (event: PointerEvent) => {
      // The toast's own tooltip (portalled outside the region) is part of it: the compact text is whole only there (qa-breaker B33 on 2145a9bfe).
      // Only a tooltip whose trigger is in the stack (Base UI marks an open trigger `data-popup-open`), not any tooltip on the page (TypeScript review of f49600f8e).
      if (event.target instanceof Element && event.target.closest('[role="tooltip"]') && region.current?.querySelector('[data-popup-open]')) return;
      if (!(event.target instanceof Node && region.current?.contains(event.target))) setHovered(false);
    };
    // A press anywhere off the stack ends it too (qa-breaker B23 on #4253: the toast under the pointer was removed by a key, no leave came, and the stack stayed held).
    document.addEventListener('pointermove', moved);
    document.addEventListener('pointerdown', moved);
    return () => {
      document.removeEventListener('pointermove', moved);
      document.removeEventListener('pointerdown', moved);
    };
  }, [hovered]);
  // Focus that went from a toast into the jump menu comes back to that toast when the menu closes (it is drawn again), else to where it was before F6; the menu handed
  // it to the toast's button, gone while the menu was open, and it fell to <main> (keyboard walkthrough of 63f4f82c4).
  const leftForMenu = useRef<number | null>(null);
  // A toast that changes place is moved in the DOM, which drops focus from it to <body> (TypeScript review of f49600f8e, B-2). A blur with nowhere to go while this
  // render commits is that move: the button gets focus back in the same commit, before anything is painted or read.
  const committing = useRef(false);
  committing.current = true;
  const movedFrom = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    committing.current = false;
    const lost = movedFrom.current;
    movedFrom.current = null;
    if (lost?.isConnected && region.current?.contains(lost) && (document.activeElement === document.body || document.activeElement === null)) lost.focus();
  });
  const leftForMenuAt = useRef('');
  useEffect(() => {
    if (outOfReach || leftForMenu.current === null || document.querySelector(TOASTS_WAIT)) return;
    const toast = leftForMenu.current;
    leftForMenu.current = null;
    // A page picked in the menu keeps the focus its route gives it (qa-breaker B29 on 2145a9bfe: focus went to the old toast's Retry, then to <main>).
    if (window.location.href !== leftForMenuAt.current) return;
    const active = document.activeElement;
    if (active && active !== document.body && active.id !== 'main-content') return;
    const back = region.current?.querySelector<HTMLElement>(`[data-toast-id="${toast}"] button`) ?? revived(cameFrom);
    back?.focus();
  }, [outOfReach, shownKey]);
  useEffect(() => {
    onShown?.(shownKey === '' ? [] : shownKey.split(',').map(Number));
  }, [onShown, shownKey]);
  // The toast F6 asked for takes focus once it is drawn; once focus has left it, it waits again.
  useEffect(() => {
    if (!revealing) return;
    if (revealFocus.current) {
      const first = region.current?.querySelector<HTMLElement>('[data-toast-id] button');
      if (first) {
        revealFocus.current = false;
        first.focus();
      }
    } else if (focusedToast === null) setRevealing(false);
  }, [revealing, shownKey, focusedToast]);
  // The DOM holds the toasts in the order they stand, so the reading order and Tab are the stack's (screen-reader walkthrough of 2145a9bfe). A new toast is inserted where
  // it stands and no other node moves (a node moved inside a live region is read out again); only a toast whose rank changes (an older change's Undo when a newer
  // change comes) moves.
  const placeOf = new Map(shown.map((message, at) => [message.id, at]));
  const errors = shown.filter((message) => message.tone === 'error');
  const infos = shown.filter((message) => message.tone === 'info');
  const top = shown[0]?.id;
  const newestEntry = newestEntryOf(queued);
  // Each line is added once, in the order the toasts came, and never moved: a node moved in a live region is read out again (screen-reader walkthrough of #4253: a new
  // take read "Removed the last take." again).
  const lines = (tone: ToastTone) =>
    queued
      .filter((message) => message.tone === tone && !linesGone.has(message.id))
      .sort((a, b) => a.id - b.id)
      .map((message) => (
        // `data-toast-drawn`: its toast is drawn too, so for the moment the line stays the same words are in the page twice (what tests leave out of text queries).
        // `data-toast-announce` holds the toast's id, so a test can tell one message from another whether it is drawn or only read out.
        <span key={`announce-${message.id}`} data-toast-announce={message.id} data-toast-drawn={shownIds.includes(message.id) || undefined} className="sr-only">
          {/* The message as a sentence, then its button's label apart from it ("Take saved. Undo"), screen-reader walkthrough of #4253. */}
          {/* Text only, no element inside: a line is left out of text queries whole (`test-setup.ts`). */}
          {message.text}
          {ENDS_SENTENCE.test(message.text) ? '' : '.'}
          {message.action && ' '}
          {message.action?.label}
        </span>
      ));
  const item = (message: ToastMessage) => (
    <ToastItem
      key={message.sameAs ?? message.id}
      message={message}
      dismiss={dismiss}
      owner={owner}
      place={placeOf.get(message.id) ?? 0}
      more={message.id === top ? waiting : 0}
      focusKeys={message.id === top && reachKeys.length > 0 ? reachKeys : undefined}
      // Not drawn, but keeping their room, while focus is in the stack or in a text field (where a plain F6 is the field's): a press that moves focus must not move
      // the buttons under it.
      focusKeysHidden={focusedIn || typing}
      // Named only where F6 lands (the top toast's first button), and not while typing, where a plain F6 is the field's (TypeScript review of f49600f8e).
      reachShortcut={message.id === top && reachKeys.length > 0 && !typing ? reachAria : undefined}
      compact={compact}
      regionHeld={hovered || focusedIn || outOfReach}
      // The Undo key undoes the newest change: its caps show on that change's toast only (#4246 qa-breaker B9).
      showKeys={(message.undo?.entry === undefined || message.undo.entry === newestEntry) && !message.undo?.keyGone}
      // Only the toast of the newest change offers its Undo: an older one was refused and went (qa-breaker B9 on #4253); it offers it again once the newer is undone.
      showAction={message.undo?.entry === undefined || message.undo.entry === newestEntry}
    />
  );
  // Portalled to <body>: #root is an isolated stacking context (index.html), so a region inside it never beats the dialogs and slide-overs
  // the primitives portal to <body>, and a toast raised from one was drawn underneath it.
  return createPortal(
    <div
      ref={region}
      data-toast-region
      // Present while the pointer rests on the stack and it is held as drawn: what a test waits on.
      data-toast-held={hovered ? '' : undefined}
      // How many wait, at once (the read-out count follows a moment later): what F6 looks at when no toast is drawn.
      data-toasts-waiting={waiting > 0 ? waiting : undefined}
      onKeyDown={(event) => {
        routeTabAcrossToasts(event, openModalLayer());
        if (event.defaultPrevented || event.key !== 'Tab' || document.documentElement.hasAttribute(MODAL_OPEN_ATTRIBUTE)) return;
        // Tab walks the toasts in the order they stand, not the DOM's. Shift+Tab before the first goes back to where focus was before F6 (keyboard walkthrough of #4253:
        // it fell to the top of the page); Tab past the last goes on to the control after it (`leaveToastsForward`).
        const stops = stackInPlace().flatMap((toast) => tabbables(toast));
        const at = stops.indexOf(document.activeElement as HTMLElement);
        if (at < 0) return;
        const next = stops[at + (event.shiftKey ? -1 : 1)];
        if (next) {
          next.focus();
          event.preventDefault();
        } else if (event.shiftKey ? leaveToasts() : leaveToastsForward()) event.preventDefault();
      }}
      // The whole stack is held while focus or a moving pointer is in it (#4246); each toast's own hold rules (a pointer that has not moved holds nothing) apply here too.
      onPointerMove={() => setHovered(true)}
      // The stack emptied by the jump menu fires a leave though the pointer did not move: the hold stays for when the toasts come back.
      onPointerLeave={() => {
        if (!outOfReach) setHovered(false);
      }}
      onFocus={(event) => {
        setFocusedToast(focusedToastId(event.target));
        // Where focus was before it came into the stack, however it came (F6, Tab, a click): what the last dismissal hands it back to.
        const from = event.relatedTarget;
        if (from instanceof HTMLElement && from !== document.body && !event.currentTarget.contains(from)) cameFrom = from;
      }}
      onBlur={(event) => {
        if (event.relatedTarget instanceof Element && event.relatedTarget.closest(TOASTS_WAIT)) {
          leftForMenu.current = focusedToastId(event.target);
          leftForMenuAt.current = window.location.href;
        }
        if (committing.current && event.relatedTarget === null && event.target instanceof HTMLElement) {
          movedFrom.current = event.target;
          return;
        }
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setFocusedToast(null);
      }}
      // While a modal is open, a press on a toast's plain text would take focus from the dialog's control to <body> (the toast is outside the dialog); a press on
      // the toast's own button or link is the browser's.
      onMouseDown={(event) => {
        if (document.documentElement.hasAttribute(MODAL_OPEN_ATTRIBUTE) && !(event.target as Element).closest('button, a, input, select, textarea, [tabindex]'))
          event.preventDefault();
      }}
      // Fixed to the window's bottom-left corner and moved by a transform (`useToastPlacement`); before it is placed, it stands bottom-centre at the gutter.
      className="fixed bottom-0 left-0 z-[var(--z-toast)] flex w-max max-w-[min(28rem,calc(100vw-2*var(--page-gutter)))] [transform:translate(calc(50vw-50%),calc(-1*var(--page-gutter)))] flex-col"
    >
      {/* The drawn toasts, in the order they stand, outside the live regions: their lines say them once. `aria-live="off"` is not live; it keeps the stack in reach of a
          screen reader over a dialog, which hides everything else outside it (Base UI keeps every `[aria-live]`). The gap is `TOAST_GAP_REM`, the size placement
          counts with. */}
      {/* A named region, so the drawn toasts are in a landmark a screen reader can list and jump to ("Messages"), as they were inside the live regions (axe's region
          rule, visual suite on b32bfd567). */}
      {/* Only while it draws a toast: an empty landmark would be one more stop with nothing in it, over every dialog too. */}
      <div
        data-toast-stack
        role={shown.length > 0 ? 'region' : undefined}
        aria-label={shown.length > 0 ? 'Messages' : undefined}
        aria-live="off"
        className="flex max-w-full flex-col"
        style={{ gap: `${TOAST_GAP_REM}rem` }}
      >
        {errors.map(item)}
        {infos.map(item)}
      </div>
      {/* The read-out lines and the count: the live regions hold nothing drawn. After the stack, so the first match of a toast's words in the page is the drawn toast. */}
      <div role="alert" aria-live="assertive" aria-atomic="false" aria-relevant="additions">
        {lines('error')}
      </div>
      <div role="status" aria-live="polite" aria-atomic="false" aria-relevant="additions">
        {lines('info')}
        {/* The count of waiting toasts, read once a burst has settled, after the messages it counts, and saying how the waiting ones are reached (screen-reader
            walkthrough of #4253). */}
        {saidWaiting > 0 && (
          <span key={`waiting-${saidWaiting}`} data-toast-waiting className="sr-only">
            {shown.length > 0
              ? `${plural(saidWaiting, 'more message')} waiting; the next shows when one closes.`
              : `${plural(saidWaiting, 'message')} waiting${reachKeys.length > 0 && !outOfReach && !typing ? `; ${reachKeys.join('+')} shows the first` : ''}.`}
          </span>
        )}
      </div>
    </div>,
    document.body,
  );
}
