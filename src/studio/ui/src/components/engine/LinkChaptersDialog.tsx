import { apiErrorMessage } from '../../api/errorMessage';
import { headingName } from '../../chapterHeading';
import { useEffect, useMemo, useRef, useState } from 'react';
import { creditsKindOfId } from '../credits/creditsEntries';
import { chapterName } from '../../chapterName';
import { useApi } from '../../api/ApiContext';
import { chapterItemsByNearestLink } from '../../api/chapterTrackItems';
import { useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { Button } from '../primitives/Button';
import { IconButton } from '../primitives/IconButton';
import { Checkbox } from '../primitives/Checkbox';
import { Dialog } from '../primitives/Dialog';
import { SectionLabel } from '../primitives/SectionLabel';
import { Select } from '../primitives/Select';
import { StatusBadge, type StatusTone } from '../primitives/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../primitives/Table';
import { ToolResult } from './ToolResult';
import { LiveTracksLine } from './LiveTracksStatus';
import type { LiveTracks } from './useLiveTracks';
import type { ChapterTrackRow } from './chapterTrackRows';
import type { ChapterLinks } from './useChapterLinks';
import { folderChildren, folderLinkLabel, wordsCount } from './voices';
import { destinationFor, LINKS_UNREAD, READING_TRACKS, tracksNotReadWhy } from './destination';
import { TooltipTarget } from '../primitives/Tooltip';
import { useVoiceLayout, useVoiceSetup } from './voiceLayout';
import type { LineIdentityLine, LineIdentityRowStatus, LineIdentityState, LineIdentityStampRow, Track, TrackItem } from '../../types';
import { plural } from '../../plural';
import { trackName } from '../tracks/trackName';
import { linkStateLabel, uncheckedList } from '../chapterTracks/chapterLink';
import { chapterNameLookup } from '../chapterTracks/useChapterNameOf';
import { heldLabel, holderName, holderOf } from '../mapping/trackChoices';

const STATUS_LABEL: Record<LineIdentityRowStatus, string> = {
  ok: 'OK',
  drift: 'Text changed since stamping',
  'stale-source': 'Manuscript re-imported since stamping',
  removed: 'Chapter no longer in the manuscript',
  unrecognized: 'From an older stamp scheme',
  unknown: 'No manuscript loaded to compare against',
};

const STATUS_TONE: Record<LineIdentityRowStatus, StatusTone> = {
  ok: 'success',
  drift: 'warning',
  'stale-source': 'warning',
  removed: 'danger',
  unrecognized: 'neutral',
  unknown: 'neutral',
};

// Fixed columns (alignment audit ENX-17, ENX-18): the track picker sits beside its chapter at one x, and a stamped line's GUID and
// entity keep to one line (a GUID cut short keeps the whole one as its title) while the text column takes what is left.
const MAPPING_COLUMNS = ['auto', '13rem', '6rem'] as const;
const STAMPED_COLUMNS = ['15rem', '5.5rem', '13rem', 'auto'] as const;

/** The picker value of the row for a chapter with several links: no track's, so every track (the first included) is a pick that replaces them. */
const SEVERAL_VALUE = '\u0000several';
/** The picker value while the links have not answered: no option has it, so the picker shows its placeholder (reading) rather than "Not linked". */
const PENDING_VALUE = '\u0000pending';

/** The items each linked chapter owns (chapterItemsByNearestLink), so an item under two linked tracks is counted and stamped for the nearer one. The
 * opening and closing credits are linked here but own nothing: they are not in the manuscript, so a stamp with their id would read back as a
 * chapter that is no longer in it. */
function itemsOwnedByChapter(rows: ChapterTrackRow[], tracks: readonly Track[]): Map<string, TrackItem[]> {
  const links = new Map<string, string>();
  for (const { chapter, mapping, state } of rows) {
    if (mapping && (state === 'linked' || state === 'several') && !creditsKindOfId(chapter.id)) links.set(chapter.id, mapping.trackGuid);
  }
  return chapterItemsByNearestLink(tracks, links);
}

/** Every item a linked chapter owns, stamped with that chapter's identity (chapter-level granularity). */
function stampRows(rows: ChapterTrackRow[], owned: Map<string, TrackItem[]>): LineIdentityStampRow[] {
  const stamped: LineIdentityStampRow[] = [];
  for (const { chapter } of rows) {
    for (const item of owned.get(chapter.id) ?? []) stamped.push({ itemGuid: item.guid, lineId: chapter.id, text: chapter.title });
  }
  return stamped;
}

function LineStatusRow({ line }: { line: LineIdentityLine }) {
  return (
    <TableRow>
      <TableCell className="font-['IBM_Plex_Mono',ui-monospace,monospace] text-xs whitespace-nowrap">
        <span className="block truncate" title={line.itemGuid}>
          {line.itemGuid}
        </span>
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <span className="block truncate" title={line.entityId || line.lineId}>
          {line.entityId || line.lineId}
        </span>
      </TableCell>
      <TableCell>
        <StatusBadge tone={STATUS_TONE[line.status]} label={STATUS_LABEL[line.status]} />
      </TableCell>
      <TableCell>{line.status === 'drift' ? (line.currentText ?? '') : line.text}</TableCell>
    </TableRow>
  );
}

/** Reads current stamped identity from REAPER and shows every row's status (ok, drift, stale-source, removed, unrecognized,
 * unknown), so a narrator can see what "Link chapters" would change before running it again. */
function CurrentStamps({
  state,
  error,
  onRead,
  pending,
  stamping,
  readFoundNothing,
}: {
  state: LineIdentityState;
  error: string;
  onRead: () => void;
  pending: boolean;
  /** A stamp is running: Read waits, so the second run cannot replace the first's state. */
  stamping: boolean;
  /** The last run was a Read and it found no stamped item. */
  readFoundNothing: boolean;
}) {
  return (
    <section aria-labelledby="current-stamps-heading" className="mt-4 space-y-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
      {/* The heading and its button wrap as a pair at a narrow width rather than squeezing the button's label (R3EN2-17). */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionLabel as="h3" id="current-stamps-heading">
          Currently stamped in REAPER
        </SectionLabel>
        <IconButton action="readStamps" onClick={onRead} pending={pending} disabled={stamping} />
      </div>
      {(state.phase === 'reading' || (state.phase === 'success' && state.linesRead > 0)) && (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          {state.message}
        </p>
      )}
      {error && <ToolResult tone="danger" message={error} />}
      {state.lines.length > 0 && (
        <Table label="Stamped items" columns={STAMPED_COLUMNS}>
          <TableHead sticky>
            <TableRow>
              <TableHeader>Item</TableHeader>
              <TableHeader>Entity</TableHeader>
              <TableHeader>Status</TableHeader>
              <TableHeader>Text</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {state.lines.map((line) => (
              <LineStatusRow key={line.itemGuid} line={line} />
            ))}
          </TableBody>
        </Table>
      )}
      {/* Only after Read: a Stamp finishes in 'success' with no lines read, and the host does not read them back, so "nothing" would be false (#3053). */}
      {readFoundNothing && (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          Nothing is stamped yet.
        </p>
      )}
    </section>
  );
}

/** `live` is the panel's live track list (#2840): the dialog reads it again when it opens, says whose tracks the pickers list and when they were
 * read, and has its own Refresh, so a track added in REAPER while the dialog is open can be picked without closing it. */
export function LinkChaptersDialog({ links, live, onClose }: { links: ChapterLinks; live?: LiveTracks; onClose: () => void }) {
  const api = useApi();
  // Opening the dialog reads the tracks again through the panel's reader, sharing a read already in flight (breaker 8): a track added in REAPER
  // since the panel's last read is in the pickers.
  const joinOnOpen = useRef(live?.join);
  useEffect(() => joinOnOpen.current?.(), []);
  const { tracks, rows } = links;
  // The pickers list the outline (`links.tracks`) and paint with the dialog. What a chapter would stamp is the items of its track, which only a full read of
  // the tracks has: until it answers there is nothing to stamp yet, which is not the same as no audio (the count is a dash and Stamp waits).
  const full = useChapterTrackState({ enabled: true }).project?.tracks;
  const [overwrite, setOverwrite] = useState(false);
  const [state, setState] = useState<LineIdentityState>({
    phase: 'idle',
    message: '',
    stamp: { applied: 0, unchanged: 0, missingCount: 0, conflictsCount: 0, missing: [], conflicts: [] },
    lines: [],
    linesRead: 0,
  });
  const [requestError, setRequestError] = useState('');
  // Which button the narrator pressed last, so a failure is shown once, beside that action (ENX-22): Stamp's result opens the body,
  // Read's sits under "Currently stamped". A failure with no press behind it (a run already in flight when the dialog opened) is Stamp's.
  const [lastAction, setLastAction] = useState<'stamp' | 'read'>('stamp');

  useEffect(() => {
    const unsubscribe = api.subscribeLineIdentity(setState);
    // Hydrates whatever run was already in flight (opened once, then reopened); the live event follows anyway.
    void api
      .lineIdentityState()
      .then(setState)
      .catch(() => {});
    return unsubscribe;
  }, [api]);

  const failure = requestError || (state.phase === 'error' ? state.message : '');
  const stampError = lastAction === 'stamp' ? failure : '';
  const readError = lastAction === 'read' ? failure : '';

  // Until the links have answered every row would read "Not linked" and the stamp "0 items": neither is known, so nothing is counted yet (#4303).
  const owned = useMemo(() => (full && !links.pending ? itemsOwnedByChapter(rows, full) : undefined), [rows, full, links.pending]);
  const preview = useMemo(() => (owned ? stampRows(rows, owned) : []), [rows, owned]);
  const running = state.phase === 'stamping';
  // A stamp that ended says so even when every item was already stamped (applied 0, unchanged N); a Read ends in success with these all zero.
  const stamped = state.phase === 'success' && state.stamp.applied + state.stamp.unchanged + state.stamp.missingCount + state.stamp.conflictsCount > 0;
  const reading = state.phase === 'reading';
  // Why there is nothing to stamp or count yet: the items are being read, or the read failed and nothing is reading them.
  const itemsWhy = tracksNotReadWhy(live);
  // A linked track the list does not hold is not called gone while that list cannot be trusted (#3416).
  const unchecked = live ? uncheckedList(live) : null;
  // A Read ends in success with no stamp counts; a Stamp's success has some, so the empty-read line follows the state, not the last button pressed
  // (a Read refused after a Stamp, or a dialog reopened while a Read ran, keep the state's own meaning).
  const readFoundNothing = state.phase === 'success' && state.lines.length === 0 && state.linesRead === 0 && !stamped && !failure;
  // A name is an option's whole text, so a direction override in it reaches nothing past the name: an option needs no isolate (breaker 7).
  const layout = useVoiceLayout();
  const voiceFolders = layout === 'folders';
  const { setup } = useVoiceSetup();
  const { noun, pickerLabel } = destinationFor(layout);
  const trackOptions = [
    { value: '', label: linkStateLabel('unlinked', voiceFolders) },
    ...tracks.map((track) => {
      const name = trackName(track.name, track.index);
      // A folder reads as the Chapter links list names it, so it is not taken for a track.
      return {
        value: track.guid,
        label: track.isFolder
          ? folderLinkLabel(name, wordsCount(folderChildren(tracks, track.guid), setup.notVoiceGuids, voiceFolders), voiceFolders ? 'voice' : 'track')
          : name,
      };
    }),
  ];
  // A folder that holds a track another chapter is linked to still takes the audio outside that track (chapterItemsByNearestLink); the sentence under
  // the table says so once it is picked, where the closed picker's clipped label could not.
  const linkedTo = new Map<string, string>();
  for (const { chapter, mapping, state } of rows) if (mapping && (state === 'linked' || state === 'several')) linkedTo.set(mapping.trackGuid, chapter.id);
  const sharesTrack = (chapterId: string, folderGuid: string) => {
    const at = tracks.findIndex((track) => track.guid === folderGuid);
    const folder = tracks[at];
    if (!folder?.isFolder) return false;
    const end = tracks.findIndex((track, i) => i > at && track.depth <= folder.depth);
    return tracks.slice(at + 1, end < 0 ? undefined : end).some((track) => linkedTo.has(track.guid) && linkedTo.get(track.guid) !== chapterId);
  };
  const sharing = rows.filter(
    ({ chapter, mapping, state }) => mapping && (state === 'linked' || state === 'several') && sharesTrack(chapter.id, mapping.trackGuid),
  );

  const approve = () => {
    setLastAction('stamp');
    setRequestError('');
    api.lineIdentityStamp(preview, overwrite).catch((reason: unknown) => setRequestError(apiErrorMessage(reason)));
  };
  const read = () => {
    setLastAction('read');
    setRequestError('');
    api.lineIdentityRead().catch((reason: unknown) => setRequestError(apiErrorMessage(reason)));
  };

  return (
    <Dialog
      dismissOnOutsidePress={false}
      title="Link chapters to REAPER"
      size="wide"
      onClose={onClose}
      description={`Choose which REAPER ${noun} holds each chapter's recording. A pick saves the link at once; nothing is stamped until you approve.`}
      actions={
        <>
          {/* Always an exit: a stamp that stalls must not trap the narrator. The host keeps stamping and the dialog shows it again on reopen. */}
          <Button variant="secondary" onClick={onClose}>
            {running || stamped ? 'Close' : 'Cancel'}
          </Button>
          {/* Until the items are read there is nothing to stamp: the button stays focusable and says why (a native `disabled` would say nothing). */}
          <Button
            onClick={approve}
            disabled={owned ? preview.length === 0 || reading : false}
            disabledReason={
              owned
                ? reading
                  ? 'Reading the stamps on the items…'
                  : preview.length === 0
                    ? 'No chapter is linked to a track with items to stamp.'
                    : undefined
                : itemsWhy
            }
            pending={running}
          >
            {owned ? `Stamp ${plural(preview.length, 'item')}` : 'Stamp items'}
          </Button>
        </>
      }
    >
      {live && <LiveTracksLine live={live} className="mb-3" />}
      {/* The outcome of Stamp opens the body, where it is seen without scrolling past the chapters (R3EN2-13). */}
      {stampError && (
        <div className="mb-3">
          <ToolResult tone="danger" message={stampError} />
        </div>
      )}
      {links.error && (
        <div className="mb-3">
          <ToolResult tone="danger" message={links.error} />
        </div>
      )}
      {state.phase === 'stamping' && (
        <p className="mb-3 text-sm" style={{ color: 'var(--text-muted)' }}>
          {state.message}
        </p>
      )}
      {stamped && (
        <div className="mb-3">
          <ToolResult tone={state.stamp.missing.length > 0 || state.stamp.conflicts.length > 0 ? 'warning' : 'success'} message={state.message}>
            {state.stamp.missing.length > 0 && <p className="mt-1">Stale items (their GUID no longer resolves in REAPER): {state.stamp.missing.join(', ')}</p>}
            {state.stamp.conflicts.length > 0 && (
              <p className="mt-1">Already stamped with a different chapter, not overwritten: {state.stamp.conflicts.join(', ')}</p>
            )}
          </ToolResult>
        </div>
      )}

      <Table label={`Chapter to ${noun} mapping`} columns={MAPPING_COLUMNS}>
        <TableHead sticky>
          <TableRow>
            <TableHeader>Chapter</TableHeader>
            <TableHeader>{`REAPER ${noun}`}</TableHeader>
            <TableHeader className="whitespace-nowrap">To stamp</TableHeader>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map(({ chapter, mapping, state }) => {
            const count =
              owned && (state === 'linked' || state === 'several') && !creditsKindOfId(chapter.id) && tracks.some((track) => track.guid === mapping?.trackGuid)
                ? (owned.get(chapter.id)?.length ?? 0)
                : undefined;
            // A link whose track is gone is shown as the section shows it, not as "Not linked".
            const own =
              state === 'missing' && mapping
                ? [...trackOptions, { value: mapping.trackGuid, label: unchecked?.label ?? linkStateLabel('missing', voiceFolders) }]
                : trackOptions;
            // A track another chapter holds says so before the pick, as the Chapter links list and the pickers do; picking it moves it (#3398).
            const known = chapterNameLookup(links.chapters);
            const named = own.map((option) => {
              const holder = option.value ? holderOf(links.mappings, option.value, chapter.id) : undefined;
              return holder ? { ...option, label: heldLabel(option.label, holderName(known(holder.chapterId), holder.chapterTitle)) } : option;
            });
            // A chapter with several links shows as that, on an option of its own beside every track: not as the first of its tracks alone (that
            // track stays pickable, which then leaves only it), and not as "Not linked" when that first track is gone.
            const severalRow = state === 'several';
            const options = severalRow ? [{ value: SEVERAL_VALUE, label: linkStateLabel('several', voiceFolders) }, ...named] : named;
            return (
              <TableRow key={chapter.id}>
                <TableCell>{headingName(chapter)}</TableCell>
                <TableCell>
                  <Select
                    label={pickerLabel(chapterName(chapter, 'short'))}
                    value={links.pending || links.unreadable ? PENDING_VALUE : severalRow ? SEVERAL_VALUE : (mapping?.trackGuid ?? '')}
                    // While the links are really pending the picker says it is reading; refused, nothing is being read, so it says why it cannot be used.
                    placeholder={links.unreadable ? LINKS_UNREAD : READING_TRACKS}
                    onChange={(value) => (value === SEVERAL_VALUE ? undefined : value ? links.set(chapter.id, value) : links.unlink(chapter.id))}
                    options={options}
                    disabled={links.pending || links.unreadable || links.busyChapterId === chapter.id || running}
                    fullWidth
                  />
                </TableCell>
                <TableCell numeric>
                  {count ??
                    (owned ? (
                      '–'
                    ) : (
                      // The items are still being read: the dash is "not yet", and says so.
                      <TooltipTarget text={itemsWhy}>
                        <span aria-hidden="true">–</span>
                      </TooltipTarget>
                    ))}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {/* Said once, not by each dash in the column. */}
      {!owned && (
        <span role="status" className="sr-only">
          {itemsWhy}
        </span>
      )}
      {sharing.length > 0 && (
        <div className="mt-3">
          <ToolResult
            tone="warning"
            message={`${sharing.map(({ chapter }) => chapterName(chapter, 'short')).join(', ')}: the folder also holds another chapter's linked track. That track's items stay with its own chapter.`}
          />
        </div>
      )}

      <div className="mt-3">
        <Checkbox checked={overwrite} onChange={setOverwrite} disabled={running}>
          Overwrite items already stamped with a different chapter
        </Checkbox>
      </div>

      <CurrentStamps state={state} error={readError} onRead={read} pending={state.phase === 'reading'} stamping={running} readFoundNothing={readFoundNothing} />
    </Dialog>
  );
}
