import type { ReactNode } from 'react';
import { hasVisibleText, withBalancedIsolates } from '../visibleText';
import type { DialogSize } from '../components/primitives/Dialog';
import { type ToastAction, type ToastMessage, type ToastTone } from '../components/primitives/Toast';

/** What a toast's Undo runs. Structurally the journal's `Result`, so the caller passes `entry.undo` without this folder importing the journal. */
type UndoResult = { ok: true } | { ok: false; refusal: { reason: string } };
type Undo = () => Promise<UndoResult>;

type ConfirmSpec = {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  confirmVariant?: 'primary' | 'danger';
  /** The decline button's name; "Cancel" when absent. */
  cancelLabel?: string;
  /** Focus opens on the decline button instead of the message, and closing leaves focus on <body> when it was there. For a question whose safe answer is to stay. */
  safeDefault?: boolean;
  /** The confirm button ignores a press for this long after the question appears: for a question that replaces another under the same pixels. */
  armAfterMs?: number;
  /** Where focus goes on close when the element that had it is gone (a chapter picker's menu item closes as it runs); absent, the page's <main>. */
  returnFocus?: () => HTMLElement | null;
  /** No Enter or Space is taken for this long after the question appears, whichever button has focus: for a question raised by a key the narrator may press twice. A click and Escape are not held back. */
  ignoreEnterAfterMs?: number;
};
type DialogSpec =
  | {
      kind: 'dialog';
      title: string;
      /** A dialog without a header row; the title still names it for assistive technology. */
      headerless?: boolean;
      /** The width from Dialog's scale; `form` when absent. */
      size?: DialogSize;
      /** Whether a press outside the dialog closes it (issue 1706): true for a reference view or a picker with nothing to lose, false for a form or a confirm. */
      dismissOnOutsidePress: boolean;
      /** Where focus goes on close when the element that had it is gone (a menu item closes as it runs); absent, the page's <main>. */
      returnFocus?: () => HTMLElement | null;
      /**
       * Asked when Escape (or any way out the dialog's own buttons do not take) is about to close it: false keeps it open. A dialog holding typed text puts its question here, so the
       * overlay host's Escape does not drop the text with no question (#3400). Its own buttons call `close` themselves and are not asked.
       */
      beforeClose?: () => boolean | Promise<boolean>;
      render: (api: { close: () => void }) => ReactNode;
    }
  | {
      /** A slide-over always closes on a press outside, like the mock's side sheet. */
      kind: 'slideOver';
      title: string;
      /** Where focus goes on close when the element that had it is gone (History opened from the jump menu); absent, what had focus before the first layer opened, then the page's <main>. */
      returnFocus?: () => HTMLElement | null;
      render: (api: { close: () => void }) => ReactNode;
    };
/** `topic` names what a message is about: a newer message on a topic replaces the one before it, and `dismissTopic` takes it away once it is no longer true. */
type ToastOptions = {
  tone?: ToastTone;
  action?: ToastAction;
  /** Leads an information message with the glyph of what it is about; an error always leads with its warning glyph. */
  icon?: ToastMessage['icon'];
  topic?: string;
  /** A standing notice that gives the slot to the next message of another kind (see `ToastMessage.yields`). */
  yields?: boolean;
  /** How long the message stays when it needs a different time than its tone's (an error is never shorter than its default; no toast outlasts `TOAST_MAX_MS`). */ durationMs?: number;
};

/** An open layer. The primitive that draws it owns focus, stacking and Escape; this is only what to draw and who to tell. */
export type DialogEntry =
  | { id: number; kind: 'confirm'; spec: ConfirmSpec; answer: (confirmed: boolean) => void }
  | { id: number; kind: DialogSpec['kind']; spec: DialogSpec; close: () => void };

type OverlaySnapshot = {
  /** Oldest first: a later entry stacks above an earlier one. */
  dialogs: readonly DialogEntry[];
  toasts: readonly ToastMessage[];
  announcement: string;
};

/**
 * How many toasts are kept: the one showing and three behind it. Past that the oldest plain notice goes first, then information with a button that is not an Undo, then an error, and an Undo last (never the one showing,
 * never the newest); toasts show in the order they were raised, one at a time, each for its whole time.
 */
const OVERLAY_TOAST_LIMIT = 4;

/**
 * What an Undo toast is tied to (audit cluster 21): the journal entry it undoes, so it goes when that entry is undone from the header,
 * the keys or History. Every Undo toast has one; a change the journal does not hold has no Undo toast.
 */
type UndoToastOptions = {
  durationMs?: number;
  entry: number;
  /** The toast outlives this many moves: one raised as the narrator leaves ("Take saved" after Stop and leave) is about a change they are leaving, and must be there on the page they land on. */
  survivesMoves?: number;
};

/** What counts as an open layer on screen: a dialog, a question or a slide-over, whoever holds it. */
export const OPEN_LAYER_SELECTOR = '[role="dialog"], [role="alertdialog"], [data-slide-over]';

export type OverlayService = {
  /** `until` closes the question unanswered (as a No) when what it asks about stopped being true, so a question never outlives its reason. */
  confirm: (spec: ConfirmSpec, until?: AbortSignal) => Promise<boolean>;
  toast: (text: string, options?: ToastOptions) => void;
  /** A message with an Undo; `durationMs` keeps it longer than the usual five seconds. */
  toastUndo: (text: string, undo: Undo, options: UndoToastOptions) => void;
  /**
   * Takes away the Undo toasts whose journal `entry` `live` no longer holds (undone from the header, the keys or History; cleared by a project
   * switch; pushed out).
   */
  settleUndo: (live: (entry: number) => boolean) => void;
  /** Takes away every Undo toast: what they offered to undo belongs to a page, chapter or project the narrator has left. */
  dismissUndo: () => void;
  /**
   * Closes every open question, dialog and slide-over without asking them (a confirm is answered No; `beforeClose` is not asked): what they were opened about belongs to a
   * project the narrator is no longer in, so confirming one would act on the old project's chapter while the host is on the new one (#4057). Answers how many it closed.
   */
  dismissDialogs: () => number;
  announce: (text: string) => void;
  open: (spec: DialogSpec) => () => void;
  dismissToast: (id: number) => void;
  /** Takes away the message on a topic, for a message that has stopped being true ("REAPER is starting" once REAPER answers). */
  dismissTopic: (topic: string) => void;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => OverlaySnapshot;
  /** Stops the service's timer (a test's or a tree's service that is being thrown away); the app's one service lives as long as the page. */
  dispose: () => void;
};

/**
 * The overlay service: imperative calls, specs and callbacks as state, no drawing. `OverlayHost` reads the snapshot and renders
 * the existing primitives, so focus return, stacking and Escape order stay theirs. It imports primitives only (decision 3).
 */
/** How long a standing notice waits behind a toast on screen before that toast steps behind it. */
const STANDING_WAIT_MS = 5_000;

export function createOverlayService(): OverlayService {
  let snapshot: OverlaySnapshot = { dialogs: [], toasts: [], announcement: '' };
  let lastId = 0;
  // The control that had focus when each layer opened. A layer opened from another layer (History from the jump menu) inherits the
  // opener of the layer it came from: that layer is closing, so its own controls will be gone when this one closes.
  const openers = new Map<number, HTMLElement | null>();
  // The opener of the layer closed last: the jump menu closes, then runs its command, while its own field still has focus.
  let closedOpener: HTMLElement | null = null;
  const openerNow = (): HTMLElement | null => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) return null;
    if (active.closest(OPEN_LAYER_SELECTOR)) {
      const top = snapshot.dialogs[snapshot.dialogs.length - 1];
      return top ? (openers.get(top.id) ?? null) : closedOpener;
    }
    return active;
  };
  const listeners = new Set<() => void>();
  // A standing notice behind a toast that stays long (an error stays 20 s) must not wait it out: five seconds after a toast BECOMES the head with a standing notice waiting behind it, it steps behind the
  // notice and shows again after it (never dropped; its own timer starts again when it shows, so a rotated error gets its full 20 s again). The wait is per head, so a second long toast that reaches the head
  // gets its own five seconds, and the timer is cleared whenever the head changes or nothing waits.
  let starving: ReturnType<typeof setTimeout> | undefined;
  let watched = 0;
  const watchHead = () => {
    const [head, ...rest] = snapshot.toasts;
    const waiting = head !== undefined && !head.yields && rest.some((queued) => queued.yields);
    if (!waiting) {
      if (starving !== undefined) clearTimeout(starving);
      starving = undefined;
      watched = 0;
      return;
    }
    if (starving !== undefined && watched === head.id) return;
    if (starving !== undefined) clearTimeout(starving);
    watched = head.id;
    starving = setTimeout(() => {
      starving = undefined;
      watched = 0;
      const [first, ...others] = snapshot.toasts;
      if (first && first.id === head.id && others.some((queued) => queued.yields)) update({ toasts: [...others, first] });
    }, STANDING_WAIT_MS);
  };
  const update = (next: Partial<OverlaySnapshot>) => {
    snapshot = { ...snapshot, ...next };
    if (next.toasts) watchHead();
    listeners.forEach((listener) => listener());
  };
  const removeDialog = (id: number): boolean => {
    if (!snapshot.dialogs.some((entry) => entry.id === id)) return false;
    closedOpener = openers.get(id) ?? null;
    openers.delete(id);
    update({ dialogs: snapshot.dialogs.filter((entry) => entry.id !== id) });
    return true;
  };

  const toast = (raw: string, options: ToastOptions = {}, undo?: ToastMessage['undo']) => {
    // Bidi controls (an override that reverses the words after it) are not text a narrator reads; a message of nothing else is not a message.
    // The isolates the app puts round a name (U+2068 … U+2069, `bidiIsolated`) stay when balanced: they keep a right-to-left name from turning its sentence around (#4113); a stray or unclosed one goes.
    const text = withBalancedIsolates(raw);
    if (!hasVisibleText(text)) return;
    const tone = options.tone ?? 'info';
    const message: ToastMessage = {
      id: ++lastId,
      text,
      tone,
      action: options.action,
      icon: options.icon,
      topic: options.topic,
      yields: options.yields,
      durationMs: options.durationMs,
      undo,
    };
    // A message that says what one on screen already says, with the same action or none, is that message again, and one on the same topic
    // is its newer word: either replaces the old one (its timer starts again), so a repeated press, three adds in a row ("Milestone added."
    // with its Undo) or a lost-and-found DAW never stacks the same sentence (alignment audit cause P). An Undo that replaces another takes
    // back the newest change; History still holds the earlier ones.
    const again = (old: ToastMessage) =>
      (options.topic !== undefined && old.topic === options.topic) || (old.action?.label === options.action?.label && old.text === text && old.tone === tone);
    // The same message again takes the place of the old one in the queue (its time starts again when it shows), so a repeated press never stacks the same sentence and the toast on screen is the one replaced, not skipped.
    const place = snapshot.toasts.findIndex(again);
    const queue = snapshot.toasts.filter((old, index) => index === place || !again(old)).map((old) => (again(old) ? message : old));
    // Feedback beats a standing notice (`yields`): a message that is not one goes in front of the standing notices, the one on screen included, which shows after it; a standing notice goes last, and said
    // again with a new word it takes the place of the old one, so the DAW's state is one toast that is replaced, never one queued behind itself (#4060).
    if (place < 0) {
      const firstStanding = message.yields ? -1 : queue.findIndex((queued) => queued.yields);
      if (firstStanding < 0) queue.push(message);
      else queue.splice(firstStanding, 0, message);
    }
    while (queue.length > OVERLAY_TOAST_LIMIT) {
      // Never the toast showing (the first) and never the newest. The oldest plain notice goes first; then the oldest information toast with a button that is not an Undo, then the oldest error, and an Undo last.
      // A standing notice (`yields`) is never evicted while any other toast can go: it is the state, not a message about one event.
      const older = queue.slice(1, -1);
      const evictable = older.some((m) => !m.yields) ? older.filter((m) => !m.yields) : older;
      const cost = (m: ToastMessage) => (m.tone === 'info' && !m.action && !m.undo ? 0 : m.tone === 'info' && !m.undo ? 1 : m.tone === 'error' ? 2 : 3);
      const evict = evictable.reduce<ToastMessage | undefined>((best, m) => (!best || cost(m) < cost(best) ? m : best), undefined);
      queue.splice(queue.indexOf(evict ?? queue[1]!), 1);
    }
    update({ toasts: queue });
  };

  return {
    confirm: (spec, until) =>
      new Promise<boolean>((resolve) => {
        const id = ++lastId;
        const answer = (confirmed: boolean) => {
          if (removeDialog(id)) resolve(confirmed);
        };
        update({ dialogs: [...snapshot.dialogs, { id, kind: 'confirm', spec, answer }] });
        if (until?.aborted) answer(false);
        else until?.addEventListener('abort', () => answer(false), { once: true });
      }),
    toast,
    toastUndo: (text, undo, options) => {
      let pressed = false;
      toast(
        text,
        {
          durationMs: options?.durationMs,
          action: {
            label: 'Undo',
            onAction: () => {
              if (pressed) return;
              pressed = true;
              // The toast closes itself when Undo is pressed; a refusal says why in a toast of its own.
              void undo().then((result) => {
                if (!result.ok) toast(result.refusal.reason);
              });
            },
          },
        },
        { entry: options.entry, survives: options.survivesMoves },
      );
    },
    settleUndo: (live) => {
      const gone = (m: ToastMessage) => m.undo?.entry !== undefined && !live(m.undo.entry);
      if (snapshot.toasts.some(gone)) update({ toasts: snapshot.toasts.filter((m) => !gone(m)) });
    },
    dismissDialogs: () => {
      const open = [...snapshot.dialogs];
      for (const entry of open) {
        if (entry.kind === 'confirm') entry.answer(false);
        else entry.close();
      }
      return open.length;
    },
    dismissUndo: () => {
      if (!snapshot.toasts.some((m) => m.undo)) return;
      const lives = (m: ToastMessage) => (m.undo?.survives ?? 0) > 0;
      // A toast that outlives moves loses one of them; every other Undo toast goes.
      update({
        toasts: snapshot.toasts
          .filter((m) => !m.undo || lives(m))
          .map((m) => (m.undo && lives(m) ? { ...m, undo: { ...m.undo, survives: (m.undo.survives ?? 1) - 1 } } : m)),
      });
    },
    announce: (text) => update({ announcement: text }),
    open: (spec) => {
      const id = ++lastId;
      const close = () => void removeDialog(id);
      const opener = openerNow();
      openers.set(id, opener);
      // Where focus goes when the control that had it is gone: the layer's own say first, then what had focus before the chain of layers began.
      const returnFocus = () => spec.returnFocus?.() ?? (opener?.isConnected ? opener : null);
      update({ dialogs: [...snapshot.dialogs, { id, kind: spec.kind, spec: { ...spec, returnFocus }, close }] });
      return close;
    },
    dismissToast: (id) => update({ toasts: snapshot.toasts.filter((message) => message.id !== id) }),
    dismissTopic: (topic) => {
      if (snapshot.toasts.some((message) => message.topic === topic)) update({ toasts: snapshot.toasts.filter((message) => message.topic !== topic) });
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    dispose: () => {
      if (starving !== undefined) clearTimeout(starving);
      starving = undefined;
      watched = 0;
    },
  };
}

/** The app's one service. Anything that is not a component imports this. */
export const overlay: OverlayService = createOverlayService();
