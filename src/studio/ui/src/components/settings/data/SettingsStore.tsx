import { useEffect, createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import { saveOrAsk } from '../../layout/saveOrAsk';
import { overlay } from '../../../overlay/overlayService';
import { rowOf } from '../registry/rows';
import { usePort } from '../../../ports/usePort';
import type { Scope, ScopedSettingField } from '../../../types';
import type { SettingMeta } from '../registry/types';
import { without } from './record';
import { useSettingsForms } from './settingsForms';
import { useCustomChanged } from './customChanged';
import { fieldOf, type ReadSettings } from './values';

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
  /** The row saved last, and a counter so the status is announced again for the same row. */
  saved: { row: string; n: number } | null;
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

  const write = useCallback(
    async (row: SettingMeta, scope: Scope, value: string | null) => {
      const field = row.field;
      if (!field) return false;
      let why = '';
      const saved = await saveOrAsk(overlay, {
        of: `row:${row.id}:${scope}`,
        failed: `${row.label} was not saved`,
        save: () =>
          system.saveSettings(field.tool, scope, { [field.key]: value }).catch((failure: unknown) => {
            why = apiErrorMessage(failure);
            throw failure;
          }),
        wanted: () => mounted.current,
      });
      if (!saved) {
        // The question (or, with the page gone, the message) has said it; the row keeps the reason.
        announce('');
        markRow(row.id, why);
        return false;
      }
      setRowError(row.id, undefined);
      counter.current += 1;
      setSaved({ row: row.id, n: counter.current });
      announce(`${row.label} saved.`);
      await load(scope);
      return true;
    },
    [system, load, markRow, setRowError, announce],
  );

  const fieldsOf = useCallback((row: SettingMeta) => ({ global: fieldOf(settings, 'global', row), project: fieldOf(settings, 'project', row) }), [settings]);

  const customChanged = useCustomChanged(settings);
  const value = useMemo<SettingsStore>(
    () => ({ settings, readError: errors, reload, customChanged, fieldsOf, write, saved, rowErrors, setRowError, announcement, announce }),
    [settings, errors, reload, customChanged, fieldsOf, write, saved, rowErrors, setRowError, announcement, announce],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSettingsStore(): SettingsStore {
  const value = useContext(Context);
  if (!value) throw new Error('useSettingsStore needs a SettingsStoreProvider');
  return value;
}
