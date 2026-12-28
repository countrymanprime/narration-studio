import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { VoiceTracksLayout, VoiceTracksState } from '../../api/contracts/voiceTracks';
import { usePort } from '../../ports/usePort';
import { useToldRead, type ReadAgain } from '../storybible/useToldRead';

const FLAT: VoiceTracksState = { layout: 'flat', narratorCharacter: '', narratorGuids: [], notVoiceGuids: [], tracks: [] };

type VoiceSetup = {
  setup: VoiceTracksState;
  /** The setup is what the host answered, not the flat stand-in used until it does (or when its read fails). */
  loaded: boolean;
  /** The read of the setup and its Retry, which reads it without resetting it. */
  again: ReadAgain;
  /** Takes a state the host answered with, so every picker sees the new layout at once. */
  replace: (next: VoiceTracksState) => void;
  /** Shows a change before the host has answered it. */
  show: (next: VoiceTracksState) => void;
  /** Goes back to the last state the host answered with, for a failed save whose re-read failed too; a late answer to an older save then shows. */
  restore: () => void;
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

const NOT_READ: ReadAgain = { what: '', unread: false, busy: false, run: () => undefined };

const VoiceSetupContext = createContext<VoiceSetup>({
  setup: FLAT,
  loaded: false,
  again: NOT_READ,
  replace: () => {},
  show: () => {},
  restore: () => {},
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
  // The host has answered for this project: a change shown before it has is not what is saved.
  const [loaded, setLoaded] = useState(false);
  const saves = useRef(0);
  // The last state the host answered with, and the number of the save (or project switch) it answered.
  const known = useRef({ state: FLAT, at: 0 });
  const project = useRef(0);
  // True while the screen shows what `restore` put back, so an older save's late answer is drawn too.
  const restored = useRef(false);
  const replace = useCallback((next: VoiceTracksState) => {
    restored.current = false;
    known.current = { state: next, at: saves.current };
    setLoaded(true);
    setSetup(next);
  }, []);
  const {
    read,
    again: { what, unread, failure, busy, run },
  } = useToldRead({
    what: 'The voice setup',
    ask: async () => {
      for (;;) {
        const mine = saves.current;
        const next = await port.voiceTracksGet();
        // `show` drops an answer older than a save. With nothing known yet that would count as read and leave the stand-in, so it is read again.
        if (mine === saves.current || known.current.state !== FLAT) return { mine, next };
      }
    },
    show: ({ mine, next }) => {
      // A save, or a switch of project, that began since this read started has the newer answer; an unchanged answer keeps the object, so nothing redraws.
      if (mine !== saves.current) return;
      known.current = { state: next, at: mine };
      setLoaded(true);
      setSetup((last) => (JSON.stringify(last) === JSON.stringify(next) ? last : next));
    },
  });
  useEffect(() => {
    project.current += 1;
    saves.current += 1;
    replace(FLAT);
    setLoaded(false);
    if (projectFolder) void read();
  }, [projectFolder, replace, read]);
  const show = useCallback((next: VoiceTracksState) => setSetup(next), []);
  const restore = useCallback(() => {
    restored.current = true;
    setSetup(known.current.state);
  }, []);
  const refresh = useCallback(() => {
    if (projectFolder) void read();
  }, [projectFolder, read]);
  const beginSave = useCallback(() => {
    restored.current = false;
    const mine = ++saves.current;
    const switched = project.current;
    return {
      newest: () => mine === saves.current,
      confirm: (answer: VoiceTracksState) => {
        if (switched !== project.current || mine < known.current.at) return;
        known.current = { state: answer, at: mine };
        if (restored.current) setSetup(answer);
      },
    };
  }, []);
  const again = useMemo(() => ({ what, unread, failure, busy, run }), [what, unread, failure, busy, run]);
  const value = useMemo(
    () => ({ setup, loaded, again, replace, show, restore, refresh, beginSave }),
    [setup, loaded, again, replace, show, restore, refresh, beginSave],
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
