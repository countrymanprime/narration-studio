import { useOverlay } from '../../overlay/OverlayProvider';
import { apiErrorMessage } from '../../api/errorMessage';
import { useEffect, useMemo, useRef, useState } from 'react';
import { chapterNameLookup } from '../chapterTracks/useChapterNameOf';
import { useChapters } from '../../studio/useChapters';
import { useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { chapterTrackRows, type ChapterTrackRow } from './chapterTrackRows';
import { chapterLink, LINKS_UNREADABLE } from '../chapterTracks/chapterLink';
import { useChapterLinkActions } from '../chapterTracks/useChapterLinkActions';
import { linkFailureSentence } from '../chapterTracks/linkFailure';
import type { ManuscriptChapter, TrackMapping } from '../../types';
import type { ChapterTrackCreateResult, ChapterTrackSummary } from '../../api/contracts/chapterTrackMap';
import { createQuietWindow } from '../../quietWindow';

export type ChapterLinks = {
  /** The tracks in the project the links are read against (their outline: names, nesting and counts, no items), with any track `create` added that the track list does not have yet. */
  tracks: ChapterTrackSummary[];
  /** The chapter list as the host sends it: the opening and closing credits are the first and last of them. */
  chapters: ManuscriptChapter[];
  /** Every confirmed chapter-to-track link the host holds. */
  mappings: TrackMapping[];
  /** One row per linkable chapter, the opening and closing credits included, each with its link state. */
  rows: ChapterTrackRow[];
  /** The links have not answered yet and no read of them has failed: a row then would say "Not linked" for a chapter whose link is only not read, so a screen draws no rows. */
  pending: boolean;
  /** The host refused to answer the links read (it kept naming another document) and no answer has ever come: the links are unknown, so a screen draws no row as "Not linked" and offers no link or create. `error` then holds LINKS_UNREADABLE. An answer clears it. */
  unreadable: boolean;
  /** Why the last read or change failed; empty when it did not. */
  error: string;
  /** The chapter whose link is being changed, or empty. */
  busyChapterId: string;
  /** The chapter whose track `create` is adding, or empty: from any mount, so a panel opened again while a create runs shows it busy. */
  creatingChapterId: string;
  /** Replaces the chapter's link with this track, then re-reads. */
  set: (chapterId: string, trackGuid: string) => void;
  /** Clears every link the chapter holds, then re-reads. */
  unlink: (chapterId: string) => void;
  /** Has the DAW add a track named after the chapter (a folder with a Narrator track in Voice folders) and link it (chapterTrackCreate), then
   * re-reads. Answers the host's result, or undefined when the press is ignored: another change or create is in flight (from this mount or
   * another), or a create answered less than QUIET_MS ago (a fast second click lands on the row that moved under the pointer). A failed
   * call rejects. */
  create: (chapterId: string) => Promise<ChapterTrackCreateResult | undefined>;
};

/** The one create in flight, for every mount of this hook: the host serialises creates too (chapterTrackCreates), and a panel closed and
 * opened again while one runs must neither press again nor lose its busy state. */
const createGuard: { pending: { chapterId: string; done: Promise<unknown> } | null } = { pending: null };
/** The rows shift when a create or an unlink answers, so a fast second click would land on the next row's button (walkthrough F1, #2958, #3272). */
const createQuiet = createQuietWindow();

/** Clears the create guard. Only for tests, where one test's create must not hold back the next test's press. */
export function resetChapterTrackCreateGuard(): void {
  createGuard.pending = null;
  createQuiet.reset();
}

/** A track a create answered with, as the track list draws it, and when the answer came. */
type AddedTrack = { track: ChapterTrackSummary; answeredAt: number };

/** The tracks a created answer added, as the track list draws them, so the row is Linked before the next read of the DAW's tracks lists them. */
function createdTracks(result: Extract<ChapterTrackCreateResult, { outcome: 'created' }>, answeredAt: number): AddedTrack[] {
  // Made a moment ago: it holds no audio yet.
  const base = {
    color: '',
    muted: false,
    soloed: false,
    itemCount: 0,
    playableCount: 0,
    missingSourceCount: 0,
    unsupportedCount: 0,
    span: null,
    linkedChapterId: '',
  };
  const folder: ChapterTrackSummary = { ...base, ...result.track, depth: 0, isFolder: Boolean(result.voice) };
  // A folder made with its Narrator, and the voices and Extras it was made with (#3748): every child is a track of the folder.
  const children = result.children?.length ? result.children : result.voice ? [result.voice] : [];
  const made = result.voice
    ? [folder, ...children.map((child) => ({ ...base, guid: child.guid, name: child.name, index: child.index, depth: 1, isFolder: false }))]
    : [folder];
  return made.map((track) => ({ track, answeredAt }));
}

/**
 * The one reader of the chapter-to-track mapping in the audio engine panel. The Chapter links section, the Link chapters dialog and the
 * track list all draw from the value this returns, and a change goes through its `set` and `unlink` (chapterTrackSet and chapterTrackUnlink),
 * so no surface keeps a copy that can disagree with another. "Linked" means a confirmed mapping whose track is still in the project
 * (`chapterTrackRows`). `refreshKey` asks for a re-read after a change made elsewhere; `onChanged` tells the panel one was made here; not `enabled`, nothing is read yet.
 */
export function useChapterLinks(
  tracks: ChapterTrackSummary[],
  refreshKey: number,
  onChanged: () => void,
  tracksReadAt: number | null = null,
  enabled = true,
): ChapterLinks {
  const actions = useChapterLinkActions();
  // The chapter list is the one every page shares (the store's slot): read on mount, read again by the store when a job ends, a chapter syncs or the window is
  // used again,. A failed read keeps the list as it was.
  const { chapters: held, error: chaptersError } = useChapters(enabled);
  const chapters = useMemo(() => [...(held ?? [])], [held]);
  // A chapter the manuscript no longer lists is named by the title the host kept with its link (displacedSentence).
  const nameOf = chapterNameLookup(chapters);
  // The links are the shared state's (#3269): read once for every screen, so the table, the dialog and the Booth cannot disagree. This hook
  // wants only the links; the tracks are the caller's.
  const trackState = useChapterTrackState({ enabled, tracks: false });
  const mappings: TrackMapping[] = trackState.mappings;
  const { applyMappings, refreshLinks, linksReadAt } = trackState;
  const [error, setError] = useState('');
  // Who lost a track is toasted the moment the host answers, from here, not from a view that may have closed by then (#3398).
  const overlay = useOverlay();
  const [busyChapterId, setBusyChapterId] = useState('');
  const [creatingChapterId, setCreatingChapterId] = useState(createGuard.pending?.chapterId ?? '');
  // Tracks create added that the caller's track list may not have read yet; dropped once it lists them, or once a read answered after the
  // create leaves them out (`tracksReadAt`, the read's answer time): then the DAW does not have them and the row must say Track missing.
  const [added, setAdded] = useState<AddedTrack[]>([]);
  // The state above reaches a second press only after a re-render; this one answers at once, so a double click changes the link once.
  const inFlight = useRef(false);
  // Any later read of the links that answers (the timer, a window focus, the Refresh button) takes a failed read's line away: the list under it is current again.
  useEffect(() => {
    setError('');
  }, [linksReadAt]);

  const reload = refreshLinks;

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    reload().then(
      () => {
        // A later read that answers takes the failure of an earlier one away (a host that recovered).
        if (active) setError('');
      },
      (reason) => {
        // Nothing was written by this read: the host's own words, in the page.
        if (active) setError(apiErrorMessage(reason));
      },
    );
    return () => {
      active = false;
    };
    // refreshKey has no meaning of its own: it only asks this effect to run again after a change made elsewhere (chapter sync's panel).
  }, [reload, refreshKey, enabled]);

  const change = (chapterId: string, kind: 'set' | 'unlink', write: () => Promise<unknown>, quietAfter = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusyChapterId(chapterId);
    setError('');
    // Once the write has answered, a failure after it is the re-read's: the change was made and the narrator is told so.
    let written = false;
    write()
      .then((result) => {
        written = true;
        // ChapterTrackSet moves a track another chapter holds; say so, or that chapter goes to "Not linked" unseen (#3053).
        const notice = (result as { displacedNotice?: string } | undefined)?.displacedNotice;
        if (notice) overlay.toast(notice);
      })
      // The change was made: screens fed by `onChanged` are told even when the list cannot be read again, and the narrator is told why it is stale.
      .then(() =>
        // The links only: a link change moves no chapter (its title, kind or order), and the chapter list is the measured one, every chapter of the
        // book (#3272). The write answered with the links that remain; this is the reconcile.
        refreshLinks().catch((reason: unknown) => {
          // The change was made: said once, as a toast like every failed link write (#3365), never as a line in the page.
          overlay.toast(linkFailureSentence('unread', reason), { tone: 'error' });
        }),
      )
      .then(() => onChanged())
      .catch((reason) => overlay.toast(linkFailureSentence(written ? 'unread' : kind, reason), { tone: 'error' }))
      .finally(() => {
        inFlight.current = false;
        setBusyChapterId('');
        // An Unlink puts "Create a track" where Clear was, so a fast second click would press it: same quiet window as after a create (#3272).
        if (quietAfter) createQuiet.start();
      });
  };
  // Set, not Confirm: it replaces the chapter's link rather than adding a second one beside it, so a Change never leaves it on two tracks.
  // Pressing Confirm again for the pair already linked changes nothing, and must not reach the host twice.
  const set = (chapterId: string, trackGuid: string) => {
    // A chapter with several links is not linked to one track: choosing one of them replaces the rest, so it reaches the host.
    const link = chapterLink(mappings, chapterId);
    if (link.state === 'linked' && link.trackGuid === trackGuid) return;
    change(chapterId, 'set', () => actions.set(chapterId, trackGuid, nameOf));
  };
  // Unlink answers with the links that remain, so the row shows Not linked at once; the re-read that follows reconciles (#3272).
  const unlink = (chapterId: string) =>
    change(
      chapterId,
      'unlink',
      async () => {
        const result = await actions.unlink(chapterId);
        applyMappings(result.mappings);
        return result;
      },
      true,
    );

  // Mounted while a create from an earlier mount runs (the panel closed and opened again): busy until it ends, then read the links again.
  useEffect(() => {
    const pending = createGuard.pending;
    if (!pending) return;
    let active = true;
    // Settled either way: the mount that pressed shows the answer or the failure as a toast; this one only reads the links again.
    const settled = () => {
      if (!active) return;
      setCreatingChapterId('');
      reload().then(onChanged, (reason: unknown) => overlay.toast(linkFailureSentence('unread', reason), { tone: 'error' }));
    };
    pending.done.then(settled, settled);
    return () => {
      active = false;
    };
    // Once per mount: the create it waits for was pressed before this mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async (chapterId: string): Promise<ChapterTrackCreateResult | undefined> => {
    if (inFlight.current || createGuard.pending || createQuiet.quiet()) return undefined;
    inFlight.current = true;
    setBusyChapterId(chapterId);
    setCreatingChapterId(chapterId);
    setError('');
    const request = actions.create(chapterId);
    createGuard.pending = { chapterId, done: request };
    try {
      const result = await request;
      if (result.outcome === 'created') {
        setAdded((previous) => [...previous, ...createdTracks(result, Date.now())]);
        // The track was added and linked: a re-read that fails is the table's error, never a failed create.
        await reload().then(onChanged, (reason: unknown) => overlay.toast(linkFailureSentence('unread', reason), { tone: 'error' }));
      }
      return result;
    } finally {
      if (createGuard.pending?.done === request) createGuard.pending = null;
      createQuiet.start();
      inFlight.current = false;
      setBusyChapterId('');
      setCreatingChapterId('');
    }
  };

  // A created track the list has read is the list's: a track deleted in the DAW afterwards must show as missing. One a read answered after
  // the create leaves out is not in the DAW (deleted or undone at once), so it is dropped too (breaker B4, #2958).
  useEffect(() => {
    const known = new Set(tracks.map((track) => track.guid));
    setAdded((previous) => {
      const next = previous.filter(({ track, answeredAt }) => !known.has(track.guid) && !(tracksReadAt !== null && tracksReadAt > answeredAt));
      return next.length === previous.length ? previous : next;
    });
  }, [tracks, tracksReadAt]);

  const shown = useMemo(() => {
    const known = new Set(tracks.map((track) => track.guid));
    const pending = added.map(({ track }) => track).filter((track) => !known.has(track.guid));
    return pending.length === 0 ? tracks : [...tracks, ...pending];
  }, [tracks, added]);

  // The chapter list holds the credits, so they are rows like any chapter.
  const rows = useMemo(() => chapterTrackRows(chapters, shown, mappings), [chapters, shown, mappings]);

  // Refused with no answer ever held: the links are not known, which is not "none linked" (#4303). The same test as the chapter list's (useChapterSource).
  const unreadable = trackState.linksRefused && linksReadAt === null;
  return {
    tracks: shown,
    chapters,
    mappings,
    rows,
    pending: trackState.linksPending,
    unreadable,
    error: error || (unreadable ? LINKS_UNREADABLE : '') || (chaptersError ? apiErrorMessage(chaptersError) : ''),
    busyChapterId,
    creatingChapterId,
    set,
    unlink,
    create,
  };
}
