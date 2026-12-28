import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { VoiceTracksLayout, VoiceTracksState } from '../../api/contracts/voiceTracks';
import { usePort } from '../../ports/usePort';
import { useReadsMessage, useToldRead, type ReadAgain } from '../storybible/useToldRead';
import { readProjectStorage, writeProjectStorage } from '../../projectFolder';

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
  /** The read of the setup and its Retry, which reads it without resetting it. */
  again: ReadAgain;
  /** The Retry of the one message a failed read says, which reads the setup again; every Retry for it runs this. */
  retryRead: () => Promise<void> | undefined;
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
  retryRead: () => undefined,
  held: false,
  unknown: false,
  reading: false,
  remembered: null,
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
 * target when the layout is Voice folders. Until the read answers, the layout is the one this project last answered with,
 * or not known (`held`) when it never has; a failed read leaves it `unknown`, with one message for the whole app.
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
  const folder = useRef(projectFolder);
  const keep = useCallback((next: VoiceTracksState) => {
    if (next !== FLAT) writeProjectStorage(VOICE_LAYOUT_KEY, folder.current, next.layout);
  }, []);
  const replace = useCallback(
    (next: VoiceTracksState) => {
      restored.current = false;
      known.current = { state: next, at: saves.current };
      keep(next);
      setLoaded(true);
      setSetup(next);
    },
    [keep],
  );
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
      keep(next);
      setLoaded(true);
      setSetup((last) => (JSON.stringify(last) === JSON.stringify(next) ? last : next));
    },
  });
  useEffect(() => {
    folder.current = projectFolder;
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
        keep(answer);
        if (restored.current) setSetup(answer);
      },
    };
  }, [keep]);
  const again = useMemo(() => ({ what, unread, failure, busy, run }), [what, unread, failure, busy, run]);
  // Said here, once, since every screen that names a chapter's link misses it, not only the cards that show the setup (#3295, #3850).
  const retryRead = useReadsMessage([again], 'the voice setup');
  const value = useMemo(() => {
    const open = Boolean(projectFolder) && !loaded;
    const reading = open && !again.unread;
    const remembered = reading ? rememberedLayout(projectFolder) : null;
    const held = reading && !remembered;
    const unknown = open && again.unread;
    return { setup, loaded, again, retryRead, held, unknown, reading, remembered, replace, show, restore, refresh, beginSave };
  }, [projectFolder, setup, loaded, again, retryRead, replace, show, restore, refresh, beginSave]);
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
