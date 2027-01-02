import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScopedSettingField } from '../../../api/contracts/system';
import { usePort } from '../../../ports/usePort';
import { NO_SETTINGS } from './backupsText';
import { useReadAgain } from '../../layout/useReadAgain';

/** The DAW settings the Backups tab edits: the window either side of an edit and how long a backup is kept. Whether backups are kept is the
 * DAW's (Audacity keeps them while it answers), never a setting. */
const TOOL = 'DAW';
export const WINDOW_KEY = 'backups.window_seconds';
export const RETENTION_KEY = 'backups.retention_days';

/** A number setting as the host sends it: its value and its limits. The limits are the host's, never the tab's. */
type NumberSetting = { value: number; min?: number; max?: number; step?: number };

export type BackupSettings = { window: NumberSetting; retention: NumberSetting };

export interface BackupSettingsState {
  /** Null until the settings are read, and while they cannot be. */
  settings: BackupSettings | null;
  /** Why a change to them was not kept, or ''. A read that fails is the app's to try again and to say (#5046). */
  error: string;
  /** They have not been read, and the last read failed. */
  unread: boolean;
  setWindow: (seconds: number) => void;
  setRetention: (days: number) => void;
}

const numberOf = (field: ScopedSettingField | undefined): NumberSetting | null => {
  const value = Number(field?.effectiveValue);
  if (!field || field.effectiveValue === '' || !Number.isFinite(value)) return null;
  const r = field.number;
  return { value, min: r?.min ?? undefined, max: r?.max ?? undefined, step: r?.step ?? undefined };
};

/** Reads the backups settings from the project's settings, as Settings layers them. */
export function backupSettingsOf(fields: Record<string, ScopedSettingField[]>): BackupSettings | null {
  const rows = fields[TOOL] ?? [];
  const find = (key: string) => rows.find((r) => r.key === key);
  const window = numberOf(find(WINDOW_KEY));
  const retention = numberOf(find(RETENTION_KEY));
  if (!window || !retention) return null;
  return { window, retention };
}

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The backups settings through the settings port, at project scope (the mock keeps them with the project). Each change is saved, then read back. The host prunes the
 * backups the new retention names as it saves a shorter one, so onRetentionSaved runs once that save is answered, for the list to read again.
 */
export function useBackupSettings(onRetentionSaved?: () => void): BackupSettingsState {
  const system = usePort('system');
  const [settings, setSettings] = useState<BackupSettings | null>(null);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const [version, setVersion] = useState(0);
  // Only the newest read's answer counts.
  const reads = useRef(0);

  const read = useCallback(() => {
    const mine = ++reads.current;
    return system.settingsForScope('project').then(
      (fields) => {
        if (mine !== reads.current) return;
        const found = backupSettingsOf(fields);
        setSettings(found);
        setReadError(found ? '' : NO_SETTINGS);
      },
      (e) => {
        if (mine === reads.current) setReadError(why(e));
      },
    );
  }, [system]);
  useEffect(() => {
    void read();
  }, [read, version]);
  useReadAgain(Boolean(readError), read, { name: 'the backup settings', why: readError });

  const save = useCallback(
    (key: string, value: string) => {
      // So a second refusal in the same words is said again.
      setError('');
      system.saveSettings(TOOL, 'project', { [key]: value }).then(
        () => {
          setVersion((v) => v + 1);
          if (key === RETENTION_KEY) onRetentionSaved?.();
        },
        (e) => setError(`The backup settings were not saved: ${why(e)}`),
      );
    },
    [system, onRetentionSaved],
  );

  return {
    settings,
    error,
    unread: settings === null && readError !== '',
    setWindow: (seconds) => save(WINDOW_KEY, String(seconds)),
    setRetention: (days) => save(RETENTION_KEY, String(Math.round(days))),
  };
}
