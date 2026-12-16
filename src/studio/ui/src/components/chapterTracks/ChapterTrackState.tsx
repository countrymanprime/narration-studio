import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { cutHostWords } from './chapterLink';
import type { TrackMapping } from '../../types';
import type { TracksProject, TracksSource } from '../../api/contracts/tracks';
import type { ChapterTrackLinks } from '../../api/contracts/chapterTrackMap';
import { usePort } from '../../ports/usePort';
import {
  AbandonedRead,
  LIVE_TRACKS_BACKOFF_MAX_MS,
  LIVE_TRACKS_POLL_MS,
  TRACKS_READ_TOPIC,
  untilAbandoned,
  useLiveTracks,
  type LiveTracks,
} from '../engine/useLiveTracks';
import { useVoiceSetup, VoiceSetupProvider } from '../engine/voiceLayout';
import { retryAction, type Notify } from '../primitives/Toast';
import { folderKey } from '../../projectFolder';
import { describeApiError } from '../../api/errorMessage';

/**
 * The project's tracks and the chapter-to-track links, read once for every screen that watches them (#3269: "those should all be a
 * synchronized thing"). Before this, each screen read the DAW on its own schedule with its own error handling, so the Engine list, the
 * linking and the Booth could show different tracks for the same chapter.
 */
export type ChapterTrackState = {
  /** REAPER's tracks now when it has the linked project open, else the saved file's; undefined before the first read answers. */
  project?: TracksProject;
  source?: TracksSource;
  /** Every confirmed chapter-to-track link the host holds, read with the tracks. */
  mappings: TrackMapping[];
  /** Every narration chapter's link state, candidates and warnings, with the tracks they name, read with the links; undefined until a screen that asks for it (`detail`) has had its first answer. */
  details?: ChapterTrackLinks;
  /** When the links last answered (Unix ms), tracks or no tracks; null before the first. A screen that reads the links alone waits on this. */
  linksReadAt: number | null;
  /** When the tracks last answered (Unix ms); null before the first. A change means everything above is a fresh read. */
  readAt: number | null;
  /** Replaces the links shown with these, for a change whose answer already says what they are (an unlink); the next read reconciles. */
  applyMappings: (next: TrackMapping[]) => void;
  /** The manuscript document the links belong to (what a check is started against): the last links answer's, read now when none has come yet. */
  readDocumentId: () => Promise<string>;
  /** Reads the links alone now and answers them (a change made here, a panel told they changed); rejects when the read fails. */
  refreshLinks: () => Promise<TrackMapping[]>;
  /** The state is being read for this project (a DAW file is linked and a screen watches): until `readAt` is set, an empty answer means not read yet. */
  reading: boolean;
  /** The links (with each chapter's link state, when a screen asks for it) have not answered yet and no read of them has failed: what is not there is being read, not missing. */
  linksPending: boolean;
  /** The last read failed after a good one: what is shown is from `readAt`. */
  stale: boolean;
  /** Reads the tracks and the links now as a press does (a button, a toast's Retry): a failure toasts and the status line spins. */
  refresh: () => void;
  /** Reads them now quietly, as the timer does: a changed read key (the linked file, Check again, a relink). */
  reread: () => void;
  /** The whole live read, for the Engine panel's status line, Refresh button and inline error: why the tracks are the saved file's, whether
   * a read is running, the error of a failed one, and `join` (the Link chapters dialog opening). */
  live: LiveTracks;
};

const NO_LIVE: LiveTracks = {
  reason: '',
  message: '',
  readAt: null,
  busy: false,
  refreshing: false,
  stale: false,
  error: '',
  following: false,
  refresh: () => {},
  recheck: async () => ({ failed: false }),
  reread: () => {},
  join: () => {},
};
const EMPTY: ChapterTrackState = {
  mappings: [],
  linksReadAt: null,
  readAt: null,
  reading: false,
  linksPending: false,
  stale: false,
  refresh: () => {},
  reread: () => {},
  applyMappings: () => {},
  refreshLinks: () => Promise.resolve([]),
  readDocumentId: () => Promise.reject(new Error('The chapter links are not being read for a project.')),
  live: NO_LIVE,
};

/** What a screen asks the state to read: the tracks with the links (`tracks`), or the links alone (`links`: the Audacity panel, which has no REAPER tracks to read). */
type WatchKind = 'tracks' | 'links' | 'detail';
type Watch = { state: ChapterTrackState; watch: (kind: WatchKind) => () => void; defaultWants: boolean; projectFolder: string };

const NO_WATCH: Watch = { state: EMPTY, watch: () => () => {}, defaultWants: true, projectFolder: '' };
/** The default of the context: no provider above. */
const NO_PROVIDER: Watch = { ...NO_WATCH };
const ChapterTrackStateContext = createContext<Watch>(NO_PROVIDER);

/**
 * The app's mounted state, for a component drawn outside its provider: the overlay host draws every dialog and panel the overlay service opens
 * beside the app, not inside it, so a dialog that reads the chapter tracks (Check recordings) would otherwise read an empty state of its own.
 * The provider registers itself here while it is mounted; a consumer with no provider above it reads this one (#3413). A test or story with its
 * own provider never reaches it, and with none gets the empty state.
 */
let mounted: Watch | undefined;
const mountedListeners = new Set<() => void>();
function setMounted(next: Watch | undefined) {
  mounted = next;
  mountedListeners.forEach((listener) => listener());
}
const subscribeMounted = (listener: () => void) => {
  mountedListeners.add(listener);
  return () => void mountedListeners.delete(listener);
};
const readMounted = () => mounted;

/**
 * Mounted once, in the app shell. It reads (the live track list over the saved file, and the links) only while a screen wants it
 * (`useChapterTrackState`), on window focus and every few seconds while visible, and toasts a failed read once with a Retry; the tracks are
 * read by `useLiveTracks`, the Engine panel's former own reader. `enabled` is what a screen gets that does not say (the project has a DAW
 * file linked and the DAW is not Audacity); a screen that says (`useChapterTrackState({ enabled })`) is not bound by it, and the state reads
 * while any screen wants it.
 */
export function ChapterTrackStateProvider({
  projectFolder,
  enabled,
  notify,
  children,
}: {
  projectFolder: string;
  enabled: boolean;
  notify: Notify;
  children: ReactNode;
}) {
  const trackMap = usePort('chapterTrackMap');
  const [watchers, setWatchers] = useState(0);
  const [linkWatchers, setLinkWatchers] = useState(0);
  // Screens that also want each chapter's link state (status, candidates, warnings): the links are then read with that detail.
  const [detailWatchers, setDetailWatchers] = useState(0);
  // A toast's Retry pressed after the last screen left still reads once: the reading stays on until that read has ended.
  const [oneShot, setOneShot] = useState(false);
  const reading = (watchers > 0 || oneShot) && !!projectFolder;
  // The links alone are read for a screen that wants only them (no polling: they are read when it asks and when a change is made).
  const readingLinks = reading || ((linkWatchers > 0 || detailWatchers > 0) && !!projectFolder);
  const wantDetail = detailWatchers > 0;
  const wantDetailRef = useRef(false);
  wantDetailRef.current = wantDetail;
  const retryRef = useRef<() => void>(() => {});
  const live = useLiveTracks({ enabled: reading, readKey: folderKey(projectFolder), notify, onRetry: () => retryRef.current() });
  const [mappings, setMappings] = useState<TrackMapping[]>([]);
  const [mappingsAt, setMappingsAt] = useState<number | null>(null);
  const [details, setDetails] = useState<ChapterTrackLinks>();
  const refreshLive = live.refresh;
  const recheckLive = live.recheck;
  const rereadLive = live.reread;
  // Whether the last links read failed: a run of failed reads is one toast, and a failed read marks everything shown as from `readAt`.
  const linksFailing = useRef(false);
  const retryPressed = useRef(false);
  const [linksStale, setLinksStale] = useState(false);
  // The newest links read's number and whether one is in flight: the tracks answering again never restarts a read that has not answered, so
  // a read that never returns is given up after LIVE_TRACKS_ABANDON_MS on its own, however often the tracks answer, and is no failure.
  const linksRun = useRef(0);
  const mappingsRef = useRef<TrackMapping[]>([]);
  const documentIdRef = useRef('');
  // The newest links read's promise: a read it superseded settles with it, so a caller that waited on the older one (a change's re-read) is
  // answered with the links as of the newest read, never with the old ones, and a hung older read never fails its caller after the fact.
  const newestLinks = useRef<Promise<TrackMapping[]>>(Promise.resolve([]));
  const linksBusy = useRef(false);
  // A links read given up after LIVE_TRACKS_ABANDON_MS is retried on the same backoff as the tracks' (5 s, 10 s, ... LIVE_TRACKS_BACKOFF_MAX_MS), however the
  // tracks fare: with them hung too, and for a screen that wants only the links, nothing else would read again. A good read ends it.
  const abandons = useRef(0);
  const retryTimer = useRef(0);
  // The newest read whose answer is shown: a given-up read that answers late is applied only while no newer read has answered (#4303).
  const appliedRun = useRef(0);
  const readLinksRef = useRef<(force: boolean, mode?: 'toast' | 'throw') => Promise<TrackMapping[]>>(() => Promise.resolve([]));
  const readingLinksRef = useRef(false);

  const readLinks = useCallback(
    (force: boolean, mode: 'toast' | 'throw' = 'toast') => {
      if (linksBusy.current && !force) return newestLinks.current;
      const run = ++linksRun.current;
      linksBusy.current = true;
      const pressed = retryPressed.current;
      retryPressed.current = false;
      // What a read a newer one superseded answers with: the newest read's answer. A caller that shows its own failure (`throw`) gets the failure; one
      // that does not hold the result (the poll, a press) must not be handed a rejection nobody catches.
      const supersededAnswer = () => (mode === 'throw' ? newestLinks.current : newestLinks.current.catch(() => mappingsRef.current));
      // The detail is one more read of the same host state, asked for only while a screen wants it, answered with the links.
      const wantsDetail = wantDetailRef.current;
      // A failed detail does not fail the links every other screen shows: the links apply, and the state is marked stale (null = failed).
      const detailRead = wantsDetail ? trackMap.chapterTrackLinks().catch(() => null) : Promise.resolve(undefined);
      const both = Promise.all([trackMap.chapterTrackMapList(), detailRead]);
      const apply = ([answer, detail]: Awaited<typeof both>) => {
        appliedRun.current = run;
        abandons.current = 0;
        window.clearTimeout(retryTimer.current);
        linksFailing.current = false;
        setLinksStale(detail === null);
        mappingsRef.current = answer.mappings;
        documentIdRef.current = answer.documentId;
        setMappings(answer.mappings);
        if (detail) setDetails(detail);
        setMappingsAt(Date.now());
        return answer.mappings;
      };
      const read = untilAbandoned(both)
        .then((answered) => {
          // A read a newer one superseded still answers for the moment it read, and is applied unless a newer read has answered (the abandon rule below): a host
          // that is always a little over the wait would otherwise never show the links, and the tracks would show without them.
          if (run !== linksRun.current) {
            if (appliedRun.current < run) apply(answered);
            return supersededAnswer();
          }
          return apply(answered);
        })
        .catch((reason: unknown) => {
          // A read a newer one superseded is silent whatever its caller asked: its answer is not the current one, so a failure of it is no
          // news (a hung read's limit firing after the change that replaced it worked).
          if (run !== linksRun.current) return supersededAnswer();
          // A read that never returned is given up quietly, for every caller (a press, a check, a dialog too): no toast, no failure, what is shown stays, and
          // a retry is scheduled. The answer, should it still come, is applied unless a newer read has answered.
          if (reason instanceof AbandonedRead) {
            both.then(
              (late) => {
                if (appliedRun.current < run) apply(late);
              },
              () => {},
            );
            abandons.current += 1;
            const wait = Math.min(LIVE_TRACKS_POLL_MS * 2 ** Math.min(abandons.current - 1, 10), LIVE_TRACKS_BACKOFF_MAX_MS);
            window.clearTimeout(retryTimer.current);
            retryTimer.current = window.setTimeout(() => {
              if (readingLinksRef.current) void readLinksRef.current(false);
            }, wait);
            return mappingsRef.current;
          }
          setLinksStale(true);
          // A caller that shows the failure itself (`refreshLinks`) asks for none from here.
          if (mode === 'toast' && (pressed || !linksFailing.current))
            notify(cutHostWords(describeApiError(reason)), 'error', retryAction(retryRef.current), undefined, undefined, TRACKS_READ_TOPIC);
          // Only a read that toasted counts as a run of failures: a caller that showed the failure itself must not silence the next toast.
          if (mode === 'toast') linksFailing.current = true;
          // The state's own reads end here (the toast said it); a caller that asked to show the failure gets it.
          if (mode === 'throw') throw reason;
          return mappingsRef.current;
        })
        .finally(() => {
          if (run === linksRun.current) linksBusy.current = false;
        });
      newestLinks.current = read;
      return read;
    },
    [trackMap, notify],
  );
  readLinksRef.current = readLinks;

  // A press (Refresh, a toast's Retry) reads the tracks and the links again; a quiet re-read (a changed read key) does the same without the
  // press's spinner or its extra toast.
  const refresh = useCallback(() => {
    readLinks(true);
    refreshLive();
  }, [readLinks, refreshLive]);
  // The check on a link the chapter already has is a press too: it reads the tracks and the links and answers what the tracks read found (the
  // table says it), or `failed` when either read did, with that read's one toast.
  const recheck = useCallback(async () => {
    const linksRead = readLinks(true, 'throw').then(
      () => true,
      (reason: unknown) => {
        // This one toasts, so it counts as a toasted failure: the poll that follows does not toast the same outage again.
        linksFailing.current = true;
        notify(cutHostWords(describeApiError(reason)), 'error', retryAction(retryRef.current), undefined, undefined, TRACKS_READ_TOPIC);
        return false;
      },
    );
    const read = await recheckLive();
    return (await linksRead) ? read : { ...read, failed: true };
  }, [readLinks, recheckLive, notify]);
  const reread = useCallback(() => {
    readLinks(true);
    rereadLive();
  }, [readLinks, rereadLive]);
  const retry = useCallback(() => {
    retryPressed.current = true;
    setOneShot(true);
    refresh();
  }, [refresh]);
  retryRef.current = retry;

  // The one-shot read ends when the read it started has: then, with nobody watching, the reading goes off again.
  const sawBusy = useRef(false);
  useEffect(() => {
    if (!oneShot) return;
    if (live.busy) {
      sawBusy.current = true;
      return;
    }
    if (sawBusy.current && watchers === 0) {
      sawBusy.current = false;
      setOneShot(false);
    }
  }, [oneShot, live.busy, watchers]);

  // The links are read each time the tracks answer (unless one is still out), so the two describe one moment; a failed links read keeps the
  // last answer.
  readingLinksRef.current = readingLinks;
  useEffect(() => () => window.clearTimeout(retryTimer.current), []);
  useEffect(() => {
    if (!readingLinks) {
      // Nobody wants it: the next watcher starts clean, and a failure it meets is toasted again.
      linksFailing.current = false;
      abandons.current = 0;
      window.clearTimeout(retryTimer.current);
      return;
    }
    readLinks(false);
  }, [readingLinks, live.readAt, readLinks]);

  // The host learns which tracks carry which voice assignment from each read of the tracks (so a renamed track keeps its characters): the
  // voice setup the pickers and the Booth show is read again after each, so they never differ from what the host decides.
  const { refresh: refreshVoiceSetup } = useVoiceSetup();
  useEffect(() => {
    if (live.readAt !== null) refreshVoiceSetup();
  }, [live.readAt, refreshVoiceSetup]);

  const watch = useCallback((kind: WatchKind) => {
    const set = kind === 'tracks' ? setWatchers : kind === 'detail' ? setDetailWatchers : setLinkWatchers;
    set((n) => n + 1);
    return () => set((n) => n - 1);
  }, []);
  // A change whose answer already says what the links are: shown at once, reconciled by the next read.
  const applyMappings = useCallback(
    (next: TrackMapping[]) => {
      mappingsRef.current = next;
      // This answer is newer than every read sent so far: one of them answering later must not put the old links back.
      appliedRun.current = linksRun.current;
      setMappings(next);
      setMappingsAt(Date.now());
      // The links' detail (status, candidates) is not in the answer to a change, so a screen that shows it is told by a quiet read.
      if (wantDetailRef.current) readLinks(true, 'throw').catch(() => {});
    },
    [readLinks],
  );
  // The links alone, now: for the screen that made a change or was told one was made. A failure is the caller's to show.
  const refreshLinks = useCallback(() => readLinks(true, 'throw'), [readLinks]);
  const readDocumentId = useCallback(async () => {
    if (!documentIdRef.current) await readLinks(true, 'throw');
    // A read given up (it is quiet) leaves no document to start a check against: this press is the one that says so.
    if (!documentIdRef.current) throw new Error('The chapter links have not been read yet.');
    return documentIdRef.current;
  }, [readLinks]);
  // A screen asking for the detail after the links were already being read gets its first answer now.
  const needDetail = wantDetail && readingLinks && details === undefined && mappingsAt !== null;
  useEffect(() => {
    if (needDetail) readLinks(true, 'throw').catch(() => {});
  }, [needDetail, readLinks]);

  const state = useMemo<ChapterTrackState>(
    () =>
      // Nothing to read (no project): nothing of an earlier project's tracks or links stays on a screen.
      !projectFolder
        ? EMPTY
        : {
            project: live.project,
            source: live.source,
            mappings,
            details,
            linksReadAt: mappingsAt,
            // Not ready until both the tracks and the links have answered for this project.
            readAt: live.readAt !== null && mappingsAt !== null ? live.readAt : null,
            reading,
            linksPending: readingLinks && !linksStale && (wantDetail ? details === undefined : mappingsAt === null),
            stale: live.stale || linksStale,
            refresh,
            reread,
            applyMappings,
            refreshLinks,
            readDocumentId,
            // The Engine panel's Refresh is a press: it reads the links with the tracks.
            live: { ...live, refresh, recheck },
          },
    [
      projectFolder,
      reading,
      readingLinks,
      wantDetail,
      live,
      linksStale,
      mappings,
      details,
      mappingsAt,
      refresh,
      recheck,
      reread,
      applyMappings,
      refreshLinks,
      readDocumentId,
    ],
  );
  const value = useMemo(() => ({ state, watch, defaultWants: enabled, projectFolder }), [state, watch, enabled, projectFolder]);
  useEffect(() => {
    setMounted(value);
    return () => {
      if (mounted === value) setMounted(undefined);
    };
  }, [value]);
  return <ChapterTrackStateContext.Provider value={value}>{children}</ChapterTrackStateContext.Provider>;
}

/**
 * The tracks and links every watching screen shares. Calling it starts the reading while `enabled` (default: the project has a DAW file
 * linked and the DAW is not Audacity, so a project with no REAPER file is never asked); the reading stops when no screen wants it. A screen
 * that does not want it gets an empty state, so it never shows tracks it did not ask for. The Engine panel passes its own `enabled` (a
 * project file is selected), because it is where the file gets linked. `when` is the screen's own condition (a panel is open) on top of that. `detail: true` wants the links with each chapter's link state (the Production board and its track panel); `tracks: false` wants the links alone (a screen that reads no REAPER
 * tracks of its own, such as the Audacity panel, or one that only needs who is linked to what).
 */
export function useChapterTrackState({
  enabled,
  tracks = true,
  detail = false,
  when = true,
}: { enabled?: boolean; tracks?: boolean; detail?: boolean; when?: boolean } = {}): ChapterTrackState {
  const inTree = useContext(ChapterTrackStateContext);
  // Outside any provider (an overlay dialog), the app's mounted state, when there is one.
  const registered = useSyncExternalStore(subscribeMounted, readMounted);
  const { state, watch, defaultWants } = inTree === NO_PROVIDER && registered ? registered : inTree;
  const wants = (enabled ?? defaultWants) && when;
  useEffect(() => (wants ? watch(detail ? 'detail' : tracks ? 'tracks' : 'links') : undefined), [wants, tracks, detail, watch]);
  return wants ? state : EMPTY;
}

/**
 * The project folder whose chapter-track state this component reads (in a provider above it or, for an overlay dialog, the app's registered one),
 * or null when none is mounted. A prompt that outlives its project sees null, or another folder than the one it opened for (#3416).
 */
export function useChapterTrackProject(): string | null {
  const inTree = useContext(ChapterTrackStateContext);
  const registered = useSyncExternalStore(subscribeMounted, readMounted);
  if (inTree !== NO_PROVIDER) return inTree.projectFolder;
  return registered ? registered.projectFolder : null;
}

/** The app shell's two per-project readers, the voice setup and the chapter-track state, mounted together. */
export function ProjectTrackProviders({ children, ...state }: { projectFolder: string; enabled: boolean; notify: Notify; children: ReactNode }) {
  return (
    <VoiceSetupProvider projectFolder={state.projectFolder}>
      {/* Keyed by the project: another project starts with none of the last one's tracks or links. */}
      <ChapterTrackStateProvider key={folderKey(state.projectFolder)} {...state}>
        {children}
      </ChapterTrackStateProvider>
    </VoiceSetupProvider>
  );
}
