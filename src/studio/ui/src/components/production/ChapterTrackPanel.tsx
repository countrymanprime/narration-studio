import { useMemo, useState } from 'react';
import { linkFailureSentence } from '../chapterTracks/linkFailure';
import { useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { LiveTracksLine } from '../engine/LiveTracksStatus';
import { linkStateLabel, NOT_SAVED_YET, uncheckedList, uncheckedSentence } from '../chapterTracks/chapterLink';
import { useVoiceLayout } from '../engine/voiceLayout';
import { destinationFor, READING_TRACKS } from '../engine/destination';
import { ShowInDawButton } from '../engine/ShowInDaw';
import { EnginePanelLink } from '../engine/EnginePanelContext';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBackward, faForward, faPause, faPlay } from '@fortawesome/free-solid-svg-icons';
import { chapterName } from '../../chapterName';
import { headingName } from '../../chapterHeading';
import { useApi } from '../../api/ApiContext';
import type { ManuscriptContentKind } from '../../api/contracts/manuscript';
import type { ChapterTrackLink, ChapterTrackSummary, Track } from '../../types';
import { formatWhen } from './recordingCheckText';
import { MappingConfirm } from '../mapping/MappingConfirm';
import { useChapterLinkActions } from '../chapterTracks/useChapterLinkActions';
import { useChapterNameOf } from '../chapterTracks/useChapterNameOf';
import { Button } from '../primitives/Button';
import { InsetCard } from '../primitives/InsetCard';
import { SectionLabel } from '../primitives/SectionLabel';
import { SlideOver } from '../primitives/SlideOver';
import type { Notify } from '../primitives/Toast';
import { chapterTrackButtonState, followLiveTracks, hasSeveralLinks, noShowableTrackReason, showableTrackGuid } from './chapterTrackButtonState';
import { RemoveFromRecordingDialog } from './RemoveFromRecordingDialog';
import { useTrackPlayback } from '../engine/useTrackPlayback';
import { clock, clockRangeShown } from '../../clock';
import { plural } from '../../plural';
import { trackName } from '../tracks/trackName';
import { useSameQuestion } from '../../hooks/useSameQuestion';

const noop = () => {};

/**
 * The track slide-over a chapter's Recorded cell on the Production board opens: what the saved
 * project knows about the chapter's track as of its last save, and the narrator's link/relink/unlink actions. Reuses
 * MappingConfirm for the track picker, so Change/Clear behave the same way here as on the Tracks page - one host
 * operation (`chapterTrackSet`) makes a relink atomic, so a narrator can never end up with two links.
 * "Remove from recording" opens from here too: the chapter's own reclassification, so it lives beside its
 * track controls rather than on the row itself.
 */
export function ChapterTrackPanel({
  open,
  chapterId,
  chapterTitle,
  subtitle,
  link: linkRead,
  trackSummary: trackSummaryRead,
  recordedSeconds,
  savedAt,
  notify,
  onClose,
  onChanged,
  onRemoveFromRecording,
  returnFocus,
}: {
  open: boolean;
  chapterId: string;
  chapterTitle: string;
  subtitle?: string;
  /** undefined while the row's own ChapterTrackLinks read is still in flight. */
  link?: ChapterTrackLink;
  /** The linked or suggested track's own facts, resolved by the caller from ChapterTrackLinks' `tracks` list. */
  trackSummary?: ChapterTrackSummary;
  /** The audio measured on the linked track as of the saved project; undefined when there is none. */
  recordedSeconds?: number;
  savedAt: string;
  notify: Notify;
  onClose: () => void;
  /** Re-reads ChapterTrackLinks after a link, relink or unlink. */
  onChanged: () => Promise<void>;
  /** Reclassifies the chapter (manuscriptSetChapterKind); the caller re-reads the chapter list and ChapterTrackLinks
   * and shows its own notify/error. Rejects on failure, which keeps the confirm open for a retry. */
  /** Where focus goes on close when what opened it is gone (the row menu's item): the chapter's row. */
  returnFocus?: () => HTMLElement | null;
  onRemoveFromRecording: (kind: ManuscriptContentKind) => Promise<void>;
}) {
  const api = useApi();
  const actions = useChapterLinkActions();
  // The tracks are the shared state's, the same ones the Engine list and the Booth show (REAPER's now, the saved file's when it is not open).
  // The picker and the names are the outline's; playing a track needs its items, so those are read too and only the play button waits for them.
  const trackState = useChapterTrackState({ when: open });
  const nameOf = useChapterNameOf(open);
  const tracks = trackState.outline?.tracks;
  const playable: Track[] | undefined = trackState.project?.tracks;
  const layout = useVoiceLayout();
  // What a chapter links to, in the project's words: a track, or a folder in a Voice folders project.
  const { noun, Noun } = destinationFor(layout);
  const tracksError = tracks ? '' : trackState.live.error;
  const [busy, setBusy] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  // Unlink's answer is certain, so the panel shows the chapter unlinked at once, from the link it held; the re-read of ChapterTrackLinks that follows
  // is a different object and replaces it (#3272).
  const [unlinkedFrom, setUnlinkedFrom] = useState<ChapterTrackLink>();
  const unlinked = unlinkedFrom !== undefined && unlinkedFrom === linkRead;
  const shown = unlinked ? { ...linkRead, status: 'none' as const, track: null, candidates: [], warnings: [], links: [] } : linkRead;
  // The saved read says which track the chapter is linked to; the shared state's tracks say whether it is still there and what it is called now.
  const link = shown && followLiveTracks(shown, tracks, uncheckedList(trackState.live));
  const trackSummary = unlinked ? undefined : trackSummaryRead;

  // Playback: the track the slide-over already knows from `link.track`, played through the same
  // useTrackPlayback the Tracks page uses (docs/architecture/threat-model.md's /media route). trackIndex stays -1 until `tracks` (this panel's
  // own read, above) resolves and the linked track's GUID is found in it; the hook is still called on every render
  // (rules of hooks) with a safe fallback index, but nothing is shown until trackIndex resolves, so playing track 0
  // by mistake is never possible - the caller can't reach the button.
  const linkedTrackGuid = link?.track?.trackGuid;
  const trackIndex = useMemo(() => (playable ?? []).findIndex((track) => track.guid === linkedTrackGuid), [playable, linkedTrackGuid]);
  const player = useTrackPlayback(playable ?? [], trackIndex < 0 ? 0 : trackIndex, noop, api.mediaUrl);
  const canPlay = trackIndex >= 0 && player.canPlay;
  const shortName = chapterName({ title: chapterTitle, subtitle }, 'short');

  const link_ = async (trackGuid: string) => {
    setBusy(true);
    let written = false;
    try {
      const { linkedNotice } = await actions.set(chapterId, trackGuid, nameOf);
      written = true;
      notify(linkedNotice);
      await onChanged();
    } catch (error) {
      notify(linkFailureSentence(written ? 'unread' : 'set', error), 'error');
    } finally {
      setBusy(false);
    }
  };
  const unlink = async () => {
    setBusy(true);
    let written = false;
    try {
      await actions.unlink(chapterId);
      written = true;
      setUnlinkedFrom(linkRead);
      notify(`${Noun} unlinked.`);
      await onChanged();
    } catch (error) {
      notify(linkFailureSentence(written ? 'unread' : 'unlink', error), 'error');
    } finally {
      setBusy(false);
    }
  };
  // The panel this question was asked over: a late answer must not close one opened since.
  const samePanel = useSameQuestion(open ? chapterId : undefined);
  const remove = async (kind: ManuscriptContentKind) => {
    const stillShown = samePanel();
    setBusy(true);
    try {
      await onRemoveFromRecording(kind);
      setRemoveOpen(false);
      if (stillShown()) onClose();
    } catch {
      // The caller already showed why (its own notify); leave the confirm open so the narrator can retry or cancel.
    } finally {
      setBusy(false);
    }
  };

  const state = link ? chapterTrackButtonState(link) : undefined;
  const missing = state?.kind === 'missing';
  // Several confirmed links, whatever the matcher's status (a link whose track is gone leaves it confirmed): the same test as the header word and the reason.
  const conflict = !!link && hasSeveralLinks(link);
  return (
    <SlideOver open={open} title={Noun} subtitle={headingName({ title: chapterTitle, subtitle })} onClose={onClose} returnFocus={returnFocus}>
      {!link ? (
        <p role="status">Reading the saved project…</p>
      ) : (
        <div className="space-y-4 text-sm">
          <Header chapterTitle={shortName} link={link} trackSummary={trackSummary} />
          {/* Whose tracks these are and when they were read, in the Engine panel's own one-line status with its read-again icon: the line never changes the panel's height. */}
          <LiveTracksLine live={trackState.live} />
          {/* The state's own sentence (chapter-track-link-control mocks 03-05). */}
          {state?.kind === 'missing' && (
            <InsetCard as="p" role={state.unchecked ? undefined : 'alert'} tone={state.unchecked?.muted ? 'neutral' : state.unchecked ? 'warn' : 'danger'}>
              {state.unchecked?.muted ? (
                <span style={{ color: 'var(--text-muted)' }}>{uncheckedSentence(state.unchecked, noun)}</span>
              ) : state.unchecked ? (
                <>
                  {uncheckedSentence(state.unchecked, `${noun}${link.track?.trackName ? ` “${trackName(link.track.trackName)}”` : ''}`)}, and the saved project
                  does not have it. {state.unchecked.step}, or choose another {noun}.
                </>
              ) : (
                <span style={{ color: 'var(--danger-text)' }}>
                  The linked {noun}
                  {link.track?.trackName ? ` “${trackName(link.track.trackName)}”` : ''} is not in the project now. It may have been deleted or the project
                  saved elsewhere. Link another {noun} below.
                </span>
              )}
            </InsetCard>
          )}
          {state?.kind === 'suggested' && <p>Not linked yet. This {noun} looks like the chapter; link it to use it for checks and recorded time.</p>}
          {link.status === 'ambiguous' && link.links.length <= 1 && link.candidates.length > 1 && (
            <InsetCard as="p" tone="warn">
              {plural(link.candidates.length, noun)} look like this chapter. Link the one it is recorded on.
            </InsetCard>
          )}
          {trackSummary && (
            <section aria-labelledby="chapter-track-facts" className="space-y-1.5">
              {/* A missing track's figures are what the project said before it went, never a healthy reading under the red box (R3PR1-1). */}
              {/* A track the saved file does not have has nothing as of a save, and no items to count (#3416). */}
              <SectionLabel as="h3" id="chapter-track-facts" className={link.notSaved ? 'sr-only' : undefined}>
                {link.notSaved ? 'Link details' : `${missing ? 'Last known, as of save' : 'As of last save'} ${formatWhen(savedAt)}`}
              </SectionLabel>
              {!link.notSaved && <Fact label="Items" value={`${trackSummary.playableCount} playable of ${trackSummary.itemCount}`} />}
              {trackSummary.missingSourceCount > 0 && <Fact label="Missing sources" value={String(trackSummary.missingSourceCount)} />}
              {trackSummary.span && <Fact label="Span" value={clockRangeShown(trackSummary.span.start, trackSummary.span.end)} />}
              {link.track && (
                <Fact
                  label="Found through"
                  value={
                    link.track.source === 'confirmed'
                      ? 'Confirmed link'
                      : link.track.source === 'region-name'
                        ? `Region "${link.track.region?.name ?? ''}"`
                        : 'Track name'
                  }
                />
              )}
              {recordedSeconds !== undefined && <Fact label="Recorded length" value={clock(recordedSeconds)} />}
              {link.links[0] && (
                <Fact label="Linked" value={`${formatWhen(link.links[0].confirmedAt)}, ${link.links[0].origin === 'auto' ? 'by chapter sync' : 'by you'}`} />
              )}
            </section>
          )}
          {trackIndex >= 0 && !missing && (
            <section aria-labelledby="chapter-track-play" className="space-y-2">
              <h3 id="chapter-track-play" className="sr-only">
                Play
              </h3>
              {player.loadError && (
                <p role="alert" style={{ color: 'var(--danger-text)' }}>
                  This track&rsquo;s audio couldn&rsquo;t be played. Check that its source files are still where the project expects them.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={player.skipBackward} disabled={!canPlay} aria-label="Skip back 30s">
                  <FontAwesomeIcon icon={faBackward} /> 30s
                </Button>
                <Button onClick={player.togglePlay} disabled={!canPlay} aria-label={player.isPlaying ? 'Pause' : 'Play'}>
                  <FontAwesomeIcon icon={player.isPlaying ? faPause : faPlay} />
                </Button>
                <Button variant="secondary" onClick={player.skipForward} disabled={!canPlay} aria-label="Skip forward 30s">
                  30s <FontAwesomeIcon icon={faForward} />
                </Button>
                {canPlay && (
                  <span className="font-['IBM_Plex_Mono',ui-monospace,monospace] text-xs" style={{ color: 'var(--text-muted)' }}>
                    {clock(player.currentTime)} / {clock(player.duration)}
                  </span>
                )}
              </div>
              <ShowInDawButton
                target={{ kind: 'chapter', trackGuid: showableTrackGuid(link), reason: noShowableTrackReason(link, layout) }}
                onResult={({ message, failed }) => (failed ? notify(message, 'error') : notify(message))}
              />
            </section>
          )}
          {conflict && (
            <section aria-labelledby="chapter-track-conflict" className="space-y-2">
              <SectionLabel as="h3" id="chapter-track-conflict">
                Linked to {plural(link.links.length, noun)}
              </SectionLabel>
              <p style={{ color: 'var(--text-muted)' }}>Keep one link; the others will be cleared.</p>
              <ul className="space-y-2">
                {link.links.map((mapping) => {
                  const summary = tracks?.find((track) => track.guid === mapping.trackGuid);
                  return (
                    <InsetCard as="li" key={mapping.trackGuid} className="flex items-center justify-between gap-2">
                      <span>{summary ? trackName(summary.name, summary.index) : Noun}</span>
                      <Button variant="secondary" disabled={busy} pending={busy} onClick={() => void link_(mapping.trackGuid)}>
                        Keep this one
                      </Button>
                    </InsetCard>
                  );
                })}
              </ul>
            </section>
          )}
          {link.candidates.length > 0 && !link.track && !conflict && (
            <section aria-labelledby="chapter-track-candidates" className="space-y-2">
              <SectionLabel as="h3" id="chapter-track-candidates">
                Possible {noun}s
              </SectionLabel>
              <ul className="space-y-2">
                {link.candidates.map((candidate) => (
                  <InsetCard as="li" key={candidate.trackGuid} className="flex items-center justify-between gap-2">
                    <span>
                      {trackName(candidate.trackName, candidate.trackIndex)}
                      {candidate.region && <span style={{ color: 'var(--text-muted)' }}> · region "{candidate.region.name}"</span>}
                    </span>
                    <Button disabled={busy} pending={busy} onClick={() => void link_(candidate.trackGuid)}>
                      Link
                    </Button>
                  </InsetCard>
                ))}
              </ul>
            </section>
          )}
          {/* Two links to choose between are resolved by the Keep this one rows above; a second way to the same answer is not offered (R3PR1-6). */}
          {!conflict && (
            <section aria-labelledby="chapter-track-link" className="space-y-2">
              <SectionLabel as="h3" id="chapter-track-link">
                Link
              </SectionLabel>
              {tracksError ? (
                <p style={{ color: 'var(--danger-text)' }}>
                  The REAPER tracks could not be listed: {tracksError} <EnginePanelLink onOpen={onClose} />
                </p>
              ) : !tracks ? (
                <p role="status">
                  {trackState.reading ? (
                    READING_TRACKS
                  ) : (
                    <>
                      No REAPER project is linked, so there are no tracks to choose from. <EnginePanelLink onOpen={onClose} />
                    </>
                  )}
                </p>
              ) : (
                <MappingConfirm
                  chapterTitle={shortName}
                  tracks={tracks}
                  // A track another chapter holds is labelled "(linked to X)" before the press, as the Engine panel's picker does.
                  links={trackState.mappings}
                  chapterId={chapterId}
                  nameOf={nameOf}
                  // A track found by name or region, not confirmed, is a suggestion: there is no link to Unlink, so the picker shows (#3231).
                  linkedTrackGuid={link.status === 'confirmed' ? link.track?.trackGuid : undefined}
                  linkedTrackName={link.status === 'confirmed' ? link.track?.trackName : undefined}
                  suggestedTrackGuid={link.status === 'confirmed' ? undefined : link.track?.trackGuid}
                  busy={busy}
                  onConfirm={(trackGuid) => void link_(trackGuid)}
                  onClear={() => void unlink()}
                  changeLabel={`Another ${noun}…`}
                  clearLabel="Unlink"
                />
              )}
            </section>
          )}
          <section aria-labelledby="chapter-track-remove" className="space-y-2 border-t border-[var(--border)] pt-3">
            <SectionLabel as="h3" id="chapter-track-remove">
              Chapter
            </SectionLabel>
            <p style={{ color: 'var(--text-muted)' }}>Imported by mistake? Take it out of the board and totals. Its text stays in the manuscript.</p>
            <Button variant="danger" onClick={() => setRemoveOpen(true)}>
              Remove from recording…
            </Button>
          </section>
        </div>
      )}
      {removeOpen && (
        <RemoveFromRecordingDialog
          chapterTitle={shortName}
          busy={busy}
          onConfirm={(kind) => void remove(kind)}
          onCancel={() => setRemoveOpen(false)}
          returnFocus={returnFocus}
        />
      )}
    </SlideOver>
  );
}

function Header({ chapterTitle, link, trackSummary }: { chapterTitle: string; link: ChapterTrackLink; trackSummary?: ChapterTrackSummary }) {
  const folders = useVoiceLayout() === 'folders';
  const state = chapterTrackButtonState(link);
  const STATE_LABEL: Record<typeof state.kind, string> = {
    linked: linkStateLabel('linked', folders),
    renamed: 'Linked, renamed',
    suggested: 'Suggested',
    // Several links to a chapter are "Several tracks", as the Engine says; only unconfirmed candidates are "Ambiguous".
    ambiguous: hasSeveralLinks(link) ? linkStateLabel('several', folders) : 'Ambiguous',
    missing: state.kind === 'missing' && state.unchecked ? state.unchecked.label : linkStateLabel('missing', folders),
    unlinked: linkStateLabel('unlinked', folders),
  };
  // The dot is always drawn, so the name starts at one x in every state (XPR1-22): the track's colour, or a hollow ring when there is no
  // track to colour it or the linked one is missing. The name and the state share a baseline.
  const hollow = !trackSummary || state.kind === 'missing';
  return (
    <div className="flex items-baseline justify-between gap-3">
      <div className="flex min-w-0 items-baseline gap-2">
        <span
          aria-hidden="true"
          className="size-3 flex-none self-center rounded-full border-2"
          style={hollow ? { borderColor: 'var(--non-text)' } : { background: trackSummary.color || 'var(--non-text)', borderColor: 'transparent' }}
        />
        <div className="min-w-0">
          <div className="font-['Barlow_Condensed',sans-serif] text-lg font-semibold uppercase">
            {link.track ? trackName(link.track.trackName, trackSummary?.index) : chapterTitle}
          </div>
          {(trackSummary || link.notSaved) && (
            <div style={{ color: 'var(--text-muted)' }}>
              {[trackSummary && trackName('', trackSummary.index), link.notSaved && NOT_SAVED_YET].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>
      </div>
      <SectionLabel>{STATE_LABEL[state.kind]}</SectionLabel>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="flex-none" style={{ color: 'var(--text-muted)' }}>
        {label}
      </span>
      {/* A value that wraps keeps to the right edge with the others ("by you" under the date, XPR1-23). */}
      <span className="min-w-0 text-right font-['IBM_Plex_Mono',ui-monospace,monospace]">{value}</span>
    </div>
  );
}
