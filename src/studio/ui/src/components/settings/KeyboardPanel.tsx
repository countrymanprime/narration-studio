import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { plural, pluralWord } from '../../plural';
import { describeApiError } from '../../api/errorMessage';
import { useApi } from '../../api/ApiContext';
import type { ScopedSettingField } from '../../types';
import { Button } from '../primitives/Button';
import { HelpButton } from '../primitives/HelpButton';
import { IconButton } from '../primitives/IconButton';
import { InsetCard } from '../primitives/InsetCard';
import { Kbd } from '../primitives/Kbd';
import { SectionLabel } from '../primitives/SectionLabel';
import { StatusBadge } from '../primitives/StatusBadge';
import { type Notify, retryAction } from '../primitives/Toast';
import type { CommandDescriptor, CommandId } from '../../input/commands.catalog';
import { findConflicts, type Conflict } from '../../input/findConflicts';
import { serializeGesture, type Gesture } from '../../input/gestures';
import { gestureKeys } from '../../input/hints';
import { bindingsFromKeymap, defaultKeymap, type Keymap } from '../../input/keymap';
import { type Scope } from '../../input/scopes';
import { allCommands, commandsFor } from '../../input/surfaces';
import { GESTURE_OPENER_ATTRIBUTE, GESTURE_RECORDER_ATTRIBUTE, useGestureCapture } from '../../input/useGestureCapture';
import { refreshUserKeymap, useUserKeymap } from '../../input/useUserKeymap';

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

function gestureLabel(gesture: Gesture): string {
  return gestureKeys(gesture).join(' + ');
}

/** What Replace does to the commands that hold the key: only one with no other key is left without any. */
function replaceWarning(others: readonly CommandDescriptor[], keymap: Keymap): string {
  const from = `"${others[0].label}"${others.length > 1 ? ` and ${plural(others.length - 1, 'other command')}` : ''}`;
  const emptied = others.filter((entry) => (keymap[entry.id] ?? []).length <= 1);
  if (emptied.length === others.length) return `Replace takes it from ${from}, which ${pluralWord(others.length, 'is', 'are')} then left with no key.`;
  if (emptied.length === 0) return `Replace takes it from ${from}. ${pluralWord(others.length, 'Its other keys stay.', 'Their other keys stay.')}`;
  return `Replace takes it from ${from}. ${emptied.map((entry) => `"${entry.label}"`).join(' and ')} ${pluralWord(emptied.length, 'is', 'are')} then left with no key.`;
}

/** Every command another command's own gesture list would collide with, if `gesture` were added to `commandId`
 * (Solution Detail: "Conflict messages come from findConflicts"). Built as a hypothetical keymap rather than a
 * bespoke lookup, so a remap is checked by the same pure function the catalog's own zero-conflicts test uses. */
function conflictsFor(catalog: readonly CommandDescriptor[], keymap: Keymap, commandId: CommandId, gesture: Gesture): Conflict[] {
  const candidate: Keymap = { ...keymap, [commandId]: [...(keymap[commandId] ?? []), gesture] };
  // Only the captured key's own collisions: a clash on a key the row already had (an older override) is not a clash for the key being tried.
  return findConflicts(catalog, candidate).filter((conflict) => conflict.gesture === serializeGesture(gesture) && conflict.commands.includes(commandId));
}

function otherCommandId(conflict: Conflict, commandId: CommandId): CommandId {
  return conflict.commands[0] === commandId ? conflict.commands[1] : conflict.commands[0];
}

function isChanged(keymap: Keymap, defaults: Keymap, commandId: CommandId): boolean {
  const current = (keymap[commandId] ?? []).map(serializeGesture).sort();
  const base = (defaults[commandId] ?? []).map(serializeGesture).sort();
  return current.length !== base.length || current.some((value, index) => value !== base[index]);
}

// The "Changed" badge is THE pill's warn
// outline (StatusBadge), the dark sets' "CHANGED".

function GestureChips({ gestures }: { gestures: Gesture[] }) {
  if (gestures.length === 0) {
    return (
      <span className="text-[0.8rem]" style={{ color: 'var(--text-muted)' }}>
        Unbound
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      {gestures.map((gesture, index) => (
        <Kbd key={index} keys={gestureKeys(gesture)} />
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
  onCancel: () => void;
  onReplace: (gesture: Gesture, stolenFrom: CommandId[]) => void;
  onAdd: (gesture: Gesture) => void;
  onUnbind: () => void;
  onResetOne: () => void;
};

// The recorder opens inline under its row, not in a dialog: capturing, then a captured or a conflict
// state. One live region holds the status line and the clash warning, so a screen reader hears the result of a press once,
// without moving focus.
function Recorder({ command, currentGestures, scope, catalog, keymap, busy, onCancel, onReplace, onAdd, onUnbind, onResetOne }: RecorderProps) {
  const [captured, setCaptured] = useState<Gesture>();
  useGestureCapture(!busy, setCaptured, onCancel);
  // A live region that is inserted already filled is often not announced, so the prompt goes in once it exists. The box also
  // opens under its row, which can be below the window.
  const [announcing, setAnnouncing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setAnnouncing(true), []);
  // After the prompt is in, and again as the box grows with what was captured.
  useEffect(() => {
    if (announcing) box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [announcing, captured]);

  const conflicts = captured ? conflictsFor(catalog, keymap, command.id, captured) : [];
  const others = conflicts.flatMap((conflict) => catalog.find((entry) => entry.id === otherCommandId(conflict, command.id)) ?? []);
  // A row Settings does not list (a sheet-only row such as "Press the focused control") describes what the page does with the key: it is not a binding, so Replace cannot take its key. Any one of them
  // among the rows that hold the key makes the key not replaceable, and it is the one the status names.
  const fixedRow = others.find((entry) => !entry.surfaces?.includes('settings'));
  const fixed = fixedRow !== undefined;
  const conflictCommand = fixedRow ?? others[0];
  const conflict = conflictCommand !== undefined;

  // A new capture swaps the buttons, and saving turns them off. Where that took the focused one, the box takes the focus, so
  // Tab still goes on to its buttons and Enter and Space are recorded again.
  const shown = useRef({ captured, conflict, busy });
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { captured, conflict, busy };
    const swapped = before.captured !== captured || before.conflict !== conflict || (before.busy && !busy);
    if (swapped && document.activeElement === document.body) box.current?.focus({ preventScroll: true });
  }, [captured, conflict, busy]);

  // The key may be the row's own already (Space on "Record or stop"), and a command of another scope may use it too (Editing's Space): neither is a clash, and the line says both.
  const held = captured !== undefined && currentGestures.some((gesture) => serializeGesture(gesture) === serializeGesture(captured));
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
    : conflict && conflictCommand
      ? `${gestureLabel(captured)} already runs "${conflictCommand.label}".`
      : held
        ? `${gestureLabel(captured)} already runs "${command.label}".`
        : `${gestureLabel(captured)} captured. No other command uses it ${SCOPE_ACTIVE[scope]}.`;

  return (
    <div
      ref={box}
      tabIndex={-1}
      className="rounded-[var(--radius-card)] focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
      {...{ [GESTURE_RECORDER_ATTRIBUTE]: '' }}
    >
      <InsetCard role="group" aria-label={`Change "${command.label}"`} tone="accent" fill className="mt-3">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium">
          <span>Change "{command.label}"</span>
          <span style={{ color: 'var(--text-muted)' }}>now</span>
          <GestureChips gestures={currentGestures} />
        </div>
        <InsetCard dashed className="text-center">
          <SectionLabel as="div">Captured</SectionLabel>
          <div className="my-2 flex justify-center">{captured ? <Kbd keys={gestureKeys(captured)} /> : <span aria-hidden="true">—</span>}</div>
          <p className="text-[0.75rem]" style={{ color: 'var(--text-muted)' }}>
            {captured ? 'Press another key or pedal to try again. Esc cancels.' : 'Esc cancels.'}
          </p>
        </InsetCard>
        <div role="status" aria-live="polite" aria-atomic="true" className="mt-2">
          {announcing && (
            <p className="m-0 text-sm">
              {status}
              {captured && !conflict ? alsoUsedBy : null}
            </p>
          )}
          {conflict && conflictCommand && !fixed && (
            <InsetCard as="p" tone="warn" className="mt-1 text-[0.82rem]">
              <span style={{ color: 'var(--warn-text)' }}>{replaceWarning(others, keymap)}</span>
            </InsetCard>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {
            <Button
              disabled={busy || fixed}
              disabledReason={
                fixed ? `The page keeps this key for "${conflictCommand?.label}", so Replace cannot take it` : !captured ? 'Press a key or a pedal first' : ''
              }
              onClick={() =>
                captured &&
                onReplace(
                  captured,
                  others.map((entry) => entry.id),
                )
              }
            >
              Replace
            </Button>
          }
          {!conflict && (
            <>
              <Button
                variant="secondary"
                disabled={busy}
                disabledReason={!captured ? 'Press a key or a pedal first' : held ? 'The command already has this key' : ''}
                onClick={() => captured && onAdd(captured)}
              >
                Add as another key
              </Button>
              <Button variant="secondary" disabled={busy} onClick={onUnbind}>
                Unbind
              </Button>
              <Button variant="secondary" disabled={busy} onClick={onResetOne}>
                Reset to default
              </Button>
            </>
          )}
          {conflict && (
            <Button variant="secondary" disabled={busy} onClick={() => setCaptured(undefined)}>
              Try another key
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </InsetCard>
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
  const [recordingId, setRecordingId] = useState<CommandId>();
  const [busy, setBusy] = useState(false);
  // The recorder goes with its own focused button, so closing it hands focus back to the row's Change button.
  const changeButtons = useRef(new Map<CommandId, HTMLButtonElement>());
  const closeRecorder = useCallback((id: CommandId | undefined) => {
    const button = id ? changeButtons.current.get(id) : undefined;
    const at = document.activeElement;
    // A slow save can finish after the narrator has moved on: take the focus only from the recorder, or from nothing.
    if (at === document.body || at === button || at?.closest(`[${GESTURE_RECORDER_ATTRIBUTE}]`)) button?.focus();
    setRecordingId(undefined);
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
            [command.label, ...(SEARCH_TERMS[command.id] ?? []), ...(keymap[command.id] ?? []).map(gestureLabel)].some((text) =>
              text.toLowerCase().includes(query),
            ),
          ),
    [commands, keymap, query],
  );
  const groups = useMemo(() => groupByScope(listed), [listed]);
  // Over every row, not only the listed ones: an override saved for a row Settings does not list (a stray one) can still be cleared.
  const anyChanged = everyCommand.some((command) => isChanged(keymap, defaults, command.id));

  const persist = useCallback(
    async (nextKeymap: Keymap) => {
      setBusy(true);
      try {
        const bindings = bindingsFromKeymap(nextKeymap, catalog);
        await api.saveSettings('Keymap', 'global', { overrides: JSON.stringify({ version: 1 as const, bindings }) });
        closeRecorder(recordingId);
        notify('Keyboard shortcut saved.');
        refreshUserKeymap();
        await reload();
      } catch (error) {
        // The same keymap saved again sets the same values, so it is safe to repeat.
        notify(
          describeApiError(error),
          'error',
          retryAction(() => void persist(nextKeymap)),
        );
      } finally {
        setBusy(false);
      }
    },
    [api, catalog, closeRecorder, notify, recordingId, reload],
  );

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
          onClick={() => void persist(defaults)}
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
                          onClick={() => {
                            // The button goes once the key is the default again.
                            changeButtons.current.get(command.id)?.focus();
                            void persist({ ...keymap, [command.id]: defaults[command.id] ?? [] });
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
                        label={`Change the shortcut for ${command.label}`}
                        disabledReason={busy ? 'Saving the shortcut' : undefined}
                        onClick={() => setRecordingId(recordingId === command.id ? undefined : command.id)}
                      />
                    </span>
                  </div>
                  {recordingId === command.id && (
                    <Recorder
                      command={command}
                      currentGestures={gestures}
                      scope={scope}
                      catalog={everyCommand}
                      keymap={keymap}
                      busy={busy}
                      onCancel={() => closeRecorder(command.id)}
                      onReplace={(gesture, stolenFrom) => {
                        const next: Keymap = { ...keymap, [command.id]: [gesture] };
                        for (const id of stolenFrom) next[id] = (keymap[id] ?? []).filter((bound) => serializeGesture(bound) !== serializeGesture(gesture));
                        void persist(next);
                      }}
                      onAdd={(gesture) => void persist({ ...keymap, [command.id]: [...gestures, gesture] })}
                      onUnbind={() => void persist({ ...keymap, [command.id]: [] })}
                      onResetOne={() => void persist({ ...keymap, [command.id]: defaults[command.id] ?? [] })}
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
