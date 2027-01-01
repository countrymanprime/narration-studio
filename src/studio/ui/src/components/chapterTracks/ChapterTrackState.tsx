import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { forgetMatches } from '../connection/chapterMatchCache';
import { cutHostWords, LINKS_UNREADABLE, linksUnreadSentence } from './chapterLink';
import { readableFailure } from '../../api/errorMessage';
import type { TrackMapping } from '../../types';
import type { TracksProject, TracksSource } from '../../api/contracts/tracks';
import type { ChapterTrackLinks, ChapterTrackSummary } from '../../api/contracts/chapterTrackMap';
import type { TracksStamp } from '../../api/contracts/tracks';
import { summarizeTrack } from '../../api/chapterTrackSummary';
import { usePort } from '../../ports/usePort';
import {
  AbandonedRead,
  LeftRead,
  liveTracksBackoffMs,
  TRACKS_READ_TOPIC,
  untilAbandoned,
  useLiveTracks,
  type LiveGate,
  type LiveTracks,
} from '../engine/useLiveTracks';
import { useVoiceSetup, VoiceSetupProvider } from '../engine/voiceLayout';
import type { Notify } from '../primitives/Toast';
import { useReadAgain } from '../layout/useReadAgain';
import { useBusyUntilAnswered } from '../layout/useBusyUntilAnswered';
import { overlay } from '../../overlay/overlayService';
import { withBalancedIsolates } from '../../visibleText';
import { folderKey } from '../../projectFolder';
import { useChaptersAnswered } from '../../studio/useChaptersAnswered';
import { createCopyWriter, readTrackCopy } from './trackCopy';
import { useTrackFreshness, type Stamper } from './useTrackFreshness';

/** How many answers in a row for another document than the page's it takes to say the links could not be read. */
const REFUSED_ANSWERS_SETTLE = 3;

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
  /** `documentId` is the one the change answered for: an answer for another manuscript than the page's is dropped. */
  applyMappings: (next: TrackMapping[], documentId?: string) => void;
  /** The manuscript document the links belong to (what a check is started against): the last links answer's, read now when none has come yet. */
  readDocumentId: () => Promise<string>;
  /**
   * Reads the links alone now and answers them (a change made here, a panel told they changed); rejects when the read fails. With `detail`, for the
   * screen that draws `details`, it rejects too when only those could not be read.
   */
  refreshLinks: (options?: { detail?: boolean }) => Promise<TrackMapping[]>;
  /** The tracks without their items: from this run's read when one answered, else from the copy of an earlier run (`fromCopy`); undefined before either. Counts and spans are as of the last save. */
  outline?: { path: string; tracks: ChapterTrackSummary[] };
  /**
   * The saved project's tracks on a first launch, while there is no `outline` yet and no live read has answered (#4327). Nothing has proved them:
   * only the Engine panel draws from them (`outline ?? savedOutline`, with `live.savedOnly`), its tools off. A screen that judges a link or acts on a
   * track reads `outline`.
   */
  savedOutline?: { path: string; tracks: ChapterTrackSummary[] };
  /** When this run last proved what is shown current (a stamp check found nothing changed, or a read answered); null before. With `fromCopy`, null means the copy is being checked. */
  confirmedAt: number | null;
  /** What `outline`, `mappings` or `details` show is the copy of an earlier run, not yet replaced by a read of this one. `project` and `readAt` never come from the copy. */
  fromCopy: boolean;
  /** Asks whether the links changed (a stamp check, no read) and reads them when they did: for a page coming back (focus) or told something may have changed. */
  checkLinks: () => void;
  /** The state is being read for this project (a DAW file is linked and a screen watches): until `readAt` is set, an empty answer means not read yet. */
  reading: boolean;
  /** The links (with each chapter's link state, when a screen asks for it) have not answered yet and no read of them has failed: what is not there is being read, not missing. */
  linksPending: boolean;
  /** The links are known but the detail a screen asked for has not answered: only a screen that wants the detail counts it in `linksPending` (the hook does). */
  detailPending: boolean;
  /** The last read failed after a good one: what is shown is from `readAt`. */
  stale: boolean;
  /** The host keeps answering for another document, so the links cannot be read; the toast said so, and the page shows no banner for it. */
  linksRefused: boolean;
  /** The last read of the links, or of the detail a screen asked for with them, failed: the links or their detail may be missing or out of date. */
  linksFailed: boolean;
  /** The one Retry of a failed links read, for every page's button: a press while it is out joins it. It reads the tracks too, and says a failure. */
  linksRetry: { busy: boolean; run: () => void };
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
  confirmedAt: null,
  fromCopy: false,
  checkLinks: () => {},
  linksReadAt: null,
  readAt: null,
  reading: false,
  linksPending: false,
  detailPending: false,
  stale: false,
  linksRefused: false,
  linksFailed: false,
  linksRetry: { busy: false, run: () => {} },
  refresh: () => {},
  reread: () => {},
  applyMappings: () => {},
  refreshLinks: () => Promise.resolve([]),
  readDocumentId: () => Promise.reject(new Error('The chapter links are not being read for a project.')),
  live: NO_LIVE,
};

/** What a screen asks the state to read: the tracks with the links (`tracks`), or the links alone (`links`: the Audacity panel, which has no REAPER tracks to read). */
type WatchKind = 'tracks' | 'items' | 'links' | 'detail';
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
 * (`useChapterTrackState`), on window focus and every few seconds while visible, and says a read that keeps failing, with no button (the app reads again by itself, #5046); the tracks are
 * read by `useLiveTracks`, the Engine panel's former own reader. `enabled` is what a screen gets that does not say (the project has a DAW
 * file linked and the DAW is not Audacity); a screen that says (`useChapterTrackState({ enabled })`) is not bound by it, and the state reads
 * while any screen wants it.
 */
export function ChapterTrackStateProvider({
  projectFolder,
  enabled,
  notify,
  documentId,
  children,
}: {
  projectFolder: string;
  enabled: boolean;
  notify: Notify;
  /** The manuscript document the links belong to (the bootstrap's): the copy of an earlier run is used only for the same one. Empty or absent keeps no copy. */
  documentId?: string;
  children: ReactNode;
}) {
  const trackMap = usePort('chapterTrackMap');
  // The copy of an earlier run (#4303): read once, at mount, for a project with a DAW file linked; the provider is keyed by the project.
  const copyKept = enabled && !!documentId && !!projectFolder;
  const [seed] = useState(() => (copyKept ? readTrackCopy(projectFolder, documentId) : undefined));
  // A copy written for another document (the manuscript was imported or replaced since) is not carried into this one's.
  const writerSeed = seed?.documentId === documentId ? seed : undefined;
  const writer = useMemo(
    () => (copyKept ? createCopyWriter(projectFolder, documentId, writerSeed) : undefined),
    [copyKept, projectFolder, documentId, writerSeed],
  );
  useEffect(() => () => writer?.flush(), [writer]);
  const [watchers, setWatchers] = useState(0);
  // Screens that need the tracks' items (the audio on them), not only the outline: the tracks are read in full for them.
  const [itemWatchers, setItemWatchers] = useState(0);
  const [linkWatchers, setLinkWatchers] = useState(0);
  // Screens that also want each chapter's link state (status, candidates, warnings): the links are then read with that detail.
  const [detailWatchers, setDetailWatchers] = useState(0);
  // A Retry from a screen that wants only the links still reads the tracks once: the reading stays on until that read has ended.
  const [oneShot, setOneShot] = useState(false);
  const reading = (watchers > 0 || oneShot) && !!projectFolder;
  // The links alone are read for a screen that wants only them (no polling: they are read when it asks and when a change is made).
  const readingLinks = reading || ((linkWatchers > 0 || detailWatchers > 0) && !!projectFolder);
  const wantDetail = detailWatchers > 0;
  const wantDetailRef = useRef(false);
  wantDetailRef.current = wantDetail;
  const retryRef = useRef<() => Promise<unknown>>(async () => {});
  const linksAgain = useBusyUntilAnswered(() => retryRef.current());
  // The messages about the links, told from the tracks' own on the same topic by their words. They go when the links are read, whoever read them.
  const saidOfLinks = useRef(new Set<string>());
  // One of them stands for the failure, so the app's own report of it is not said a second time.
  const [linksSaid, setLinksSaid] = useState(false);
  const dismissLinksFailure = useCallback(() => {
    setLinksSaid(false);
    overlay
      .getSnapshot()
      .toasts.filter((toast) => toast.topic === TRACKS_READ_TOPIC && saidOfLinks.current.has(toast.text))
      .forEach((toast) => overlay.dismissToast(toast.id));
  }, []);
  const [linksWhy, setLinksWhy] = useState('');
  const failLinks = useCallback((reason: unknown) => {
    setLinksWhy(cutHostWords(readableFailure(reason, 'The host gave no reason.')));
    setLinksStale(true);
  }, []);
  // What the freshness check decides with (`useTrackFreshness`): the stamps the copy's parts were read against.
  const verifyRef = useRef<() => void>(() => {});
  const chaptersAnswered = useChaptersAnswered();
  const { freshness, confirmedAt } = useTrackFreshness({
    initial: {
      tracks: seed?.tracks && { stamp: seed.tracks.stamp, source: seed.tracks.source, revision: seed.tracks.revision },
      links: seed?.links && { stamp: seed.links.stamp },
    },
    watching: reading || readingLinks,
    chaptersAnswered,
    launchCheck: !!seed,
    verify: () => verifyRef.current(),
    onLinksChanged: () => void readLinksRef.current(false),
  });
  // The tracks' last answer's stamp and revision (for the copy), and whether an event or a full read asked for the links to be read after the tracks whatever their stamp says.
  const tracksAnswer = useRef<{ stamp: TracksStamp | null; revision: string; answer?: unknown }>({ stamp: null, revision: '' });
  const forceLinks = useRef(false);
  // How many tracks answers this run has had: a detail read before the last one names tracks that may have changed since.
  const tracksEpoch = useRef(0);
  // A screen needs items and the tracks have not been read in full this run: the stamp cannot say the copy is current, it has no items.
  const itemsDue = useRef(false);
  const liveGate = useMemo<LiveGate>(
    () => ({
      allow: async () => itemsDue.current || (await freshness.allow('tracks')),
      before: freshness.startStamp,
      settle: freshness.settle,
      answered: (answer, stamp, at) => {
        tracksAnswer.current = { stamp, revision: answer.revision, answer };
        tracksEpoch.current += 1;
        freshness.hold('tracks', { stamp, source: answer.source, revision: answer.revision });
        freshness.read('tracks', at);
      },
      heard: () => {
        forceLinks.current = true;
        // The tracks changed in REAPER and the read of them has not answered: what is shown is no longer proved current ("REAPER now" over a list that is out of date).
        freshness.doubt('tracks');
      },
    }),
    [freshness],
  );
  const live = useLiveTracks({
    enabled: reading,
    readKey: folderKey(projectFolder),
    notify,
    gate: liveGate,
    seedRevision: seed?.tracks?.revision,
  });
  const [mappings, setMappings] = useState<TrackMapping[]>(() => seed?.links?.mappings ?? []);
  const [mappingsAt, setMappingsAt] = useState<number | null>(() => seed?.links?.readAt ?? null);
  const [details, setDetails] = useState<ChapterTrackLinks | undefined>(() => seed?.links?.details);
  // A links read of this run answered: until then what is shown is the copy's.
  const [linksRead, setLinksRead] = useState(false);
  const linksAnswer = useRef<{ stamp: TracksStamp | null; details?: ChapterTrackLinks; detailEpoch: number }>({
    stamp: null,
    details: seed?.links?.details,
    detailEpoch: 0,
  });
  const [saved, setSaved] = useState<TracksProject>();
  const [savedAsk, setSavedAsk] = useState(0);
  const refreshLive = live.refresh;
  const recheckLive = live.recheck;
  const rereadLive = live.reread;
  // A press no links read has answered yet: a failure is then said at once, by this read or by a newer one that takes it over.
  const retryPressed = useRef(false);
  // A detail read failed and none has answered since: the message says so until one does, so the next read asks for it with no screen asking (#4963, #5046).
  const detailOwed = useRef(false);
  // Why the last links read that answered could not be shown whole (its detail failed, or it is for another document); undefined when it could.
  const partFailure = useRef<unknown>(undefined);
  const [linksStale, setLinksStale] = useState(false);
  // The host keeps answering for another document: the links are unreadable and the toast said so. Not `linksStale`, which shows in the page as a banner above the script.
  const [linksRefused, setLinksRefused] = useState(false);
  // The newest links read's number and whether one is in flight: the tracks answering again never restarts a read that has not answered, so
  // a read that never returns is given up after LIVE_TRACKS_ABANDON_MS on its own, however often the tracks answer, and is no failure.
  const linksRun = useRef(0);
  const mappingsRef = useRef<TrackMapping[]>(seed?.links?.mappings ?? []);
  const documentIdRef = useRef(seed?.links ? seed.documentId : '');
  const heldDocument = useRef(documentId);
  // The document the page is on now: an answer for another is never shown (a read that started before an import answers for the old manuscript).
  const documentNow = useRef(documentId);
  documentNow.current = documentId;
  // The newest links read's promise: a read it superseded settles with it, so a caller that waited on the older one (a change's re-read) is
  // answered with the links as of the newest read, never with the old ones, and a hung older read never fails its caller after the fact.
  const newestLinks = useRef<Promise<TrackMapping[]>>(Promise.resolve([]));
  const linksBusy = useRef(false);
  // A links read given up after LIVE_TRACKS_ABANDON_MS is retried on the same backoff as the tracks' (5 s, 10 s, ... LIVE_TRACKS_BACKOFF_MAX_MS), however the
  // tracks fare: with them hung too, and for a screen that wants only the links, nothing else would read again. A good read ends it.
  const abandons = useRef(0);
  // Answers in a row that were for another document than the page's.
  const refused = useRef(0);
  const retryTimer = useRef(0);
  // The newest read whose answer is shown: a given-up read that answers late is applied only while no newer read has answered (#4303).
  const appliedRun = useRef(0);
  const readLinksRef = useRef<(force: boolean, mode?: 'toast' | 'throw') => Promise<TrackMapping[]>>(() => Promise.resolve([]));
  const readingLinksRef = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      dismissLinksFailure();
    };
  }, [dismissLinksFailure]);

  // The next unforced read, after the backoff of the reads in a row that gave nothing (given up, or answered for another document).
  const retryLater = useCallback(() => {
    abandons.current += 1;
    window.clearTimeout(retryTimer.current);
    retryTimer.current = window.setTimeout(() => {
      if (readingLinksRef.current) void readLinksRef.current(false);
    }, liveTracksBackoffMs(abandons.current));
  }, []);

  // No button: a failed links read is read again by the app, and each page keeps its own Retry (#5046).
  const sayLinks = useCallback(
    (text: string) => {
      saidOfLinks.current.add(withBalancedIsolates(text));
      setLinksSaid(true);
      notify(text, 'error', undefined, undefined, undefined, TRACKS_READ_TOPIC);
    },
    [notify],
  );

  const readLinks = useCallback(
    (force: boolean, mode: 'toast' | 'throw' = 'toast') => {
      if (linksBusy.current && !force) return newestLinks.current;
      const run = ++linksRun.current;
      linksBusy.current = true;
      // What a read a newer one superseded answers with: the newest read's answer. A caller that shows its own failure (`throw`) gets the failure; one
      // that does not hold the result (the poll, a press) must not be handed a rejection nobody catches.
      const supersededAnswer = () => (mode === 'throw' ? newestLinks.current : newestLinks.current.catch(() => mappingsRef.current));
      // The detail is one more read of the same host state, asked for only while a screen wants it, answered with the links.
      const wantsDetail = wantDetailRef.current || detailOwed.current;
      // A failed detail does not fail the links every other screen shows: the links apply, and the state is marked stale (null = failed).
      // The stamp is taken before the data it will describe and kept with the answer (`useTrackFreshness`).
      // A forced read (a press, an event, a write) asks the stamp and the data together and never waits for the stamp; an unforced one waits for it, at most STAMP_SETTLE_MS.
      let taken: TracksStamp | null = null;
      let stampOf: Stamper | undefined;
      // The tracks answers this read's detail can be set against: those before it started (one that comes while it is out may have changed the tracks the detail names).
      let epochAtStart = tracksEpoch.current;
      let detailReason: unknown;
      const detailFailed = (reason: unknown) => {
        detailReason = reason;
        detailOwed.current = true;
        return null;
      };
      // An unforced read lets the stamp settle first (bounded), so the first read of a launch keeps one; a forced one never waits for it.
      const issue = () => {
        stampOf = freshness.startStamp();
        epochAtStart = tracksEpoch.current;
        const detailRead = wantsDetail ? trackMap.chapterTrackLinks().catch(detailFailed) : Promise.resolve(undefined);
        return Promise.all([trackMap.chapterTrackMapList(), detailRead]);
      };
      const issueIfWanted = () => {
        // The stamp's wait may outlast the screens that asked for the read (the last one left, or the page closed): nothing is read for nobody.
        if (!alive.current || !readingLinksRef.current) throw new LeftRead('Nothing wants the links any more.');
        return issue();
      };
      const both = (force ? issue() : freshness.settle().then(issueIfWanted)).then(async (answer) => {
        taken = (await stampOf?.()) ?? null;
        return answer;
      });
      const sayFailed = (reason: unknown) => sayLinks(linksUnreadSentence(reason));
      const apply = ([answer, detail]: Awaited<typeof both>) => {
        // The project was left while the read was out (the provider is keyed by it): nothing of it is shown or said.
        if (!alive.current) return mappingsRef.current;
        const pressed = retryPressed.current;
        retryPressed.current = false;
        // An answer for another document than the page's is the old manuscript's: nothing of it is shown, held or written.
        // An answer with no document id (an older host) names none, so it is taken for the page's own.
        if (documentNow.current && answer.documentId !== '' && answer.documentId !== documentNow.current) {
          // Nothing of it is applied, so the links stay unread: read again on the backoff, as a given-up read is, rather than stay pending for good.
          retryLater();
          // Answers for another document that never stop settle: the page says the links could not be read, once, instead of waiting for good.
          refused.current += 1;
          if (refused.current >= REFUSED_ANSWERS_SETTLE) {
            setLinksRefused(true);
            partFailure.current = new Error(LINKS_UNREADABLE);
            if (pressed || refused.current === REFUSED_ANSWERS_SETTLE) sayLinks(LINKS_UNREADABLE);
          }
          return mappingsRef.current;
        }
        refused.current = 0;
        setLinksRefused(false);
        appliedRun.current = run;
        // A read that asked for no detail (a plain read) leaves the detail of the one before it only when the links are the same and no tracks answer has come since that detail
        // was read (it names tracks, which may have changed): the copy keeps it and is not rewritten for it. Otherwise the detail is dropped until a screen that wants it reads it.
        const sameLinks = JSON.stringify(answer.mappings) === JSON.stringify(mappingsRef.current);
        const keepDetail = detail === undefined && sameLinks && linksAnswer.current.detailEpoch === tracksEpoch.current;
        linksAnswer.current = {
          stamp: taken,
          details: detail ?? (keepDetail ? linksAnswer.current.details : undefined),
          detailEpoch: detail ? epochAtStart : keepDetail ? linksAnswer.current.detailEpoch : 0,
        };
        freshness.hold('links', { stamp: taken });
        freshness.read('links', stampOf?.at);
        setLinksRead(true);
        abandons.current = 0;
        window.clearTimeout(retryTimer.current);
        partFailure.current = detail === null ? detailReason : undefined;
        // The detail is what Production draws: a failure of it alone is said as one of the links is.
        if (detail === null && mode === 'toast' && pressed) sayFailed(detailReason);
        if (detail === null) failLinks(detailReason);
        else setLinksStale(false);
        if (detail) detailOwed.current = false;
        if (!detailOwed.current) dismissLinksFailure();
        // The same links again are not new ones: what depends on the array (the outline, a screen's effects) is not run for them.
        if (!sameLinks) {
          mappingsRef.current = answer.mappings;
          setMappings(answer.mappings);
        }
        documentIdRef.current = answer.documentId || documentNow.current || '';
        if (detail) setDetails(detail);
        else if (detail === undefined && !keepDetail) setDetails(undefined);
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
          if (reason instanceof LeftRead || !alive.current) return mappingsRef.current;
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
            retryLater();
            return mappingsRef.current;
          }
          failLinks(reason);
          // A caller that shows the failure itself (`refreshLinks`) asks for none from here.
          if (mode === 'toast' && retryPressed.current) {
            retryPressed.current = false;
            sayFailed(reason);
          }
          // The state's own reads end here (the app says them once its retries failed too); a caller that asked to show the failure gets it.
          if (mode === 'throw') throw reason;
          return mappingsRef.current;
        })
        .finally(() => {
          if (run === linksRun.current) linksBusy.current = false;
        });
      newestLinks.current = read;
      return read;
    },
    [trackMap, sayLinks, failLinks, freshness, retryLater, dismissLinksFailure],
  );
  readLinksRef.current = readLinks;

  // A press (Refresh, a page's Retry) reads the tracks and the links again; a quiet re-read (a changed read key) does the same without the
  // press's spinner or its extra toast.
  const refresh = useCallback(() => {
    retryPressed.current = true;
    readLinks(true);
    refreshLive();
  }, [readLinks, refreshLive]);
  const readingRef = useRef(false);
  readingRef.current = reading;
  // What was read ahead for the link question is of one manuscript and one track list: a change of either drops it. The first of each is no change.
  const trackList = live.project?.tracks.map((track) => `${track.guid} ${track.name}`).join('\n');
  const matchedFor = useRef<{ documentId?: string; trackList?: string }>({});
  useEffect(() => {
    const held = matchedFor.current;
    const otherText = !!held.documentId && !!documentId && held.documentId !== documentId;
    const otherTracks = held.trackList !== undefined && trackList !== undefined && held.trackList !== trackList;
    if (otherText || otherTracks) forgetMatches();
    matchedFor.current = { documentId: documentId || held.documentId, trackList: trackList ?? held.trackList };
  }, [documentId, trackList]);
  // The manuscript was imported or replaced while the screens stay mounted: what was held (the old document's id, links and detail) is not this document's, and a read
  // that started before is not either. Nothing of it is shown or written under the new one; the links are read now.
  useEffect(() => {
    if (heldDocument.current === documentId) return;
    heldDocument.current = documentId;
    // What was in flight is the old document's: none of it may apply after this.
    appliedRun.current = linksRun.current;
    freshness.doubt('links');
    documentIdRef.current = '';
    detailOwed.current = false;
    mappingsRef.current = [];
    linksAnswer.current = { stamp: null, details: undefined, detailEpoch: 0 };
    freshness.hold('links', { stamp: null });
    setMappings([]);
    setMappingsAt(null);
    setDetails(undefined);
    setLinksRead(false);
    refused.current = 0;
    setLinksRefused(false);
    if (readingLinksRef.current) void readLinksRef.current(true);
  }, [documentId, freshness]);
  // A page coming back or told something may have changed: the links are read only when the stamp says they did.
  const checkLinks = useCallback(
    () =>
      void freshness.allow('links').then((due) => {
        if (due) void readLinks(false);
      }),
    [freshness, readLinks],
  );
  // The launch check and every TRACKS_VERIFY_MS: a full read of the tracks and the links, stamps ignored, so a stamp that lied (a take's source moved outside the app,
  // a save inside one mtime tick) cannot outlast them.
  verifyRef.current = () => {
    forceLinks.current = true;
    if (!readingRef.current) {
      forceLinks.current = false;
      void readLinks(true);
      return;
    }
    // The links are read after the tracks answer (`forceLinks`); a tracks read that did not answer (it failed, or was given up) must not leave them unread: they are read now.
    rereadLive((answer) => {
      if (answer.project || !forceLinks.current) return;
      forceLinks.current = false;
      void readLinks(true);
    });
  };

  // The check on a link the chapter already has is a press too: it reads the tracks and the links and answers what the tracks read found (the
  // table says it), or `failed` when either read did, with that read's one toast.
  const recheck = useCallback(async () => {
    const linksRead = readLinks(true, 'throw').then(
      () => true,
      (reason: unknown) => {
        sayLinks(linksUnreadSentence(reason));
        return false;
      },
    );
    const read = await recheckLive();
    return (await linksRead) ? read : { ...read, failed: true };
  }, [readLinks, recheckLive, sayLinks]);
  const reread = useCallback(() => {
    setSavedAsk((n) => n + 1);
    readLinks(true);
    rereadLive();
  }, [readLinks, rereadLive]);
  const retry = useCallback(() => {
    retryPressed.current = true;
    setOneShot(true);
    const links = readLinks(true);
    refreshLive();
    return links;
  }, [readLinks, refreshLive]);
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
  // Read again by the app: a screen that wants only the links has no timer of its own. It says so once those reads have failed too.
  useReadAgain(linksStale && readingLinks, () => readLinksRef.current(true), { name: !linksSaid && 'the track links', why: linksWhy });
  useEffect(() => () => window.clearTimeout(retryTimer.current), []);
  useEffect(() => {
    if (!readingLinks) {
      // Nobody wants it: the next watcher starts clean, and a failure it meets is said again.
      setLinksSaid(false);
      refused.current = 0;
      abandons.current = 0;
      window.clearTimeout(retryTimer.current);
      return;
    }
    if (live.readAt !== null) {
      // The tracks answered: the links are read after them unless the stamp taken for that read says the links held are still what the host holds. An event
      // or a full verify says they are read whatever the stamp says.
      const forced = forceLinks.current;
      forceLinks.current = false;
      if (forced || !freshness.linksCurrentAt(tracksAnswer.current.stamp)) readLinks(forced);
      return;
    }
    // No tracks answer yet (the tracks are being checked or read, or only the links are watched): a stamp check of the links, and a read when it says they changed.
    let current = true;
    void freshness.allow('links').then((due) => {
      if (current && due) void readLinks(false);
    });
    return () => {
      current = false;
    };
  }, [readingLinks, live.readAt, readLinks, freshness]);

  // A screen that needs items arrived after the tracks started being read (the outline alone was enough until then): they are read in full now. One that is there
  // when reading starts is covered by the live read's own start (the gate says due while items are needed).
  const needsItems = itemWatchers > 0 && reading && live.readAt === null;
  itemsDue.current = needsItems;
  const readingBefore = useRef(false);
  useEffect(() => {
    if (needsItems && readingBefore.current) rereadLive();
  }, [needsItems, rereadLive]);
  useEffect(() => {
    readingBefore.current = reading;
  });

  // A first launch has no copy of an earlier run (#4327): until the first live read answers, the saved project's tracks (a file read that asks REAPER
  // nothing) paint the Engine panel, its tools off. A live read that fails leaves them on screen, and a re-read keeps them until the file answers again:
  // taking them away would collapse the panel and close a dialog opened from a row.
  const tracksPort = usePort('tracks');
  const awaitingFirst = reading && !seed?.tracks && live.readAt === null;
  useEffect(() => {
    if (!awaitingFirst) return;
    let current = true;
    // A file that cannot be read paints nothing (an earlier file's tracks go too): the live read's failure is the one that is said.
    tracksPort.tracksList().then(
      (project) => current && setSaved(project),
      () => current && setSaved(undefined),
    );
    return () => {
      current = false;
    };
  }, [awaitingFirst, savedAsk, tracksPort]);
  const savedOutline = useMemo(
    // A file with no tracks paints nothing: REAPER may hold tracks that are not saved, so "no tracks yet" is the live read's to say.
    () =>
      awaitingFirst && saved && saved.tracks.length > 0
        ? { path: saved.path, tracks: saved.tracks.map((track) => summarizeTrack(track, mappings)) }
        : undefined,
    [awaitingFirst, saved, mappings],
  );

  // The copy of this run's answers, for the next launch: each part when it changed (the writer skips a part that is as written).
  const outline = useMemo(
    () =>
      live.project
        ? { path: live.project.path, tracks: live.project.tracks.map((track) => summarizeTrack(track, mappings)) }
        : seed?.tracks
          ? { path: seed.tracks.path, tracks: seed.tracks.outline }
          : undefined,
    [live.project, mappings, seed],
  );
  useEffect(() => {
    const stamp = tracksAnswer.current.stamp;
    // Not before this document's links answered: the outline carries the links, and an old document's must not be written under the new one's id.
    if (!writer || live.readAt === null || !stamp || !live.source || !outline || (documentId && documentIdRef.current !== documentId)) return;
    writer.set('tracks', {
      stamp,
      readAt: live.readAt,
      path: outline.path,
      source: live.source,
      reason: live.reason,
      message: live.message,
      revision: tracksAnswer.current.revision,
      outline: outline.tracks,
    });
  }, [writer, live.readAt, live.source, live.reason, live.message, outline, documentId, linksRead, mappingsAt]);
  useEffect(() => {
    const stamp = linksAnswer.current.stamp;
    // Only the answer of this document's own read: after an import the old answer is still held for one commit.
    if (!writer || !linksRead || mappingsAt === null || !stamp || (documentId && documentIdRef.current !== documentId)) return;
    writer.set('links', { stamp, readAt: mappingsAt, mappings, details: linksAnswer.current.details });
  }, [writer, linksRead, mappingsAt, mappings, documentId]);

  // The host learns which tracks carry which voice assignment from each read of the tracks (so a renamed track keeps its characters): the
  // voice setup the pickers and the Booth show is read again after each, so they never differ from what the host decides.
  const { refresh: refreshVoiceSetup, held: layoutHeld } = useVoiceSetup();
  useEffect(() => {
    if (live.readAt !== null) refreshVoiceSetup();
  }, [live.readAt, refreshVoiceSetup]);

  const watch = useCallback((kind: WatchKind) => {
    const set = kind === 'tracks' || kind === 'items' ? setWatchers : kind === 'detail' ? setDetailWatchers : setLinkWatchers;
    set((n) => n + 1);
    if (kind === 'items') setItemWatchers((n) => n + 1);
    return () => {
      set((n) => n - 1);
      if (kind === 'items') setItemWatchers((n) => n - 1);
    };
  }, []);
  // A change whose answer already says what the links are: shown at once, reconciled by the next read.
  const applyMappings = useCallback(
    (next: TrackMapping[], answeredFor?: string) => {
      // A change still out when the manuscript was replaced answers for the old one: nothing of it is shown, held or written.
      if (answeredFor && documentNow.current && answeredFor !== documentNow.current) return;
      mappingsRef.current = next;
      // The detail is not in the answer to a change: what the copy keeps of it is dropped until the next read.
      linksAnswer.current = { ...linksAnswer.current, details: undefined, detailEpoch: 0 };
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
  const refreshLinks = useCallback(
    async ({ detail = false }: { detail?: boolean } = {}) => {
      const links = await readLinks(true, 'throw');
      if (detail && alive.current && partFailure.current !== undefined) throw partFailure.current;
      return links;
    },
    [readLinks],
  );
  const readDocumentId = useCallback(async () => {
    if (!documentIdRef.current) await readLinks(true, 'throw');
    // A read given up (it is quiet) leaves no document to start a check against: this press is the one that says so.
    if (!documentIdRef.current || (documentNow.current && documentIdRef.current !== documentNow.current))
      throw new Error('The chapter links have not been read yet.');
    return documentIdRef.current;
  }, [readLinks]);
  // A screen asking for the detail after the links were already being read gets its first answer now.
  const needDetail = wantDetail && readingLinks && details === undefined && mappingsAt !== null;
  useEffect(() => {
    if (needDetail) void readLinks(true);
  }, [needDetail, readLinks]);

  const copyTracks = live.readAt === null ? seed?.tracks : undefined;
  const fromCopy = !!copyTracks || (!!seed?.links && seed.documentId === documentId && !linksRead);
  const liveShown = useMemo<LiveTracks>(
    () =>
      copyTracks
        ? {
            ...live,
            source: copyTracks.source,
            reason: copyTracks.reason,
            message: copyTracks.message,
            copy: { at: copyTracks.readAt, confirmedAt },
          }
        : live,
    [live, copyTracks, confirmedAt],
  );
  const state = useMemo<ChapterTrackState>(
    () =>
      // Nothing to read (no project): nothing of an earlier project's tracks or links stays on a screen.
      !projectFolder
        ? EMPTY
        : {
            project: live.project,
            source: liveShown.source,
            outline,
            savedOutline,
            confirmedAt,
            fromCopy,
            checkLinks,
            mappings,
            details,
            linksReadAt: mappingsAt,
            // Not ready until both the tracks and the links have answered for this project.
            readAt: live.readAt !== null && mappingsAt !== null ? live.readAt : null,
            reading,
            linksPending: readingLinks && !linksStale && !linksRefused && mappingsAt === null,
            detailPending: readingLinks && !linksStale && !linksRefused && wantDetail && details === undefined,
            stale: live.stale || linksStale,
            linksRefused,
            linksFailed: linksStale || linksRefused,
            linksRetry: linksAgain,
            refresh,
            reread,
            applyMappings,
            refreshLinks,
            readDocumentId,
            // The Engine panel's Refresh is a press: it reads the links with the tracks.
            live: { ...liveShown, refresh, recheck },
          },
    [
      projectFolder,
      reading,
      readingLinks,
      wantDetail,
      live,
      liveShown,
      outline,
      savedOutline,
      confirmedAt,
      fromCopy,
      checkLinks,
      linksStale,
      linksRefused,
      linksAgain,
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
  // Until the voice setup is read, a chapter's link is not known to be a track's or a folder's: every screen stays in the state it has while the
  // tracks are read, so no sentence says one noun and then the other (#3295).
  const shownState = useMemo<ChapterTrackState>(
    () =>
      layoutHeld && state !== EMPTY
        ? {
            ...state,
            project: undefined,
            outline: undefined,
            savedOutline: undefined,
            mappings: EMPTY.mappings,
            details: EMPTY.details,
            linksReadAt: null,
            readAt: null,
            fromCopy: false,
            linksPending: readingLinks,
          }
        : state,
    [layoutHeld, state, readingLinks],
  );
  const value = useMemo(() => ({ state: shownState, watch, defaultWants: enabled, projectFolder }), [shownState, watch, enabled, projectFolder]);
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
 * project file is selected), because it is where the file gets linked. `when` is the screen's own condition (a panel is open) on top of that. `detail: true` wants the links with each chapter's link state (the Production board and its track panel); `items: false` wants the tracks' outline only (their counts, from the copy of an earlier run when the host has not changed), so the tracks are not read in full for it; the default is the items too, as before the copy. `tracks: false` wants the links alone (a screen that reads no REAPER
 * tracks of its own, such as the Audacity panel, or one that only needs who is linked to what).
 */
export function useChapterTrackState({
  enabled,
  tracks = true,
  items = tracks,
  detail = false,
  when = true,
}: { enabled?: boolean; tracks?: boolean; items?: boolean; detail?: boolean; when?: boolean } = {}): ChapterTrackState {
  const inTree = useContext(ChapterTrackStateContext);
  // Outside any provider (an overlay dialog), the app's mounted state, when there is one.
  const registered = useSyncExternalStore(subscribeMounted, readMounted);
  const { state, watch, defaultWants, projectFolder } = inTree === NO_PROVIDER && registered ? registered : inTree;
  const wants = (enabled ?? defaultWants) && when;
  useEffect(() => (wants ? watch(detail ? 'detail' : tracks ? (items ? 'items' : 'tracks') : 'links') : undefined), [wants, tracks, items, detail, watch]);
  // Reading from the first render that wants it: the provider counts this screen's watch one commit later, and a screen that took that commit for "nothing to read" would
  // paint an empty answer first (the Editing page's audio, which is not "none" but not read yet).
  const reading = wants && !!projectFolder && !state.reading;
  // The detail is one screen's want: another screen's links are pending only while the links themselves are.
  const early = useMemo(() => {
    const own = detail && state.detailPending ? { ...state, linksPending: true } : state;
    return reading ? { ...own, reading: true } : own;
  }, [reading, state, detail]);
  return wants ? early : EMPTY;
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
export function ProjectTrackProviders({
  children,
  ...state
}: {
  projectFolder: string;
  enabled: boolean;
  notify: Notify;
  documentId?: string;
  children: ReactNode;
}) {
  return (
    // Keyed as the chapter-track state is: a read of the last project's setup that is still out is neither shown nor said for this one.
    <VoiceSetupProvider key={folderKey(state.projectFolder)} projectFolder={state.projectFolder}>
      {/* Keyed by the project: another project starts with none of the last one's tracks or links. Not by the document: an import changes it while the screens above this stay mounted (a dialog open through it). */}
      <ChapterTrackStateProvider key={folderKey(state.projectFolder)} {...state}>
        {children}
      </ChapterTrackStateProvider>
    </VoiceSetupProvider>
  );
}
