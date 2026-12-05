import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { COMMAND_CATALOG, type CommandDescriptor, type CommandId } from './commands.catalog';
import { serializeGesture, type Gesture } from './gestures';
import type { GestureEvent, InputSource } from './InputSource';
import { createKeyboardSource } from './KeyboardSource';
import { defaultKeymap, type Keymap } from './keymap';
import { SCOPE_PRIORITY, type Scope } from './scopes';
import { EDITABLE, isGuardedTarget, keyLayerOpen, OWNS_KEYS, ownsKeysByRole } from './targets';

const KEY_ROLE_TARGET = ownsKeysByRole;

export type CommandHandlerEvent = { target: EventTarget | null };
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
 *    reacts to it) but the handler does not run. A suppressed press posts "Not while recording." to a status
 *    region instead (docs/architecture/studio-shell-and-registries.md), so a narrator who cannot see the screen still gets feedback.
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

  // A screen reader does not re-announce a live region whose text is unchanged, so two suppressed presses in a row
  // need two different strings to both be heard. Toggling a trailing zero-width space keeps the announced words the
  // same while still changing the DOM text each time.
  const [announcement, setAnnouncement] = useState('');
  const announcementParity = useRef(false);
  const announceSuppressed = useCallback(() => {
    announcementParity.current = !announcementParity.current;
    setAnnouncement(`Not while recording.${announcementParity.current ? '​' : ''}`);
  }, []);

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
        if (!active.has(scope)) continue;
        // As the ordinary pass: the first scope with a command registered for the gesture decides, so a row of a higher scope (a dialog's) is never skipped to reach the Booth's.
        const command = commandsForGesture(catalogRef.current, keymapRef.current, scope, event.gesture).find((row) => handlers.current.has(row.id));
        if (!command) continue;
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

    return activeSource.subscribe((event: GestureEvent) => {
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
        !KEY_ROLE_TARGET(event.target) &&
        !BUTTON_KEYS.includes(event.gesture.code);
      // A control left in a popup that has begun to close keeps Space and Enter (a button there would press) but no other key: it is going, and the key is the page's (#3906, #3931).
      const guarded = isGuardedTarget(event.target) && !(event.context?.targetClosing && !BUTTON_KEYS.includes(event.gesture.code));
      // A row that reaches past every layer (`throughLayers`: F6 to the toasts) is not a key a menu or a list uses, so it runs from one; a text field still keeps it (#4253).
      const typing = event.target instanceof Element && (event.target.closest(EDITABLE) !== null || TYPED_ROLES.has(event.target.getAttribute('role') ?? ''));
      const reachesPast =
        !typing &&
        commandsForGesture(catalogRef.current, keymapRef.current, 'global', event.gesture).some((row) => row.throughLayers && handlers.current.has(row.id));
      if (event.gesture.modifiers.length === 0 && guarded && !onlyButton && !reachesPast) return;
      // A key a button's own list already used (the Story Bible's rows walk with the arrows) is not also the page's.
      if (event.gesture.modifiers.length === 0 && guarded && event.consumed?.()) return;

      // A popup that owns the keyboard (a popover, a menu, a dialog) is on top of the page: a key meant for it, a foot pedal's Space
      // included, must never reach the page behind it. Only a command of the `dialog` scope, or one with Ctrl, Alt or Meta held, still runs.
      const behindLayer = (event.context?.layerOpen ?? keyLayerOpen()) && !event.gesture.modifiers.some((modifier) => modifier !== 'Shift');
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
        // A held key runs only a command that steps through text; any other is press-only, so its repeats are left alone as they always were.
        // A repeat of a Ctrl, Alt or Meta chord still stops the webview's own action (Ctrl+S would otherwise save the page on every repeat).
        if (event.repeat && !command.repeats) {
          if (event.gesture.modifiers.some((modifier) => modifier !== 'Shift')) event.preventDefault();
          return;
        }
        // A text field's own gesture (its undo): the field answers it, so nothing is consumed and nothing runs.
        if (command.fieldsKeep && event.target instanceof Element && event.target.closest(EDITABLE)) return;
        const handler = handlers.current.get(command.id)!;
        event.preventDefault();
        if (command.noisy && isRecordingRef.current()) {
          announceSuppressed();
        } else {
          handler({ target: event.target });
        }
        return;
      }
    });
  }, [source, announceSuppressed]);

  const registry = useMemo<Registry>(() => ({ register, catalog }), [register, catalog]);
  return (
    <ScopeStackContext.Provider value={push}>
      <RegistryContext.Provider value={registry}>{children}</RegistryContext.Provider>
      {/* No role="status": the app already has one status region (Toast.tsx's ToastRegion), and a second would make
          getByRole('status') ambiguous everywhere. Plain aria-live is enough to be announced.
          Not the `sr-only` class: it is `position: absolute`, and this router sits outside the app shell's own
          positioned containers (it wraps <App> as a sibling, not a descendant), so an absolutely positioned child
          here has no ancestor to be absolute against but <body> - exactly the escaped-containing-block problem the
          visual suite's findEscapedAbsolutes check exists to catch. `fixed`
          hides it the same way (clipped to nothing, off in a corner) without being `absolute`. */}
      <div
        aria-live="polite"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: 1,
          height: 1,
          margin: -1,
          padding: 0,
          overflow: 'hidden',
          clip: 'rect(0,0,0,0)',
          whiteSpace: 'nowrap',
          border: 0,
        }}
      >
        {announcement}
      </div>
    </ScopeStackContext.Provider>
  );
}
