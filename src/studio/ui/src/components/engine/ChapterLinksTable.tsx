import { headingName } from '../../chapterHeading';
import { linkFailureSentence } from '../chapterTracks/linkFailure';
import { useEffect, useRef, useState } from 'react';
import { useGuardedNavigate } from '../../studio/drafts/unsavedDrafts';
import { chapterName } from '../../chapterName';
import { EditingCheckPanel } from '../editing/EditingCheckPanel';
import { plainTrackChoices } from '../mapping/trackChoices';
import { TrackSelect } from '../mapping/TrackSelect';
import type { IconName } from '../../icons.catalog';
import { Icon } from '../primitives/Icon';
import { IconButton } from '../primitives/IconButton';
import { Menu, type MenuItem } from '../primitives/Menu';
import { TooltipTarget } from '../primitives/Tooltip';
import { Panel } from '../primitives/Panel';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../primitives/Table';
import { StatusBadge, type StatusTone } from '../primitives/StatusBadge';
import type { Notify } from '../primitives/Toast';
import type { ChapterLinkState, ChapterTrackRow } from './chapterTrackRows';
import { useQuietWindow } from '../../quietWindow';
import type { ChapterLinks } from './useChapterLinks';
import type { ManuscriptChapter, TrackHead, TrackMapping } from '../../types';
import type { ChapterTrackSummary } from '../../api/contracts/chapterTrackMap';
import { addressPath } from '../../navigation/address';
import type { ChapterTrackCreateResult } from '../../api/contracts/chapterTrackMap';
import { chapterNameLookup } from '../chapterTracks/useChapterNameOf';
import { useVoiceLayout, useVoiceSetup } from './voiceLayout';
import { childNames, CREATE_OFF_UNREAD, destinationFor, READING_TRACKS, tracksNotReadWhy } from './destination';
import { linkStateLabel, UNREAD_LINK_LABEL, NOT_SAVED_YET, uncheckedList, uncheckedPhrase, type Unchecked } from '../chapterTracks/chapterLink';
import { LiveTracksRefresh, LiveTracksStatus } from './LiveTracksStatus';
import type { LiveTracks } from './useLiveTracks';
import { folderChildren, folderLinkLabel, kindInWords as kindWords, wordsCount } from './voices';
import { trackName } from '../tracks/trackName';
import { NestedChaptersNotice } from './NestedChaptersNotice';
import { linksKey, useChapterFolders } from './useChapterFolders';
import { isolatedIfRtl } from '../../visibleText';

/** The warning on a linked track whose audio cannot play (the removed Tracks card's per-track flag, kept where the link is made). */
export const UNPLAYABLE = "This track has an item that can't be played";

// The status is an icon with its words in a tooltip, so the row keeps its width for the track's name (#3274).
const STATE_BADGE: Record<ChapterLinkState, { tone: StatusTone; icon: IconName }> = {
  linked: { tone: 'success', icon: 'statusLinked' },
  unlinked: { tone: 'neutral', icon: 'statusNotLinked' },
  missing: { tone: 'danger', icon: 'statusTrackMissing' },
  several: { tone: 'warning', icon: 'statusSeveral' }, // the words come from linkStateLabel, by layout
};

// One grid for every row in every state (alignment audit ENX-1): the chapter takes what is left, then the status icon, the track (its
// name, or the picker) and the row's actions at fixed widths, so a link, a Change or a missing track never moves a column. The track gets
// the width the status word used to take, so its name can be read; the actions column holds the widest pair (the check and Cancel) and the
// More actions button on one line.
const COLUMNS = ['auto', '4.5rem', '16rem', '10.5rem'] as const;

// Below this width (the panel at a phone width or 400% zoom) a row is two lines instead: the chapter and its status, then the track
// and the actions (ENX-29). `NARROW` is the container query the cells use.
const NARROW_TABLE =
  '@max-[40rem]:block @max-[40rem]:[&>colgroup]:hidden @max-[40rem]:[&>thead]:hidden @max-[40rem]:[&>tbody]:block @max-[40rem]:[&_td]:h-auto @max-[40rem]:[&_td]:border-b-0 @max-[40rem]:[&_td]:px-0! @max-[40rem]:[&_td]:py-1';
const NARROW_ROW =
  '@max-[40rem]:grid @max-[40rem]:grid-cols-[minmax(0,1fr)_auto] @max-[40rem]:items-center @max-[40rem]:gap-x-3 @max-[40rem]:border-b @max-[40rem]:border-[var(--border)] @max-[40rem]:px-4 @max-[40rem]:py-2 @max-[40rem]:last:border-b-0';

// The audio engine panel's list of every chapter-track link (the "whole
// picture" list lives here, beside the per-chapter inline prompt used wherever a check needs it). It shows every
// narration chapter whether or not it has a confirmed link, so an unlinked chapter and a link pointing at a track
// that no longer exists are both visible in one place, not just the one chapter a narrator happens to be checking.
// It draws from `links`, the one reader of the mapping that the Link chapters dialog and the panel share (R3EN1-7). With `live` (a
// REAPER project) its header says whose tracks these are and when they were read, with the Refresh that reads them again (#2840).
// A chapter with no link has a create button: the DAW adds a track named after it (a folder holding a Narrator track with Voice folders,
// as the host decides at the press) and the chapter is linked to it. A refusal or a failure is a toast and leaves the row as it was; on
// success the row shows the link at once, a toast says what was made, and the live track list is read again so it lists it.
export function ChapterLinksTable({ links, notify, live }: { links: ChapterLinks; notify: Notify; live?: LiveTracks }) {
  const { tracks, chapters, mappings, rows, error, busyChapterId, creatingChapterId } = links;
  // A note left by a Cancel or Clear must not move focus in a panel opened later (qa-breaker on #3489).
  useEffect(
    () => () => {
      handBack = undefined;
    },
    [],
  );
  const nameOf = chapterNameLookup(chapters);
  // The tracks shown are the copy of the last run, or on a first launch the saved project, and nothing has proved them current: a track created against it may not be what REAPER has (the dialog's same policy).
  const provisional = !!live && live.readAt === null && (!!live.savedOnly || (!!live.copy && live.copy.confirmedAt === null));
  // The same words the Link chapters dialog gives for tracks that are not read yet: why the read failed when it did, else that it is running.
  const provisionalWhy = tracksNotReadWhy(live);
  const [editingChecking, setEditingChecking] = useState<ManuscriptChapter>();
  const layout = useVoiceLayout();
  const folders = layout === 'folders';
  const { setup, held, unknown } = useVoiceSetup();
  // Checked again whenever a link changes: a chapter linked to a track inside another chapter's folder is the case it reports (#2838).
  const nesting = useChapterFolders({ revision: linksKey(mappings), notify });
  // Nothing to link before a manuscript is imported: the mapping is scoped to a document.
  if (chapters.length === 0) return null;

  const create = (chapter: ManuscriptChapter) => {
    links.create(chapter.id).then(
      (result) => {
        if (!result) return;
        if (result.outcome === 'refused') {
          notify(result.message, 'error');
          // The DAW added the track but its link was not saved: read the tracks so it can be picked.
          if (result.reason === 'link_failed') live?.refresh();
          return;
        }
        live?.refresh();
        notify(createdSentence(result, chapterName(chapter, 'short')), 'info');
      },
      (reason: unknown) => notify(linkFailureSentence('create', reason), 'error'),
    );
  };

  // The check on the link the chapter already has: the shared state reads the tracks and the links again, then this says what that found, so
  // the press is never silent and doubles as the resync after a track was renamed in the DAW (#3275). Answers what the row does next: 'found'
  // closes the picker, 'gone' leaves it open with nothing picked, and 'failed' leaves it as it is (the failed read has its own toast).
  const recheck = async (row: ChapterTrackRow): Promise<'found' | 'gone' | 'failed'> => {
    const short = chapterName(row.chapter, 'short');
    const guid = row.mapping?.trackGuid;
    const read = live ? await live.recheck() : { failed: false };
    if (read.failed) return 'failed'; // a read failed and its own toast says so
    const now = read.project?.tracks ?? tracks;
    notify(
      recheckSentence(short, row.trackName, now, guid, folders, !read.project ? 'held' : read.source === 'saved' ? 'saved' : 'live', setup.notVoiceGuids),
      'info',
    );
    return now.some((candidate) => candidate.guid === guid) ? 'found' : 'gone';
  };

  return (
    <Panel
      title="Chapter links"
      flush
      subtitle={live && <LiveTracksStatus live={live} />}
      actions={
        <span className="flex items-center gap-2">
          <NestedChaptersNotice check={nesting.check} repairing={nesting.repairing} onRepair={nesting.repair} onCheckAgain={nesting.recheck} />
          {live && <LiveTracksRefresh live={live} />}
        </span>
      }
    >
      {error && (
        <p role="alert" className="px-4 pt-3 text-sm" style={{ color: 'var(--danger-text)' }}>
          {error}
        </p>
      )}
      <div className="@container">
        <Table label="Chapter links" columns={COLUMNS} className={NARROW_TABLE}>
          <TableHead>
            <TableRow>
              <TableHeader>Chapter</TableHeader>
              <TableHeader>Status</TableHeader>
              <TableHeader>{destinationFor(layout).Noun}</TableHeader>
              <TableHeader hiddenLabel="Actions" />
            </TableRow>
          </TableHead>
          <TableBody>
            {/* Links never read: no row says "Not linked" for a chapter whose link is only unknown; the alert above says why. */}
            {(links.unreadable ? [] : rows).map((row) => (
              <ChapterLinkRow
                key={row.chapter.id}
                row={row}
                tracks={tracks}
                mappings={mappings}
                nameOf={nameOf}
                busy={busyChapterId === row.chapter.id}
                creating={creatingChapterId === row.chapter.id}
                createLocked={creatingChapterId !== '' && creatingChapterId !== row.chapter.id}
                provisional={provisional}
                provisionalWhy={provisionalWhy}
                createOffWhy={unknown ? CREATE_OFF_UNREAD : held ? READING_TRACKS : undefined}
                unchecked={live ? uncheckedList(live) : null}
                onCreate={() => create(row.chapter)}
                onConfirm={(trackGuid) => {
                  links.set(row.chapter.id, trackGuid);
                }}
                onRecheck={() => recheck(row)}
                onClear={() => links.unlink(row.chapter.id)}
                onEditingCheck={() => setEditingChecking(row.chapter)}
              />
            ))}
            {rows.length === 0 && !links.unreadable && (
              <TableRow>
                <TableCell colSpan={4} style={{ color: 'var(--text-muted)' }}>
                  No chapters to link yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {editingChecking && (
        <EditingCheckPanel
          key={editingChecking.id}
          chapter={editingChecking}
          notify={notify}
          close={() => setEditingChecking(undefined)}
          size="wide"
          onBack={() => setEditingChecking(undefined)}
          backLabel="Back to the audio engine"
        />
      )}
    </Panel>
  );
}

const kindInWords = (track: TrackHead, tracks: readonly TrackHead[], voiceFolders: boolean, notVoiceGuids: readonly string[]): string =>
  kindWords(track.isFolder, track.isFolder ? wordsCount(folderChildren(tracks, track.guid), notVoiceGuids, voiceFolders) : 0, voiceFolders);

/** How a track is named in a message: quoted, cut at a sensible length, and named as every page names a track with no name (`trackName`). */
function quoted(name: string, index?: number): string {
  const text = trackName(name, index);
  return `“${isolatedIfRtl(text.length > 60 ? `${text.slice(0, 59)}…` : text)}”`;
}

/** What the check on an unchanged link found: the track as it is now, what a folder holds, and whether its name moved. `how` says what was
 * read: REAPER's tracks now (`live`, so "Nothing changed" is a finding), the saved project because REAPER did not answer (`saved`), or no
 * read at all because the project's tracks are not read this way (`held`, an Audacity project: the tracks the panel already holds). */
export function recheckSentence(
  short: string,
  was: string | undefined,
  tracks: readonly TrackHead[],
  guid: string | undefined,
  voiceFolders = false,
  how: 'live' | 'saved' | 'held' = 'live',
  notVoiceGuids: readonly string[] = [],
): string {
  const found = tracks.find((candidate) => candidate.guid === guid);
  const noun = voiceFolders ? 'folder' : 'track';
  const who = isolatedIfRtl(short);
  if (!found) return `${who} is linked to a ${noun} that is no longer in the project. Choose another ${noun} or clear the link.`;
  const what = kindInWords(found, tracks, voiceFolders, notVoiceGuids);
  const place = tracks.indexOf(found);
  if (was !== undefined && was !== found.name)
    return `The ${noun} for ${who} was renamed from ${quoted(was, place)} to ${quoted(found.name, place)} (${what}).`;
  const linked = `${who} is linked to ${quoted(found.name, place)} (${what})`;
  if (how === 'live') return `${linked}. Nothing changed.`;
  return how === 'saved' ? `${linked}, as the saved project has it.` : `${linked}.`;
}

/** The done toast: what the DAW made, named as it was given (a folder with the Narrator, and the voices and Extras it was made with), that it is not saved yet, and what is left when the create was partly done. */
export function createdSentence(result: Extract<ChapterTrackCreateResult, { outcome: 'created' }>, short: string): string {
  const named = childNames(result);
  const rest = result.message ? ` ${result.message}` : '';
  const who = isolatedIfRtl(short);
  const made = isolatedIfRtl(trackName(result.track.name, result.track.index));
  return result.voice
    ? `Created the folder “${made}” with ${named ? `${named} tracks` : `a ${isolatedIfRtl(result.voice.name)} track`} and linked ${who} to it. Save the project to keep it.${rest}`
    : `Created the track “${made}” and linked ${who} to it. Save the project to keep it.${rest}`;
}

/** How long a Cancel or Clear keeps its note of where focus goes: a Clear waits for the host to answer, and a slow answer is no reason to leave focus on the page. */
const HAND_BACK_MS = 15_000;
/**
 * Where the last Cancel or Clear hands focus: one note for the whole table, outside the row because a cleared link draws the row anew. A second
 * press replaces it, so a Cancel on one row never takes focus into that row when a Clear on another has just run, and a narrator who moves focus
 * to a real control drops it.
 */
let handBack: { chapterId: string; to: 'change' | 'create'; label: string; until: number } | undefined;
if (typeof document !== 'undefined')
  document.addEventListener('focusin', (event) => {
    const target = event.target;
    if (!handBack || !(target instanceof HTMLElement) || target === document.body || target.getAttribute('role') === 'dialog') return;
    // The replacement taking focus is the hand-back itself (its exact label, so another row's Change or Create is a narrator's own move);
    // any other control means the narrator went there.
    if (target.getAttribute('aria-label') !== handBack.label) handBack = undefined;
  });

// One chapter's row. It owns only the pending pick, as MappingConfirm does: the confirmed link is the table's, re-read after each call.
// The select opens on "Choose a track" and the check waits for a pick (R3EN2-1); Open in Editing, Open in Proof and Editing check sit in
// the row's More actions menu so the row keeps one line of controls (ENX-3, ENX-5).
function ChapterLinkRow({
  row,
  tracks,
  mappings,
  nameOf,
  busy,
  creating,
  createLocked,
  provisional,
  provisionalWhy,
  unchecked,
  onCreate,
  createOffWhy,
  onConfirm,
  onRecheck,
  onClear,
  onEditingCheck,
}: {
  row: ChapterTrackRow;
  tracks: ChapterTrackSummary[];
  mappings: TrackMapping[];
  /** Names a chapter by the manuscript's current heading, for "(linked to X)". */
  nameOf: (chapterId: string) => string | undefined;
  busy: boolean;
  creating: boolean;
  /** Another chapter's create is in flight: this row's button is off until it ends (walkthrough F1). */
  createLocked: boolean;
  /** The tracks are an unconfirmed copy: Create waits for a read, as the Link dialog's does. */
  provisional: boolean;
  provisionalWhy: string;
  /** `uncheckedList`: a missing link reads this instead. */
  unchecked: Unchecked | null;
  onCreate: () => void;
  /** Why Create is off while the voice setup is not known: it could make the wrong kind (#3295). */
  createOffWhy?: string;
  onConfirm: (trackGuid: string) => void;
  /** Confirm pressed on the track the chapter is already linked to: reads again and says what it found. */
  onRecheck: () => Promise<'found' | 'gone' | 'failed'>;
  onClear: () => void;
  onEditingCheck: () => void;
}) {
  const navigate = useGuardedNavigate();
  // In a Voice folders project a chapter's link is its folder, named with how many voices it holds.
  const layout = useVoiceLayout();
  const folders = layout === 'folders';
  const { setup } = useVoiceSetup();
  const choices = plainTrackChoices(tracks, mappings, row.chapter.id, nameOf);
  const linkedGuid = row.mapping?.trackGuid;
  const hasLink = Boolean(linkedGuid);
  // The track the check re-reads: the chapter's one link. A chapter with several has none, so any pick replaces them.
  const checkedGuid = row.state === 'several' ? undefined : linkedGuid;
  const [picking, setPicking] = useState(!hasLink);
  const [rechecking, setRechecking] = useState(false);
  const [chosen, setChosen] = useState(checkedGuid && tracks.some((track) => track.guid === checkedGuid) ? checkedGuid : '');
  // The pick as it is now, for a re-read that ends after the narrator picked something else: their pick is kept, not snapped back.
  // A pick whose track has left the list (a read answered without it) is no pick: the select shows "Choose a track", so the check must be off.
  // So is one whose track became a folder with no audio of its own (the picker marks it "can't be linked"; a Voice folders project links the folder).
  const blocked = (guid: string) =>
    !folders && choices.find((choice) => choice.guid === guid)?.hasAudio === false && tracks.find((t) => t.guid === guid)?.isFolder === true;
  const pick = tracks.some((track) => track.guid === chosen) && !blocked(chosen) ? chosen : '';
  const chosenNow = useRef(pick);
  chosenNow.current = pick;
  // A confirm or clear comes back as a new link from the table's read: drop back to the read view, as MappingConfirm does.
  // When the row's buttons last swapped (a link appeared, Change, Cancel): the next control sits in the same spot, so a fast second click of a
  // double click would press it. Change, Clear and Cancel ignore a press that soon, as Create does (QUIET_MS).
  const swapped = useQuietWindow();
  const settled = () => !swapped.quiet();
  const linkedGuidIfThere = checkedGuid && tracks.some((track) => track.guid === checkedGuid) ? checkedGuid : '';
  const first = useRef(true);
  useEffect(() => {
    setPicking(!hasLink);
    // The pick follows the link: a cleared row has none, and a new link starts the next Change from itself.
    setChosen(linkedGuidIfThere);
    if (!first.current) swapped.start();
    first.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `tracks` only validates the link; a read of the tracks must not reset a pick in progress.
  }, [hasLink, linkedGuid]);

  const name = headingName(row.chapter);
  const linkedTrack = tracks.find((track) => track.guid === linkedGuid);
  // A track REAPER gives no name reads as the one name every page gives it (trackName), here with its place in the project.
  const shownName = trackName(row.trackName ?? '', linkedTrack ? tracks.indexOf(linkedTrack) : undefined);
  const linkedName =
    folders && linkedTrack?.isFolder ? folderLinkLabel(shownName, wordsCount(folderChildren(tracks, linkedTrack.guid), setup.notVoiceGuids, true)) : shownName;
  const short = chapterName(row.chapter, 'short');
  // The button that was pressed leaves the page and another takes its place (Cancel -> Change, Clear -> Create): focus goes to the one that
  // takes over, so the next Tab starts from the row and not from the top of the panel (#3376). Only when focus was lost with the button (on the
  // page, or on the panel's own container), never over a control the narrator moved to. The note is the table's single one (the row is drawn anew when its link is cleared).
  const actionsRef = useRef<HTMLSpanElement>(null);
  const replacementLabel = (to: 'change' | 'create') =>
    to === 'change' ? `Change the ${folders ? 'folder' : 'track'} for ${short}` : `Create a ${folders ? 'folder' : 'track'} for ${short}`;
  const askHandBack = (to: 'change' | 'create') => {
    handBack = { chapterId: row.chapter.id, to, label: replacementLabel(to), until: Date.now() + HAND_BACK_MS };
  };
  // No dependency list: the replacement can be drawn a render or two after the state that asked for it (a Clear waits for the host), and the note keeps this a no-op until then.
  useEffect(() => {
    const note = handBack;
    if (!note || note.chapterId !== row.chapter.id) return;
    if (Date.now() > note.until) {
      handBack = undefined;
      return;
    }
    const label = note.label;
    const target = Array.from(actionsRef.current?.querySelectorAll<HTMLElement>('[aria-label]') ?? []).find(
      (element) => element.getAttribute('aria-label') === label,
    );
    if (!target) return;
    const active = document.activeElement;
    // Done once focus is on the replacement at a later render; until then a redraw of the button that took it away is answered with another hand-back.
    if (active === target) {
      handBack = undefined;
      return;
    }
    if (!active || active === document.body || !document.body.contains(active) || active.getAttribute('role') === 'dialog') target.focus();
  });

  // The linked track, and the voices inside it when the link is a folder, each with items the app cannot play.
  const unplayable = linkedTrack
    ? [linkedTrack, ...folderChildren(tracks, linkedTrack.guid)].some((track) => track.missingSourceCount + track.unsupportedCount > 0)
    : false;
  const destination = destinationFor(layout);
  const untold = row.state === 'missing' ? unchecked : null;
  const badge = untold
    ? { ...STATE_BADGE[row.state], tone: untold.muted ? ('neutral' as const) : ('warning' as const), label: untold.label }
    : { ...STATE_BADGE[row.state], label: layout === 'unknown' && row.state !== 'linked' ? UNREAD_LINK_LABEL[row.state] : linkStateLabel(row.state, folders) };
  // What the check will do with the pick, said before it is pressed: the track and what it is, what it replaces, and a chapter that loses it.
  const picked = tracks.find((track) => track.guid === pick);
  const heldBy = choices.find((choice) => choice.guid === pick)?.heldBy;
  // A track that is gone is not "unnamed": the sentence says it is missing.
  // A chapter with several links loses all of them, not only the one shown: the sentence says how many.
  const replaced =
    row.state === 'several'
      ? `its ${row.linkCount} ${destination.noun}s`
      : row.state === 'missing'
        ? `the ${untold ? 'linked' : 'missing'} ${destination.noun}`
        : quoted(shownName);
  const preview = picked
    ? [
        `links ${quoted(picked.name, tracks.indexOf(picked))} (${kindInWords(picked, tracks, folders, setup.notVoiceGuids)})`,
        hasLink && checkedGuid !== pick ? `instead of ${replaced}` : '',
        heldBy ? `${heldBy} loses its link` : '',
      ]
        .filter(Boolean)
        .join(', ')
    : '';
  const showPicker = picking && choices.length > 0;
  // Only a chapter with no link at all gets a new track: a missing one keeps Change and Clear, and a Change picks among the tracks.
  const createButton = !hasLink && (
    <IconButton
      size="sm"
      action={folders ? 'createChapterFolder' : 'createChapterTrack'}
      label={`Create a ${destination.noun} for ${short}`}
      pending={creating}
      disabledReason={
        createOffWhy
          ? createOffWhy
          : provisional
            ? provisionalWhy
            : createLocked
              ? `Wait for the ${folders ? 'folder' : 'track'} being added`
              : busy && !creating
                ? 'Wait for the change in progress'
                : undefined
      }
      onClick={() => {
        // A double click on Clear lands its second press here, where Create now is: ignore it, Create adds a track in REAPER.
        if (settled()) onCreate();
      }}
    />
  );
  const menu: MenuItem[] = [
    // Editing is where a linked chapter is heard and edited; Proof's chapter view keeps its compare run and stage panels.
    ...(row.state === 'linked' || row.state === 'several'
      ? [
          { key: 'editing', label: 'Open in Editing', onSelect: () => navigate(addressPath({ page: 'editing', chapter: row.chapter.id })) },
          { key: 'proof', label: 'Open in Proof', onSelect: () => navigate(`/proof/${encodeURIComponent(row.chapter.id)}`) },
        ]
      : []),
    { key: 'editing-check', label: 'Editing check…', onSelect: onEditingCheck },
  ];

  return (
    <TableRow className={NARROW_ROW}>
      <TableCell className="font-medium">
        <span className="line-clamp-2 leading-[1.125rem]" title={name}>
          {name}
        </span>
      </TableCell>
      <TableCell align="center" className="whitespace-nowrap">
        <StatusBadge tone={badge.tone} label={badge.label} variant="icon" icon={<Icon name={badge.icon} />} />
      </TableCell>
      <TableCell>
        {showPicker ? (
          <TrackSelect label={destination.pickerLabel(short)} choices={choices} value={pick} onChange={setChosen} fullWidth />
        ) : picking ? (
          <span className="text-sm" style={{ color: 'var(--text-muted)' }}>
            No REAPER tracks to link
          </span>
        ) : row.state === 'linked' ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              className="min-w-0 truncate"
              title={
                linkedTrack && !(folders && linkedTrack.isFolder)
                  ? `${linkedName} (${kindInWords(linkedTrack, tracks, folders, setup.notVoiceGuids)})`
                  : linkedName
              }
            >
              <bdi>{linkedName}</bdi>
            </span>
            {row.notSaved && (
              <span className="flex-none text-xs" style={{ color: 'var(--text-muted)' }}>
                {NOT_SAVED_YET}
              </span>
            )}
            {unplayable && (
              // A chapter is never silently linked to a track whose audio cannot play: a missing source file or an item that is not audio.
              <TooltipTarget text={UNPLAYABLE}>
                {/* tabIndex: TooltipTarget only makes a disabled child focusable, and the reason must reach the keyboard too. */}
                <span role="img" aria-label={UNPLAYABLE} tabIndex={0} className="flex-none" style={{ color: 'var(--warn-text)' }}>
                  <Icon name="problem" />
                </span>
              </TooltipTarget>
            )}
          </span>
        ) : row.state === 'several' ? (
          <span className="line-clamp-2 leading-[1.125rem]" style={{ color: 'var(--warn-text)' }} title={destination.severalChip}>
            {destination.severalChip}
          </span>
        ) : (
          <span
            className="line-clamp-2 leading-[1.125rem]"
            style={{ color: untold?.muted ? 'var(--text-muted)' : untold ? 'var(--warn-text)' : 'var(--danger-text)' }}
            title={untold ? uncheckedPhrase(untold) : destination.linkedMissing}
          >
            {untold ? uncheckedPhrase(untold) : destination.linkedMissing}
          </span>
        )}
      </TableCell>
      <TableCell align="right">
        <span ref={actionsRef} className="flex items-center justify-end gap-2 whitespace-nowrap">
          {showPicker ? (
            <>
              <IconButton
                hint={preview || undefined}
                action="confirmTrack"
                label={pick && pick === checkedGuid ? `Check the link for ${short} again` : `Use this ${folders ? 'folder' : 'track'} for ${short}`}
                // Primary means a change will be saved: the linked track again only re-reads, so it stays plain.
                variant={pick && pick !== checkedGuid ? 'primary' : 'default'}
                disabledReason={!pick ? destination.chooseFirst : creating ? `Wait for the ${folders ? 'folder' : 'track'} being added` : undefined}
                pending={(busy && !creating) || rechecking}
                onClick={() => {
                  if (pick !== checkedGuid) return onConfirm(pick);
                  // A double click on Change lands its second press here, where the check now is: ignore it, as Change, Clear and Cancel do.
                  if (settled()) {
                    // The same track again: not a change, so read it again and report, then leave the picker.
                    const pressed = pick;
                    setRechecking(true);
                    void onRecheck().then((result) => {
                      setRechecking(false);
                      // A pick made while it read stays as it is, in the picker.
                      if (chosenNow.current !== pressed) return;
                      if (result === 'gone') setChosen('');
                      if (result === 'found') {
                        // Change takes the check's place: a double click's second press must not reopen the picker.
                        swapped.start();
                        setPicking(false);
                      }
                    });
                  }
                }}
              />
              {createButton}
              {hasLink && (
                <IconButton
                  action="cancelEdit"
                  disabledReason={busy ? 'Saving the link' : rechecking ? 'Reading the link again' : undefined}
                  onClick={() => {
                    // Cancel drops the abandoned pick: the next Change opens on the linked track, not on it.
                    if (settled()) {
                      setChosen(linkedGuidIfThere);
                      swapped.start();
                      askHandBack('change');
                      setPicking(false);
                    }
                  }}
                />
              )}
            </>
          ) : hasLink ? (
            <>
              <IconButton
                action="changeTrack"
                label={`Change the ${folders ? 'folder' : 'track'} for ${short}`}
                disabledReason={busy ? 'Saving the link' : undefined}
                onClick={() => {
                  // A double click on the check lands its second press here, where Change now is: ignore it, as Create does (QUIET_MS).
                  if (settled()) {
                    swapped.start();
                    setPicking(true);
                  }
                }}
              />
              <IconButton
                action="clearLink"
                label={`Clear the link for ${short}`}
                pending={busy}
                onClick={() => {
                  // A double click on Cancel lands its second press here: ignore it, a cleared link is not an undo.
                  if (settled()) {
                    askHandBack('create');
                    onClear();
                  }
                }}
              />
            </>
          ) : (
            createButton
          )}
          <Menu render={<IconButton action="moreActions" label={`More actions for ${short}`} />} items={menu}>
            {null}
          </Menu>
        </span>
      </TableCell>
    </TableRow>
  );
}
