import { startingStatement } from '../../daw/dawSession';
import { apiErrorMessage } from '../../api/errorMessage';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { summarizeTracks } from '../../api/chapterTrackSummary';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
import { useApi } from '../../api/ApiContext';
import { IconButton } from '../primitives/IconButton';
import { InsetCard } from '../primitives/InsetCard';
import { Panel } from '../primitives/Panel';
import { SlideOver } from '../primitives/SlideOver';
import type { Notify } from '../primitives/Toast';
import { focusWhatCameIn } from '../layout/focusWhatCameIn';
import { useReadsMessage, useToldRead } from '../storybible/useToldRead';
import { useStageRecommendations } from '../stages/useStageRecommendations';
import { AudacityLinkCard } from './AudacityLinkCard';
import { CheckLine } from '../layout/CheckLine';
import { ChapterLinksTable } from './ChapterLinksTable';
import { CapabilityReferenceButton } from './CapabilityReferenceButton';
import { ChapterSyncPanel } from './ChapterSyncPanel';
import { LayoutToggle, VoicesCard } from './VoicesCard';
import { VoiceLayoutContext } from './voiceLayout';
import { useVoiceTracks } from './useVoiceTracks';
import { useVoiceSetup } from './voiceLayout';
import { DAW_TOOL_GROUPS } from './dawTools';
import { DawToolsMenu } from './DawToolsMenu';
import { useChapterLinks } from './useChapterLinks';
import { useAudacityLink } from './useAudacityLink';
import { useAudacityProject } from './useProjectTool';
import { useDawStarting } from '../../daw/useDawSession';
import { useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { tracksUnreadable } from '../chapterTracks/chapterLink';
import { READING_TRACKS } from './destination';
import { LiveTracksRefresh, LiveTracksStatus } from './LiveTracksStatus';
import type { TracksDiscovery, TracksProject } from '../../types';
import type { ChapterTrackSummary } from '../../api/contracts/chapterTrackMap';
import { plural } from '../../plural';

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

// The folder a file is in, as the path writes it (no trailing separator).
function folderOf(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return cut > 0 ? path.slice(0, cut) : '';
}

/** After a Retry that worked the keyboard is on what was read, whose text takes it: the card's buttons all act, and a second Enter would press one. */
const focusProject = focusWhatCameIn({ within: '[data-after-retry]' });

const NO_TRACKS: ChapterTrackSummary[] = [];

export type EngineLinkState = {
  dawFileLinked: boolean;
  /** Whether a live REAPER heartbeat has been seen recently; false also covers "unknown". */
  dawReachable: boolean;
  /** Whether that heartbeat's open project is the linked file; only meaningful when dawReachable is true. */
  dawProjectMatches: boolean;
  /** When those three facts were last read from the host (Unix ms); null before the first read. */
  checkedAt: number | null;
  /** The visible Check again: reads the facts from the host now. */
  onCheckAgain: () => void;
  /** The shared "link a REAPER project file" action (also used by Settings' DAW category and an import). */
  onLinkDawFile: () => void;
  linkingDawFile: boolean;
};

/**
 * The engine panel, opened from the header's engine
 * chip on any page. It holds what the Tracks page held that is about REAPER rather than a stage: the linked `.rpp` (link,
 * relink, or choose between several), the REAPER tools, chapter sync, and the Chapter links table (the one list of tracks: each chapter and the track it is linked to). The Tracks page's player
 * is gone: a chapter is heard in its Proof chapter view. Everything loads when the panel opens (a closed SlideOver is not
 * mounted), so the panel costs nothing on a page that never opens it.
 */
export function EnginePanel({
  open,
  onClose,
  notify,
  link,
  onOpenRecordingSettings,
}: {
  open: boolean;
  onClose: () => void;
  notify: Notify;
  link: EngineLinkState;
  /** Opens Settings > Recording & DAW, where the project's engine is chosen. The panel is the one place every DAW chip leads, so it carries this way on. */
  onOpenRecordingSettings: () => void;
}) {
  return (
    <SlideOver open={open} title="Audio engine" closeLabel="Close the engine panel" size="wide" headingLevel={2} onClose={onClose}>
      <EnginePanelBody notify={notify} link={link} onOpenRecordingSettings={onOpenRecordingSettings} />
    </SlideOver>
  );
}

function EnginePanelBody({ notify, link, onOpenRecordingSettings }: { notify: Notify; link: EngineLinkState; onOpenRecordingSettings: () => void }) {
  const api = useApi();
  // An Audacity project has no .rpp: its card replaces the REAPER project section, the REAPER tools are not shown, and the tracks come
  // from the snapshot the host takes while Audacity answers.
  const audacity = useAudacityLink();
  // The tool is the project's choice (the header chip's), so a link read that failed or is late never turns an Audacity project into REAPER's panel.
  const { forAudacity, known: toolKnown } = useAudacityProject(audacity);
  // The tracks are read again whenever the Audacity card hears from the host (a change, or Check again), since the snapshot they come
  // from is taken while Audacity answers.
  const audacityHeard = forAudacity ? audacity.receivedAt : undefined;
  const [discovery, setDiscovery] = useState<TracksDiscovery>();
  // An Audacity project's tracks: the snapshot the host takes while Audacity answers.
  const [audacityProject, setAudacityProject] = useState<TracksProject>();
  const [error, setError] = useState('');
  // Bumped by the chapter-sync panel's own actions (toggle, Link, Undo), so the track list and the stage recommendations re-read
  // the mapping they don't otherwise hear about (chapterTrackSet and chapterSyncSetEnabled send no event of their own).
  const [refresh, setRefresh] = useState(0);
  // Asks the chapter links to read again after a change made elsewhere (chapter sync). A change the links make themselves is not one: they have the answer.
  const [linksRefresh, setLinksRefresh] = useState(0);
  // A REAPER project's tracks as REAPER has them now, saved or not (#2840): read when the panel opens, when the linked file or the link
  // facts change (Check again, a relink), on focus and on a timer, and by the Refresh in Chapter links and the Link chapters dialog.
  // The shared state reads them (one reader for every screen, #3269); this panel wants the reading as soon as a project file is selected,
  // because it is where the file gets linked, and asks for a fresh read when the linked file or the link facts change (Check again, a relink).
  // Not before the link has been read (or has failed to be): until then the panel cannot tell a REAPER project from an Audacity one, and an Audacity project must never be asked for REAPER's tracks.
  // The list, the links and the tools need the tracks' names, nesting and counts: the outline, which a relaunch has from the copy of the last run before REAPER answers.
  // The dialog that stamps items asks for them itself.
  const trackState = useChapterTrackState({ enabled: toolKnown && !forAudacity && !!discovery?.selected, items: false });
  // On a first launch the saved project's tracks stand in until the live read answers (#4327): the tools are off and Create waits. Linking is open, as on a stored copy.
  const savedOnly = !trackState.outline && !!trackState.savedOutline;
  const live = useMemo(() => (savedOnly ? { ...trackState.live, savedOnly: true as const } : trackState.live), [savedOnly, trackState.live]);
  // `toolKnown` is in the key so the read the gate held back is asked for the moment the tool is known: the panel reads REAPER's tracks again when it opens.
  const readKey = `${discovery?.selected ?? ''}|${toolKnown}|${link.checkedAt ?? ''}|${link.dawFileLinked}|${link.dawProjectMatches}`;
  const lastReadKey = useRef(readKey);
  const rereadTracks = trackState.reread;
  useEffect(() => {
    if (lastReadKey.current === readKey) return;
    lastReadKey.current = readKey;
    rereadTracks();
  }, [readKey, rereadTracks]);
  const audacityOutline = useMemo(() => audacityProject && { path: audacityProject.path, tracks: summarizeTracks(audacityProject.tracks) }, [audacityProject]);
  const project = forAudacity ? audacityOutline : (trackState.outline ?? trackState.savedOutline);
  const voices = useVoiceTracks(notify);
  const { held: voiceHeld } = useVoiceSetup();
  // Chapter sync draws the layout switch as its Layout row while it is drawn at all; otherwise the Voices card does.
  const [layoutInSync, setLayoutInSync] = useState(false);
  // The one reader of the chapter links: the Link chapters button and dialog, and the Chapter links table both use it.
  const links = useChapterLinks(project?.tracks ?? NO_TRACKS, linksRefresh, () => setRefresh((count) => count + 1), forAudacity ? null : live.readAt);
  // Read-only here, so onStatus is a no-op; a Link or a Change below is exactly
  // what resolves an unmapped_track/unconfirmed_mapping cause.
  const stages = useStageRecommendations({ refreshKey: String(refresh), notify, onStatus: () => {} });
  const unmappedCount = Array.from(stages.state.byChapter.values()).filter(
    (chapter) => chapter.causes.includes('unmapped_track') || chapter.causes.includes('unconfirmed_mapping'),
  ).length;

  const { read: readDiscovery, again: discoveryAgain } = useToldRead({
    what: forAudacity ? 'The Audacity project' : 'The REAPER project file',
    ask: () => api.tracksDiscover(),
    show: setDiscovery,
  });
  useEffect(() => void readDiscovery(), [readDiscovery, audacityHeard]);

  const { read: readAudacityTracks, again: audacityTracksAgain } = useToldRead({
    what: 'The Audacity tracks',
    ask: () => api.tracksList(),
    show: setAudacityProject,
  });
  const readsAudacityTracks = forAudacity && !!discovery?.selected;
  useEffect(() => {
    if (readsAudacityTracks) void readAudacityTracks();
  }, [readsAudacityTracks, discovery?.selected, audacityHeard, readAudacityTracks]);

  // One Retry in the project's card for both, and one message (#3850).
  const projectReads = readsAudacityTracks ? [discoveryAgain, audacityTracksAgain] : [discoveryAgain];
  const readProjectAgain = useReadsMessage(projectReads, 'the project');
  const projectUnread = projectReads.filter((read) => read.unread);
  const projectRetry = projectUnread.length > 0 && (
    <IconButton
      ref={focusProject}
      action="retry"
      label="Read the project again"
      // Not while one of several is out: a press still reads the others.
      pending={projectUnread.every((read) => read.busy)}
      onClick={() => void readProjectAgain()}
    />
  );

  const selectRpp = (path: string) => {
    setError('');
    void api
      .tracksSelect(path)
      .then((next) => setDiscovery(next))
      .catch((reason) => setError(apiErrorMessage(reason)));
  };

  const hasTracks = !!project && project.tracks.length > 0;
  // A REAPER project whose tracks have not been read yet (the first read is running, or failed and was a toast with Retry): Chapter links'
  // header holds the status and the Refresh until they are, so the narrator always has a way to read them again (UX rule 7, breaker B1).
  const awaitingTracks = !forAudacity && !!discovery?.selected && !project;
  // The links answer on their own schedule: tracks that came first show no row until they have, since a chapter whose link is only not read yet is not "Not linked".
  const awaitingLinks = !!project && !forAudacity && links.pending;

  return (
    // The gap between cards is the slide-over body's own padding (1.1rem), so the space above the first card and between cards match (R3EN2-16).
    <VoiceLayoutContext.Provider value={forAudacity ? 'flat' : null}>
      <div className="space-y-[1.1rem]">
        <div className="flex items-center justify-end gap-2">
          <CapabilityReferenceButton />
          <IconButton action="gear" label="Recording settings" onClick={onOpenRecordingSettings} />
        </div>
        {forAudacity ? (
          <Panel
            title="Audacity project"
            subtitle={!audacityProject && projectUnread.length > 0 ? 'Tracks not read' : undefined}
            actions={projectRetry || undefined}
          >
            <div data-after-retry="" tabIndex={-1} role="group" aria-label="Audacity project">
              <AudacityLinkCard view={audacity} notify={notify} />
            </div>
          </Panel>
        ) : (
          <ProjectSection discovery={discovery} unread={discoveryAgain.unread} retry={projectRetry} link={link} onSelectRpp={selectRpp} />
        )}
        {forAudacity && discovery && !discovery.selected && (
          <p role="status" className="text-sm" style={{ color: 'var(--text-muted)' }}>
            No tracks have been read from Audacity yet. They appear here once Audacity answers with this project open.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm" style={{ color: 'var(--danger-text)' }}>
            {error}
          </p>
        )}
        {hasTracks && !forAudacity && (
          <Panel title="REAPER tools">
            {/* The tools, their gates and their dialogs come from the DAW tools registry; Link chapters stays out while the book has no chapters (ENX-9: equal cells). */}
            <DawToolsMenu
              label="REAPER tools"
              groups={DAW_TOOL_GROUPS}
              links={links}
              live={live}
              forAudacity={forAudacity}
              whenUnsupported="hide"
              // Drawn from the saved project alone: shown at once, off until REAPER answers, so no dialog writes against tracks nothing has confirmed.
              dawOff={savedOnly ? (tracksUnreadable({ live }) ?? READING_TRACKS) : null}
            />
          </Panel>
        )}
        <ChapterSyncPanel
          notify={notify}
          onChanged={() => {
            setRefresh((count) => count + 1);
            setLinksRefresh((count) => count + 1);
          }}
          daw={forAudacity ? { daw: 'Audacity', linkedFile: audacity.link?.linkedFile ?? null } : { daw: 'REAPER' }}
          layout={hasTracks && !forAudacity ? <LayoutToggle layout={voices.setup.layout} onLayout={voices.setLayout} /> : undefined}
          onLayoutShown={setLayoutInSync}
        />
        {project && project.tracks.length === 0 && (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            {forAudacity
              ? 'Audacity has no audio tracks yet, or has not answered since this project opened. The tracks shown here are read from the last time it did.'
              : 'This REAPER project has no tracks yet.'}
          </p>
        )}
        {project && unmappedCount > 0 && (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            {unmappedCount === 1
              ? 'One chapter can’t get a stage suggestion until its track link is confirmed below.'
              : `${plural(unmappedCount, 'chapter')} can’t get a stage suggestion until their track links are confirmed below.`}
          </p>
        )}
        {project && !awaitingLinks && <ChapterLinksTable links={links} notify={notify} live={forAudacity ? undefined : live} />}
        {(awaitingTracks || awaitingLinks) && (
          <Panel title="Chapter links" flush subtitle={!voiceHeld && <LiveTracksStatus live={live} />} actions={<LiveTracksRefresh live={live} />}>
            {/* The links wait for the voice setup too: say so rather than draw an empty card (#3295). */}
            {voiceHeld && (
              <p role="status" className="px-4 py-3 text-sm text-[var(--text-muted)]">
                {READING_TRACKS}
              </p>
            )}
          </Panel>
        )}
        {hasTracks && !forAudacity && (
          <VoicesCard
            tracks={project.tracks}
            chapters={links.chapters}
            mappings={links.mappings}
            setup={voices.setup}
            setupAgain={voices.setupAgain}
            characters={voices.characters}
            charactersAgain={voices.charactersAgain}
            onLayout={voices.setLayout}
            onTrackCharacters={voices.setTrackCharacters}
            onNarratorCharacter={voices.setNarratorCharacter}
            onNotAVoice={voices.setNotAVoice}
            notify={notify}
            layoutInCard={!layoutInSync}
          />
        )}
      </div>
    </VoiceLayoutContext.Provider>
  );
}

// The linked `.rpp` and its link action. The panel reads the project folder's `.rpp`
// through its own discovery flow, independent of the manifest link, so the link button is an extra "point at a different file"
// action beside it, not a gate (one binding, three call sites: here, Settings' DAW category, an import).
function ProjectSection({
  discovery,
  unread,
  retry,
  link,
  onSelectRpp,
}: {
  discovery?: TracksDiscovery;
  /** The project's files could not be read. */
  unread: boolean;
  /** The Retry of that read, while it is unread. */
  retry: ReactNode;
  link: EngineLinkState;
  onSelectRpp: (path: string) => void;
}) {
  const mismatch = link.dawFileLinked && link.dawReachable && !link.dawProjectMatches;
  const notRunning = link.dawFileLinked && !link.dawReachable;
  const starting = useDawStarting();
  // While the picker asks which of several files to read, the list is the choice: a second "link a file" route above it is left out (R3EN2-5).
  const picking = !!discovery && !discovery.selected && discovery.candidates.length > 1;
  return (
    <Panel
      title="REAPER project"
      actions={
        picking ? undefined : (
          // A short label of one width either way (ENX-25); the card's title already says it is the REAPER project file.
          <>
            {retry}
            <IconButton action={link.dawFileLinked ? 'changeLink' : 'linkFile'} pending={link.linkingDawFile} onClick={link.onLinkDawFile} />
          </>
        )
      }
    >
      <div data-after-retry="" tabIndex={-1} role="group" aria-label="REAPER project" className="space-y-3 text-sm">
        {discovery?.selected && (
          <div className="min-w-0">
            <div className="font-medium [overflow-wrap:anywhere]">{basename(discovery.selected)}</div>
            <div className="font-['IBM_Plex_Mono',ui-monospace,monospace] text-xs [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
              {discovery.selected}
            </div>
          </div>
        )}
        {notRunning && (
          // The panel opens from a chip that says "Not running" (or "Starting" while the host opens it), so it says so too, with when the app last checked and a way to ask again.
          <InsetCard tone="warn" fill className="space-y-2">
            <p role="status" className="flex items-start gap-2" style={{ color: 'var(--warn-text)' }}>
              <FontAwesomeIcon icon={faTriangleExclamation} className="mt-[0.2rem] flex-none" aria-hidden="true" />
              <span>{starting ? startingStatement('REAPER') : 'REAPER is not running.'}</span>
            </p>
            <CheckLine waiting="Waiting for REAPER to start" unknown="REAPER is not running" checkedAt={link.checkedAt} />
            <div className="flex flex-wrap gap-2">
              <IconButton action="checkAgain" onClick={link.onCheckAgain} />
            </div>
          </InsetCard>
        )}
        {mismatch && (
          // A problem, so a callout with its two ways out beside it, not coloured body text (R3EN2-4, ENX-25). Link the open project is the
          // shared link action, as the Booth's same notice names it.
          <InsetCard tone="warn" fill className="space-y-2">
            <p role="status" className="flex items-start gap-2" style={{ color: 'var(--warn-text)' }}>
              <FontAwesomeIcon icon={faTriangleExclamation} className="mt-[0.2rem] flex-none" aria-hidden="true" />
              <span>REAPER has a different project open than the one linked here. Link the open project, or switch REAPER to the linked file.</span>
            </p>
            <CheckLine waiting="Waiting for REAPER to open the linked project" unknown="REAPER has the linked project open" checkedAt={link.checkedAt} />
            <div className="flex flex-wrap gap-2">
              <IconButton action="linkFile" label="Link the open project" pending={link.linkingDawFile} onClick={link.onLinkDawFile} />
              <IconButton action="checkAgain" onClick={link.onCheckAgain} />
            </div>
          </InsetCard>
        )}
        {!discovery && <p role="status">{unread ? 'The project file was not read.' : 'Looking for the REAPER project file…'}</p>}
        {discovery && discovery.candidates.length === 0 && (
          <p style={{ color: 'var(--text-muted)' }}>
            <b className="font-semibold" style={{ color: 'var(--text)' }}>
              No REAPER project file found.
            </b>{' '}
            This project folder doesn&rsquo;t contain a .rpp file. Save your REAPER project into the folder, then open this panel again.
          </p>
        )}
        {picking && <RppPicker discovery={discovery} onSelect={onSelectRpp} />}
      </div>
    </Panel>
  );
}

// Each file is a row to press: its name first, in bold, where the files differ, and its folder under it (R3EN2-5).
function RppPicker({ discovery, onSelect }: { discovery: TracksDiscovery; onSelect: (path: string) => void }) {
  return (
    <div>
      <p style={{ color: 'var(--text-muted)' }}>More than one .rpp file was found in this project folder. Choose which one to read tracks from.</p>
      <ul aria-label="REAPER project files" className="mt-2 space-y-1.5">
        {discovery.candidates.map((path) => (
          <li key={path}>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left hover:border-[var(--accent)] hover:bg-[var(--surface-2)]"
              onClick={() => onSelect(path)}
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold [overflow-wrap:anywhere]">{basename(path)}</span>
                <span className="block font-['IBM_Plex_Mono',ui-monospace,monospace] text-xs [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                  {folderOf(path)}
                </span>
              </span>
              <span aria-hidden="true" className="flex-none text-sm font-medium" style={{ color: 'var(--text-muted)' }}>
                Use
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
