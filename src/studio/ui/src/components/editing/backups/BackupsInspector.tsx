import type { ReactNode } from 'react';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { TooltipTarget } from '../../primitives/Tooltip';
import type { DawBackup } from '../../../api/contracts/daw';
import { IconButton } from '../../primitives/IconButton';
import { NumberInput } from '../../primitives/NumberInput';
import { SectionLabel } from '../../primitives/SectionLabel';
import { clock, clockRangeShown } from '../../../clock';
import { BACKUPS_TEXT, dayOf } from './backupsText';
import type { BackupsGate } from './useBackups';
import type { BackupSettingsState } from './useBackupSettings';

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex justify-between gap-2">
    <span className="text-[var(--text-muted)]">{name}</span>
    <span>{children}</span>
  </div>
);

const MONO = "font-['IBM_Plex_Mono',ui-monospace,monospace]";

/**
 * The backup settings: whether to keep them, how much audio each one clones either side of the change, and how long they are kept; then the
 * backup picked in the list, with Put this back. The limits of each number are the settings' own.
 */
export function BackupsInspector({
  settings,
  gate,
  backup,
  chapterName,
  total,
  onRestore,
}: {
  settings: Pick<BackupSettingsState, 'settings' | 'error' | 'retry' | 'setWindow' | 'setRetention'>;
  gate: BackupsGate;
  backup: DawBackup | null;
  chapterName: string;
  /** The chapter's length, in seconds. */
  total: number;
  onRestore: (id: string) => void;
}) {
  const s = settings.settings;
  const reason = gate.ok ? undefined : gate.reason || BACKUPS_TEXT.off;
  useErrorToast(settings.error, settings.retry);
  const unread = !s && settings.error ? 'The backup settings could not be read.' : '';
  return (
    <section aria-label="Backup settings" className="flex flex-col gap-3">
      <h3 className="m-0 font-['Barlow_Condensed',sans-serif] text-lg font-semibold">Backups</h3>
      <p className="m-0 text-[length:var(--font-size-sm)] text-[var(--text-muted)]">{BACKUPS_TEXT.scope}</p>
      {s && reason ? (
        <p id="bknote" className="m-0 text-[length:var(--font-size-sm)] text-[var(--text-muted)]">
          {reason}
        </p>
      ) : null}
      {/* The two boxes are there in every state, off and empty until the settings are read, so a failed read moves nothing. */}
      <label className="flex flex-col gap-1">
        <SectionLabel>{BACKUPS_TEXT.window}</SectionLabel>
        <TooltipTarget text={unread}>
          <NumberInput
            data-bkwin
            label={BACKUPS_TEXT.window}
            allowEmpty
            disabled={!s}
            value={s?.window.value ?? null}
            min={s?.window.min}
            max={s?.window.max}
            step={s?.window.step}
            onValueChange={(seconds) => {
              if (seconds !== null) settings.setWindow(seconds);
            }}
          />
        </TooltipTarget>
      </label>
      <label className="flex flex-col gap-1">
        <SectionLabel>{BACKUPS_TEXT.retention}</SectionLabel>
        <TooltipTarget text={unread}>
          <NumberInput
            data-bkkeep
            label={BACKUPS_TEXT.retention}
            allowEmpty
            disabled={!s}
            value={s?.retention.value ?? null}
            min={s?.retention.min}
            max={s?.retention.max}
            step={s?.retention.step}
            onValueChange={(days) => {
              if (days !== null) settings.setRetention(days);
            }}
          />
        </TooltipTarget>
      </label>
      {backup ? (
        <>
          <SectionLabel>{BACKUPS_TEXT.selected}</SectionLabel>
          <div className="flex flex-col gap-1 text-sm">
            <Fact name="Chapter">{chapterName}</Fact>
            <Fact name="What">{backup.label ?? ''}</Fact>
            <Fact name="Covers">
              <span className={MONO}>
                {clockRangeShown(backup.start, backup.end, { full: true })} of {clock(total, { full: true })}
              </span>
            </Fact>
            <Fact name="Made">
              <span className={MONO}>{dayOf(backup.createdAt)}</span>
            </Fact>
          </div>
          <div className="flex items-center gap-2">
            <span className="flex-1" />
            <IconButton action="undo" label={BACKUPS_TEXT.restore} data-bkput disabledReason={reason} onClick={() => onRestore(backup.id)} />
          </div>
        </>
      ) : null}
    </section>
  );
}
