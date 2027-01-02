import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScopedSettingField } from '../../../api/contracts/system';
import { usePort } from '../../../ports/usePort';
import { FX_CAP_MAX, FX_CAP_MIN, FX_CAP_PCT } from './effectsMath';
import { clamp } from '../../../clamp';
import { useReadAgain } from '../../layout/useReadAgain';

/** Editing.fx_cap_pct: the share of a chapter, a whole percent, effects may cover before the tab warns. The host keeps it for the project. */
const TOOL = 'Editing';
const KEY = 'fx_cap_pct';
/**
 * The cap a settings answer holds: Editing.fx_cap_pct's effective value, or FX_CAP_PCT when the field is absent (an older host) or holds
 * anything but a whole number from 1 to 100, as the host itself reads one.
 */
export function fxCapOf(fields: Record<string, ScopedSettingField[]>): number {
  const field = fields[TOOL]?.find((f) => f.key === KEY);
  const value = Number(field?.effectiveValue);
  return field && field.effectiveValue !== '' && Number.isInteger(value) && value >= FX_CAP_MIN && value <= FX_CAP_MAX ? value : FX_CAP_PCT;
}

export interface FxCapState {
  /** The cap the strip and Add effect judge against: FX_CAP_PCT until the setting is read, and while it cannot be. */
  cap: number;
  /** False until the setting is read; the field stays off until then. */
  ready: boolean;
  /** Why a change to the cap was not kept, or ''. A read that fails is the app's to try again and to say (#5046). */
  error: string;
  /** Reads the cap again, after a read that failed, and settles once it has answered; absent while the last read answered. */
  retry?: () => Promise<void>;
  setCap: (pct: number) => void;
}

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The coverage cap through the settings port, at project scope. A change shows at once and is saved as a whole percent within 1 to 100;
 * a refusal puts the stored cap back and keeps the host's sentence.
 */
export function useFxCap(): FxCapState {
  const system = usePort('system');
  const [cap, setLocal] = useState(FX_CAP_PCT);
  const [ready, setReady] = useState(false);
  // Apart, so the read that follows a refused save does not take away what the save said.
  const [readError, setReadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [version, setVersion] = useState(0);
  // Only the newest read's answer counts.
  const reads = useRef(0);
  const saves = useRef(0);

  // The setting lives in the host and can change elsewhere (Settings has the same row), and a read that failed has no other way back, so the
  // cap is read again whenever the window is focused.
  useEffect(() => {
    const again = () => setVersion((v) => v + 1);
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, []);

  const read = useCallback(() => {
    const mine = ++reads.current;
    return system.settingsForScope('project').then(
      (fields) => {
        if (mine !== reads.current) return;
        setLocal(fxCapOf(fields));
        setReady(true);
        setReadError('');
      },
      (e) => {
        if (mine === reads.current) setReadError(why(e));
      },
    );
  }, [system]);
  useEffect(() => {
    void read();
  }, [read, version]);

  const setCap = useCallback(
    (pct: number) => {
      const next = clamp(Math.round(pct), FX_CAP_MIN, FX_CAP_MAX);
      setLocal(next);
      // Only the newest save speaks: an older one that fails after a newer one succeeded must not put its error up or its old value back.
      const mine = ++saves.current;
      setSaveError('');
      system.saveSettings(TOOL, 'project', { [KEY]: String(next) }).then(
        () => mine === saves.current && setSaveError(''),
        (e) => {
          if (mine !== saves.current) return;
          setSaveError(why(e));
          setVersion((v) => v + 1);
        },
      );
    },
    [system],
  );

  const again = useReadAgain(Boolean(readError), read, { name: 'the effect cap', why: readError });
  const error = saveError ? `The effect cap was not saved: ${saveError}` : '';
  return { cap, ready, error, retry: readError ? again.press : undefined, setCap };
}
