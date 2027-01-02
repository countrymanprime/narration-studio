import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { sayNothingPlays } from '../playback/appAudio';
import { COMMAND_CATALOG, type CommandDescriptor, type CommandId } from './commands.catalog';
import { serializeGesture, type Gesture } from './gestures';
import { withoutHeldAlt } from './heldAlt';
import type { GestureEvent, InputSource } from './InputSource';
import { createKeyboardSource } from './KeyboardSource';
import { defaultKeymap, type Keymap } from './keymap';
import { SCOPE_PRIORITY, type Scope } from './scopes';
import {
  EDITABLE,
  fieldKeepsUndo,
  isGuardedTarget,
  isSlider,
  SLIDER_KEYS,
  keyLayerOpen,
  modalLayerOpen,
  OWNS_KEYS,
  ownsKeysByRole,
  watchTyping,
} from './targets';

const KEY_ROLE_TARGET = ownsKeysByRole;

export type CommandHandlerEvent = {
  target: EventTarget | null;
  /** The keyboard key whose press ran the command, by its `code`: that key is down now, and its `keyup` is still to come. Absent for a pedal, a controller or the jump menu. */
  key?: string;
};
type CommandHandler = (event: CommandHandlerEvent) => void;

/** What a command whose row says `beatsFocus` answers for a gesture before any control has acted on it: it takes the key (and runs), or leaves it to the page. */
/** `take`: the command runs and the gesture is taken. `swallow`: the gesture is taken and nothing runs (a question keeps the key, and the focused control behind it must not act on it). */
export type CommandClaim = 'take' | 'swallow' | null;
/** What a claim is asked about. */
export type ClaimEvent = {
  target: EventTarget | null;
  code: string;
  repeat: boolean;
  types?: boolean;
  /** The gesture has a modifier (Ctrl, Alt, Shift or Meta): a bound Alt+Enter or Ctrl+Alt+Space is not the plain key that presses a button. */
  modified?: boolean;
};
export type CommandClaims = (event: ClaimEvent) => CommandClaim;

/** The keys a focused button presses (Space, Enter, the numpad's Enter) and nothing else: Escape, B or an arrow pressed with focus on a toolbar button still reach the page. */
const BUTTON_KEYS = ['Space', 'Enter', 'NumpadEnter'];

type Registry = {
  register(id: CommandId, handler: CommandHandler, claims?: CommandClaims): () => void;
  catalog: readonly CommandDescriptor[];
  /** Runs what is registered for a command, as its key would: a page's button for a command another part of the app handles. */
  run(id: CommandId): void;
  /** Whether something mounted runs the command now: one offered only for a while (a pickup session) is registered only then. */
  has(id: CommandId): boolean;
};
const RegistryContext = createContext<Registry | undefined>(undefined);

/** `useCommand.ts`'s access to the router it is mounted under. Not for features: they call `useCommand`. */
export function useCommandRegistry(): Registry {
  const registry = useContext(RegistryContext);
  if (!registry) throw new Error('useCommand() called outside a <CommandRouter>.');
  return registry;
}

type PushScope = (kind: Scope) => () => void;
const ScopeStackContext = createContext<PushScope | undefined>(undefined);

/**
 * Which scopes are active for the current stack of mounted `CommandScope` boundaries (docs/architecture/studio-shell-and-registries.md
 * decision 4). `dialog`, `booth` and `page` are the three ways a screen can claim the surface, and a screen
 * claims at most one of them: `booth` is the Booth page, a dialog can sit on top of it, and either way it takes the surface from `page` the same way `dialog` does
 * (`scopes.ts` explains why `page` and `booth` must stay mutually exclusive here for the default catalog to have
 * zero conflicts). `global` is active except behind a dialog, matching `App.tsx`'s modal-open rule today.
 */
export function activeScopes(stack: readonly Scope[]): ReadonlySet<Scope> {
  const dialogOpen = stack.includes('dialog');
  const boothOpen = stack.includes('booth');
  const pageOpen = stack.includes('page') && !dialogOpen && !boothOpen;
  const active = new Set<Scope>();
  if (dialogOpen) active.add('dialog');
  if (boothOpen) active.add('booth');
  if (pageOpen) active.add('page');
  if (!dialogOpen) active.add('global');
  return active;
}

/**
 * Marks a mounted boundary as one of the router's scopes: the Booth page wraps its content in
 * `<CommandScope kind="booth">`, a dialog's own content in `kind="dialog"`, and so on.
 */
export function CommandScope({ kind, children }: { kind: Scope; children: ReactNode }) {
  const push = useContext(ScopeStackContext);
  useEffect(() => (push ? push(kind) : undefined), [push, kind]);
  if (!push) throw new Error('<CommandScope> used outside a <CommandRouter>.');
  return <>{children}</>;
}

function commandsForGesture(catalog: readonly CommandDescriptor[], keymap: Keymap, scope: Scope, gesture: Gesture): CommandDescriptor[] {
  const wanted = serializeGesture(gesture);
  return catalog.filter((command) => command.scope === scope && (keymap[command.id] ?? []).some((bound) => serializeGesture(bound) === wanted));
}

export type CommandRouterProps = {
  children: ReactNode;
  /** Defaults to `KeyboardSource` on `document`; a test passes a fake `InputSource` instead. */
  source?: InputSource;
  /** Defaults to the built-in catalog; a test passes a smaller one. */
  catalog?: readonly CommandDescriptor[];
  /** Defaults to the platform default keymap; a test passes a fixed one so it does not depend on `navigator`. */
  keymap?: Keymap;
  /** While this returns true, a `noisy` command's handler does not run (docs/architecture/studio-shell-and-registries.md). Defaults to never recording. */
  isRecording?: () => boolean;
};

/**
 * Mounted once at the root (`main.tsx`), replacing the hand-written `keydown` listeners. Per gesture:
 * 1. Resolves the active scopes from the mounted `CommandScope` boundaries (`activeScopes` above).
 * 2. For a gesture with no modifier held, applies the target guard (`targets.ts`) - a field or widget that owns the
 *    key keeps it, whatever scope is active.
 * 3. Looks up the keymap in scope-priority order (`SCOPE_PRIORITY`) and takes the first command bound to the
 *    gesture in an active scope that has a handler registered. Two rows share a gesture only where one `shadows` the
 *    other, so off the shadowing row's page the gesture falls through to the shadowed row.
 * 4. If a `noisy` command is found while `isRecording()` is true, the gesture is still consumed (so nothing else
 *    reacts to it) but the handler does not run. A suppressed press says that the DAW records and nothing plays, in a toast
 *    (docs/architecture/studio-shell-and-registries.md), seen on screen and read out, so it never looks like a dead key.
 * 5. A gesture no command takes, and one whose catalog rows have nothing registered yet, are left untouched.
 *
 * Before all of that, a command whose catalogue row says `beatsFocus` (the Booth's take keys) may claim the gesture while it is still in the document's capture phase, ahead of the control that has
 * focus (`claim` below, `takeKeys.ts`): a key that starts or stops a take is the take's, whatever is focused or open.
 */
/** Roles that take typed text: a plain key there is the text's. */
const TYPED_ROLES = new Set(['textbox', 'searchbox', 'combobox']);

export function CommandRouter({ children, source, catalog = COMMAND_CATALOG, keymap, isRecording = () => false }: CommandRouterProps) {
  const resolvedKeymap = useMemo(() => keymap ?? defaultKeymap(catalog), [keymap, catalog]);
  const catalogRef = useRef(catalog);
  const keymapRef = useRef(resolvedKeymap);
  const isRecordingRef = useRef(isRecording);
  catalogRef.current = catalog;
  keymapRef.current = resolvedKeymap;
  isRecordingRef.current = isRecording;

  const handlers = useRef(new Map<CommandId, CommandHandler>());
  const claimers = useRef(new Map<CommandId, CommandClaims>());
  const scopeStack = useRef<Scope[]>([]);

  const register = useCallback<Registry['register']>((id, handler, claims) => {
    handlers.current.set(id, handler);
    if (claims) claimers.current.set(id, claims);
    else claimers.current.delete(id);
    return () => {
      if (handlers.current.get(id) !== handler) return;
      handlers.current.delete(id);
      claimers.current.delete(id);
    };
  }, []);

  const push = useCallback<PushScope>((kind) => {
    scopeStack.current = [...scopeStack.current, kind];
    return () => {
      const index = scopeStack.current.indexOf(kind);
      if (index !== -1) scopeStack.current = [...scopeStack.current.slice(0, index), ...scopeStack.current.slice(index + 1)];
    };
  }, []);

  useEffect(() => {
    const activeSource = source ?? createKeyboardSource();
    // The claim pass (`takeKeys.ts`): a command whose row says `beatsFocus` is asked, before anything else, whether it takes the gesture; a control that is focused, open or leaving
    // does not get to act on it first. Answers whether the gesture was claimed (taken), so the ordinary pass below must not see it.
    const claim = (event: GestureEvent): boolean => {
      const active = activeScopes(scopeStack.current);
      for (const scope of SCOPE_PRIORITY) {
        if (!active.has(scope) && scope !== 'global') continue;
        // As the ordinary pass: the first scope with a command registered for the gesture decides, so a row of a higher scope (a dialog's) is never skipped to reach the Booth's.
        const command = commandsForGesture(catalogRef.current, keymapRef.current, scope, event.gesture).find((row) => handlers.current.has(row.id));
        if (!command) continue;
        if (!active.has(scope) && !command.throughLayers) continue;
        if (!command.beatsFocus || !claimers.current.has(command.id)) return false;
        const verdict = claimers.current.get(command.id)!({
          target: event.target,
          code: event.gesture.code,
          repeat: event.repeat ?? false,
          modified: event.gesture.modifiers.length > 0,
          ...(event.types === undefined ? {} : { types: event.types }),
        });
        if (!verdict) return false;
        event.stop?.();
        event.preventDefault();
        // A held key never starts or stops a take again: it is taken so the focused control does not act on it either (#4200).
        if (!event.repeat && verdict === 'take') handlers.current.get(command.id)!({ target: event.target });
        return true;
      }
      return false;
    };

    watchTyping();
    return activeSource.subscribe((pressed: GestureEvent) => {
      // While the keys are shown by a held Alt, a shown key is looked up without it (`heldAlt.ts`).
      const event = { ...pressed, gesture: withoutHeldAlt(pressed.gesture) };
      // The capture phase of a keyboard gesture is only for the claim pass; the same key is delivered again in the bubble phase if nothing took it.
      if (event.early) {
        claim(event);
        return;
      }
      // A gesture from a device that is not the keyboard (a MIDI or HID pedal) has no control that holds focus and no capture phase: it is claimed here, ahead of an open popup.
      if (!event.consumed && claim(event)) return;
      // A focused button owns Space, Enter and the numpad's Enter (they press it) and nothing else: Escape, B or an arrow pressed with focus on a toolbar button still
      // reach the page. Fields and widgets keep every plain key.
      const onlyButton =
        event.target instanceof Element &&
        !event.target.closest(EDITABLE) &&
        !event.target.closest(OWNS_KEYS) &&
        !(KEY_ROLE_TARGET(event.target) && !isSlider(event.target)) &&
        !BUTTON_KEYS.includes(event.gesture.code);
      // A control left in a popup that has begun to close keeps Space and Enter (a button there would press) but no other key: it is going, and the key is the page's (#3906, #3931).
      const ownedByTarget = isGuardedTarget(event.target, event.gesture.code) && !(event.context?.targetClosing && !BUTTON_KEYS.includes(event.gesture.code));
      // Pressing a tab that is already chosen does nothing, so Space and Enter on one are the page's (#5211, #4339).
      const chosenTab =
        event.target instanceof Element && event.target.matches('[role="tab"][aria-selected="true"]') && BUTTON_KEYS.includes(event.gesture.code);
      const guarded = ownedByTarget && !chosenTab;
      // A row that reaches past every layer (`throughLayers`: F6 to the toasts) is not a key a menu or a list uses, so it runs from one; a text field still keeps it (#4253).
      const typing = event.target instanceof Element && (event.target.closest(EDITABLE) !== null || TYPED_ROLES.has(event.target.getAttribute('role') ?? ''));
      const reachesPast =
        !typing &&
        commandsForGesture(catalogRef.current, keymapRef.current, 'global', event.gesture).some((row) => row.throughLayers && handlers.current.has(row.id));
      // Escape only: rebound to a letter, the key is the field's text again.
      const leavesFields =
        event.gesture.code === 'Escape' &&
        commandsForGesture(catalogRef.current, keymapRef.current, 'page', event.gesture).some((row) => row.fromFields && handlers.current.has(row.id));
      if (event.gesture.modifiers.length === 0 && guarded && !onlyButton && !reachesPast && !leavesFields) return;
      // A key a button's own list already used (the Story Bible's rows walk with the arrows) is not also the page's; nor one a slider answered itself,
      // a key it does not usually use or an arrow with Shift.
      if (event.gesture.modifiers.every((modifier) => modifier === 'Shift') && (guarded || isSlider(event.target)) && event.consumed?.()) return;
      if (isSlider(event.target) && SLIDER_KEYS.has(event.gesture.code) && event.gesture.modifiers.every((modifier) => modifier === 'Shift')) return;

      // A popup that owns the keyboard (a popover, a menu, a dialog) is on top of the page: a key meant for it, a foot pedal's Space
      // included, must never reach the page behind it. Only a command of the `dialog` scope, or one with Ctrl, Alt or Meta held, still runs; of
      // those, a page's own command does not run behind a dialog or a question, only beside a menu or a popover (#4995).
      const layerOpen = event.context?.layerOpen ?? keyLayerOpen();
      const behindLayer = layerOpen && !event.gesture.modifiers.some((modifier) => modifier !== 'Shift');
      const behindQuestion = layerOpen && !behindLayer && modalLayerOpen();
      const active = activeScopes(scopeStack.current);
      for (const scope of SCOPE_PRIORITY) {
        // A `global` row that reaches past every layer (`throughLayers`) runs while a dialog scope shuts the other global rows off.
        if (!active.has(scope) && scope !== 'global') continue;
        // A row with nothing registered (its page isn't mounted) is skipped; with none registered at all the gesture is left alone.
        const command = commandsForGesture(catalogRef.current, keymapRef.current, scope, event.gesture).find((row) => handlers.current.has(row.id));
        if (!command) continue;
        if (!active.has(scope) && !command.throughLayers) continue;
        // Behind a popup only a `dialog` row runs, or one that reaches past every layer (`throughLayers`: F6 to the toasts).
        if (behindLayer && scope !== 'dialog' && !command.throughLayers) continue;
        if (behindQuestion && scope === 'page' && !command.throughLayers) continue;
        // A held key runs only a command that steps through text; any other is press-only, so its repeats are left alone as they always were.
        // A repeat of a Ctrl, Alt or Meta chord still stops the webview's own action (Ctrl+S would otherwise save the page on every repeat).
        if (event.repeat && !command.repeats) {
          // As pressed: a held Alt+Home was looked up without its Alt, and its repeat must still not reach the webview.
          if (pressed.gesture.modifiers.some((modifier) => modifier !== 'Shift')) event.preventDefault();
          return;
        }
        // A text field's own gesture (its undo): the field answers it, so nothing is consumed and nothing runs.
        if (
          command.fieldsKeep &&
          (command.fieldsKeep === 'typing' ? fieldKeepsUndo(event.target) : event.target instanceof Element && event.target.closest(EDITABLE))
        )
          return;
        const handler = handlers.current.get(command.id)!;
        event.preventDefault();
        if (command.noisy && isRecordingRef.current()) {
          // Every noisy command plays something: its key says what its button would, on screen and read out (#4477).
          sayNothingPlays();
        } else {
          handler({ target: event.target, ...(event.gesture.source === 'keyboard' ? { key: event.gesture.code } : {}) });
        }
        return;
      }
    });
  }, [source]);

  const run = useCallback<Registry['run']>((id) => handlers.current.get(id)?.({ target: null }), []);
  const has = useCallback<Registry['has']>((id) => handlers.current.has(id), []);
  const registry = useMemo<Registry>(() => ({ register, catalog, run, has }), [register, catalog, run, has]);
  return (
    <ScopeStackContext.Provider value={push}>
      <RegistryContext.Provider value={registry}>{children}</RegistryContext.Provider>
    </ScopeStackContext.Provider>
  );
}
