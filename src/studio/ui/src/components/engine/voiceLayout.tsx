import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { VoiceTracksLayout, VoiceTracksState } from '../../api/contracts/voiceTracks';
import { usePort } from '../../ports/usePort';

const FLAT: VoiceTracksState = { layout: 'flat', narratorCharacter: '', narratorGuids: [], notVoiceGuids: [], tracks: [] };

type VoiceSetup = {
  setup: VoiceTracksState;
  /** Why the last read failed, '' when it did not; the Voices card shows it. */
  readError: unknown;
  /** Takes a state the host answered with, so every picker sees the new layout at once. */
  replace: (next: VoiceTracksState) => void;
  /** Shows a change before the host has answered it. */
  show: (next: VoiceTracksState) => void;
  /** The last state the host answered with, what a failed save goes back to. */
  confirmed: () => VoiceTracksState;
  /** Reads the setup again, for the Retry of a failed read. */
  reload: () => void;
  /** Reads the setup again without resetting it, as the track state does after each read of the tracks: the host learns which tracks carry
   * which assignment from that read (a track renamed keeps its characters), so what the pickers show follows it. */
  refresh: () => void;
  /**
   * Starts a save. `newest` answers whether it is still the newest one for this project when the host replies: a save made anywhere else on
   * the same setup, or a switch of project, makes it stale, so a slow answer never undoes a newer change or lands in another project.
   * `confirm` keeps the host's answer to any save, newest or not, as the last confirmed state.
   */
  beginSave: () => { newest: () => boolean; confirm: (answer: VoiceTracksState) => void };
};

const VoiceSetupContext = createContext<VoiceSetup>({
  setup: FLAT,
  readError: '',
  replace: () => {},
  show: () => {},
  confirmed: () => FLAT,
  reload: () => {},
  refresh: () => {},
  beginSave: () => ({ newest: () => true, confirm: () => {} }),
});

/** An override of the project's layout for the pickers under it: the Engine panel of an Audacity project, which has no folders, is flat. */
export const VoiceLayoutContext = createContext<VoiceTracksLayout | null>(null);

/**
 * The project's voice setup (docs/prds/booth-voice-tracks.prd.md), read once per open project for the whole app: every track picker,
 * on the Engine panel or in a link dialog on Production, Editing or the Booth, offers a folder with no audio of its own as a chapter's
 * target when the layout is Voice folders. Until the read answers, or when it fails, the project is flat.
 */
export function VoiceSetupProvider({ projectFolder, children }: { projectFolder: string; children: ReactNode }) {
  const port = usePort('voiceTracks');
  const [setup, setSetup] = useState<VoiceTracksState>(FLAT);
  const [readError, setReadError] = useState<unknown>('');
  const [attempt, setAttempt] = useState(0);
  const saves = useRef(0);
  // The last state the host answered with, and the number of the save (or project switch) it answered.
  const known = useRef({ state: FLAT, at: 0 });
  const project = useRef(0);
  const replace = useCallback((next: VoiceTracksState) => {
    known.current = { state: next, at: saves.current };
    setSetup(next);
  }, []);
  useEffect(() => {
    let active = true;
    project.current += 1;
    saves.current += 1;
    replace(FLAT);
    setReadError('');
    if (!projectFolder) return;
    port
      .voiceTracksGet()
      .then((next) => active && replace(next))
      .catch((reason: unknown) => active && setReadError(reason));
    return () => {
      active = false;
    };
  }, [port, projectFolder, attempt, replace]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const show = useCallback((next: VoiceTracksState) => setSetup(next), []);
  const confirmed = useCallback(() => known.current.state, []);
  const refresh = useCallback(() => {
    if (!projectFolder) return;
    const mine = saves.current;
    port
      .voiceTracksGet()
      .then((next) => {
        // A save that began since this read started has the newer answer; an unchanged answer keeps the object, so nothing redraws.
        if (mine !== saves.current) return;
        setReadError('');
        known.current = { state: next, at: mine };
        setSetup((last) => (JSON.stringify(last) === JSON.stringify(next) ? last : next));
      })
      .catch((reason: unknown) => mine === saves.current && setReadError(reason));
  }, [port, projectFolder]);
  const beginSave = useCallback(() => {
    const mine = ++saves.current;
    const switched = project.current;
    return {
      newest: () => mine === saves.current,
      confirm: (answer: VoiceTracksState) => {
        if (switched === project.current && mine >= known.current.at) known.current = { state: answer, at: mine };
      },
    };
  }, []);
  const value = useMemo(
    () => ({ setup, readError, replace, show, confirmed, reload, refresh, beginSave }),
    [setup, readError, replace, show, confirmed, reload, refresh, beginSave],
  );
  return <VoiceSetupContext.Provider value={value}>{children}</VoiceSetupContext.Provider>;
}

export function useVoiceSetup(): VoiceSetup {
  return useContext(VoiceSetupContext);
}

/** The layout the track pickers here follow: an override from the Engine panel, else the project's. */
export function useVoiceLayout(): VoiceTracksLayout {
  const override = useContext(VoiceLayoutContext);
  const { setup } = useContext(VoiceSetupContext);
  return override ?? setup.layout;
}
