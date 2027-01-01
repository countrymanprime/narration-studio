import { createContext, type AnchorHTMLAttributes, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useHref, useNavigate, type NavigateOptions } from 'react-router-dom';
import { overlay } from '../../overlay/overlayService';
import type { DraftLabel, HeldDraft } from './draftSentence';

// The registry of drafts: text a page holds that is not saved yet and that leaving the page, or switching what the editor shows, would drop (#3400). A
// holder joins with `useUnsavedDraft`; the app shell asks `useUnsavedDrafts` whether anything is held before every exit (the nav, Back and Forward, the
// jump menu, Switch project) and puts one question to the narrator ("Save & continue", "Discard & continue", "Keep editing"). A move inside a page that
// would unmount or replace a holder (another Settings category, another entry, Close on the credits editor) goes through `useGuardedAction`, and a
// link that leaves the page through `useGuardedNavigate`, so both ask the same question. Settings' own fields keep their separate registry
// (`SettingsFormsProvider`), because they save as a form; this one is for every other editor with a Save of its own.

/** How long the registry waits after the saves for the editors to render what they cleared, before it reads what is still held. */
const SETTLE_AFTER_SAVE_MS = 30;

/** How long a save may take before the question stops waiting for it: the narrator gets the buttons back, and the text stays where it was typed. */
export const SAVE_LIMIT_MS = 15_000;

/** A save that did not answer within `SAVE_LIMIT_MS`. The request may still be running: it is not stopped, only no longer waited for. */
export class SaveTimeout extends Error {
  constructor(message = 'The save did not finish.') {
    super(message);
  }
}

/**
 * One save at a time for an editor: a second call while the first is in flight gets the first's answer and sends nothing. The editor uses the returned
 * function for its own Save button and as its draft's `save`, so the question's Save & continue waits for a save the narrator already pressed, and a save
 * the question stopped waiting for (the limit) is not sent again (#3404).
 */
export function useSharedSave(save: () => Promise<boolean>): () => Promise<boolean> {
  const latest = useRef(save);
  latest.current = save;
  const inflight = useRef<Promise<boolean> | null>(null);
  return useCallback(() => {
    if (inflight.current) return inflight.current;
    const run = latest.current().finally(() => {
      inflight.current = null;
    });
    inflight.current = run;
    return run;
  }, []);
}

/** Gives `work` `SAVE_LIMIT_MS` to finish: a save that never answers rejects, so the question can give the narrator their buttons back. */
export function withinSaveLimit<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SaveTimeout()), SAVE_LIMIT_MS);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/** What a holder tells the shell. */
export type UnsavedDraft = DraftLabel & {
  /** Whether the editor holds text that differs from what is saved. */
  dirty: boolean;
  /**
   * Saves the draft; resolves true when it is saved (the editor says why in its own words when it is not, and the narrator stays). Absent for a draft that
   * cannot be saved from here (a new Story Bible entry needs a category chosen first): the question then offers only to keep editing or discard.
   *
   * Contract: resolve true only once the editor renders clean. The registry reads the editor `SETTLE_AFTER_SAVE_MS` after the saves and treats anything still
   * dirty as held again, so an editor that turns clean later (a store refresh after the save resolved) would stop every Save & continue with "changed while
   * saving". Each screen proves its holder meets it.
   */
  save?: () => Promise<boolean>;
  /** The leave question is about to be put: an editor drawn above dialogs (a popover) closes itself here, keeping what it holds. */
  onAsk?: () => void;
  /** The question has closed and this draft is still held: an editor that closed for it, and could not save, shows itself again here. */
  onStay?: () => void;
  /**
   * Ctrl+S (#4617): saves what the editor holds and leaves it as it is (open, with its cursor), saying nothing itself. Only for an editor whose Save stores what
   * was typed, never one that sends or starts something.
   */
  saveStaying?: () => Promise<StayingSave>;
  /** What Ctrl+S says of a draft it does not save ("Your reply is not sent yet."); absent, "Not saved yet: <brief label>." */
  notYet?: string;
  /** Why the last `save` answered false, in the editor's own words ("Give this entry a name."), for the question's message (#4634). */
  whyNot?: () => string | undefined;
  /** Drops the draft. The page is about to go, so this only has to settle what must not outlive it. */
  discard: () => void;
};

/** What a form's Ctrl+S save came to: how the message names it, whether more has been typed since it was sent (`since`, asked each time the message is said), and why it was not saved ("it needs a name."). */
/** `partly`: the form itself was saved and something beside it was not, which `problem` names ("a cue’s speaker was not: …"). */
export type StayingSave = { name: string; problem?: string; partly?: true; since?: () => boolean };
/** `saves`: one per form that is being saved where it stands. `notYet`: a sentence for each held draft that was left as it was. */
export type StayingSaves = { saves: readonly Promise<StayingSave>[]; notYet: readonly string[] };

/** Text kept for something not on screen: what it is called, the way back to it, and the editor's own record of it. */
type KeptText = {
  name: string;
  open: () => void;
  text: unknown;
  /** A Proof decision note (#4810): the question counts these rather than naming them. */ kind?: 'note';
};

/** The topic of the message that says a save failed and offers the text back: it goes when the kept text is put back, saved or dropped. */
export const keptTopic = (key: string) => `kept-text:${key}`;

/** Where text whose save failed after its editor had gone is held (#4540), outside every page, until an editor takes it back. */
type Kept = {
  /** The key of `id` in the project open now; taken when the save is sent, so a late answer lands in the project it was typed in. */
  keyFor: (id: string) => string;
  /** How many saves of this key have landed; taken when a save is sent, so a failure that answers after a later save keeps nothing. */
  savedCount: (key: string) => number;
  keep: (key: string, entry: KeptText, since: number) => void;
  kept: (key: string) => KeptText | undefined;
  /** Everything kept in the project open now, in the order it was, for the question before it would be lost. */
  keptAll: () => readonly KeptText[];
  keptKeys: () => readonly string[];
  /** The narrator chose to lose these, the ones a question named; anything kept since stays. */
  dropKept: (named: readonly KeptText[]) => void;
  /** The editor has taken the text back. `stillNews`: it landed in an editor already open, so the message that says why stays up. */
  forget: (key: string, stillNews?: boolean) => void;
  /** A save of this key landed: what was kept for it is older than what is saved. */
  saved: (key: string) => void;
  setProject: (folder: string) => void;
};

type Registry = Kept & {
  saveStaying: () => StayingSaves;
  /** What is held right now, read from the editors themselves and not from the last render: an edit committed a moment ago (a box that saves on blur) counts. */
  heldNow: () => readonly HeldDraft[];
  join: (id: string, draft: () => UnsavedDraft) => void;
  leave: (id: string) => void;
  /**
   * Saves every held draft that can be saved; one call in flight at a time, so a second press shares the first's answer, and a draft whose own save is still
   * in flight (one the question stopped waiting for) is not sent again. A draft that says it did not save is named in `failed` and the rest are still tried;
   * one that throws, or a call that takes longer than `SAVE_LIMIT_MS`, rejects. Either way the text stays, and the next call starts afresh.
   * Nothing is dropped here (#3400: only a Discard drops text): while a draft with nothing to save is held nothing is saved at all, and it comes back in
   * `kept`; a draft that became held while the saves ran comes back in `late`; the shell stays where it is.
   */
  save: () => Promise<SaveResult>;
  /** The shell is about to put the leave question: every held draft's `onAsk` runs. */
  asked: () => void;
  /** The question has closed: every draft still held gets `onStay`. */
  stayed: () => void;
  /** Drops every held draft; one that throws is named in `failed` and the rest are still dropped. */
  discard: () => DiscardResult;
  /** The shell sets these: `ask` runs `run` now, or after the question when something is held; `go` is the shell's guarded move. */
  setShell: (shell: Shell | null) => void;
  ask: (run: () => void, options?: AskOptions) => void;
  go: (to: string, state?: unknown, after?: () => void) => boolean;
  /** Changes whenever what is held may have changed; the shell reads it only to re-render. */
  version: number;
};
/**
 * What `save` found. `saved`: every draft that can be saved did save. `failed`: those that said they did not. `kept`: the held drafts that cannot be saved from
 * here. `late`: anything else still held after the saves. All of `failed`, `kept` and `late` are still held, so the shell stays.
 */
export type SaveResult = { saved: boolean; failed: readonly HeldDraft[]; kept: readonly HeldDraft[]; late: readonly HeldDraft[] };
/** What `discard` found: the drafts whose discard threw, which are still held. */
export type DiscardResult = { failed: readonly HeldDraft[] };
/** `settle: false` keeps the focus where it is: the change is made from the box the narrator is typing in (the Settings search), which an exit would take it from. */
export type AskOptions = {
  settle?: boolean;
  /** The window is closing (#3526): settle any editable field, in a dialog too, since the page goes away whatever has the focus. */
  forClose?: boolean;
  /** Set by the shell on its own retry: the focused field was settled once already and is not settled again. */
  settled?: boolean;
  /** What the change is, for the question's "before …?" when the narrator is not leaving. */
  before?: string;
  /** Runs when the narrator answers Keep editing: the change did not happen, so whatever showed it should show what it was. */
  onCancel?: () => void;
};
type Shell = {
  ask: (run: () => void, options?: AskOptions) => void;
  go: (to: string, state?: unknown, after?: () => void) => void;
  /** A save the question stopped waiting for (the limit) has now failed: the narrator is told, since nothing else will say so. */
  lateFailure?: (outcome: { error: unknown } | { failed: readonly HeldDraft[] }) => void;
  /** A save the question stopped waiting for has now landed: what "is taking too long" said is over. */
  lateSuccess?: () => void;
};

const toHeld = ({ label, brief, kind, many, needs, save }: UnsavedDraft): HeldDraft => ({ label, brief, kind, many, needs, saveable: save !== undefined });

const DraftsContext = createContext<Registry | undefined>(undefined);

// The kept text itself: one store for the session, outside the React tree, so it holds across pages and for an editor drawn without the provider.
const keptTexts = new Map<string, KeptText>();
const keptCounts = new Map<string, number>();
let keptProject = '';

/** Forgets all kept text: for tests. */
export function forgetKeptText(): void {
  keptTexts.clear();
  keptCounts.clear();
  keptProject = '';
}

/** `changed` runs when what is kept comes or goes. New text under a key already kept is stored quietly, so a box can keep what is typed on every keystroke. */
function keptStore(changed: () => void): Kept {
  const here = () => [...keptTexts].filter(([key]) => key.startsWith(`${keptProject}\n`));
  const remove = (key: string) => {
    if (keptTexts.delete(key)) changed();
  };
  return {
    keyFor: (id) => `${keptProject}\n${id}`,
    savedCount: (key) => keptCounts.get(key) ?? 0,
    keep: (key, entry, since) => {
      if ((keptCounts.get(key) ?? 0) !== since) return;
      const had = keptTexts.has(key);
      keptTexts.set(key, entry);
      if (!had) changed();
    },
    kept: (key) => keptTexts.get(key),
    keptAll: () => here().map(([, entry]) => entry),
    keptKeys: () => here().map(([key]) => key),
    dropKept: (named) => {
      for (const [key, entry] of keptTexts) {
        if (!named.includes(entry)) continue;
        overlay.dismissTopic(keptTopic(key));
        remove(key);
      }
    },
    forget: (key, stillNews) => {
      if (!stillNews) overlay.dismissTopic(keptTopic(key));
      remove(key);
    },
    saved: (key) => {
      keptCounts.set(key, (keptCounts.get(key) ?? 0) + 1);
      overlay.dismissTopic(keptTopic(key));
      remove(key);
    },
    setProject: (folder) => {
      keptProject = folder;
    },
  };
}

/** Mounted once, above the routes. */
export function UnsavedDraftsProvider({ children }: { children: ReactNode }) {
  // Each entry reads the editor's latest props (see `useUnsavedDraft`), so `dirty` is as of its last render and not of the last effect.
  const drafts = useRef(new Map<string, () => UnsavedDraft>());
  const shell = useRef<Shell | null>(null);
  /** How many times a discard has run: a save that fails after one has nothing to tell the narrator about. */
  const discards = useRef(0);
  const saving = useRef<Promise<SaveResult> | null>(null);
  // Bumped on every join and leave (an editor's `dirty` changing is a join), so the shell re-renders when what is held changes and a question open over it can notice.
  const [version, setVersion] = useState(0);
  const kept = useMemo(() => keptStore(() => setVersion((current) => current + 1)), []);
  const heldNow = useCallback(
    (): HeldDraft[] =>
      [...drafts.current.values()]
        .map((read) => read())
        .filter((draft) => draft.dirty)
        .map(toHeld),
    [],
  );
  const dirtyNow = useCallback(() => [...drafts.current.values()].map((read) => read()).filter((draft) => draft.dirty), []);
  const join = useCallback((id: string, draft: () => UnsavedDraft) => {
    drafts.current.set(id, draft);
    setVersion((current) => current + 1);
  }, []);
  const leave = useCallback((id: string) => {
    drafts.current.delete(id);
    setVersion((current) => current + 1);
  }, []);
  // A save the question stopped waiting for (the limit) is still running: the next press shares it, for a holder that does not share its own save too.
  const inflight = useRef(new Map<string, Promise<boolean>>());
  const save = useCallback(() => {
    if (saving.current) return saving.current;
    const saved = (async (): Promise<SaveResult> => {
      const entries = [...drafts.current].map(([id, read]) => [id, read()] as const).filter(([, draft]) => draft.dirty);
      // A draft with no save of its own (a new entry with no category) is not saved here, and not dropped either: it stays held and the shell stays put.
      const kept = entries.filter(([, draft]) => !draft.save).map(([, draft]) => toHeld(draft));
      // All or nothing: saving an editor can close it and a draft beside it that cannot be saved with it, so while one is held nothing is saved.
      if (kept.length > 0) return { saved: false, failed: [], kept, late: [] };
      let failed: HeldDraft[] = [];
      const failedIds = new Set<string>();
      let tried = 0;
      for (const [id, draft] of entries) {
        if (!draft.save) continue;
        // A long run of instant saves, each clearing its editor, would nest React's updates past its limit; a macrotask now and then lets them settle.
        if (tried > 0 && tried % 25 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
        tried += 1;
        let request = inflight.current.get(id);
        if (!request) {
          request = draft.save().finally(() => inflight.current.delete(id));
          inflight.current.set(id, request);
        }
        if (!(await request)) {
          failed.push(toHeld(draft));
          failedIds.add(id);
        }
      }
      // What is held now that is not a save that failed was never asked about: a draft that became held while the saves ran (a late reply, a restored draft), and
      // one that was dirty again right after its own save. The editors need a moment to render what the saves cleared before they can be read.
      await new Promise<void>((resolve) => setTimeout(resolve, SETTLE_AFTER_SAVE_MS));
      const late = [...drafts.current]
        .filter(([id]) => !failedIds.has(id))
        .map(([, read]) => read())
        .filter((draft) => draft.dirty)
        .map(toHeld);
      // Asked after the settle: an editor's refusal is state, drawn a moment after its save answered.
      failed = failed.map((held, index) => ({
        ...held,
        why: drafts.current
          .get([...failedIds][index]!)?.()
          .whyNot?.(),
      }));
      return { saved: failed.length === 0, failed, kept, late };
    })();
    let gaveUp = false;
    const discardsBefore = discards.current;
    const run = withinSaveLimit(saved).finally(() => {
      saving.current = null;
    });
    // The question stopped waiting at the limit, so a save that fails after it has nobody to tell: the shell says so (#3446).
    run.catch((error: unknown) => {
      if (error instanceof SaveTimeout) gaveUp = true;
    });
    saved.then(
      (result) => {
        if (!gaveUp || discards.current !== discardsBefore) return;
        if (result.failed.length > 0) shell.current?.lateFailure?.({ failed: result.failed });
        else shell.current?.lateSuccess?.();
      },
      (error: unknown) => {
        // After Discard & continue the text is gone and the app has moved on: there is nothing left to be told about (#3446 R-4).
        if (gaveUp && discards.current === discardsBefore) shell.current?.lateFailure?.({ error });
      },
    );
    saving.current = run;
    return run;
  }, []);
  const asked = useCallback(() => {
    questionUp = true;
    for (const draft of dirtyNow()) draft.onAsk?.();
  }, [dirtyNow]);
  const stayed = useCallback(() => {
    questionUp = false;
    for (const draft of dirtyNow()) draft.onStay?.();
  }, [dirtyNow]);
  const saveStaying = useCallback((): StayingSaves => {
    const held = dirtyNow();
    return {
      saves: held.flatMap((draft) => (draft.saveStaying ? [draft.saveStaying()] : [])),
      notYet: held.filter((draft) => !draft.saveStaying).map((draft) => draft.notYet ?? `Not saved yet: ${draft.brief ?? draft.label}.`),
    };
  }, [dirtyNow]);
  const discard = useCallback((): DiscardResult => {
    discards.current += 1;
    const failed: HeldDraft[] = [];
    for (const draft of dirtyNow()) {
      try {
        draft.discard();
      } catch {
        failed.push(toHeld(draft));
      }
    }
    return { failed };
  }, [dirtyNow]);
  useEffect(() => () => void (questionUp = false), []);
  const setShell = useCallback((next: Shell | null) => {
    shell.current = next;
  }, []);
  const ask = useCallback((run: () => void, options?: AskOptions) => (shell.current ? shell.current.ask(run, options) : run()), []);
  const go = useCallback((to: string, state?: unknown, after?: () => void) => {
    if (!shell.current) return false;
    shell.current.go(to, state, after);
    return true;
  }, []);
  const value = useMemo(
    () => ({ ...kept, heldNow, join, leave, save, saveStaying, asked, stayed, discard, setShell, ask, go, version }),
    [version, kept, heldNow, join, leave, save, saveStaying, asked, stayed, discard, setShell, ask, go],
  );
  return <DraftsContext.Provider value={value}>{children}</DraftsContext.Provider>;
}

/** Whether the leave question is on screen, for a failed save that would otherwise ask over it (`saveOrAsk`). */
let questionUp = false;
export const leaveQuestionOpen = (): boolean => questionUp;

/**
 * Joins the registry while mounted. A holder rendered outside the provider (a unit test of one editor) holds nothing from the shell's side.
 * The latest `draft` is always the one the shell saves or discards, so the editor does not memoize its handlers.
 */
export function useUnsavedDraft(id: string, draft: UnsavedDraft): void {
  const registry = useContext(DraftsContext);
  const latest = useRef(draft);
  latest.current = draft;
  const join = registry?.join;
  const leave = registry?.leave;
  const { dirty, label, brief, kind } = draft;
  const saveable = draft.save !== undefined;
  // Two editors of one kind may be mounted at once (two findings' note boxes), so the registry's key is the editor's own as well as its name.
  const own = useId();
  const key = `${id}:${own}`;
  useEffect(() => {
    if (!join) return;
    join(key, () => ({
      ...latest.current,
      save: latest.current.save ? () => latest.current.save?.() ?? Promise.resolve(false) : undefined,
      onAsk: () => latest.current.onAsk?.(),
      onStay: () => latest.current.onStay?.(),
      saveStaying: latest.current.saveStaying ? () => latest.current.saveStaying?.() ?? Promise.reject(new Error('The form closed.')) : undefined,
      discard: () => latest.current.discard(),
    }));
    // `many` is a function the editor makes anew on every render: it is read through `latest`, and is not a reason to join again.
  }, [join, key, dirty, label, brief, kind, saveable]);
  useEffect(() => {
    if (!leave) return;
    return () => leave(key);
  }, [leave, key]);
}

/** For the app shell: what is held now, the one Save and the one Discard that reach every holder, and the hooks it plugs its guarded moves into. */
export function useUnsavedDrafts(): Pick<Registry, keyof Kept | 'go' | 'heldNow' | 'save' | 'saveStaying' | 'asked' | 'stayed' | 'discard' | 'setShell'> {
  const registry = useContext(DraftsContext);
  return useMemo(
    () =>
      registry ?? {
        ...keptStore(() => {}),
        go: () => false,
        heldNow: () => [],
        save: async () => ({ saved: true, failed: [], kept: [], late: [] }),
        asked: () => {},
        stayed: () => {},
        saveStaying: () => ({ saves: [], notYet: [] }),
        discard: () => ({ failed: [] }),
        setShell: () => {},
      },
    [registry],
  );
}

/** Wraps a change inside a page that would drop an editor's draft (another category, another entry, Close): `run` goes ahead at once, or after the question. */
export function useGuardedAction(): (run: () => void, options?: AskOptions) => void {
  return useContext(DraftsContext)?.ask ?? ((run) => run());
}

/** The router's `navigate` for a link that leaves the page: it takes the shell's guarded move, so the unsaved question and the Booth's leave question apply. */
export function useGuardedNavigate(): (to: string, options?: NavigateOptions & { after?: () => void }) => void {
  const go = useContext(DraftsContext)?.go;
  const navigate = useNavigate();
  return useCallback(
    (to, options) => {
      if (go?.(to, options?.state, options?.after)) return;
      navigate(to, options);
      options?.after?.();
    },
    [go, navigate],
  );
}

/**
 * The router's `Link` for a link that leaves the page: a real anchor (so the address shows, and a middle click or Ctrl+click opens it as usual), whose plain
 * click takes the shell's guarded move. `onNavigate` is the caller's side effect of the move (closing a panel): it runs only when the move goes ahead. A router `Link` navigates on its own and skips the question (#3446 B3).
 */
export function GuardedLink({
  to,
  onClick,
  onNavigate,
  children,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { to: string; onNavigate?: () => void }) {
  const href = useHref(to);
  const go = useGuardedNavigate();
  return (
    <a
      {...rest}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || rest.target === '_blank') return;
        // The browser opens a new tab or window for Ctrl, Shift and, on a Mac, Cmd: the page and its drafts stay where they are. Alt downloads. Any other modified
        // click (Meta off a Mac) would load the address in this tab and drop what is typed with no question, so it is a plain click.
        if (event.ctrlKey || event.shiftKey || event.altKey || (event.metaKey && isMac())) return;
        event.preventDefault();
        go(to, { after: onNavigate });
      }}
    >
      {children}
    </a>
  );
}

const isMac = (): boolean => typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
