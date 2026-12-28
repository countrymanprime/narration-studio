import { uncheckedList, uncheckedSentence } from '../chapterTracks/chapterLink';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { linkFailureSentence } from '../chapterTracks/linkFailure';
import type { ChapterTrackCreateResult, ChapterTrackMatch, ChapterTrackSetResult, ChapterTrackSummary } from '../../api/contracts/chapterTrackMap';
import { Button } from '../primitives/Button';
import { apiErrorMessage } from '../../api/errorMessage';
import { usePort } from '../../ports/usePort';
import { useOverlay } from '../../overlay/OverlayProvider';
import { useChapterTrackProject, useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { cachedMatch, rememberMatch, useCachedMatch } from './chapterMatchCache';
import { dialogChapterName, useChapterLinkActions } from '../chapterTracks/useChapterLinkActions';
import { useChapterNameOf } from '../chapterTracks/useChapterNameOf';
import { NewChapterTracks, useNewChapterPick } from '../chapterTracks/NewChapterTracks';
import { useSecondsSince } from '../layout/CheckLine';
import { bestChoice, trackChoices } from '../mapping/trackChoices';
import { TrackSelect } from '../mapping/TrackSelect';
import { ResolveShell } from './ResolveShell';
import { CREATE_OFF_UNREAD, destinationFor, LAYOUT_UNREAD, READING_TRACKS } from '../engine/destination';
import { useVoiceLayout, useVoiceSetup } from '../engine/voiceLayout';
import { UnreadLine } from '../layout/UnreadLine';

/** How long the track match may take: a host that never answers ends in the failed state, where adding a track is offered, not in reading for good. */
const MATCH_LIMIT_MS = 8000;
function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** The creates still out, by chapter: a dialog closed while one runs and opened again shows it busy and sends no second one (the Engine panel holds the same guard for its button). */
const pendingCreates = new Map<string, Promise<unknown>>();

/** `provisional`: the tracks are the outline the shared state holds (the copy of the last run, or a read of another screen's), shown while this dialog's own match is out. */
type Read = { status: 'loading' } | { status: 'failed'; message: string } | { status: 'ready'; match: ChapterTrackMatch; at: number; provisional?: true };

/** The picker's tracks from the shared state's outline, with no match behind them: nothing is preselected, and the narrator can already choose. */
const matchFromOutline = (chapterId: string, chapterTitle: string, outline: { path: string; tracks: ChapterTrackSummary[] }): ChapterTrackMatch => ({
  chapterId,
  chapterTitle,
  projectFile: outline.path,
  savedAt: '',
  status: 'none',
  track: null,
  candidates: [],
  warnings: [],
  tracks: outline.tracks.map((t) => ({ guid: t.guid, name: t.name, index: t.index, depth: t.depth, isFolder: t.isFolder, hasAudio: t.itemCount > 0 })),
  recordedEnd: null,
});

export type ChapterLinkDialogProps = {
  chapterId: string;
  chapterName: string;
  /** The words of the headline: why the chapter has no audio to edit (`noAudioText`). */
  sentence: string;
  /** The DAW's name, for the sentences that point at it. */
  dawName: string;
  /** The chapter was linked to a track that is no longer in the saved project; linking replaces that link. */
  missing?: boolean;
  /** Said after why a track could not be checked, when this dialog is what a press waits on. */
  waits?: string;
  /** The chapter is linked to more than one track (the Booth's `several_links`): linking one replaces them all. */
  several?: boolean;
  /** Whether the DAW can add a track from here (its `track_create` capability); absent, the host's answer to the press decides. */
  create?: { available: boolean; message?: string };
  /** The link was made, to a track the narrator chose or to what the DAW just added (`created`: a folder with its Narrator, or a track); the page reads the chapter again at once. */
  onLinked: (result: ChapterTrackSetResult, created?: Extract<ChapterTrackCreateResult, { outcome: 'created' }>) => void;
  /** Check again was pressed, so the page can read the chapter again too (the link may have been made elsewhere). */
  onCheckedAgain?: () => void;
  /** Where focus goes when the dialog closes and nothing had it at open (it opens by itself): the chip that reopens it. */
  returnFocus?: () => HTMLElement | null;
  onClose: () => void;
};

/** A failure's words to go inside a sentence of the dialog's own, which closes it: a reason's full stop would double. */
const reason = (error: unknown): string => apiErrorMessage(error).replace(/\.+$/, '');

/**
 * Variant 2 of the resolve dialog: the chapter is not linked to a track. It names the chapter and offers both fixes: link one of the tracks the
 * host found (the matcher's best match preselected), or have the DAW add a new track named after the chapter and link that
 * (`chapterTrackCreate`). With no tracks to choose from, adding one is the primary action.
 */
/** The one message for a re-read that failed: a second failure replaces the first. */
const REREAD_TOPIC = 'chapter-link-reread';

export function ChapterLinkDialog({
  chapterId,
  chapterName: rawChapterName,
  sentence,
  dawName,
  missing = false,
  waits,
  several = false,
  create,
  onLinked,
  onCheckedAgain,
  returnFocus,
  onClose,
}: ChapterLinkDialogProps) {
  // A long name would take the whole dialog, a blank one would leave the title with no subject (#3416).
  const chapterName = dialogChapterName(rawChapterName);
  const trackMap = usePort('chapterTrackMap');
  const actions = useChapterLinkActions();
  const overlay = useOverlay();
  // The links are the app's one chapter-track state, not a snapshot of the dialog's own: a link made here shows on the Engine panel, the Booth
  // and Settings at once, and one made there shows here (#3350). Only the links are watched; the match is this chapter's own question.
  const { mappings: links, applyMappings, refreshLinks, outline, live } = useChapterTrackState({ enabled: true, tracks: missing, items: false });
  // Every screen that opens this dialog says the same of a track that could not be checked, so the dialog judges it (#3416).
  const unchecked = missing ? uncheckedList(live) : null;
  // The Booth read the tracks ahead (#3669): the dialog opens with them to choose from and reads again behind them.
  const projectNow = useChapterTrackProject();
  const [read, setRead] = useState<Read>(() => {
    const ahead = cachedMatch(projectNow, chapterId);
    if (ahead) return { status: 'ready', match: ahead.match, at: ahead.at };
    // The tracks the page already knows (the copy of the last run) are what to choose from while the match is out: it never waits on a held read.
    return outline ? { status: 'ready', match: matchFromOutline(chapterId, rawChapterName, outline), at: 0, provisional: true } : { status: 'loading' };
  });
  const [asked, setAsked] = useState(0);
  // The tracks that were on screen when Check again was pressed: a check that fails puts them back, with when they were read (#3732).
  const beforeCheck = useRef<Read | null>(null);
  // The tracks shown ahead of this dialog's own read are the copy of an earlier run: they can be looked at and chosen from, but nothing is linked or created against them
  // until the read of the project has answered (a failed one says so, and Check again tries again).
  const provisional = read.status === 'ready' && !!read.provisional;
  // A read ahead that lands while this dialog is still reading is taken at once, not waited for twice.
  const landed = useCachedMatch(projectNow, chapterId);
  useEffect(() => {
    // Only before the first check: a Check again waits for its own read, as it always did.
    if (outline && asked === 0)
      setRead((now) =>
        now.status === 'loading' ? { status: 'ready', match: matchFromOutline(chapterId, rawChapterName, outline), at: 0, provisional: true } : now,
      );
  }, [outline, chapterId, rawChapterName, asked]);
  useEffect(() => {
    if (landed)
      setRead((now) =>
        now.status === 'loading' || (now.status === 'ready' && now.provisional) ? { status: 'ready', match: landed.match, at: landed.at } : now,
      );
  }, [landed]);
  // Check again reads the manuscript too, so a chapter renamed since the dialog opened is named as it is now (label and toast alike).
  const nameOf = useChapterNameOf(true, asked);
  const nameOfRef = useRef(nameOf);
  nameOfRef.current = nameOf;
  const [chosen, setChosen] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  // Whether the last read behind the tracks on screen failed. It is said in a message, never in the dialog, whose buttons would move under it (#3732).
  const [refused, setRefused] = useState(false);
  const couldNotReread = useCallback(
    (what: string, error: unknown) => {
      setRefused(true);
      overlay.toast(`${what} could not be read again: ${reason(error)}. The last ones are shown.`, { tone: 'error', topic: REREAD_TOPIC });
    },
    [overlay],
  );
  const forgetRefusal = useCallback(() => {
    setRefused(false);
    overlay.dismissTopic(REREAD_TOPIC);
  }, [overlay]);
  // However the dialog closes, the message goes with it: it speaks of tracks that are no longer shown.
  useEffect(() => () => overlay.dismissTopic(REREAD_TOPIC), [overlay]);
  const [creating, setCreating] = useState(() => pendingCreates.has(chapterId));
  // In a Voice folders project the host makes a folder with a Narrator track for the chapter (ChapterTrackCreate), so the words say folder.
  const dest = destinationFor(useVoiceLayout());
  // Create is off while the voice setup is not known: it could make the wrong kind (#3295). Linking stays possible.
  const voiceSetup = useVoiceSetup();
  const layoutOff = voiceSetup.unknown ? CREATE_OFF_UNREAD : voiceSetup.reading ? READING_TRACKS : '';
  const folders = dest.folders;
  // A create pressed before this dialog was closed and opened again is still out: this one is busy until it ends.
  useEffect(() => {
    const earlier = pendingCreates.get(chapterId);
    if (!earlier) return;
    let live = true;
    void earlier.finally(() => live && setCreating(false));
    return () => {
      live = false;
    };
  }, [chapterId]);
  // What the new folder is made with besides the Narrator: the known voices and Extras, ticked by the last pick (#3748); only a folder has them.
  const newTracks = useNewChapterPick(folders && create?.available !== false, actions.createOptions);
  // A list that cannot be read is said once as a toast; Create still works, with the last pick the host remembers.
  const waitingForList = newTracks.loading;
  const reloadList = newTracks.reload;
  const listFailed = newTracks.failed;
  useEffect(() => {
    if (listFailed) overlay.toast('The tracks a new folder is made with could not be read, so Create uses the last choice.', { tone: 'error' });
  }, [listFailed, overlay]);

  const shownRef = useRef(read.status);
  shownRef.current = read.status;
  useEffect(() => {
    let live = true;
    const askedAt = Date.now();
    // The links are read through the shared state (every screen sees the answer), together with the match, so the two are one moment.
    // A links read that fails leaves the picker as it was, with the failure said under it. It is not waited for: the links are the shared state's, they show where they are
    // used when they answer, and a read that is held (a busy host) must not hold the picker too.
    void refreshLinks().catch((error: unknown) => {
      if (live) couldNotReread('The links', error);
    });
    withTimeout(trackMap.chapterTrackMatch(chapterId), MATCH_LIMIT_MS, `${dawName} did not answer in ${MATCH_LIMIT_MS / 1000} s`).then(
      (match) => {
        if (!live) return;
        rememberMatch(projectNow, chapterId, match, askedAt);
        setRead({ status: 'ready', match, at: Date.now() });
        // Keeps the narrator's own pick across a check; otherwise the best match is worked out when drawn, from the links as they are then (not the copy's).
        setChosen((current) => (current && match.tracks.some((t) => t.guid === current) ? current : null));
      },
      (error: unknown) => {
        if (!live) return;
        // A failed read keeps the tracks already heard, behind the dialog's first read or a Check again, and says so: they are what the narrator can act
        // on, shown with when they were read.
        const kept = asked === 0 ? shownRef.current === 'ready' : beforeCheck.current !== null;
        setRead((now) => (now.status === 'ready' && asked === 0 ? now : (beforeCheck.current ?? { status: 'failed', message: apiErrorMessage(error) })));
        if (kept) couldNotReread(`The ${dawName} tracks`, error);
      },
    );
    return () => {
      live = false;
    };
  }, [trackMap, chapterId, asked, refreshLinks, dawName, projectNow, couldNotReread]);

  const readingRef = useRef(true);
  readingRef.current = read.status === 'loading';
  const readNow = useRef(read);
  readNow.current = read;
  // Another project opened under this dialog (or the project closed): its chapter is not in what is read now, and a link would be written to the
  // wrong project, so the dialog goes away rather than offering it (#3416).
  const openedFor = useRef(projectNow);
  useEffect(() => {
    if (projectNow !== openedFor.current) onClose();
  }, [projectNow, onClose]);
  const linksRef = useRef(links);
  linksRef.current = links;
  const checkAgain = useCallback(() => {
    // Presses while a check is out are ignored: five presses would start five reads and five page re-reads.
    if (readingRef.current) return;
    readingRef.current = true;
    beforeCheck.current = readNow.current.status === 'ready' ? readNow.current : null;
    forgetRefusal();
    setRead({ status: 'loading' });
    setAsked((n) => n + 1);
    reloadList();
    onCheckedAgain?.();
  }, [onCheckedAgain, reloadList, forgetRefusal]);
  const readSeconds = useSecondsSince(read.status === 'ready' && !read.provisional ? read.at : null);

  const choices = useMemo(() => (read.status === 'ready' ? trackChoices(read.match, links, chapterId, nameOf) : []), [read, links, chapterId, nameOf]);
  // Tracks shown ahead of the first read are already preselected: the best match until the narrator picks another.
  const picked = chosen ?? (read.status === 'ready' ? bestChoice(trackChoices(read.match, links, undefined, nameOf)) : null);
  const held = choices.find((c) => c.guid === picked && c.heldBy);

  const link = () => {
    if (!picked || linking || provisional) return;
    setLinking(true);
    forgetRefusal();
    actions.set(chapterId, picked, nameOf).then(
      ({ result, displacedNotice, linkedNotice }) => {
        setLinking(false);
        applyMappings(result.mappings, result.documentId);
        // The chapter that lost the track is named, as every other place that links says (#3365).
        if (displacedNotice) overlay.toast(linkedNotice);
        onLinked(result);
      },
      (error: unknown) => {
        setLinking(false);
        overlay.toast(linkFailureSentence('set', error), { tone: 'error' });
      },
    );
  };

  // One press adds one track: a second press while the first is out is ignored, so a double click never makes two.
  const createTrack = () => {
    if (creating || linking || create?.available === false || waitingForList || provisional || layoutOff) return;
    setCreating(true);
    forgetRefusal();
    const request = actions.create(chapterId, newTracks.choice);
    pendingCreates.set(chapterId, request);
    const settled = () => {
      if (pendingCreates.get(chapterId) === request) pendingCreates.delete(chapterId);
    };
    void request.then(settled, settled);
    request.then(
      (result) => {
        setCreating(false);
        if (result.outcome === 'created') {
          applyMappings(result.mappings, result.documentId);
          onLinked(result, result);
        } else overlay.toast(result.message, { tone: 'error' });
      },
      (error: unknown) => {
        setCreating(false);
        overlay.toast(linkFailureSentence('create', error, dest.noun), { tone: 'error' });
      },
    );
  };

  const noTracks = read.status === 'ready' && choices.length === 0;
  // Nothing to choose from (no tracks, or the saved project could not be read): adding a track is the fix, and the primary action.
  const createFirst = noTracks || read.status === 'failed';
  const createLabel = `Create a new ${dest.noun}`;
  const createWhat = dest.noun;
  const withNarrator = folders ? ', with a Narrator track in it,' : '';
  const createOff = create?.available === false;
  // Why Create is off sits on its tooltip, not in the page (#3365); while a link is out it is off with no reason of its own.
  const createOffWhy = create?.message || `${dawName} cannot add a ${dest.noun} from this app. Add one in ${dawName}, then check again.`;
  // The read behind tracks already on screen can turn the primary action from Link into Create or back; a press that lands just then would do the other thing, so the button is busy for a moment after it changes (#3669).
  // What a press would do right now: Link on the chosen track, Create, or nothing yet. A change of it after the narrator could have aimed (tracks shown, or a dead Link that
  // turns into Create as the read fails) holds the press for a moment; the first arrival of tracks does not.
  const kind = createFirst ? 'create' : 'link';
  const intent = read.status === 'ready' ? `${kind}:${picked ?? ''}` : read.status === 'failed' ? 'create' : 'reading';
  const shownIntent = useRef<string | null>(null);
  const shownRead = useRef(read);
  // A count, so each change that lands restarts the moment. The timer is its own effect: a later change that asks for no moment must not cancel this one's
  // end, which left the button busy for good after a quick Check again.
  const [settles, setSettles] = useState(0);
  const settling = settles > 0;
  useEffect(() => {
    if (!settles) return;
    const timer = setTimeout(() => setSettles(0), 700);
    return () => clearTimeout(timer);
  }, [settles]);
  useEffect(() => {
    const before = shownIntent.current;
    shownIntent.current = intent;
    // Only a change the read made: the narrator's own pick is not something to hold a press for.
    const byRead = shownRead.current !== read;
    shownRead.current = read;
    if (before === null || before === intent || !byRead) return;
    // "link:" with no track is Link before anything is chosen: nothing to aim at yet.
    const aimed = (before.includes(':') && before !== 'link:') || (before === 'reading' && intent === 'create');
    if (aimed) setSettles((n) => n + 1);
  }, [intent, read]);
  const provisionalWhy = refused ? `The ${dawName} tracks have not been read yet. Check again.` : READING_TRACKS;
  const createAction = {
    label: createLabel,
    onPress: createTrack,
    pending: creating || settling,
    // A Voice folders create waits for the list of what the folder is made with: a press before it is there would make tracks the dialog never showed.
    disabled: createOff || linking || waitingForList || provisional || Boolean(layoutOff),
    disabledReason: createOff
      ? createOffWhy
      : layoutOff
        ? layoutOff
        : provisional
          ? provisionalWhy
          : waitingForList
            ? `Reading what the ${dest.noun} is made with…`
            : '',
  };
  const title =
    missing && unchecked
      ? unchecked.muted
        ? `Checking ${chapterName}’s linked ${dest.noun}…`
        : `${chapterName}’s linked ${dest.noun} can’t be checked`
      : missing
        ? dest.missingTitle(chapterName)
        : several
          ? dest.severalTitle(chapterName)
          : dest.notLinkedTitle(chapterName);
  // A link that could not be checked says why and what to do, whatever the caller would say of a track that is gone. While the first read is out the caller's own stands.
  const description =
    missing && unchecked && !unchecked.muted
      ? [`${uncheckedSentence(unchecked, dest.noun)}.`, waits, `${unchecked.step}, or choose another ${dest.noun}.`].filter(Boolean).join(' ')
      : sentence;
  // Its words are the layout's: it opens once that is known, or its read has failed, so they never change under the narrator (#3295).
  if (voiceSetup.held) return null;
  return (
    <ResolveShell
      title={title}
      description={description}
      onClose={onClose}
      returnFocus={returnFocus}
      primary={
        createFirst
          ? createAction
          : {
              label: dest.linkButton,
              onPress: link,
              pending: linking || settling,
              disabled: !picked || read.status !== 'ready' || provisional || creating,
              // Never a button that only looks dead: the tooltip says what it waits for.
              disabledReason:
                read.status !== 'ready'
                  ? READING_TRACKS
                  : provisional
                    ? provisionalWhy
                    : creating
                      ? `Adding the ${dest.noun}…`
                      : `Choose a ${dest.noun} to link ${chapterName} to.`,
            }
      }
      secondary={{ label: 'Check again', onPress: checkAgain, pending: read.status === 'loading' }}
    >
      {voiceSetup.unknown && (
        <UnreadLine failed reading={READING_TRACKS} unread={`${LAYOUT_UNREAD}.`} retry={() => voiceSetup.retryRead() ?? Promise.resolve()} fromStart />
      )}
      {read.status === 'loading' && <p role="status">{READING_TRACKS}</p>}
      {read.status === 'failed' && (
        <p role="alert" className="text-[var(--danger-text)]">
          The {dawName} tracks could not be read: {read.message}
        </p>
      )}
      {noTracks && (
        <p>
          The saved {dawName} project has no tracks yet.{' '}
          {createFirst && !createOff ? `${createLabel} adds one named after the chapter${withNarrator} and links it.` : ''}
        </p>
      )}
      {(noTracks || read.status === 'failed') && newTracks.pick && !createOff && (
        <NewChapterTracks narrator={newTracks.narrator} pick={newTracks.pick} onChange={newTracks.setPick} disabled={creating || linking} />
      )}
      {read.status === 'ready' && !noTracks && (
        <>
          <TrackSelect label={dest.pickerLabel(chapterName)} choices={choices} value={picked ?? ''} onChange={setChosen} fullWidth />
          {held && (
            <p className="text-[var(--text-muted)]">
              {held.name} is linked to {held.heldBy}. Linking it here moves it.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
            {!createOff && (
              <span className="text-[var(--text-muted)]">
                Or have {dawName} add a new {createWhat} for this chapter, named after it{folders && !newTracks.pick ? ' with a Narrator track in it' : ''}, and
                link it:
              </span>
            )}
            {newTracks.pick && !createOff && (
              <div className="basis-full">
                <NewChapterTracks narrator={newTracks.narrator} pick={newTracks.pick} onChange={newTracks.setPick} disabled={creating || linking} />
              </div>
            )}
            <Button
              variant="secondary"
              size="sm"
              pending={creating}
              disabledReason={createAction.disabled ? createAction.disabledReason : ''}
              {...(createAction.disabled && !createAction.disabledReason ? { 'aria-disabled': true } : {})}
              onClick={createAction.disabled ? undefined : createTrack}
            >
              {createLabel}
            </Button>
          </div>
        </>
      )}
      {/* Only the sentence is announced; the seconds tick every second. */}
      <p className="text-[var(--text-muted)]">
        <span role="status">
          {read.status === 'failed'
            ? `Can't tell which tracks ${dawName} has.`
            : missing && unchecked
              ? `Waiting for ${unchecked.muted ? 'REAPER to answer' : `REAPER’s list`}, or for another ${dest.noun} to be chosen.`
              : missing
                ? `Waiting for ${chapterName} to be linked to a ${dest.noun} that is in the project.`
                : `Waiting for ${chapterName} to be linked.`}
        </span>{' '}
        {readSeconds === null ? 'Not checked yet.' : `Last checked ${readSeconds} s ago.`}
      </p>
    </ResolveShell>
  );
}
