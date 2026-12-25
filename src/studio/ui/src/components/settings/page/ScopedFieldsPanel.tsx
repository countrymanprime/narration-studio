import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { describeApiError } from '../../../api/errorMessage';
import { usePort } from '../../../ports/usePort';
import type { Scope, ScopedSettingField } from '../../../types';
import { Button } from '../../primitives/Button';
import { IconButton } from '../../primitives/IconButton';
import { ConfirmDialog } from '../../primitives/ConfirmDialog';
import { Panel } from '../../primitives/Panel';
import { type Notify, retryAction } from '../../primitives/Toast';
import { ToggleGroup } from '../../primitives/ToggleGroup';
import { numberProblem } from '../numberSetting';
import { ScopedSetting } from '../ScopedSetting';
import { useScopedFields, useSettingsForms } from '../data/settingsForms';
import { isHexColour } from '../../primitives/colourHex';

// Two tools share the key `chunk_seconds`, and the host words their labels alike ("Default chunk length", "Chunk length in seconds"). The page names
// each for what it chunks (issue 2980); the host's label is the fallback for every other field.
const LABELS: Record<string, string> = {
  'TranscriptCompare.chunk_seconds': 'Compare chunk length',
  'RecordingCoverage.chunk_seconds': 'Coverage chunk length (0 = each item whole)',
  // The host's label is 51 characters: at 390 px it wraps to two lines while its four siblings stay on one, and the alignment audit (A5) fails the page.
  'Cleanup.click_above_silence_db': 'How far above silence a click stands',
};

const SCOPE_LABEL: Record<Scope, string> = { global: 'Global', project: 'This project' };
const SCOPE_SUBTITLE: Record<Scope, string> = { global: 'Global defaults', project: 'This project, falling back to Global where unset' };

// What the narrator edited. The form holds every field of the tool, and a field with no value in this scope holds an
// empty string, which the host rejects for a choice or a colour ("unsupported value for chunk_seconds"): sending the whole
// form failed every save in a scope that had any unset field (a project has none set until one is saved).
// A field with no value of its own shows the value it inherits, so putting it back to that value is no change either: sending
// it would pin the inherited value as an override (a two-state switch makes that easy to do by accident).
// An emptied number or colour is "not set", which the host takes as null (neither is ever saved as ""). For a colour that is a project's
// override being cleared: under Global the box refuses to be emptied (`ScopedSetting`).
function changedValues(fields: readonly ScopedSettingField[], values: Record<string, string>): Record<string, string | null> {
  const isChanged = (field: ScopedSettingField, next: string) => next !== field.value && !(field.value === '' && next === field.effectiveValue);
  const saved = (field: ScopedSettingField, next: string) => ((field.kind === 'number' || field.kind === 'color') && next === '' ? null : next);
  return Object.fromEntries(
    fields.filter((field) => isChanged(field, values[field.key] ?? field.value)).map((field) => [field.key, saved(field, values[field.key] ?? '')]),
  );
}

/** The first number the form holds that its own range refuses, or colour that is no colour (the box marks it): Save does not send it, and the narrator is told why. */
function firstFieldProblem(fields: readonly ScopedSettingField[], values: Record<string, string>): string | undefined {
  for (const field of fields) {
    const value = values[field.key] ?? field.value;
    if (field.kind === 'color') {
      if (value !== '' && !isHexColour(value)) return `${field.label}: enter a colour as six hex digits, like #3c7a5c.`;
      continue;
    }
    if (field.kind !== 'number' || !field.number) continue;
    const problem = numberProblem(field.number, value);
    if (problem) return `${field.label}: ${problem}`;
  }
  return undefined;
}

const sameValues = (one: Record<string, string>, other: Record<string, string>) =>
  Object.keys({ ...one, ...other }).every((key) => (one[key] ?? '') === (other[key] ?? ''));

/** `read` with the values the host took in saves answered since it was read; `read` itself once a newer read is in. */
function heldByHost(
  read: readonly ScopedSettingField[],
  taken: { over: readonly ScopedSettingField[] | undefined; values: Record<string, string | null> } | undefined,
): readonly ScopedSettingField[] {
  if (!taken || taken.over !== read) return read;
  return read.map((field) => (field.key in taken.values ? { ...field, value: taken.values[field.key] ?? '' } : field));
}

/** What a panel's own parts are drawn from: the scope on show and its fields, as last read. */
type ScopedPanelState = { scope: Scope; fields: readonly ScopedSettingField[]; dirty: boolean; reload: () => Promise<void> };

export type ScopedFieldsPanelProps = {
  /** The panel's anchor (`settings-<id>`) and its key among the page's forms. */
  id: string;
  title: string;
  /** The settings tool whose fields the form edits; absent for a panel with no generic fields. */
  tool?: string;
  /** The scopes the panel offers, the first shown first. Two scopes draw a Global / This project switch in the header. */
  scopes: readonly Scope[];
  /** Leaves a field out of the form (one another panel already offers). A module-level function, not one made per render. */
  filter?: (field: ScopedSettingField) => boolean;
  notify: Notify;
  /** Drawn above the fields. */
  before?: (state: ScopedPanelState) => ReactNode;
  /** The page already says the settings could not be read, with its own Retry: a panel drawn in a category row leaves its own line out. */
  pageSaysReadError?: boolean;
  /** The panel is the body of a settings row, which already names it: no heading of its own, only the scope switch. */
  inRow?: boolean;
  /** Drawn below the fields, above Save. */
  after?: (state: ScopedPanelState) => ReactNode;
  /** Replaces the form in a scope where the panel is not a form of fields (DAW Integration in a project); `undefined` keeps it. */
  replace?: (state: ScopedPanelState) => ReactNode;
  /** Told when the narrator picks a value, with the form as it is now and a way to put this field back; the panel still holds the pick. */
  onChoose?: (change: { key: string; value: string; values: Record<string, string>; revert: () => void }) => void;
};

/**
 * A Settings panel over one settings tool, kept from the old category list (features the research mock has no panel
 * for stay as built, as a panel of the page's one column). It edits the tool's fields in Global or in This project,
 * shows Save and Discard once something changed, and asks before a scope switch would drop an edit. Its edits join
 * the page's dirty flag and its leave guard through `SettingsFormsProvider`.
 */
export function ScopedFieldsPanel({
  id,
  title,
  tool,
  scopes,
  filter,
  notify,
  before,
  after,
  replace,
  onChoose,
  pageSaysReadError = false,
  inRow = false,
}: ScopedFieldsPanelProps) {
  const system = usePort('system');
  const { register } = useSettingsForms();
  const [scope, setScope] = useState<Scope>(scopes[0]!);
  const { fields: read, error, reload } = useScopedFields(tool, scope);
  // `filter` is a module-level function, so the list keeps its identity between reads.
  const fields = useMemo(
    () =>
      (read ?? [])
        .filter((field) => !filter || filter(field))
        .map((field) => {
          const label = tool ? LABELS[`${tool}.${field.key}`] : undefined;
          return label ? { ...field, label } : field;
        }),
    [read, filter, tool],
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const saveProblem = firstFieldProblem(fields, values);
  const [dirty, setDirtyState] = useState(false);
  // The flag as of now, not as of the last render: an edit typed before this panel copied a fresh read into the form
  // runs ahead of that render's effect, which must then leave the edit alone.
  const editing = useRef(false);
  const setDirty = useCallback((next: boolean) => {
    editing.current = next;
    setDirtyState(next);
  }, []);
  const [pendingScope, setPendingScope] = useState<Scope>();

  // A clean form follows what was last read; an edited one keeps the narrator's values until saved or discarded.
  useEffect(() => {
    if (!editing.current) setValues(Object.fromEntries((read ?? []).map((field) => [field.key, field.value])));
  }, [read, dirty]);

  // The form as the last render drew it. A save reads it when it starts and again when it ends, and the save that waited for another starts
  // before the next render: a closure's copy would be the form as it was when the narrator pressed Save.
  const fieldsNow = useRef(fields);
  fieldsNow.current = fields;
  const form = useRef({ read, values, scope });
  form.current = { read, values, scope };
  // What the host took in saves answered since `over` was read. A save that waited for another starts before the new read is drawn, and
  // compares against this: against the old read alone, a value put back to the one the host held before would read as no change.
  const taken = useRef<{ over: typeof read; values: Record<string, string | null> }>(undefined);
  // The save that is out, with the values it carries.
  const saveOut = useRef<{ values: Record<string, string>; ended: Promise<boolean>; next?: Promise<boolean> }>(undefined);
  const save = useCallback((): Promise<boolean> => {
    const out = saveOut.current;
    // A second submit before the answer (Enter held in a box, Save pressed twice) joins the save that is out instead of sending the same values again.
    if (out && sameValues(out.values, form.current.values)) return out.ended;
    // The form changed since that save was sent, so it does not carry this submit: the submit waits for the answer, then sends the form as it is.
    if (out) return (out.next ??= out.ended.then(() => save()));
    const { read: readNow, values: sent, scope: sentScope } = form.current;
    const send = async (): Promise<boolean> => {
      if (!tool || !readNow) return true;
      // A number its own box refuses is not sent: the form keeps it, marked, and Save says why it waits.
      // The Save button is already off for it; the leave dialog's Save & continue reaches here, so it says why nothing was saved.
      const problem = firstFieldProblem(fieldsNow.current, sent);
      if (problem) {
        notify(problem, 'error');
        return false;
      }
      try {
        const changed = changedValues(heldByHost(readNow, taken.current), sent);
        // An edit that was put back leaves nothing to save: the host is not asked, and "Unsaved changes" clears.
        if (Object.keys(changed).length > 0) {
          await system.saveSettings(tool, sentScope, changed);
          taken.current = { over: readNow, values: { ...(taken.current?.over === readNow ? taken.current.values : {}), ...changed } };
          notify(`${sentScope === 'global' ? 'Global' : 'Project'} settings saved.`);
        }
        await reload();
        // The form is clean only if it still holds what was sent: a value changed while the save was out stays, with "Unsaved changes".
        // It is cleared after the new read, not before: a clean form over the old read would show the old values until the read landed.
        if (sameValues(sent, form.current.values)) setDirty(false);
        return true;
      } catch (failure) {
        // This save has ended before the toast is up, so its Retry starts a new one. Saving the same edit again sets the same values, so it is safe to repeat.
        saveOut.current = undefined;
        notify(
          describeApiError(failure),
          'error',
          retryAction(() => void save()),
        );
        return false;
      }
    };
    const ended = send().then((saved) => {
      if (saveOut.current?.ended === ended) saveOut.current = undefined;
      return saved;
    });
    saveOut.current = { values: sent, ended };
    return ended;
  }, [system, notify, reload, tool, setDirty]);
  const discard = useCallback(async () => {
    setDirty(false);
    await reload();
  }, [reload, setDirty]);
  useEffect(() => {
    register(id, { dirty, save, discard });
  }, [id, dirty, save, discard, register]);
  useEffect(() => () => register(id, undefined), [id, register]);

  const clearOverride = async (key: string) => {
    if (!tool) return;
    try {
      await system.saveSettings(tool, 'project', { [key]: null });
      notify('Project override cleared.');
      await reload();
    } catch (failure) {
      notify(
        describeApiError(failure),
        'error',
        retryAction(() => void clearOverride(key)),
      );
    }
  };
  const chooseScope = (next: Scope) => {
    if (next === scope) return;
    if (dirty) setPendingScope(next);
    else setScope(next);
  };

  const scopeSubtitle = scopes.length > 1 || scope === 'project' ? SCOPE_SUBTITLE[scope] : undefined;
  const scopeSwitch =
    scopes.length > 1 ? (
      <ToggleGroup
        label={`${title} scope`}
        look="segmented"
        value={scope}
        onChange={(next) => chooseScope(next as Scope)}
        options={scopes.map((entry) => ({ value: entry, label: SCOPE_LABEL[entry] }))}
      />
    ) : undefined;
  const state: ScopedPanelState = { scope, fields, dirty, reload };
  const replaced = replace?.(state);
  return (
    <div id={`settings-${id}`} className="scroll-mt-4">
      <Panel {...(inRow ? { label: title } : { title, subtitle: scopeSubtitle, actions: scopeSwitch })}>
        {inRow && (scopeSwitch || scopeSubtitle) && (
          // The row above already says what this is, so the panel keeps no heading of its own: its scope switch and what it falls back to sit on one line.
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <span className="text-[0.8125rem] text-[var(--text-muted)]">{scopeSubtitle}</span>
            {scopeSwitch}
          </div>
        )}
        {error && !pageSaysReadError && (
          <div
            role="alert"
            className="mb-3 flex flex-wrap items-center gap-3 rounded-md p-3 text-sm"
            style={{ background: 'var(--review-soft)', color: 'var(--danger-text)' }}
          >
            <span>Settings could not be loaded: {error}.</span>
            <IconButton action="retry" onClick={() => void reload()} />
          </div>
        )}
        {replaced ?? (
          <form
            className="space-y-3 text-sm"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {before?.(state)}
            {tool && !read && !error && <p className="m-0 text-[var(--text-muted)]">Reading the settings…</p>}
            {fields.length > 0 && (
              <div className="space-y-3">
                {fields.map((field) => (
                  <ScopedSetting
                    key={field.key}
                    field={field}
                    tool={tool}
                    scope={scope}
                    value={values[field.key] ?? ''}
                    change={(value) => {
                      const previous = values[field.key] ?? '';
                      setValues((current) => ({ ...current, [field.key]: value }));
                      setDirty(true);
                      onChoose?.({
                        key: field.key,
                        value,
                        values: { ...values, [field.key]: value },
                        revert: () => setValues((current) => ({ ...current, [field.key]: previous })),
                      });
                    }}
                    onClearOverride={() => clearOverride(field.key)}
                  />
                ))}
              </div>
            )}
            {after?.(state)}
            {dirty && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                <span className="text-xs" style={{ color: 'var(--warn-text)' }}>
                  Unsaved changes
                </span>
                <div className="flex gap-2">
                  <Button variant="secondary" type="button" onClick={() => void discard()}>
                    Discard changes
                  </Button>
                  <Button variant="primary" type="submit" disabledReason={saveProblem}>
                    Save
                  </Button>
                </div>
              </div>
            )}
          </form>
        )}
      </Panel>
      {pendingScope && (
        <ConfirmDialog
          title="Unsaved changes"
          body="Save or discard changes before you continue?"
          confirmLabel="Save & continue"
          confirm={() => {
            const next = pendingScope;
            setPendingScope(undefined);
            // A save the host refused keeps the edits, and they belong to this scope: the narrator stays with them.
            void save().then((saved) => {
              if (saved) setScope(next);
            });
          }}
          dangerLabel="Discard & continue"
          danger={() => {
            const next = pendingScope;
            setPendingScope(undefined);
            void discard().then(() => setScope(next));
          }}
          cancelLabel="Keep editing"
          focusCancel
          cancel={() => setPendingScope(undefined)}
        />
      )}
    </div>
  );
}
