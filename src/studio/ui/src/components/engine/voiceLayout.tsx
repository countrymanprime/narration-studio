import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { VoiceTracksLayout, VoiceTracksState } from '../../api/contracts/voiceTracks';
import { usePort } from '../../ports/usePort';
import { readProjectStorage, writeProjectStorage } from '../../projectFolder';
import { readableFailure } from '../../api/errorMessage';
import { retryAction, type Notify } from '../primitives/Toast';
import { LAYOUT_UNREAD } from './destination';

const FLAT: VoiceTracksState = { layout: 'flat', narratorCharacter: '', narratorGuids: [], notVoiceGuids: [], tracks: [] };

/** The storage name of the layout each project last answered with, so a relaunch names its links before the host answers (#3295). */
export const VOICE_LAYOUT_KEY = 'voiceLayout';

function rememberedLayout(projectFolder: string): VoiceTracksLayout | null {
  const kept = readProjectStorage(VOICE_LAYOUT_KEY, projectFolder);
  return kept === 'flat' || kept === 'folders' ? kept : null;
}

/**
 * The layout a sentence follows: the project's, or `unknown` while its voice setup is not read (#3295). While the read is out the shared chapter
 * state says nothing about links at all (`held`), so `unknown` words are seen only once the read has failed; they name neither a track nor a folder.
 */
export type ShownLayout = VoiceTracksLayout | 'unknown';

type VoiceSetup = {
  setup: VoiceTracksState;
  /** The setup is what the host answered, not the flat stand-in used until it does (or when its read fails). */
  loaded: boolean;
  /** Why the last read failed, '' when it did not; the Voices card shows it. */
  readError: unknown;
  /** A project's setup is being read and this viewer has never seen its layout: nothing that names a chapter's link is known yet. */
  held: boolean;
  /** A project's setup could not be read: the layout is not known. */
  unknown: boolean;
  /** A project's setup is being read and has not answered yet. A remembered layout words the sentences meanwhile, but nothing is made or
   * switched on its strength: it can be stale. */
  reading: boolean;
  /** The layout this project last answered with, while it is being read; null once it is read or has failed, or if it never answered. */
  remembered: VoiceTracksLayout | null;
  /** Takes a state the host answered with, so every picker sees the new layout at once. */
  replace: (next: VoiceTracksState) => void;
  /** Shows a change before the host has answered it. */
  show: (next: VoiceTracksState) => void;
  /** Goes back to the last state the host answered with, for a failed save whose re-read failed too; a late answer to an older save then shows. */
  restore: () => void;
  /** Reads the setup again, for the Retry of a failed read. */
  reload: () => void;
  /** Reads the setup again without resetting it, as the track state does after each read of the tracks: the host learns which tracks carry
   * which assignment from that read (a track renamed keeps its characters), so what the pickers show follows it. */
  refresh: () => Promise<void>;
  /**
   * Starts a save. `newest` answers whether it is still the newest one for this project when the host replies: a save made anywhere else on
   * the same setup, or a switch of project, makes it stale, so a slow answer never undoes a newer change or lands in another project.
   * `confirm` keeps the host's answer to any save, newest or not, as the last confirmed state.
   */
  beginSave: () => { newest: () => boolean; confirm: (answer: VoiceTracksState) => void };
};

const VoiceSetupContext = createContext<VoiceSetup>({
  setup: FLAT,
  loaded: false,
  readError: '',
  held: false,
  unknown: false,
  reading: false,
  remembered: null,
  replace: () => {},
  show: () => {},
  restore: () => {},
  reload: () => {},
  refresh: () => Promise.resolve(),
  beginSave: () => ({ newest: () => true, confirm: () => {} }),
});

/** An override of the project's layout for the pickers under it: the Engine panel of an Audacity project, which has no folders, is flat. */
export const VoiceLayoutContext = createContext<VoiceTracksLayout | null>(null);

/**
 * The project's voice setup (docs/prds/booth-voice-tracks.prd.md), read once per open project for the whole app: every track picker,
 * on the Engine panel or in a link dialog on Production, Editing or the Booth, offers a folder with no audio of its own as a chapter's
 * target when the layout is Voice folders. Until the read answers, the layout is the one this project last answered with, or not known
 * (`held`) when it never has; a failed read leaves it `unknown`.
 */
export function VoiceSetupProvider({ projectFolder, notify, children }: { projectFolder: string; notify?: Notify; children: ReactNode }) {
  const port = usePort('voiceTracks');
  const [setup, setSetup] = useState<VoiceTracksState>(FLAT);
  const [readError, setReadError] = useState<unknown>('');
  const [attempt, setAttempt] = useState(0);
  const saves = useRef(0);
  // The last state the host answered with, and the number of the save (or project switch) it answered.
  const known = useRef({ state: FLAT, at: 0 });
  const project = useRef(0);
  // True while the screen shows what `restore` put back, so an older save's late answer is drawn too.
  const restored = useRef(false);
  const folder = useRef(projectFolder);
  const keep = useCallback((next: VoiceTracksState) => {
    if (next !== FLAT) writeProjectStorage(VOICE_LAYOUT_KEY, folder.current, next.layout);
  }, []);
  const replace = useCallback(
    (next: VoiceTracksState) => {
      restored.current = false;
      known.current = { state: next, at: saves.current };
      keep(next);
      setSetup(next);
    },
    [keep],
  );
  useEffect(() => {
    let active = true;
    folder.current = projectFolder;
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
  const restore = useCallback(() => {
    restored.current = true;
    setSetup(known.current.state);
  }, []);
  const refresh = useCallback(() => {
    if (!projectFolder) return Promise.resolve();
    const mine = saves.current;
    return port
      .voiceTracksGet()
      .then((next) => {
        // A save that began since this read started has the newer answer; an unchanged answer keeps the object, so nothing redraws.
        if (mine !== saves.current) return;
        setReadError('');
        known.current = { state: next, at: mine };
        keep(next);
        setSetup((last) => (JSON.stringify(last) === JSON.stringify(next) ? last : next));
      })
      .catch((reason: unknown) => {
        if (mine === saves.current) setReadError(reason);
      });
  }, [port, projectFolder, keep]);
  // One toast for the whole app while the layout is not known, whichever screen is open (#3295). A later read that fails over a setup
  // already shown is the Voices card's to say (`useVoiceTracks`).
  const unread = Boolean(readError) && setup === FLAT;
  useEffect(() => {
    if (unread)
      notify?.(
        `${LAYOUT_UNREAD}: ${readableFailure(readError, 'the host gave no reason').replace(/\.$/, '')}.`,
        'error',
        retryAction(() => void refresh()),
      );
  }, [unread, readError, notify, refresh]);
  const beginSave = useCallback(() => {
    restored.current = false;
    const mine = ++saves.current;
    const switched = project.current;
    return {
      newest: () => mine === saves.current,
      confirm: (answer: VoiceTracksState) => {
        if (switched !== project.current || mine < known.current.at) return;
        known.current = { state: answer, at: mine };
        keep(answer);
        if (restored.current) setSetup(answer);
      },
    };
  }, [keep]);
  const value = useMemo(() => {
    const loaded = setup !== FLAT;
    const open = Boolean(projectFolder) && !loaded;
    const reading = open && !readError;
    const remembered = reading ? rememberedLayout(projectFolder) : null;
    const held = reading && !remembered;
    return { setup, loaded, readError, held, unknown: open && Boolean(readError), reading, remembered, replace, show, restore, reload, refresh, beginSave };
  }, [projectFolder, setup, readError, replace, show, restore, reload, refresh, beginSave]);
  return <VoiceSetupContext.Provider value={value}>{children}</VoiceSetupContext.Provider>;
}

export function useVoiceSetup(): VoiceSetup {
  return useContext(VoiceSetupContext);
}

/** The layout the track pickers here follow: an override from the Engine panel, else the project's. */
export function useVoiceLayout(): ShownLayout {
  const override = useContext(VoiceLayoutContext);
  const { setup, held, unknown, remembered } = useContext(VoiceSetupContext);
  return override ?? (held || unknown ? 'unknown' : (remembered ?? setup.layout));
}
