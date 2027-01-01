import { useCallback, useEffect, useRef, useState } from 'react';
import type { DawCapabilities } from '../../api/contracts/daw';
import { apiErrorMessage, describeApiError } from '../../api/errorMessage';
import { useDawCapabilities } from '../../hooks/useDawCapabilities';
import { useReadAgain } from '../layout/useReadAgain';
import { overlay } from '../../overlay/overlayService';
import { usePort } from '../../ports/usePort';
import type { Scope, ScopedSettingField } from '../../types';
import { IconButton } from '../primitives/IconButton';
import { retryAction } from '../primitives/Toast';
import { numberProblem } from './numberSetting';
import { ScopedSetting } from './ScopedSetting';
import { keepFocusOnRemoval } from '../layout/keepFocusOnRemoval';
import { plural } from '../../plural';
import { useUnsavedDraft } from '../../studio/drafts/unsavedDrafts';

const TOOL = 'DAW';
const WINDOW_KEY = 'backups.window_seconds';
const RETENTION_KEY = 'backups.retention_days';
const KEYS = [WINDOW_KEY, RETENTION_KEY];
/** One toast topic for a refused save, so a newer answer replaces the older one. */
const SAVE_TOPIC = 'backups-save';

/** One backups setting at the layer in force: the project's override when it has one, else Global. */
export type BackupsRow = { field: ScopedSettingField; scope: Scope };

/** Whether the DAW has backups at all: a built `backups` row. REAPER's Not yet available and the built-in recorder's Unsupported have none. */
function hasBackups(caps: DawCapabilities | undefined): boolean {
  const level = caps?.capabilities['backups']?.level;
  return level === 'supported' || level === 'experimental';
}

/** "about 2 minutes either side" for 120 s: whole minutes from a minute up, seconds below. */
function windowWords(seconds: number): string {
  return `about ${seconds >= 60 ? plural(Math.round(seconds / 60), 'minute') : plural(seconds, 'second')} either side`;
}

/** Whether a row's edit is text its box held because it is not a number (`onRefused`); every number the box reports is one the range accepts. */
function isNotANumber(row: BackupsRow, draft: string | undefined): boolean {
  return draft !== undefined && draft !== '' && row.field.number !== undefined && numberProblem(row.field.number, draft) !== undefined;
}

/** The value a row stands for: the edit when it is a number, else what is in force. */
function shown(row: BackupsRow, draft: string | undefined): number {
  return Number(draft && !isNotANumber(row, draft) ? draft : row.field.effectiveValue);
}

export type BackupsViewProps = {
  /** The DAW's name from the capability report. */
  daw: string;
  /** The capability's own sentence when backups are present but unavailable; the rows are not drawn then. */
  reason?: string;
  /** Why the capability report or the settings could not be read. */
  loadError?: string;
  onRetry?: () => unknown;
  rows: BackupsRow[];
  drafts: Record<string, string>;
  onChange: (key: string, value: string) => void;
  onCommit: (key: string) => void;
  onClearOverride: (key: string) => void;
};

/**
 * The Backups section as drawn: the capability's sentence, or the help and the two rows. A read that failed is told in a toast; the rows
 * already read stay, and with none Retry stands in their place. Props only, so the stories can show every state.
 */
export function BackupsView({ daw, reason, loadError, onRetry, rows, drafts, onChange, onCommit, onClearOverride }: BackupsViewProps) {
  useReadAgain(Boolean(loadError), () => Promise.resolve(onRetry?.()), { name: 'the backups settings', why: loadError });
  const row = (key: string) => rows.find((candidate) => candidate.field.key === key);
  const windowRow = row(WINDOW_KEY);
  const retention = row(RETENTION_KEY);
  return (
    // The Settings row above already carries the heading ("Audacity backups"), so the section is named, not headed again.
    <section aria-label="Backups" className="space-y-2 pt-3">
      {loadError && rows.length === 0 ? (
        onRetry && <IconButton action="retry" ref={keepFocusOnRemoval} type="button" onClick={() => void onRetry()} />
      ) : reason ? (
        <p style={{ color: 'var(--text-muted)' }}>{reason}</p>
      ) : (
        <>
          {windowRow && retention && (
            <p style={{ color: 'var(--text-muted)' }}>
              {daw} keeps a copy of the audio around an edit, {windowWords(shown(windowRow, drafts[WINDOW_KEY]))}, for{' '}
              {plural(shown(retention, drafts[RETENTION_KEY]), 'day')}.
            </p>
          )}
          {rows.map(({ field, scope }) => (
            // Leaving the box saves it; a blur that stays inside the row (Reset) does not.
            <div
              key={field.key}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onCommit(field.key);
              }}
            >
              <ScopedSetting
                field={field}
                scope={scope}
                value={drafts[field.key] ?? field.value}
                change={(value) => onChange(field.key, value)}
                onClearOverride={() => onClearOverride(field.key)}
              />
            </div>
          ))}
        </>
      )}
    </section>
  );
}

/** Each backups row at the layer in force, from the two reads: the project's field when it overrides, else Global's. */
function rowsOf(global: ScopedSettingField[], project: ScopedSettingField[]): BackupsRow[] {
  return KEYS.flatMap((key): BackupsRow[] => {
    const own = project.find((field) => field.key === key);
    if (own?.isSet) return [{ field: own, scope: 'project' }];
    const shared = global.find((field) => field.key === key);
    return shared ? [{ field: shared, scope: 'global' }] : [];
  });
}

/**
 * Settings > DAW: Backups (SNM-3b). Drawn only when the DAW reports the `backups` capability as built; when it
 * is there but unavailable (the DAW not running) the capability's own sentence stands in for the rows. The window
 * either side of an edit and the retention are the DAW tool's two number settings, edited through `ScopedSetting` and
 * saved when a box is left, at the layer the value comes from; a number past the store's range is saved as the nearest limit. It takes no props, so a Settings
 * page mounts it as `<BackupsSection />`. The report is read when it mounts, as the Editing drawer reads it.
 */
export function BackupsSection() {
  const system = usePort('system');
  // Asked on mount and again each time the DAW's report changes (Audacity connecting, a setting saved), so the row turns on when Audacity reports.
  const { caps: report, failed, error, retry } = useDawCapabilities();
  const caps = report ?? undefined;
  const [rows, setRows] = useState<BackupsRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // What `commit` reads: leaving a box can change its draft (a number past the range becomes the limit) in the same event that commits it,
  // before the state above has drawn.
  const latestDrafts = useRef(drafts);
  const holdDrafts = useCallback((next: Record<string, string>) => {
    latestDrafts.current = next;
    setDrafts(next);
  }, []);
  const [settingsError, setSettingsError] = useState('');
  // The settings are read only while the report calls for it; an error from a read the report no longer calls for is not shown (the capability's own
  // sentence stands in for the rows), and Retry would have nothing to read.
  const reads = Boolean(caps && hasBackups(caps) && caps.capabilities['backups']?.available);
  const loadError = failed ? describeApiError(error) : reads ? settingsError : '';

  const readSettings = useCallback(async () => {
    const [global, project] = await Promise.all([system.settingsForScope('global'), system.settingsForScope('project')]);
    setRows(rowsOf(global[TOOL] ?? [], project[TOOL] ?? []));
  }, [system]);

  // Only the latest read's answer is taken.
  const asked = useRef(0);
  const readShown = useCallback(() => {
    const mine = ++asked.current;
    return readSettings().then(
      () => void (mine === asked.current && setSettingsError('')),
      (cause: unknown) => void (mine === asked.current && setSettingsError(describeApiError(cause))),
    );
  }, [readSettings]);
  useEffect(() => {
    if (!reads) return undefined;
    void readShown();
    return () => void (asked.current += 1);
  }, [reads, caps, readShown]);

  const saveAgain = useRef<(scope: Scope, values: Record<string, string | null>) => Promise<void>>(async () => {});
  // Which save of each key went out last: the Retry of an earlier one does nothing, so it cannot write an older value over a newer one.
  const sent = useRef<Record<string, number>>({});
  const sends = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      overlay.dismissTopic(SAVE_TOPIC);
    };
  }, []);
  const save = useCallback(
    async (scope: Scope, values: Record<string, string | null>) => {
      const mine = ++sends.current;
      for (const key in values) sent.current[key] = mine;
      // The same save again, with what the box holds now; a cleared override stays cleared.
      const again = () => {
        if (!mounted.current || Object.keys(values).some((key) => sent.current[key] !== mine)) return;
        const held = latestDrafts.current;
        const now = Object.entries(values).map(([key, value]) => [key, value !== null && held[key] !== undefined ? held[key] || null : value] as const);
        const unsaveable = now.some(([key, value]) => {
          const row = latestRows.current.find((candidate) => candidate.field.key === key);
          return row !== undefined && value !== null && isNotANumber(row, value);
        });
        if (!unsaveable) void saveAgain.current(scope, Object.fromEntries(now));
      };
      try {
        await system.saveSettings(TOOL, scope, values);
        overlay.dismissTopic(SAVE_TOPIC);
        await readSettings();
        // Only what was saved leaves the form: what is being typed in the other box stays.
        holdDrafts(Object.fromEntries(Object.entries(latestDrafts.current).filter(([key]) => !(key in values))));
      } catch (error) {
        // Saving again is safe, and the box keeps what was typed. A section that is gone says it with no Retry.
        overlay.toast(`The change was not saved: ${apiErrorMessage(error)}.`, {
          tone: 'error',
          topic: SAVE_TOPIC,
          action: mounted.current ? retryAction(again) : undefined,
        });
      }
    },
    [readSettings, system, holdDrafts],
  );

  saveAgain.current = save;
  const latestRows = useRef(rows);
  latestRows.current = rows;

  const commit = (key: string) => {
    const row = rows.find((candidate) => candidate.field.key === key);
    const draft = latestDrafts.current[key];
    if (!row || draft === undefined || draft === row.field.value || isNotANumber(row, draft)) return;
    void save(row.scope, { [key]: draft === '' ? null : draft });
  };

  // Text that is not a number is held in its box, not saved: leaving the category or the page asks before it is dropped (#3877 N6).
  const held = rows.some((row) => isNotANumber(row, drafts[row.field.key]));
  useUnsavedDraft('audacity-backups', { dirty: held, label: 'a backups value that is not a number', discard: () => holdDrafts({}) });

  // The row is shown for a project that records with Audacity; a report that is not Audacity's yet (the old tool's, until Audacity connects) says so
  // here rather than leaving a label with no control. The report is read again when it changes, so the row turns on when Audacity reports.
  if (!loadError && !hasBackups(caps))
    return caps ? <p className="m-0 text-[0.8125rem] text-[var(--text-muted)]">Audacity has not reported its backups yet.</p> : null;
  const support = caps?.capabilities['backups'];
  return (
    <BackupsView
      daw={caps?.daw ?? ''}
      reason={support && !support.available ? (support.message ?? '') : undefined}
      loadError={loadError}
      onRetry={() => {
        retry();
        return reads ? readShown() : undefined;
      }}
      rows={rows}
      drafts={drafts}
      onChange={(key, value) => holdDrafts({ ...latestDrafts.current, [key]: value })}
      onCommit={commit}
      onClearOverride={(key) => void save('project', { [key]: null })}
    />
  );
}
