import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { plural, pluralWord } from '../../plural';
import { describeApiError } from '../../api/errorMessage';
import { useApi } from '../../api/ApiContext';
import { useOverlay } from '../../overlay/OverlayProvider';
import { scrollerOf } from '../../hooks/rowWindow';
import type { ScopedSettingField } from '../../types';
import { Button } from '../primitives/Button';
import { ConfirmDialog } from '../primitives/ConfirmDialog';
import { HelpButton } from '../primitives/HelpButton';
import { IconButton } from '../primitives/IconButton';
import { InsetCard } from '../primitives/InsetCard';
import { Kbd } from '../primitives/Kbd';
import { SectionLabel } from '../primitives/SectionLabel';
import { StatusBadge } from '../primitives/StatusBadge';
import { type Notify, retryAction, TOAST_ACTION_MS } from '../primitives/Toast';
import type { CommandDescriptor, CommandId } from '../../input/commands.catalog';
import { serializeGesture, type Gesture } from '../../input/gestures';
import { gestureKeys } from '../../input/hints';
import { addKey, describeChange, has, holdersOf, isWindowsKey, keyName, listOf, removeKey, setKeys } from '../../input/keymapEdits';
import { bindingsFromKeymap, defaultKeymap, type Keymap } from '../../input/keymap';
import { type Scope } from '../../input/scopes';
import { allCommands, commandsFor } from '../../input/surfaces';
import { isRecorderFocus, GESTURE_OPENER_ATTRIBUTE, GESTURE_RECORDER_ATTRIBUTE, useGestureCapture } from '../../input/useGestureCapture';
import { refreshUserKeymap, useUserKeymap } from '../../input/useUserKeymap';
import { useRowRemoval } from '../../hooks/useRowRemoval';
import { ECHO_WINDOW_MS } from '../primitives/echoGuard';

// Grouping and copy mirror the "?" sheet (ShortcutSheet.tsx), which lists the same catalogue rows by the same scopes; the
// display order (Global, Page, Booth, Dialog) and the "applies where" subtitle text follow it.
const SCOPE_ORDER: readonly Scope[] = ['global', 'page', 'booth', 'dialog'];
const SCOPE_LABEL: Record<Scope, string> = { global: 'Global', page: 'Page', booth: 'Booth', dialog: 'Dialog' };
const SCOPE_APPLIES: Record<Scope, string> = {
  global: 'anywhere, except while a dialog is open',
  page: 'the page that has the command, not the Booth or a dialog',
  booth: 'the Booth and its companion panel',
  dialog: 'while a dialog is open',
};
// What a group's heading says is not enough for: the Booth's take keys beat a popup and a focused control (the "?" beside its heading).
const SCOPE_NOTE: Partial<Record<Scope, string>> = {
  booth:
    'The take keys (Record / Stop and the mode switch) win over a popup that is open and over a control that has focus, except that an open menu or list keeps Enter and Num Enter to choose in it, and except in a question or dialog that keeps them (Roll again, Check recordings, the jump menu), in a text box (Space types) and in "Stop recording?" (Enter, Num Enter and Space press a focused button).',
};
// What a narrator types for these rows besides their name (the same words the Shortcuts row has in Settings search): the take key is a pedal's and a footswitch's too.
const SEARCH_TERMS: Partial<Record<CommandId, string[]>> = {
  'reading.toggle': ['take key', 'pedal', 'footswitch', 'foot switch', 'F8', 'record', 'stop', 'start', 'space'],
  'booth.mode.switch': ['take key', 'pedal', 'footswitch', 'cold read'],
};
// The same phrase used mid-sentence ("No other command uses it ...").
const SCOPE_ACTIVE: Record<Scope, string> = {
  global: 'anywhere',
  page: "on this command's page",
  booth: 'where reading happens',
  dialog: 'in this dialog',
};

function groupByScope(catalog: readonly CommandDescriptor[]): Partial<Record<Scope, CommandDescriptor[]>> {
  const groups: Partial<Record<Scope, CommandDescriptor[]>> = {};
  for (const command of catalog) (groups[command.scope] ??= []).push(command);
  return groups;
}

function isChanged(keymap: Keymap, defaults: Keymap, commandId: CommandId): boolean {
  const current = (keymap[commandId] ?? []).map(serializeGesture).sort();
  const base = (defaults[commandId] ?? []).map(serializeGesture).sort();
  return current.length !== base.length || current.some((value, index) => value !== base[index]);
}

// The "Changed" badge is THE pill's warn
// outline (StatusBadge), the dark sets' "CHANGED".

// One topic for every message this page raises, so a new one replaces the last: an Undo only ever undoes the latest change.
const TOPIC = 'shortcuts';

// With `onRemove`, each key has its own remove button (#4421): one key can go and the others stay.
function GestureChips({ gestures, onRemove, busy }: { gestures: Gesture[]; onRemove?: (gesture: Gesture) => void; busy?: boolean }) {
  const removal = useRowRemoval<HTMLSpanElement>();
  if (gestures.length === 0) {
    return (
      <span className="text-[0.8rem]" style={{ color: 'var(--text-muted)' }}>
        No key
      </span>
    );
  }
  // In the recorder the keys wrap in the same row as the word "now" before them, so that word never sits on a line alone.
  return (
    <span ref={removal.ref} className={onRemove ? 'contents' : 'flex flex-wrap items-center gap-2'}>
      {gestures.map((gesture) => (
        <span key={keyName(gesture)} className="inline-flex items-center gap-1">
          <Kbd keys={gestureKeys(gesture)} />
          {onRemove && (
            <IconButton
              action="remove"
              size="sm"
              label={`Remove ${keyName(gesture)}`}
              disabledReason={busy ? 'Saving the shortcut' : ''}
              data-row-remove
              onClick={(event) => removal.remove(event, () => onRemove(gesture))}
            />
          )}
        </span>
      ))}
    </span>
  );
}
type RecorderProps = {
  command: CommandDescriptor;
  currentGestures: Gesture[];
  scope: Scope;
  catalog: readonly CommandDescriptor[];
  keymap: Keymap;
  busy: boolean;
  /** The row is being put back to its default and another command holds a key of it: the clash is shown before anything moves. */
  resetClash?: Gesture;
  defaultKeys: Gesture[];
  onCancel: () => void;
  onSave: (next: Keymap) => void;
  onRemove: (gesture: Gesture) => void;
  onResetOne: () => void;
  onResetAnyway: () => void;
};

// The recorder opens inline under its row, not in a dialog: waiting, then a pressed key that is free, the command's own, or
// another's. One live region holds the status line and what the buttons would take away, so a screen reader hears the result
// of a press once, without moving focus.
function Recorder({
  command,
  currentGestures,
  scope,
  catalog,
  keymap,
  busy,
  resetClash,
  defaultKeys,
  onCancel,
  onSave,
  onRemove,
  onResetOne,
  onResetAnyway,
}: RecorderProps) {
  const [captured, setCaptured] = useState<Gesture | undefined>(resetClash);
  // False once another key is pressed or asked for: the reset is off and this is the ordinary recorder again.
  const [resetting, setResetting] = useState(resetClash !== undefined);
  const capture = useCallback((gesture: Gesture | undefined) => {
    setResetting(false);
    setCaptured(gesture);
  }, []);
  // The question before a key is taken from another command; nothing is recorded while it is open.
  const [asking, setAsking] = useState<{ title: string; body: string; confirmLabel: string; confirm: () => void }>();
  useGestureCapture(!busy && !asking, capture, onCancel);
  // A live region that is inserted already filled is often not announced, so the prompt goes in once it exists.
  const [announcing, setAnnouncing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setAnnouncing(true);
    // A recorder that replaced another took the focused button with it.
    if (document.activeElement === document.body) box.current?.focus({ preventScroll: true });
  }, []);
  // After the prompt is in, and again as the box grows with what was pressed or its keys change.
  useEffect(() => {
    if (announcing) box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [announcing, captured, currentGestures.length]);

  const others = captured ? holdersOf(catalog, keymap, command.id, captured) : [];
  // A row Settings does not list (a sheet-only row such as "Press the focused control") describes what the page does with the key: it is not a binding, so the key cannot be taken from it. Any one of them
  // among the rows that hold the key makes the key not takeable, and it is the one the status names.
  const fixedRow = others.find((entry) => !entry.surfaces?.includes('settings'));
  const fixed = fixedRow !== undefined;
  const conflictCommand = fixedRow ?? others[0];
  const conflict = conflictCommand !== undefined;
  const windows = captured !== undefined && isWindowsKey(captured);
  // The key is the row's own already (Space on "Record or stop"): there is nothing to add.
  const held = captured !== undefined && !conflict && has(currentGestures, captured);

  // A new key swaps the buttons, and saving turns them off. Where that took the focused one, the box takes the focus, so
  // Tab still goes on to its buttons and Enter and Space are recorded again.
  const shown = useRef({ captured, conflict, busy, count: currentGestures.length });
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { captured, conflict, busy, count: currentGestures.length };
    const swapped = before.captured !== captured || before.conflict !== conflict || before.count !== currentGestures.length || (before.busy && !busy);
    if (swapped && document.activeElement === document.body) box.current?.focus({ preventScroll: true });
  }, [captured, conflict, busy, currentGestures.length]);

  // A command of another scope may use the key too (Editing's Space): that is no clash, and the line says so.
  const elsewhere = captured
    ? catalog.filter(
        (entry) =>
          entry.id !== command.id &&
          !others.includes(entry) &&
          (keymap[entry.id] ?? []).some((gesture) => serializeGesture(gesture) === serializeGesture(captured)),
      )
    : [];
  const alsoUsedBy =
    elsewhere.length > 0
      ? ` Also used by "${elsewhere[0].label}" (${SCOPE_LABEL[elsewhere[0].scope]})${elsewhere.length > 1 ? ` and ${plural(elsewhere.length - 1, 'other command')}` : ''}; they never run together.`
      : '';

  const status = !captured
    ? `Press a key or a pedal for "${command.label}"…`
    : windows
      ? `Windows uses ${keyName(captured)}.`
      : conflictCommand
        ? `${keyName(captured)} already runs "${conflictCommand.label}".`
        : held
          ? `"${command.label}" already has ${keyName(captured)}.`
          : `${keyName(captured)} pressed. No other command uses it ${SCOPE_ACTIVE[scope]}.`;

  // What "Replace all keys" takes from this command, named before it is pressed.
  const replaced = captured ? currentGestures.filter((gesture) => serializeGesture(gesture) !== serializeGesture(captured)) : [];
  const emptied = others.filter((entry) => (keymap[entry.id] ?? []).length <= 1);
  const names = (entries: readonly CommandDescriptor[]) => listOf(entries.map((entry) => `"${entry.label}"`));
  // How a sentence that takes keys from `holders` ends: the ones it leaves with no key are named.
  const leaves = (holders: readonly CommandDescriptor[], bare: readonly CommandDescriptor[]) => {
    if (bare.length === 0) return '.';
    const left = pluralWord(bare.length, 'is then left with no key.', 'are then left with no key.');
    return bare.length === holders.length ? `, which ${left}` : `. ${names(bare)} ${left}`;
  };
  const takes = captured && conflict && !fixed && !windows ? `Move it here takes it from ${names(others)}${leaves(others, emptied)}` : '';
  const removes = captured && !held && !windows && !fixed && replaced.length > 0 ? `Replace all keys removes ${listOf(replaced.map(keyName))}.` : '';
  // Putting the row back takes every default key, so everything it would change is named, not only the first clash.
  const resetSays = (() => {
    if (!resetting || !conflict) return '';
    const after = setKeys(catalog, keymap, command.id, defaultKeys);
    const taken = catalog
      .filter((entry) => entry.id !== command.id)
      .map((entry) => ({ entry, keys: (keymap[entry.id] ?? []).filter((gesture) => !has(after[entry.id] ?? [], gesture)) }))
      .filter(({ keys }) => keys.length > 0);
    const holders = taken.map(({ entry }) => entry);
    const from = listOf(taken.map(({ entry, keys }) => `${listOf(keys.map(keyName))} from "${entry.label}"`));
    const own = currentGestures.filter((gesture) => !has(defaultKeys, gesture));
    const dropped = own.length > 0 ? ` Replace also removes ${listOf(own.map(keyName))}.` : '';
    return `Replace takes ${from}${leaves(
      holders,
      holders.filter((entry) => (after[entry.id] ?? []).length === 0),
    )}${dropped}`;
  })();

  const off = !captured
    ? 'Press a key or a pedal first'
    : windows
      ? 'Windows uses this key'
      : fixed
        ? `The page keeps this key for "${conflictCommand?.label}"`
        : held
          ? 'The command already has this key'
          : '';
  const save = (next: (gesture: Gesture) => Keymap) => () => captured && !off && onSave(next(captured));
  const hasKeys = currentGestures.length > 0;
  const from = `takes it from ${names(others)}${leaves(others, emptied)}`;
  const takeTitle = `Take ${captured ? keyName(captured) : 'the key'} for "${command.label}"?`;

  return (
    <div
      ref={box}
      tabIndex={-1}
      className="rounded-[var(--radius-card)] focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
      {...{ [GESTURE_RECORDER_ATTRIBUTE]: '' }}
    >
      <InsetCard role="group" aria-label={`Change "${command.label}"`} tone="accent" fill className="mt-3">
        <div className="mb-1 text-sm font-medium">Change "{command.label}"</div>
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium">
          <span style={{ color: 'var(--text-muted)' }}>now</span>
          <GestureChips
            gestures={currentGestures}
            onRemove={(gesture) => {
              onRemove(gesture);
              // Focus goes to the next key's Remove (`useRowRemoval`, which also ignores a quick second Enter). With no key left it goes to the
              // Change button and the recorder closes, so no press is recorded unasked (#4468).
              if (currentGestures.length === 1) onCancel();
            }}
            busy={busy}
          />
        </div>
        <InsetCard dashed className="text-center">
          <SectionLabel as="div">{resetting ? 'Default key' : 'Key pressed'}</SectionLabel>
          <div className="my-2 flex justify-center">{captured ? <Kbd keys={gestureKeys(captured)} /> : <span aria-hidden="true">—</span>}</div>
          <p className="text-[0.75rem]" style={{ color: 'var(--text-muted)' }}>
            {captured ? 'Press another key or pedal to try again. Esc cancels.' : 'Esc cancels.'}
          </p>
        </InsetCard>
        <div role="status" aria-live="polite" aria-atomic="true" className="mt-2">
          {announcing && (
            <p className="m-0 text-sm">
              {status}
              {captured && !conflict && !windows ? alsoUsedBy : null}
            </p>
          )}
          {/* A free key's main button takes nothing, so what the other one removes is said quietly. What a taken key costs is asked on the press. */}
          {!resetSays && !takes && removes && (
            <p className="mt-1 mb-0 text-[0.82rem]" style={{ color: 'var(--text-muted)' }}>
              {removes}
            </p>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {resetting && conflict ? (
            <Button
              disabledReason={busy ? 'Saving the shortcut' : fixed ? off : ''}
              onClick={() => setAsking({ title: `Reset "${command.label}"?`, body: resetSays, confirmLabel: 'Replace', confirm: onResetAnyway })}
            >
              Replace
            </Button>
          ) : (
            <Button
              disabledReason={busy ? 'Saving the shortcut' : off}
              onClick={() => {
                const add = save((gesture) => addKey(catalog, keymap, command.id, gesture));
                if (takes) setAsking({ title: takeTitle, body: takes, confirmLabel: 'Move it here', confirm: add });
                else add();
              }}
            >
              {conflict ? 'Move it here' : 'Add'}
            </Button>
          )}
          {!resetting && hasKeys && (
            <Button
              variant="secondary"
              disabledReason={busy ? 'Saving the shortcut' : off}
              onClick={() => {
                const replace = save((gesture) => setKeys(catalog, keymap, command.id, [gesture]));
                if (takes)
                  setAsking({
                    title: takeTitle,
                    body: [`Replace all keys ${from}`, removes].filter(Boolean).join(' '),
                    confirmLabel: 'Replace all keys',
                    confirm: replace,
                  });
                else replace();
              }}
            >
              Replace all keys
            </Button>
          )}
          {conflict || windows ? (
            <Button variant="secondary" disabled={busy} onClick={() => capture(undefined)}>
              Try another key
            </Button>
          ) : (
            <>
              {hasKeys && (
                <Button variant="secondary" disabled={busy} onClick={() => onSave({ ...keymap, [command.id]: [] })}>
                  Remove all keys
                </Button>
              )}
              <Button variant="secondary" disabled={busy} onClick={onResetOne}>
                Reset to default
              </Button>
            </>
          )}
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </InsetCard>
      {asking && (
        <ConfirmDialog
          title={asking.title}
          body={asking.body}
          confirmLabel={asking.confirmLabel}
          confirm={() => {
            setAsking(undefined);
            asking.confirm();
          }}
          cancel={() => setAsking(undefined)}
        />
      )}
    </div>
  );
}

/**
 * Settings > Keyboard & pedals every command the catalogue lists on `settings` (`commandsFor`), grouped by
 * scope, remappable by pressing a key or a pedal. Self-contained like CreditsPanel: it reads and
 * writes the `Keymap.overrides` row directly rather than through the Settings page's generic dirty-tracking form (`page/ScopedFieldsPanel.tsx`),
 * since that mechanism is for a page of independent fields with a shared Save button, and this is one JSON document a
 * narrator changes one command at a time (each action saves immediately, like LocalAssets' install actions).
 */
export function KeyboardPanel({
  overridesField,
  notify,
  reload,
  catalog,
  find = '',
}: {
  overridesField: ScopedSettingField | undefined;
  notify: Notify;
  reload: () => Promise<void>;
  /** The catalogue to list from; a test's fake rows. Defaults to the real one. */
  catalog?: readonly CommandDescriptor[];
  /** Lists only the commands whose name or key contains this text (the Settings page's "Find a shortcut" box). */
  find?: string;
}) {
  const api = useApi();
  const [recording, setRecording] = useState<{ id: CommandId; resetClash?: Gesture; opened: number }>();
  const openings = useRef(0);
  const recordingId = recording?.id;
  // The last change's message, and its Undo, go when another change is begun.
  const { dismissTopic } = useOverlay();
  // The recorder goes with its own focused button, so closing it hands focus back to the row's Change button.
  const changeButtons = useRef(new Map<CommandId, HTMLButtonElement>());
  // The clicked row stays where it is on screen, though an open recorder above it goes and takes its height with it.
  const anchor = useRef<{ row: HTMLElement; scroller: HTMLElement | Window; top: number }>(undefined);
  useLayoutEffect(() => {
    const held = anchor.current;
    anchor.current = undefined;
    if (!held) return;
    const by = held.row.getBoundingClientRect().top - held.top;
    if (by !== 0) held.scroller.scrollBy?.({ top: by, behavior: 'instant' });
  }, [recording]);
  const openRecorder = useCallback(
    (next: { id: CommandId; resetClash?: Gesture }) => {
      dismissTopic(TOPIC);
      // Every opening is a new recorder, so a second Reset on the open row shows its clash again.
      openings.current += 1;
      const row = changeButtons.current.get(next.id);
      if (row) anchor.current = { row, scroller: scrollerOf(row), top: row.getBoundingClientRect().top };
      setRecording({ ...next, opened: openings.current });
    },
    [dismissTopic],
  );
  const [busy, setBusy] = useState(false);
  // The second press of a double Enter lands on the Change button focus was handed back to, and would open the recorder again (#4468).
  const closedAt = useRef(0);
  const closeRecorder = useCallback((id: CommandId | undefined) => {
    const button = id ? changeButtons.current.get(id) : undefined;
    // A slow save can finish after the narrator has moved on: take the focus only from the recorder, or from nothing.
    if (isRecorderFocus(document.activeElement)) button?.focus();
    closedAt.current = Date.now();
    setRecording(undefined);
  }, []);

  // Settings has already loaded the setting, so its text is handed to the shared hook rather than fetched again.
  const keymap = useUserKeymap(overridesField?.effectiveValue, catalog);
  const defaults = useMemo(() => defaultKeymap(catalog), [catalog]);
  const commands = useMemo(() => commandsFor('settings', catalog), [catalog]);
  // The clash check reads every row, not only the ones listed here: a key the shortcut sheet lists and this page does not is still taken.
  const everyCommand = useMemo(() => allCommands(catalog), [catalog]);
  const query = find.trim().toLowerCase();
  const listed = useMemo(
    () =>
      query === ''
        ? commands
        : commands.filter((command) =>
            [command.label, ...(SEARCH_TERMS[command.id] ?? []), ...(keymap[command.id] ?? []).map(keyName)].some((text) => text.toLowerCase().includes(query)),
          ),
    [commands, keymap, query],
  );
  const groups = useMemo(() => groupByScope(listed), [listed]);
  // Over every row, not only the listed ones: an override saved for a row Settings does not list (a stray one) can still be cleared.
  const anyChanged = everyCommand.some((command) => isChanged(keymap, defaults, command.id));

  // `message` is what changed, in words. Every change is one press from back: `undoTo`, the keys before it, is null only for
  // the Undo itself.
  const persist = useCallback(
    async (nextKeymap: Keymap, { message, undoTo = keymap, keepOpen }: { message?: string; undoTo?: Keymap | null; keepOpen?: boolean } = {}) => {
      // The last message's Undo or Retry would write over this change, so it goes before this one is saved.
      dismissTopic(TOPIC);
      setBusy(true);
      try {
        const bindings = bindingsFromKeymap(nextKeymap, catalog);
        await api.saveSettings('Keymap', 'global', { overrides: JSON.stringify({ version: 1 as const, bindings }) });
        if (!keepOpen) closeRecorder(recordingId);
        const said = message ?? describeChange(everyCommand, keymap, nextKeymap);
        const undo = undoTo
          ? { label: 'Undo', onAction: () => void persist(undoTo, { message: 'Shortcuts restored.', undoTo: null, keepOpen: true }) }
          : undefined;
        notify(said, 'info', undo, undefined, undo ? TOAST_ACTION_MS : undefined, TOPIC);
        refreshUserKeymap();
        await reload();
      } catch (error) {
        // The same keymap saved again sets the same values, so it is safe to repeat.
        notify(
          describeApiError(error),
          'error',
          retryAction(() => void persist(nextKeymap, { message, undoTo, keepOpen })),
          undefined,
          undefined,
          TOPIC,
        );
      } finally {
        setBusy(false);
      }
    },
    [api, catalog, closeRecorder, dismissTopic, everyCommand, keymap, notify, recordingId, reload],
  );

  // Putting a row back to its default follows the recorder's own clash rule: where another command holds a key of it, the
  // recorder opens on that key instead, and nothing changes until the narrator says so.
  const resetRow = (command: CommandDescriptor) => {
    const back = defaults[command.id] ?? [];
    const clash = back.find((gesture) => holdersOf(everyCommand, keymap, command.id, gesture).length > 0);
    if (clash) {
      openRecorder({ id: command.id, resetClash: clash });
      return;
    }
    void persist({ ...keymap, [command.id]: back }, { message: `"${command.label}" is back to its default.` });
  };

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="m-0 max-w-[60ch] min-w-0 flex-[1_1_16rem] text-[0.8125rem]" style={{ color: 'var(--text-muted)' }}>
          These apply to every project.
        </p>
        {/* Off with its reason, and still focusable (#4232). The reason is '' rather than absent when it is on: a button gains
            its tooltip's wrapper with its first reason, which would rebuild it and drop the focus it has. */}
        <Button
          variant="secondary"
          disabledReason={busy ? 'Saving the shortcut' : !anyChanged ? 'Every shortcut is at its default' : ''}
          onClick={() => void persist(defaults, { message: 'Shortcuts are back to their defaults.' })}
        >
          Reset all to defaults
        </Button>
      </div>
      {(keymap['help.shortcuts'] ?? [])[0] && (
        <p style={{ color: 'var(--text-muted)' }}>
          Press <Kbd keys={gestureKeys(keymap['help.shortcuts'][0])} /> anywhere to see what works on the screen you are on.
        </p>
      )}
      {listed.length === 0 && <p style={{ color: 'var(--text-muted)' }}>No shortcut matches.</p>}
      {SCOPE_ORDER.filter((scope) => groups[scope]?.length).map((scope) => (
        <section key={scope}>
          <div className="mb-1 flex items-center gap-2">
            <SectionLabel as="h3">
              {SCOPE_LABEL[scope]} · {SCOPE_APPLIES[scope]}
            </SectionLabel>
            {SCOPE_NOTE[scope] && <HelpButton label={`About the ${SCOPE_LABEL[scope]} keys`}>{SCOPE_NOTE[scope]}</HelpButton>}
          </div>
          <div>
            {groups[scope]!.map((command) => {
              const gestures = keymap[command.id] ?? [];
              const changed = isChanged(keymap, defaults, command.id);
              return (
                <div key={command.id} className="border-b py-3" style={{ borderColor: 'var(--border)' }}>
                  {/* The name on the left, the keys and the buttons as one group on the right: when the line is too short the group wraps under
                      the name and stays right-aligned, so Change keeps one right edge down the list (alignment audit XSE1-4). */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="flex min-w-0 flex-[1_1_10rem] flex-wrap items-center gap-2 font-medium">
                      {command.label}
                      {command.noisy && (
                        <span className="text-[0.75rem] font-normal" style={{ color: 'var(--text-muted)' }}>
                          Plays audio
                        </span>
                      )}
                      {changed && <StatusBadge tone="warning" look="outline" label="Changed" />}
                    </span>
                    <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
                      <GestureChips gestures={gestures} />
                      {changed && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          aria-label={`Reset ${command.label}`}
                          onClick={() => {
                            // The button goes once the key is the default again.
                            changeButtons.current.get(command.id)?.focus();
                            resetRow(command);
                          }}
                        >
                          Reset
                        </Button>
                      )}
                      <IconButton
                        ref={(button: HTMLButtonElement | null) => {
                          if (button) changeButtons.current.set(command.id, button);
                        }}
                        {...{ [GESTURE_OPENER_ATTRIBUTE]: recordingId === command.id ? '' : undefined }}
                        action="changeShortcut"
                        label={`Change the shortcut for ${command.label}, now ${gestures.length > 0 ? gestures.map(keyName).join(', ') : 'no key'}`}
                        disabledReason={busy ? 'Saving the shortcut' : undefined}
                        onClick={(event) => {
                          if (event.detail === 0 && Date.now() - closedAt.current < ECHO_WINDOW_MS) return;
                          if (recordingId === command.id) setRecording(undefined);
                          else openRecorder({ id: command.id });
                        }}
                      />
                    </span>
                  </div>
                  {recordingId === command.id && (
                    <Recorder
                      key={recording?.opened}
                      command={command}
                      currentGestures={gestures}
                      scope={scope}
                      catalog={everyCommand}
                      keymap={keymap}
                      busy={busy}
                      resetClash={recording?.resetClash}
                      defaultKeys={defaults[command.id] ?? []}
                      onCancel={() => closeRecorder(command.id)}
                      onSave={(next) => void persist(next)}
                      onRemove={(gesture) => void persist(removeKey(keymap, command.id, gesture), { keepOpen: true })}
                      onResetOne={() => resetRow(command)}
                      onResetAnyway={() => void persist(setKeys(everyCommand, keymap, command.id, defaults[command.id] ?? []))}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
