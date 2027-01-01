import type { ReactNode } from 'react';
import { hasVisibleText, withBalancedIsolates, shortened } from '../visibleText';
import type { DialogSize } from '../components/primitives/Dialog';
import { type ToastAction, type ToastMessage, type ToastTone, TOAST_MAX_MS } from '../components/primitives/Toast';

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
  /** The Booth's take keys answer this question by stopping the take (the running take's "Stop recording?"): focus opens on the question itself (no button), and the question is not one that keeps Enter (`Dialog`'s `takeKey`). */
  stopsTake?: boolean;
  /** The keys of the take key and what it does, drawn as a key hint in the question (the shortcut sheet does not open over a question): `stopsTake` questions only. */
  keyHint?: { keys: string[]; also: string[][]; action: string; spoken: string };
  /** The confirm button ignores a press for this long after the question appears: for a question that replaces another under the same pixels. */
  armAfterMs?: number;
  /** Focus opens on the question itself, no button: for a question that replaced another under the narrator's hand (#4770). */
  focusQuestion?: boolean;
  /** No button takes a click, Enter or Space for this long after the question appears (#4770). */
  holdPressesMs?: number;
  /** What the question this one replaced said, kept unseen under its words so the buttons do not move (#4770). */
  reserve?: { body: string; keyHint?: { keys: string[]; also: string[][]; action: string } };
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
  /** As `ToastMessage.answer`: the answer to what the narrator just asked for stands in front of every other message (#4781). */
  answer?: boolean;
  /** The journal entry the message reports, where it has no Undo of its own: the message goes when that entry is undone (#4694). */
  entry?: number;
  /** The refusal code of the press this error answers (`takesRefusals`). Only a press passes one: what failed by itself is only said. */
  code?: string;
  /** How long the message stays when it needs a different time than its tone's (an error is never shorter than its default; no toast outlasts `TOAST_MAX_MS`). */ durationMs?: number;
};

/** The options of the error that answers a refused press: its code goes along only where the app acts on it (`takesRefusals`). */
export const pressError = (code: string | undefined): { tone: 'error'; code?: 'daw_off' } => (code === 'daw_off' ? { tone: 'error', code } : { tone: 'error' });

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
 * How many toasts are kept, showing and waiting (#4246): enough that a burst (twenty failures at once) loses none, each shown in turn for its whole time and counted in the
 * `+N` meanwhile. Past that a waiting toast goes: the oldest plain notice first, then information with a button that is not an Undo, then an Undo, and an error last. Never a
 * toast that is showing (the region says which, `markShown`), and never the newest.
 */
const OVERLAY_TOAST_LIMIT = 24;
/** The most toasts kept when the rest are errors: past `OVERLAY_TOAST_LIMIT` only errors are kept, up to this many, so a burst of errors loses none. */
const OVERLAY_ERROR_LIMIT = 100;
/** The longest any toast stays, for a caller that may not import a primitive. */
export { TOAST_MAX_MS };

/** How many changes' undo sentences are kept (`sayUndone`). */
const UNDONE_SENTENCES_KEPT = 200;

/**
 * The one place among the messages for what the undo key, the jump menu and History answer (#4694): "Undone: …", "Nothing to undo" and why one was
 * refused. Each replaces the one before it, and a refusal (an error) is gone once anything is undone.
 */
export const UNDO_ANSWER_TOPIC = 'undo-answer';

/** The longest name of a change said back: a long one is cut, so the message keeps its usual width. */
const UNDONE_NAME_MAX = 80;

/** What an Undo that failed outright (its promise rejected) says: the change it offered to take back is still there. */
export const UNDO_FAILED = 'The change could not be undone. It is still there.';

/**
 * What an Undo toast is tied to (audit cluster 21): the journal entry it undoes, so it goes when that entry is undone from the header,
 * the keys or History. Every Undo toast has one; a change the journal does not hold has no Undo toast.
 */
type UndoToastOptions = {
  durationMs?: number;
  /** `error` for one that also says something did not work. */
  tone?: ToastTone;
  entry: number;
  /** The toast outlives this many moves: one raised as the narrator leaves ("Take saved" after Stop and leave) is about a change they are leaving, and must be there on the page they land on. */
  survivesMoves?: number;
  /** The topics of toasts about the change ("Check this recording…" after a take): they go when it is undone, from the toast or anywhere else. */
  clears?: readonly string[];
  /** What the announcement says once it is undone, when the toast's own sentence would read as the change ("Take saved"): "Removed the last take.". Else "Undone: <the toast's text>". */
  undone?: string;
  /** The caps of the key that undoes it from anywhere (the narrator's Undo key), drawn beside the Undo (Editing's delete toast, #4246). */
  keys?: readonly string[];
  /** The same key as an `aria-keyshortcuts` value (`gestureAriaShortcut`). */
  shortcut?: string;
  /** The button's name when "Undo" would not say what is taken back ("Remove the take"). */
  label?: string;
  /** As `ToastOptions.topic`: this message, and what is said once it is undone, replace the one before on the topic. */
  topic?: string;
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
  settleUndo: (live: (entry: number) => boolean, newest?: number) => void;
  /** An Undo of `entry` has begun, by any route: the toasts asking about that change go at once, since it is being taken back (#3752). */
  undoStarting: (entry: number) => void;
  /** Takes away every Undo toast: what they offered to undo belongs to a page, chapter or project the narrator has left. */
  dismissUndo: () => void;
  /**
   * Closes every open question, dialog and slide-over without asking them (a confirm is answered No; `beforeClose` is not asked): what they were opened about belongs to a
   * project the narrator is no longer in, so confirming one would act on the old project's chapter while the host is on the new one (#4057). Answers how many it closed.
   */
  dismissDialogs: () => number;
  announce: (text: string) => void;
  /**
   * Shows that an undo by key, jump menu or History is done: the change's own sentence (`UndoToastOptions.undone`) where it has one, else
   * "Undone: <what>", the journal's label. One message at a time (`UNDO_ANSWER_TOPIC`); the message reads itself out (#4246, #4694).
   */
  sayUndone: (what: string, entry?: number, pressed?: boolean) => void;
  /** Lets the app act on a refused press in place of its message (the DAW dialog for a press refused because the DAW is off). One taker. */
  takesRefusals: (take: (code: string) => boolean) => void;
  /** Gives the name of a change by its journal entry, for the answer to a message's own Undo; returns the way to take it back. */
  namesUndone: (nameOf: (entry: number) => string | undefined) => () => void;
  /** What `sayUndone` does for this entry instead of saying a sentence: for a change that leaves part of its toast's news standing (#4455). Set after the entry's `toastUndo`. */
  undoSays: (entry: number, say: () => void) => void;
  /** Says why an undo was refused, the same from the toast's Undo, the keys and History: an error, gone once anything is undone (TypeScript review of ebc0c6ecb). */
  sayUndoRefused: (reason: string) => void;
  open: (spec: DialogSpec) => () => void;
  dismissToast: (id: number) => void;
  /** The toast region says which toasts are on screen after each draw: those are never taken away to make room (#4246). */
  markShown: (ids: readonly number[]) => void;
  /** Takes away the message on a topic, for a message that has stopped being true ("REAPER is starting" once REAPER answers). */
  dismissTopic: (topic: string) => void;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => OverlaySnapshot;
};

/**
 * The overlay service: imperative calls, specs and callbacks as state, no drawing. `OverlayHost` reads the snapshot and renders
 * the existing primitives, so focus return, stacking and Escape order stay theirs. It imports primitives only (decision 3).
 */
export function createOverlayService(): OverlayService {
  let snapshot: OverlaySnapshot = { dialogs: [], toasts: [], announcement: '' };
  // What each change's Undo toast says once it is undone, by journal entry: the keys and History say the same sentence (screen-reader walkthrough of #4253).
  const undoneSentences = new Map<number, { own?: string; clears?: readonly string[]; say?: () => void }>();
  let nameOfEntry: (entry: number) => string | undefined = () => undefined;
  // The journal's newest change, as last settled: the one the Undo key takes back.
  let newestChange: number | undefined;
  const keyGone = (entry: number | undefined) => entry !== undefined && newestChange !== undefined && entry !== newestChange;
  const refused = (reason: string, pressed?: boolean) => toast(reason, { tone: 'error', topic: UNDO_ANSWER_TOPIC }, undefined, true, pressed);
  const isRefusal = (m: ToastMessage) => m.topic === UNDO_ANSWER_TOPIC && m.tone === 'error';
  // A successful undo, by any route, ends a refusal said before it (TypeScript reviews of 63f4f82c4 and 2145a9bfe: a later undo left it up; a new change must not
  // clear it unread, as the recent-projects picker's own removal did).
  const dropRefusal = () => {
    if (snapshot.toasts.some(isRefusal)) update({ toasts: snapshot.toasts.filter((m) => !isRefusal(m)) });
  };
  // The answer is shown, which reads it out, whatever route the undo took (#4694, #4791).
  const sayDone = (sentence: string, topic: string, pressed?: boolean) => {
    dropRefusal();
    toast(sentence, { topic }, undefined, true, pressed);
  };
  const undoneName = (what: string) => `Undone: ${shortened(what, UNDONE_NAME_MAX)}`;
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
  const update = (next: Partial<OverlaySnapshot>) => {
    snapshot = { ...snapshot, ...next };
    listeners.forEach((listener) => listener());
  };
  const removeDialog = (id: number): boolean => {
    if (!snapshot.dialogs.some((entry) => entry.id === id)) return false;
    closedOpener = openers.get(id) ?? null;
    openers.delete(id);
    update({ dialogs: snapshot.dialogs.filter((entry) => entry.id !== id) });
    return true;
  };

  // The ids the toast region drew last: what is on screen is never taken away to make room. A toast that took the place of one showing (the same sentence again) is that
  // toast, though the region has not drawn its id yet.
  let shown = new Set<number>();
  const onScreenNow = (m: ToastMessage) => shown.has(m.id) || (m.replaces !== undefined && shown.has(m.replaces));
  let takeRefusal: ((code: string) => boolean) | undefined;
  const toast = (
    raw: string,
    options: ToastOptions = {},
    undo?: ToastMessage['undo'],
    answer = options.answer ?? options.topic === UNDO_ANSWER_TOPIC,
    pressed = false,
  ) => {
    // Bidi controls (an override that reverses the words after it) are not text a narrator reads; a message of nothing else is not a message.
    // The isolates the app puts round a name (U+2068 … U+2069, `bidiIsolated`) stay when balanced: they keep a right-to-left name from turning its sentence around (#4113); a stray or unclosed one goes.
    const text = withBalancedIsolates(raw);
    if (!hasVisibleText(text)) return;
    if (options.code !== undefined && takeRefusal?.(options.code)) {
      // The app answers the press itself; an older message on the topic would now be out of date.
      if (options.topic !== undefined) dismissTopics([options.topic]);
      return;
    }
    const tone = options.tone ?? 'info';
    const message: ToastMessage = {
      id: ++lastId,
      text,
      tone,
      action: options.action,
      icon: options.icon,
      topic: options.topic,
      durationMs: options.durationMs,
      undo,
      about: options.entry,
      ...(answer ? { answer } : {}),
      ...(pressed ? { pressed } : {}),
    };
    // A message that says what one on screen already says, with the same action or none, is that message again, and one on the same topic
    // is its newer word: either replaces the old one (its timer starts again), so a repeated press, three adds in a row ("Milestone added."
    // with its Undo) or a lost-and-found DAW never stacks the same sentence (alignment audit cause P). An Undo that replaces another takes
    // back the newest change; History still holds the earlier ones.
    // An answer is the newest word on what was undone: it takes the place of the answer before it, whatever that one was about (#4781).
    // The message of a newer change (one the journal holds) takes the place of an answer too: what was undone is over (#4817). A refusal is an error and stays (#4253).
    const change = !answer && (undo?.entry ?? options.entry) !== undefined;
    const answered = (old: ToastMessage) => change && old.answer === true && old.tone !== 'error';
    const again = (old: ToastMessage) =>
      answered(old) ||
      (answer && old.answer === true) ||
      (options.topic !== undefined && old.topic === options.topic) ||
      (old.action?.label === options.action?.label && old.text === text && old.tone === tone);
    // The same message again takes the place of the old one in the queue (its time starts again when it shows), so a repeated press never stacks the same sentence and the toast on screen is the one replaced, not skipped.
    // The answer's place first, where there is one: the new message then stands where it stood, with the keyboard if it had it.
    const answerAt = snapshot.toasts.findIndex(answered);
    const place = answerAt < 0 ? snapshot.toasts.findIndex(again) : answerAt;
    const replaced = place < 0 ? undefined : snapshot.toasts[place];
    // The very same message keeps the toast on screen, its button with it, so a press that began before it was said again still lands (#4295).
    const same = replaced?.text === text && replaced.tone === tone && replaced.action?.label === options.action?.label && Boolean(replaced.answer) === answer;
    const newest = replaced ? { ...message, replaces: replaced.id, ...(same ? { sameAs: replaced.sameAs ?? replaced.id } : {}) } : message;
    const queue = snapshot.toasts.filter((old, index) => index === place || !again(old)).map((old) => (again(old) ? newest : old));
    if (place < 0) queue.push(newest);
    while (queue.length > OVERLAY_TOAST_LIMIT) {
      // Never a toast that is showing and never the newest. The oldest waiting plain notice goes first; then information with a button that is not an Undo, then an Undo.
      // An error goes only past `OVERLAY_ERROR_LIMIT`: a burst of errors is kept whole, each drawn or counted and read out (#4246 qa-breaker B11).
      const cost = (m: ToastMessage) => (m.tone === 'error' ? 3 : m.undo ? 2 : m.action ? 1 : 0);
      if (queue.length <= OVERLAY_ERROR_LIMIT && queue.every((m) => m === newest || m.tone === 'error' || onScreenNow(m))) break;
      const waiting = queue.filter((m) => m !== newest && !onScreenNow(m));
      const older = waiting.length > 0 ? waiting : queue.filter((m) => m !== newest);
      const evict = older.reduce<ToastMessage | undefined>((best, m) => (!best || cost(m) < cost(best) ? m : best), undefined);
      queue.splice(queue.indexOf(evict ?? queue[0]!), 1);
    }
    update({ toasts: queue });
  };
  const dismissTopics = (topics: readonly string[] | undefined) => {
    if (!topics?.length || !snapshot.toasts.some((m) => m.topic !== undefined && topics.includes(m.topic))) return;
    update({ toasts: snapshot.toasts.filter((m) => m.topic === undefined || !topics.includes(m.topic)) });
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
      if (options.entry !== undefined) {
        undoneSentences.set(options.entry, { own: options.undone, clears: options.clears });
        // The newest changes only: a journal keeps far fewer.
        for (const old of [...undoneSentences.keys()].slice(0, Math.max(0, undoneSentences.size - UNDONE_SENTENCES_KEPT))) undoneSentences.delete(old);
      }
      toast(
        text,
        {
          durationMs: options?.durationMs,
          tone: options.tone,
          topic: options.topic,
          action: {
            label: options.label ?? 'Undo',
            ...(options.keys ? { keys: options.keys } : {}),
            ...(options.shortcut ? { shortcut: options.shortcut } : {}),
            onAction: () => {
              if (pressed) return;
              pressed = true;
              // Read before the undo, which takes the entry out of the journal.
              const sentence = options.undone ?? undoneName(nameOfEntry(options.entry) ?? text);
              // The toast closes itself when Undo is pressed; a refusal says why in a toast of its own. Done, it is said (#4246), and the toasts about the change go with it.
              void undo().then(
                (result) => {
                  // A refusal is about this moment: it goes when anything is undone after it (qa-breaker B9 on #4253: it stayed beside "Undone: …").
                  if (!result.ok) return refused(result.refusal.reason, true);
                  dismissTopics(options.clears);
                  // Never on the change's own topic: a slow undo would take away a newer message about another change, and its Undo.
                  sayDone(sentence, UNDO_ANSWER_TOPIC, true);
                },
                // An undo that threw is said as a refusal is: the change is still there.
                () => toast(UNDO_FAILED, { tone: 'error' }, undefined, true, true),
              );
            },
          },
        },
        {
          entry: options.entry,
          survives: options.survivesMoves,
          ...(options.clears ? { clears: options.clears } : {}),
          ...(keyGone(options.entry) ? { keyGone: true } : {}),
        },
      );
    },
    undoStarting: (entry) => dismissTopics(undoneSentences.get(entry)?.clears),
    settleUndo: (live, newest) => {
      newestChange = newest;
      const of = (m: ToastMessage) => m.undo?.entry ?? m.about;
      const gone = (m: ToastMessage) => of(m) !== undefined && !live(of(m)!);
      const going = snapshot.toasts.filter(gone);
      // A message names the Undo key only while the key would take back its own change (#4740): the journal's newest.
      const marked = (m: ToastMessage) =>
        m.undo && m.undo.keyGone !== keyGone(m.undo.entry) ? { ...m, undo: { ...m.undo, keyGone: keyGone(m.undo.entry) } } : m;
      if (going.length === 0) {
        const toasts = snapshot.toasts.map(marked);
        if (toasts.some((m, i) => m !== snapshot.toasts[i])) update({ toasts });
        return;
      }
      update({ toasts: snapshot.toasts.filter((m) => !gone(m) && !isRefusal(m)).map(marked) });
      // Undone from the header, the keys or History: the toasts about the change go too.
      dismissTopics(going.flatMap((m) => m.undo?.clears ?? []));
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
    // The same sentence twice running changes nothing on screen and would not be read again, so the second differs by a space a reader passes over.
    announce: (text) => update({ announcement: text && snapshot.announcement === text ? `${text}\u00a0` : text }),
    sayUndoRefused: (reason) => refused(reason),
    sayUndone: (what, entry, pressed) => {
      const kept = entry === undefined ? undefined : undoneSentences.get(entry);
      if (kept?.say) {
        dropRefusal();
        kept.say();
        return;
      }
      // What was taken back is often out of view: it is shown under the name History uses, unless the change has a sentence of its own.
      sayDone(kept?.own ?? undoneName(what), UNDO_ANSWER_TOPIC, pressed);
    },
    takesRefusals: (take) => {
      takeRefusal = take;
    },
    namesUndone: (nameOf) => {
      nameOfEntry = nameOf;
      return () => {
        nameOfEntry = () => undefined;
      };
    },
    undoSays: (entry, say) => {
      undoneSentences.set(entry, { ...(undoneSentences.get(entry) ?? {}), say });
    },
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
    markShown: (ids) => {
      shown = new Set(ids);
    },
    dismissTopic: (topic) => dismissTopics([topic]),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
  };
}

/** The app's one service. Anything that is not a component imports this. */
export const overlay: OverlayService = createOverlayService();
