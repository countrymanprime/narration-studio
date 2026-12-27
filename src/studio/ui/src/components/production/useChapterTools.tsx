import { headingName } from '../../chapterHeading';
import { isolatedIfRtl } from '../../visibleText';
import { linkFailureSentence } from '../chapterTracks/linkFailure';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { describeApiError } from '../../api/errorMessage';
import { useApi } from '../../api/ApiContext';
import type { ManuscriptContentKind } from '../../api/contracts/manuscript';
import type { ProductionChapter } from './composeOverview';
import { STATUS_LABELS, STATUS_ORDER } from '../../chapterStatus';
import { registerContextProvider, type ContextProvider } from '../../registries/context';
import type { ChapterStatus, ManuscriptChapter } from '../../types';
import { useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { TRACKS_READ_TOPIC } from '../engine/useLiveTracks';
import { EditingCheckPanel } from '../editing/EditingCheckPanel';
import type { ContextMenuItem } from '../primitives/ContextMenu';
import { retryAction, type Notify } from '../primitives/Toast';
import { overlay } from '../../overlay/overlayService';
import { useBusyUntilAnswered } from '../layout/useBusyUntilAnswered';
import { creditsCheckKind } from './recordingCheckText';
import { ChapterTrackPanel } from './ChapterTrackPanel';
import { destinationFor } from '../engine/destination';
import { useVoiceLayout } from '../engine/voiceLayout';
import { uncheckedList } from '../chapterTracks/chapterLink';
import { followLiveTracks, noShowableTrackReason, showableTrackGuid } from './chapterTrackButtonState';
import { showInDaw, showInDawLabel } from '../engine/ShowInDaw';
import { CreditsRowPanel } from './CreditsRowPanel';
import { CHECK_RECORDINGS_LABEL, useCheckRecordingsGate } from '../recordingcheck/CheckRecordingsButton';
import { openCheckRecordings } from '../recordingcheck/openCheckRecordings';
import { RemovedFromRecordingList } from './RemovedFromRecordingList';
import type { CreditsKind, useCreditsRows } from '../credits/useCreditsRows';
import { useReadChapters } from '../../studio/useChapters';

/** The attribute on the element around the pipeline table; a right click (or the Menu key) on one of its body rows opens the row menu. */
export const PIPELINE_AREA = 'data-pipeline';

/**
 * Where focus goes back to after a dialog or panel the row's menu opened (the menu item is gone by then): the control that had focus when the menu
 * opened, else the first control in the chapter's row (a right-click leaves focus nowhere; a row is not itself focusable).
 */
/** A control focus can land on now: drawn, and not disabled (`focus()` on a disabled or hidden control does nothing, and focus would fall to the body). */
const focusable = (element: HTMLElement): boolean => element.isConnected && !element.matches(':disabled') && element.getClientRects().length > 0;

const firstControl = (row: Element | null): HTMLElement | null =>
  [...(row?.querySelectorAll<HTMLElement>('button, a[href], [tabindex]:not([tabindex="-1"])') ?? [])].find(focusable) ?? null;
const rowOfChapter = (chapterId: string): Element | null => document.querySelector(`tr[data-chapter-id="${CSS.escape(chapterId)}"]`);

/** `near`: the chapters next to this one when the panel opened (the next, then the previous), for a row that is gone by close time (Remove from recording). */
const backToRow =
  (chapterId: string, opener: Element | null, near: readonly string[] = []) =>
  (): HTMLElement | null => {
    const row = rowOfChapter(chapterId);
    // The control the narrator was on, when it is in this row; a right-click leaves focus on the board's scroll area or nowhere, so the row's own first control.
    if (opener instanceof HTMLElement && row?.contains(opener) && focusable(opener)) return opener;
    const own = firstControl(row);
    if (own || row) return own;
    // The row is gone: the one that took its place (the next chapter, else the previous), so the narrator keeps their place on the board.
    for (const id of near) {
      const control = firstControl(rowOfChapter(id));
      if (control) return control;
    }
    // No neighbour is drawn either: the board's own scroll area, so focus stays on the board and not on the header.
    const area = document.querySelector<HTMLElement>(`[${PIPELINE_AREA}] [aria-label="Chapter pipeline scroll area"]`);
    return area && focusable(area) ? area : null;
  };

/** The chapters next to `id` in the list: the next one first, then the previous. */
const neighboursOf = (list: readonly { id: string }[], id: string): string[] => {
  const at = list.findIndex((entry) => entry.id === id);
  return [list[at + 1]?.id, list[at - 1]?.id].filter((neighbour): neighbour is string => Boolean(neighbour));
};

const CREDITS_TITLE: Record<CreditsKind, string> = { opening: 'Opening credits', closing: 'Closing credits' };

type Open =
  | { kind: 'track'; chapterId: string; opener: Element | null; near: readonly string[] }
  | { kind: 'editing'; chapter: ManuscriptChapter; opener: Element | null }
  | { kind: 'credits'; credits: CreditsKind; opener: Element | null };

/** The pages a row menu item opens; the page maps them to its own navigation. */
type RowGo = {
  script: (chapterId: string) => void;
  booth: (chapterId: string) => void;
  proof: (chapterId: string) => void;
  master: (chapterId: string) => void;
};

type Options = {
  /** The pipeline's rows in order, the credits chapters among them: the row menu reads a row by its index. */
  rows: readonly ProductionChapter[];
  /** The credits templates' data (`useCreditsRows`), which the credits panel shows; the credits chapters themselves are rows like any other. */
  credits: Pick<ReturnType<typeof useCreditsRows>, 'rows' | 'failure' | 'retry'>;
  notify: Notify;
  go: RowGo;
  /** False while there is no manuscript: nothing is read. */
  active: boolean;
  /** Changes after a manuscript import or replacement, so the chapter list is read again. */
  refreshKey: string;
  /** Reads the overview and the readiness again after a status, a link or a measurement changed. */
  onChanged: () => void;
  /** Hears the chapter a Restore brought back, so its pipeline row can show what changed. */
  onRestored?: (chapterId: string) => void;
  /** The DAW the row menu's "Show in …" names, and why selecting a track there is off (its `track_select` capability). */
  daw: { name: string; unavailable?: string };
};

/**
 * The Production features the research mock has no equivalent for, kept as built (D98; the SN-P40 audit's "Old behaviour to new home"):
 * the chapter track slide-over with Remove from recording, the Restore list, the credits rows' panel and menu, the chapter status override and the
 * recording and editing checks. They hang off the mock's own row menu on the pipeline (the mock's `context.ts`) and two panels under it.
 * Returns the row menu's items for a target, the panels, the opener the page's Edit cell uses, and the track links the chapter-sync
 * toast names a track from.
 */
export function useChapterTools({ rows, credits, notify, go, active, refreshKey, onChanged, onRestored, daw }: Options) {
  const api = useApi();
  const [chapters, setChapters] = useState<ManuscriptChapter[]>();
  // Each chapter's link state is the app's one chapter-track state, not a read of this board's own: a chapter linked or created in the Engine
  // panel shows here at once (#3355), and a change made here shows there.
  const {
    details: savedLinks,
    refreshLinks,
    checkLinks,
    linksPending,
    linksFailed,
  } = useChapterTrackState({ enabled: true, tracks: false, detail: true, when: active });
  // The links are read from the saved project; the tracks the Engine list and the Booth show are REAPER's now. A chapter linked to a track deleted or
  // renamed in REAPER since the save reads Track missing / the new name here too, on the board, in the row menu and in the track panel (#3415).
  // Only the outline (a name and a guid) is followed here, so the board never asks for the tracks' items: with the copy of the last run unchanged, nothing is read at launch.
  const { outline, live } = useChapterTrackState({ enabled: true, items: false, when: active });
  const liveTracks = outline?.tracks;
  // One of a few constants, so the links below are worked out again only when the answer changes.
  const unchecked = uncheckedList(live);
  const layout = useVoiceLayout();
  const trackLinks = useMemo(
    // Without the live list (loading, or it failed) the links still follow it as far as they can: several links are several, as in the panel.
    () => (savedLinks ? { ...savedLinks, chapters: savedLinks.chapters.map((link) => followLiveTracks(link, liveTracks, unchecked)) } : savedLinks),
    [savedLinks, liveTracks, unchecked],
  );
  const [open, setOpen] = useState<Open>();
  // The chapter whose Check recordings dialog (an overlay, not one of the panels below) is open from the row menu.
  const [checkingId, setCheckingId] = useState<string>();
  const [restoringId, setRestoringId] = useState('');
  const creditsRows = credits.rows;

  // The list is the store's: a mount or a refresh key serves what it holds (the store reads again by its own events); only a write this page just made (a chapter's
  // kind) reads it now, since no event announces that one.
  const readChapters = useReadChapters();
  const loadChapters = useCallback(
    async (afterWrite = false) => {
      try {
        setChapters(await readChapters(afterWrite ? 'afterWrite' : false));
      } catch (error) {
        setChapters([]);
        // A list that cannot be read on a mount is the page's error card (the shared list's error path); only a read after a write this page made says it here.
        if (afterWrite) notify(describeApiError(error), 'error');
      }
    },
    [readChapters, notify],
  );
  // `afterWrite`: a link was just written and said so, so a failed read is "the change was made, but the list could not be read again", as every other surface says it (#3398).
  const loadTrackLinks = useCallback(
    async (afterWrite = false): Promise<boolean> => {
      try {
        await refreshLinks({ detail: true });
        return true;
      } catch (error) {
        notify(
          afterWrite ? linkFailureSentence('unread', error) : describeApiError(error),
          'error',
          retryAction(() => void loadTrackLinks(afterWrite)),
          undefined,
          undefined,
          TRACKS_READ_TOPIC,
        );
        return false;
      }
    },
    [notify, refreshLinks],
  );
  // The message goes after a while; the page keeps this Retry until the links are read (#3850). A read that works takes the message with it.
  const linksAgain = useBusyUntilAnswered(async () => {
    if (await loadTrackLinks()) overlay.dismissTopic(TRACKS_READ_TOPIC);
  });
  // The page coming back, a sync, a check that ended: the chapters are read again, the links only when the stamp says the project changed.
  const reload = useCallback(() => {
    if (!active) return;
    void loadChapters();
    checkLinks();
  }, [active, loadChapters, checkLinks]);

  useEffect(() => reload(), [reload, refreshKey]);
  // A check that completes changes the chapter's measured length, so the overview is read again, once per run.
  // It follows each event, not the latest state: checks of several chapters can end together, and each is one run.
  const completed = useRef(new Set<string>());
  useEffect(
    () =>
      api.subscribeCoverage((state) => {
        if (state.phase !== 'complete' || !state.runId || completed.current.has(state.runId)) return;
        completed.current.add(state.runId);
        reload();
        onChanged();
      }),
    [api, reload, onChanged],
  );

  const manuscriptChapter = useCallback((chapterId: string) => chapters?.find((chapter) => chapter.id === chapterId), [chapters]);

  const setStatus = useCallback(
    async (chapterId: string, status: ChapterStatus) => {
      try {
        const updated = await api.manuscriptSetChapterStatus(chapterId, status);
        setChapters((current) => current?.map((c) => (c.id === chapterId ? { ...c, status: updated.status } : c)));
        onChanged();
      } catch (error) {
        notify(describeApiError(error), 'error');
      }
    },
    [api, notify, onChanged],
  );

  // The row menu's "Show in <DAW>" (#2826): selects the chapter's linked track there, the chapter track panel's Select call.
  // One select at a time: Enter held or pressed three times asks REAPER once, as the panel's button does on a double click.
  const selecting = useRef(false);
  const selectTrack = useCallback(
    async (trackGuid: string, dawName: string) => {
      if (selecting.current) return;
      selecting.current = true;
      try {
        const result = await showInDaw({ workspace: api, findings: api, chapterTrackMap: api }, { kind: 'chapter', trackGuid }, dawName);
        if (result?.failed) notify(result.message, 'error');
        else if (result) notify(result.message);
      } catch (error) {
        notify(describeApiError(error), 'error');
      } finally {
        selecting.current = false;
      }
    },
    [api, notify],
  );

  // Remove rethrows on failure so the slide-over's confirm stays open for a retry.
  const afterKind = async () => {
    await loadChapters(true);
    await loadTrackLinks();
    onChanged();
  };
  const removeFromRecording = async (chapterId: string, kind: ManuscriptContentKind) => {
    try {
      const result = await api.manuscriptSetChapterKind(chapterId, kind);
      notify(`${isolatedIfRtl(result.chapter.title)} removed from recording.`);
      await afterKind();
    } catch (error) {
      notify(describeApiError(error), 'error');
      throw error;
    }
  };
  const restore = async (chapterId: string) => {
    setRestoringId(chapterId);
    try {
      const result = await api.manuscriptSetChapterKind(chapterId, 'narration');
      notify(`${isolatedIfRtl(result.chapter.title)} restored.`);
      await afterKind();
      onRestored?.(chapterId);
    } catch (error) {
      notify(describeApiError(error), 'error');
    } finally {
      setRestoringId('');
    }
  };

  const openEditingCheck = useCallback(
    (chapterId: string) => {
      const chapter = manuscriptChapter(chapterId);
      if (chapter) setOpen({ kind: 'editing', chapter, opener: document.activeElement });
    },
    [manuscriptChapter],
  );

  // The row menu's Check recordings (#2833): the shared label and gate, with the chapter ticked, in the dialog every page opens. The board reads its
  // checks again as each one completes (above).
  const checkGate = useCheckRecordingsGate();

  // The items close over the latest state, read when the menu opens.
  const latest = useRef({ rows, go, manuscriptChapter, trackLinks, setStatus, daw, selectTrack, checkGate, loadTrackLinks, layout });
  latest.current = { rows, go, manuscriptChapter, trackLinks, setStatus, daw, selectTrack, checkGate, loadTrackLinks, layout };
  const provider = useMemo<ContextProvider>(
    () => ({
      match: (target) => target.closest(`[${PIPELINE_AREA}] tbody tr`) !== null,
      items: (target): ContextMenuItem[] => {
        const { rows: list, go: open_, manuscriptChapter: find, trackLinks: links, setStatus: set, daw: dawTarget, selectTrack: select } = latest.current;
        const tr = target.closest('tr');
        // The row is named by the chapter it draws: a windowed list draws only some of its rows, so the place in the body is not the place in the list.
        const row = list.find((entry) => entry.id === tr?.dataset.chapterId);
        if (!row) return [];
        // What had focus when the menu opened: where a dialog or panel it opens gives focus back.
        const opener = document.activeElement;
        // The credits are chapters: the same items, and the template's panel besides.
        const credits = creditsCheckKind(row.id);
        const chapter = find(row.id);
        const missing = chapter ? undefined : 'The chapter list is still loading';
        const linked = links?.chapters.some((entry) => entry.chapterId === row.id);
        const entry = links?.chapters.find((candidate) => candidate.chapterId === row.id);
        const trackGuid = showableTrackGuid(entry);
        // Why Show in REAPER is off says what the link is (missing, several, only suggested, none), as the panel and the Engine row say.
        // Links not read yet is not "nothing linked": the menu says it does not know yet (the board's Rec. cell still reads Not linked then, as before).
        const noTrack = links ? noShowableTrackReason(entry, latest.current.layout) : 'The chapter links are still loading';
        return [
          // The primitive draws no heading yet, so the chapter's name is a disabled row.
          { key: 'heading', label: headingName(row), unavailable: '', onSelect: () => {} },
          { key: 'script', label: 'Open prep in Script', onSelect: () => open_.script(row.id) },
          { key: 'booth', label: 'Open in Booth', onSelect: () => open_.booth(row.id) },
          { key: 'proof', label: 'Open Proof', onSelect: () => open_.proof(row.id) },
          { key: 'master', label: 'Open Master & QC', onSelect: () => open_.master(row.id) },
          {
            key: 'goto',
            label: showInDawLabel(dawTarget.name),
            unavailable: dawTarget.unavailable ?? (trackGuid ? undefined : noTrack),
            onSelect: () => trackGuid && void select(trackGuid, dawTarget.name),
          },
          {
            key: 'track',
            label: `Chapter ${destinationFor(latest.current.layout).noun}…`,
            unavailable: linked ? undefined : `No chapter ${destinationFor(latest.current.layout).noun} is known yet: link one from the audio engine panel`,
            onSelect: () => setOpen({ kind: 'track', chapterId: row.id, opener, near: neighboursOf(list, row.id) }),
          },
          ...(credits ? [{ key: 'credits', label: 'Credits…', onSelect: () => setOpen({ kind: 'credits' as const, credits, opener }) }] : []),
          {
            key: 'recording',
            label: CHECK_RECORDINGS_LABEL,
            unavailable: missing ?? latest.current.checkGate,
            // The dialog can link the chapter's track (its unmapped refusal), so the board reads the links again when it closes.
            onSelect: () => {
              if (!chapter) return;
              setCheckingId(chapter.id);
              void openCheckRecordings([chapter.id], {
                onClosed: () => {
                  setCheckingId(undefined);
                  void latest.current.loadTrackLinks();
                },
                returnFocus: backToRow(chapter.id, opener),
              });
            },
          },
          { key: 'editing', label: 'Editing check…', unavailable: missing, onSelect: () => chapter && setOpen({ kind: 'editing', chapter, opener }) },
          ...STATUS_ORDER.filter((status) => status !== row.status).map((status) => ({
            key: `status-${status}`,
            label: `Set status: ${STATUS_LABELS[status]}`,
            onSelect: () => void set(row.id, status),
          })),
        ];
      },
    }),
    [],
  );
  useEffect(() => registerContextProvider(provider), [provider]);

  const close = () => setOpen(undefined);
  // The Editing check can link the chapter's track (its unmapped refusal) and does not tell the board, so the board reads the links again when it closes.
  const closeEditing = () => {
    close();
    void loadTrackLinks();
  };
  const trackOpen = open?.kind === 'track' ? open : undefined;
  const link = trackOpen ? trackLinks?.chapters.find((entry) => entry.chapterId === trackOpen.chapterId) : undefined;

  const panels: ReactNode = (
    <>
      {chapters && <RemovedFromRecordingList chapters={chapters} restoringId={restoringId} onRestore={(chapterId) => void restore(chapterId)} />}
      {open?.kind === 'editing' && (
        <EditingCheckPanel
          key={open.chapter.id}
          chapter={open.chapter}
          notify={notify}
          close={closeEditing}
          returnFocus={backToRow(open.chapter.id, open.opener)}
        />
      )}
      {trackOpen && (
        <ChapterTrackPanel
          open
          chapterId={trackOpen.chapterId}
          chapterTitle={manuscriptChapter(trackOpen.chapterId)?.title ?? ''}
          subtitle={manuscriptChapter(trackOpen.chapterId)?.subtitle}
          link={link}
          trackSummary={link?.track?.trackGuid ? trackLinks?.tracks.find((track) => track.guid === link.track?.trackGuid) : undefined}
          recordedSeconds={rows.find((chapter) => chapter.id === trackOpen.chapterId)?.recordedSeconds ?? undefined}
          savedAt={trackLinks?.savedAt ?? ''}
          notify={notify}
          onClose={close}
          returnFocus={backToRow(trackOpen.chapterId, trackOpen.opener, trackOpen.near)}
          onChanged={async () => {
            await loadTrackLinks(true);
            onChanged();
          }}
          onRemoveFromRecording={(kind) => removeFromRecording(trackOpen.chapterId, kind)}
        />
      )}
      {open?.kind === 'credits' && (
        <CreditsRowPanel
          open
          row={
            creditsRows && { ...creditsRows[open.credits], status: manuscriptChapter(`credits-${open.credits}`)?.status ?? creditsRows[open.credits].status }
          }
          failed={Boolean(credits.failure)}
          retry={credits.retry}
          label={CREDITS_TITLE[open.credits]}
          onStatus={(status) => void setStatus(`credits-${open.credits}`, status)}
          // Close this slide-over, then open the check, never nested over it.
          onClose={close}
          returnFocus={backToRow(`credits-${open.credits}`, open.opener)}
        />
      )}
    </>
  );

  // The chapter a panel or dialog from the row menu is open for: its row stays drawn in a windowed list so focus has a row to return to (#3416).
  const openChapterId =
    checkingId ??
    (open?.kind === 'track' ? open.chapterId : open?.kind === 'editing' ? open.chapter.id : open?.kind === 'credits' ? `credits-${open.credits}` : undefined);
  return { panels, trackLinks, linksPending, linksRetry: { ...linksAgain, shown: linksFailed || linksAgain.busy }, reload, openEditingCheck, openChapterId };
}
