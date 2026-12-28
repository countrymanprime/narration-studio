import { trackName as readable } from '../../tracks/trackName';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { EditCut } from '../../../api/contracts/editCuts';
import type { WordFx } from '../../../api/contracts/wordFx';
import { chapterTrackCountOf, chapterTrackOf } from '../../../api/chapterTrackItems';
import { usePort } from '../../../ports/usePort';
import { useChapterCues, useSpeakers } from '../../script/page/data/useScriptData';
import type { QuotedPhrase } from '../script/docFromHeard';
import type { ChapterDoc } from '../model';
import type { RangeLocator } from '../range/common/locate';
import type { PlaylistSegment } from '../../proof/playlist';
import { acceptedOf, audioOf, docOfParts, lengthOf, locatorOf, playlistOf, type ChapterAudio, type ChapterRead, type ItemsRead } from './chapterSource';
import { apiErrorDetails, apiErrorMessage } from '../../../api/errorMessage';
import { chapterLink, linkStateOf, LINKS_UNREADABLE, tracksUnreadable, uncheckedList, type Unchecked } from '../../chapterTracks/chapterLink';
import { useChapterTrackState } from '../../chapterTracks/ChapterTrackState';

type ChapterSource =
  | { status: 'loading' }
  | { status: 'error'; message: string; details?: string }
  | {
      status: 'ready';
      read: ChapterRead;
      doc: ChapterDoc;
      /** Why nothing was transcribed, when `doc.aligned` is false. */
      reason: string | null;
      locator: RangeLocator;
      playlist: PlaylistSegment[];
      /** The chapter's length now, in seconds. */
      total: number;
    };

export interface ChapterSourceState {
  source: ChapterSource;
  /** The slices hand back the lists after a change; the document is built again from them. */
  setCuts: (cuts: EditCut[]) => void;
  setEffects: (effects: WordFx[]) => void;
  /** Reads the accepted words again (after an accept or its undo). */
  reloadAccepted: () => void;
  /** Reads everything again, as for a chapter just opened: after the narrator linked the chapter to its track elsewhere in the app. */
  reread: () => void;
  /** After a failed read: forgets the error and shows the loading state, then reads again. */
  retry: () => void;
}

const why = apiErrorMessage;

/** How long the page waits for the DAW to say whether it has unsaved changes before it reads the chapter without that: a DAW that does not answer must not hold the page. */
const PROJECT_STATE_WAIT_MS = 3000;

/** Whether the DAW has changes its saved file lacks, or 'unknown' when it could not say in time (a refusal or no answer is not "no changes"). */
async function unsavedChanges(read: Promise<{ unsavedChanges: boolean }>): Promise<boolean | 'unknown'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'unknown'>((resolve) => {
    timer = setTimeout(() => resolve('unknown'), PROJECT_STATE_WAIT_MS);
  });
  try {
    return await Promise.race([
      read.then(
        (state) => state.unsavedChanges,
        () => 'unknown' as const,
      ),
      late,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const withUnchecked = (audio: ChapterAudio, unchecked: Unchecked | null): ChapterAudio =>
  audio.kind === 'missing' && unchecked ? { ...audio, unchecked } : audio;

/**
 * What the page reads for one chapter through the ports: the text and what was heard (workspace and alignment), the stored cuts, effects and
 * accepted words (editLog), and the chapter's track items for playback (chapterTrackMap and tracks; a chapter with no linked track plays nothing).
 * The document is built once per answer and again whenever a slice hands back a list.
 */
export function useChapterSource(chapterId: string, chapterName: string): ChapterSourceState {
  const workspace = usePort('workspace');
  const alignment = usePort('alignment');
  const log = usePort('editLog');
  const cutsPort = usePort('editCuts');
  const fxPort = usePort('editWordFx');
  // The chapter's track is the shared state's, as the Engine list and the Booth read it: a track renamed, deleted or relinked while this page is open
  // reaches it at once, and the rest of the chapter is not read again for it (#3366).
  const tracks = useChapterTrackState();
  const daw = usePort('daw');
  type Base = Omit<ChapterRead, 'items' | 'itemsRead' | 'place' | 'audio'>;
  const [state, setState] = useState<{ chapterId: string; base: Base | null; error: string | null; details?: string }>({
    chapterId,
    base: null,
    error: null,
  });
  const [reads, setReads] = useState(0);
  // The chapter's own cues: the speakers view holds what has been read, and nothing else on this page reads them.
  useChapterCues(chapterId);
  const speakers = useSpeakers();
  // The quotes the Story Bible found in each paragraph: the script's units follow them, and each quote opens with its speaker's chip.
  const phrasesOf = useCallback(
    (paragraphId: string): QuotedPhrase[] => speakers.phrasesOf({ id: paragraphId, chapterId }).map((p) => ({ cue: p.cueId, start: p.start, end: p.end })),
    [speakers, chapterId],
  );

  useEffect(() => {
    let live = true;
    Promise.all([
      workspace.workspaceAlignment(chapterId),
      alignment.heard(chapterId),
      cutsPort.editingCutsList(chapterId),
      fxPort.editingWordFxList(chapterId),
      log.editingAcceptedList(chapterId),
    ])
      .then(([ws, answer, cuts, fx, accepted]) => {
        if (!live) return;
        setState({ chapterId, base: { workspace: ws, answer, cuts: cuts.cuts, effects: fx.effects, ...acceptedOf(accepted.words) }, error: null });
      })
      .catch((e: unknown) => {
        if (live) setState({ chapterId, base: null, error: why(e), details: apiErrorDetails(e) });
      });
    return () => {
      live = false;
    };
  }, [workspace, alignment, log, cutsPort, fxPort, chapterId, reads]);

  // The chapter's track from the state, from its outline (names, nesting and item counts, which a relaunch has from the copy of the last run) so the page paints
  // before the items are read; the items themselves, for playing, come with the state's full read. Until the outline and the links have answered there is nothing to
  // say (the audio is `reading`); a state that is not reading (no DAW file is linked) or whose tracks are not there says nothing about the link, so the page does not
  // claim there is no audio.
  const { outline: tracksOutline, project: tracksProject, mappings: tracksMappings, reread: tracksReread } = tracks;
  // A first read that failed is not waited on either: the text shows and nothing plays, as it did when the page read the tracks itself.
  // The links read failed and nothing was read before it (no copy): the page stops waiting and says so, it does not stay on "reading" for good.
  const linksFailed = tracks.reading && tracks.linksReadAt === null && !tracks.linksPending && (tracks.stale || tracks.linksRefused);
  const waiting = tracks.reading && (tracksOutline === undefined || tracks.linksReadAt === null) && !tracks.live.error && !linksFailed;
  const unreadable = tracksUnreadable({ project: tracksOutline, live: tracks.live }) ?? (linksFailed ? LINKS_UNREADABLE : null);
  // The items are not what the page paints from, so a read of them that has not answered is a reason to wait to play, or the shared sentence when it failed.
  const itemsUnreadable = tracksUnreadable(tracks);
  const guid = chapterLink(tracksMappings, chapterId).trackGuid;
  const unchecked = uncheckedList(tracks.live);
  // A folder of voices has its audio on its children: the audio is read through the folder (chapterTrackOf, chapterTrackCountOf), never off the linked track alone.
  const outlined = useMemo(() => (tracksOutline ? chapterTrackCountOf(tracksOutline.tracks, guid) : undefined), [tracksOutline, guid]);
  const found = useMemo(() => (tracksProject ? chapterTrackOf(tracksProject.tracks, guid) : undefined), [tracksProject, guid]);
  // Only a chapter with no items needs to know: the DAW's unsaved changes are where a take recorded since the last save is. A DAW that does not answer says no.
  const needsUnsaved = !waiting && !(outlined && outlined.itemCount > 0);
  const [unsavedRead, setUnsavedRead] = useState<{ chapterId: string; value: boolean | 'unknown' }>();
  useEffect(() => {
    if (!needsUnsaved) return;
    let live = true;
    void unsavedChanges(daw.projectState()).then((value) => {
      if (live) setUnsavedRead({ chapterId, value });
    });
    return () => {
      live = false;
    };
  }, [daw, chapterId, needsUnsaved, tracksOutline, tracksMappings, reads]);
  const unsaved = !needsUnsaved ? false : unsavedRead?.chapterId === chapterId ? unsavedRead.value : undefined;

  const base = state.chapterId === chapterId ? state.base : null;
  const read = useMemo((): ChapterRead | null => {
    if (!base) return null;
    // The text, cuts and effects are on the page the moment they are read: the chapter's audio is `reading` until the tracks say more.
    const liveItems = base.workspace.items.filter((item) => item.live).length;
    const itemsRead: ItemsRead = waiting
      ? { kind: 'reading' }
      : tracksProject || !tracks.reading
        ? { kind: 'known' }
        : itemsUnreadable !== null
          ? { kind: 'unreadable', reason: itemsUnreadable }
          : { kind: 'reading' };
    // A link is read from the links, so a state that never read them (a copy holding only the tracks, then a failed read) knows nothing of it: unknown, never "unlinked".
    const link = waiting
      ? ('reading' as const)
      : tracksOutline && tracks.linksReadAt !== null
        ? linkStateOf(chapterLink(tracksMappings, chapterId), Boolean(outlined))
        : ('unknown' as const);
    // A chapter with no items asks the DAW whether it has unsaved changes (where a take recorded since the last save is): until it has said, that chapter's audio is not known.
    const pending = unsaved === undefined;
    return {
      ...base,
      items: found?.items ?? [],
      itemsRead: outlined || waiting ? itemsRead : { kind: 'known' },
      place: outlined ? `${outlined.track.isFolder ? 'folder' : 'track'} “${readable(outlined.track.name, outlined.track.index)}”` : chapterName,
      audio: withUnchecked(
        audioOf(
          pending ? 'reading' : link,
          outlined?.itemCount ?? 0,
          liveItems,
          outlined?.track.isFolder ?? false,
          unsaved ?? false,
          outlined ? null : unreadable,
          // A refusal was said by its toast: the page paints the reason where the audio would be, with no banner above the script.
          tracks.linksRefused,
        ),
        unchecked,
      ),
    };
  }, [
    base,
    waiting,
    tracksProject,
    tracksOutline,
    tracksMappings,
    chapterId,
    chapterName,
    outlined,
    found,
    unsaved,
    unreadable,
    itemsUnreadable,
    tracks.reading,
    tracks.linksReadAt,
    tracks.linksRefused,
    unchecked,
  ]);

  const patch = useCallback((change: Partial<Base>) => setState((s) => (s.base ? { ...s, base: { ...s.base, ...change } } : s)), []);
  const setCuts = useCallback((cuts: EditCut[]) => patch({ cuts }), [patch]);
  const setEffects = useCallback((effects: WordFx[]) => patch({ effects }), [patch]);
  const reloadAccepted = useCallback(() => {
    void log.editingAcceptedList(chapterId).then(
      (a) => {
        const next = acceptedOf(a.words);
        // Only a difference is applied: the page rebuilds its document from the list, and this is asked after every change of the history.
        setState((s) =>
          !s.base || JSON.stringify(next) === JSON.stringify({ accepted: s.base.accepted, keptAdded: s.base.keptAdded })
            ? s
            : { ...s, base: { ...s.base, ...next } },
        );
      },
      () => undefined,
    );
  }, [log, chapterId]);

  const error = state.chapterId === chapterId ? state.error : null;
  const details = state.chapterId === chapterId ? state.details : undefined;
  // The document follows what was read of the chapter and whether it has audio to be set against, not the items the audio plays from: the items arriving later
  // change what plays, not the page's words, so the page does not take them for a new document.
  const heard = read?.audio.kind === 'ready';
  // `reading` is that the tracks are still read: the words that have no audio yet say so (READING_TRACKS), not that there is none. It follows the items too, so the buttons
  // that need a word's audio explain themselves while the chapter's items are out; the document is built again once when they arrive, with the same words.
  const reading = read?.audio.kind === 'reading' || read?.itemsRead.kind === 'reading';
  const doc = useMemo(() => (base ? docOfParts(base, heard, phrasesOf, reading) : undefined), [base, heard, phrasesOf, reading]);
  const source = useMemo((): ChapterSource => {
    if (error) return { status: 'error', message: error, details };
    if (!read || !doc) return { status: 'loading' };
    return {
      status: 'ready',
      read,
      doc,
      reason: read.answer.heard ? null : read.answer.reason,
      locator: locatorOf(doc, read),
      playlist: playlistOf(doc, read),
      total: lengthOf(doc),
    };
  }, [read, doc, error, details]);

  const reread = useCallback(() => {
    setReads((n) => n + 1);
    tracksReread();
  }, [tracksReread]);
  const retry = useCallback(() => {
    setState({ chapterId, base: null, error: null });
    setReads((n) => n + 1);
  }, [chapterId]);

  return { source, setCuts, setEffects, reloadAccepted, reread, retry };
}
