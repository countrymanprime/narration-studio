import { useEffect, createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import { forgetSaveReports, saveOrAsk } from '../../layout/saveOrAsk';
import { overlay } from '../../../overlay/overlayService';
import { rowOf } from '../registry/rows';
import { usePort } from '../../../ports/usePort';
import type { Scope, ScopedSettingField } from '../../../types';
import type { SettingMeta } from '../registry/types';
import { without } from './record';
import { useSettingsForms } from './settingsForms';
import { useCustomChanged } from './customChanged';
import { fieldOf, type ReadSettings } from './values';

/** One value to save; `label` names it in a question about several. */
export type SettingChange = { row: SettingMeta; scope: Scope; value: string | null; label?: string };

export type SettingsStore = {
  /** What the host last answered for each scope. */
  settings: ReadSettings;
  /** The host's sentence for a scope that could not be read. */
  readError: Partial<Record<Scope, string>>;
  reload: () => Promise<void>;
  /** Ids of the rows with a custom body whose value differs from the default (`customChanged.ts`). */
  customChanged: ReadonlySet<string>;
  /** The host field behind a row, per scope. */
  fieldsOf: (row: SettingMeta) => { global?: ScopedSettingField; project?: ScopedSettingField };
  /**
   * Saves one value (`null` clears it: back to the default in the computer's file, back to the computer's value in a project's) and reads the
   * scope again. Resolves true when the host kept it; false leaves the previous value in use and the reason in `rowErrors`.
   */
  write: (row: SettingMeta, scope: Scope, value: string | null) => Promise<boolean>;
  /**
   * The same for the several values of one press (Reset to defaults, moving a removed model's uses): all are tried, then one question names those the
   * host refused, and its Retry saves only those. `failed` is the question's title; `wanted` false stops the rest. Resolves with the changes that were saved.
   */
  writeAll: (changes: readonly SettingChange[], failed: string, wanted?: () => boolean) => Promise<ReadonlySet<SettingChange>>;
  /** The row saved last, which of its values, and a counter so the status is announced again for the same row. */
  saved: { row: string; scope: Scope; n: number } | null;
  /** Why a row's last save was not kept, by row id. */
  rowErrors: Record<string, string>;
  /** Keeps a row's reason, or clears it. Each reason set is also told in a toast, so a second refusal of the same row is said again. */
  setRowError: (rowId: string, message: string | undefined) => void;
  /** The sentence the live region reads. */
  announcement: string;
  announce: (message: string) => void;
};

const Context = createContext<SettingsStore | undefined>(undefined);

/**
 * The Settings page's data: the host's fields for both scopes (read by `SettingsFormsProvider`, shared with the panels kept behind Set on a
 * page) and the one way to change them. A change applies at once; nothing is held back for a Save button.
 */
export function SettingsStoreProvider({ children }: { children: ReactNode }) {
  const system = usePort('system');
  const { settings, errors, load } = useSettingsForms();
  const [saved, setSaved] = useState<SettingsStore['saved']>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [announcement, setAnnouncement] = useState('');
  const counter = useRef(0);
  const batches = useRef(0);

  const reload = useCallback(async () => {
    await Promise.all([load('global'), load('project')]);
  }, [load]);

  // The row's own mark of why it holds no new value.
  const markRow = useCallback((rowId: string, message: string | undefined) => {
    setRowErrors((current) => {
      if (current[rowId] === message || (message === undefined && !(rowId in current))) return current;
      const rest = without(current, rowId);
      return message === undefined ? rest : { ...rest, [rowId]: message };
    });
  }, []);
  // A value the row refuses itself, before anything is saved. Told here, once for every refusal, and not by the row: the row may not be drawn (the
  // microphone's second setting has none).
  const setRowError = useCallback(
    (rowId: string, message: string | undefined) => {
      const topic = `setting:${rowId}`;
      if (message === undefined) overlay.dismissTopic(topic);
      else overlay.toast(`${rowOf(rowId)?.label ?? 'The change'} was not saved. ${message}`, { tone: 'error', topic });
      markRow(rowId, message);
    },
    [markRow],
  );

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);

  const announce = useCallback((message: string) => setAnnouncement(message), []);

  // The newest save of each value, so that an older one that fails late is neither asked about nor marked on its row.
  const latest = useRef(new Map<string, SettingChange>());
  const writeAll = useCallback(
    async (changes: readonly SettingChange[], failed: string, wanted: () => boolean = () => true) => {
      // By the value saved, not the row: one row can hold several.
      const keyOf = ({ row, scope }: SettingChange) => `${row.field!.tool}.${row.field!.key}:${scope}`;
      const current = (change: SettingChange) => latest.current.get(keyOf(change)) === change;
      // Leaving Settings stops the question, not the saves: a removed model's uses still move. Only the caller's `wanted` stops what is left to save.
      const stillAsking = () => mounted.current && wanted();
      const saved = new Set<SettingChange>();
      const why = new Map<SettingChange, string>();
      let pending = changes.filter((change) => change.row.field);
      for (const change of pending) latest.current.set(keyOf(change), change);
      const reasons = (refused: readonly SettingChange[]): string => {
        const said = [...new Set(refused.map((change) => why.get(change)))].join(' ');
        // A question whose title names the one row need not name it again; a press's title ("Some settings…") does not.
        return refused.length === 1 && failed.startsWith(refused[0]!.row.label)
          ? said
          : `${[...new Set(refused.map((change) => change.label ?? change.row.label))].join(', ')}: ${said}`;
      };
      // What a message about this save is about: each leaves the list as it saves.
      const things = pending.map(keyOf);
      const save = async () => {
        const refused: SettingChange[] = [];
        for (const change of pending.filter(current)) {
          // A reset whose page was closed (or project switched) stops here: the rest would be written to whatever is open by then.
          if (!wanted()) break;
          const { row, scope, value } = change;
          try {
            await system.saveSettings(row.field!.tool, scope, { [row.field!.key]: value });
          } catch (failure) {
            why.set(change, apiErrorMessage(failure));
            refused.push(change);
            continue;
          }
          saved.add(change);
          const at = things.indexOf(keyOf(change));
          if (at >= 0) things.splice(at, 1);
          forgetSaveReports(overlay, [keyOf(change)]);
          setRowError(row.id, undefined);
          counter.current += 1;
          setSaved({ row: row.id, scope, n: counter.current });
          announce(`${row.label} saved.`);
          await load(scope);
        }
        pending = refused.filter(current);
        if (pending.length > 0) throw new Error(reasons(pending));
        // Each row forgot its own message as it saved.
        return false;
      };
      batches.current += 1;
      if (!(await saveOrAsk(overlay, { of: `rows:${batches.current}`, failed, save, wanted: stillAsking, things }))) {
        // The question (or, with the page gone, the message) has said it; each row keeps its reason.
        announce('');
        for (const change of pending.filter(current)) markRow(change.row.id, why.get(change));
      }
      return saved;
    },
    [system, load, markRow, setRowError, announce],
  );
  const write = useCallback(
    async (row: SettingMeta, scope: Scope, value: string | null) => {
      const change = { row, scope, value };
      return (await writeAll([change], `${row.label} was not saved`)).has(change);
    },
    [writeAll],
  );

  const fieldsOf = useCallback((row: SettingMeta) => ({ global: fieldOf(settings, 'global', row), project: fieldOf(settings, 'project', row) }), [settings]);

  const customChanged = useCustomChanged(settings);
  const value = useMemo<SettingsStore>(
    () => ({ settings, readError: errors, reload, customChanged, fieldsOf, write, writeAll, saved, rowErrors, setRowError, announcement, announce }),
    [settings, errors, reload, customChanged, fieldsOf, write, writeAll, saved, rowErrors, setRowError, announcement, announce],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSettingsStore(): SettingsStore {
  const value = useContext(Context);
  if (!value) throw new Error('useSettingsStore needs a SettingsStoreProvider');
  return value;
}
