import { chapterName } from '../../chapterName';
import { headingName, UNTITLED_CHAPTER } from '../../chapterHeading';
import { hasVisibleText } from '../../visibleText';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiErrorMessage, describeApiError, readableFailure } from '../../api/errorMessage';
import type { ChapterStatus } from '../../api/contracts/manuscript';
import { stageDone } from '../../chapterStatus';
import type { ProductionOverview, ProductionPlan, ProductionTotals } from '../../api/contracts/production';
import { useErrorToast, useOwnToasts } from '../../hooks/useErrorToast';
import { useOpenPickups } from '../pickups/useOpenPickups';
import { overlay } from '../../overlay/overlayService';
import { usePort } from '../../ports/usePort';
import type { Bootstrap } from '../../types';
import { creditsCheckKind } from './recordingCheckText';
import { useCreditsRows } from '../credits/useCreditsRows';
import { LoadError } from '../layout/LoadError';
import { useBusyUntilAnswered } from '../layout/useBusyUntilAnswered';
import { focusWhatCameIn } from '../layout/focusWhatCameIn';
import { IconButton } from '../primitives/IconButton';
import { Panel } from '../primitives/Panel';
import { StatStrip } from '../primitives/StatStrip';
import { retryAction } from '../primitives/Toast';
import type { Notify } from '../primitives/Toast';
import { canRecord } from '../booth/record/useCanRecord';
import { useCheckRecordingsGate } from '../recordingcheck/CheckRecordingsButton';
import { openCheckRecordings } from '../recordingcheck/openCheckRecordings';
import { fmtDY, parseIso } from '../schedule/dates';
import { isNarrationChapter } from '../../chapterKinds';
import { recordedPercent, recordedShare } from '../../recordedThrough';
import { chapterLengthsOf } from '../../recordedThrough';
import { effectiveWph, paceChapters, useRateBasis } from '../schedule/useEffectiveWph';
import { useFileLengthLimit } from '../master/fileLength';
import { useVoiceLayout } from '../engine/voiceLayout';
import { calc, scheduleChapters } from '../schedule/progress';
import { useRefreshOnFocus } from '../stages/useRefreshOnFocus';
import { StageSuggestionOptions } from '../stages/StageSuggestionOptions';
import { useStageRecommendations } from '../stages/useStageRecommendations';
import { chapterCheckStatus } from './chapterCheckStatus';
import { RecordingCheckRules } from './RecordingCheckRules';
import { useManuscriptImport } from './ManuscriptImport';
import { useProductionPageCommands } from './useProductionPageCommands';
import { planStart, weekFigures } from './measured/measured.selectors';
import { useMeasured } from './measured/useMeasured';
import { CheckCountsCard } from './overview/CheckCountsCard';
import { KpiRow } from './overview/KpiRow';
import { ProductionSkeleton } from './overview/ProductionSkeleton';
import { bookFigures, checkCounts, deliveryCounts, stageSegments, type OverviewTarget } from './overview/overviewFigures';
import { ProgressChart } from './overview/ProgressChart';
import { StageBar } from './overview/StageBar';
import { WeekCard } from './overview/WeekCard';
import { composeOverview, type ProductionChapter } from './composeOverview';
import { useChapters, useOnChapterListChange, useReadChapters } from '../../studio/useChapters';
import { useOptionalStoreHandle } from '../../studio/StudioProvider';
import { useDawConnection } from '../connection/useDawConnection';
import { useDawStatus } from '../connection/useDawStatus';
import { DAW_CONNECT_GRACE_MS } from '../connection/useDawConnecting';
import { NextUp } from './pipeline/NextUp';
import { NoManuscript } from './pipeline/NoManuscript';
import { pickupChapters } from './pipeline/nextUpSources';
import { PageHeader } from './pipeline/PageHeader';
import { PipelineTable } from './pipeline/PipelineTable';
import { buildPipelineRows, type GoTarget } from './pipeline/pipelineRows';
import { runningTimerOf } from '../layout/TimerChip';
import { useStageTimer } from './pipeline/useStageTimer';
import { formatClock, formatPfh, formatRate, stageHoursHint } from './productionFormat';
import { openReportDialog } from './report/openReportDialog';
import { TargetInfoButton } from './target/TargetInfoButton';
import { PIPELINE_AREA, useChapterTools } from './useChapterTools';
import { useChapterSyncToast } from './useChapterSyncToast';
import { usePipelineSources } from './usePipelineSources';
import { addressPath } from '../../navigation/address';
import { useJustChanged } from '../primitives/changeHighlight';

/** How long after each failed read of the overview it is read again, before the failure is said: at about 2 s and 10 s. */
const OVERVIEW_RETRY_MS = [2000, 8000];

/**
 * How long before each quiet re-read of a chapter list that failed while the page is drawn (#5046, #5070): at once (the failure may be another page's, and
 * long over), after 2 s, then once a minute. It is said once both of the first two have failed too, the third failed read in all.
 */
const LIST_RETRY_MS = [0, 2000, 60_000];
const LIST_SAID_AFTER = 2;

/** The chapters' numbers while the overview is out or could not be read: none (no hours, no rate, no running timer). */
const NO_NUMBERS: { chapters: ProductionOverview['chapters'] } = { chapters: [] };

const DANGER = { color: 'var(--danger-text)' };
/** The plan chart's tallest card (owner report, #2251): it follows the chapter pipeline's height only up to here. */
const CHART_MAX_HEIGHT = 'max-h-[28rem]';

/** One read the page makes, tagged with the manuscript it was made for: its answer, or why the latest one failed. */
type Read<T> = { key: string; value?: T; failure?: string; hadTimer?: boolean };
/** The overview's read, which also keeps the last word on the running timer: a timer that logs hours can always be stopped, whatever a later read does. */
type OverviewRead = Read<ProductionOverview> & { running?: ProductionOverview['running'] };

const hasTimerFigures = (overview: ProductionOverview) => overview.totals.hoursLogged > 0 || Boolean(overview.running);

/** After a Retry that worked the keyboard is on the first control of what it is about, in the same card. */
const focusNextUp = focusWhatCameIn({ within: 'ol' });
const focusPipeline = focusWhatCameIn({ within: 'tbody' });

/** Proof on one chapter's notes (`?chapter=`), or on all of them. */
const proofAt = (chapterId?: string) => addressPath({ page: 'proof', chapter: chapterId });
/** Master & QC at a chapter's file (a link names the chapter, so it opens there and keeps it as the project's last chapter); the page itself with no chapter. */
const masterAt = (chapterId?: string) => (chapterId ? addressPath({ page: 'master', file: chapterId }) : '/master');

/**
 * The stage timer's three figures, kept as built (SN0-Q4: the mock has no timer, PFH or effective rate, so they stay). Drawn only once
 * time is logged or a timer runs, so the page is the mock's until then.
 */
function TimerFigures({ read: { value: overview, hadTimer } }: { read: Read<ProductionOverview> }) {
  // A later read of the hours failed: the strip was drawn, so it stays, without the old figures.
  if (!overview && hadTimer)
    return (
      <StatStrip
        label="Stage timer figures"
        items={['Work time logged', 'Hours per finished hour', 'Effective rate'].map((label) => ({ key: label, label, value: '—', hint: 'Not read' }))}
      />
    );
  if (!overview || !hasTimerFigures(overview)) return null;
  const totals: ProductionTotals = overview.totals;
  const rateHint =
    totals.effectiveRate !== null
      ? `${formatRate(totals.contractedAmount)} contracted ÷ hours logged`
      : totals.contractedAmount === null
        ? 'No contracted amount set yet'
        : 'No hours logged yet';
  return (
    <StatStrip
      label="Stage timer figures"
      items={[
        {
          key: 'logged',
          label: 'Work time logged',
          value: formatClock(totals.hoursLogged, 'hours'),
          hint: stageHoursHint(totals.hoursByStage) || 'Nothing logged yet',
        },
        {
          key: 'pfh',
          label: 'Hours per finished hour',
          value: formatPfh(totals.bookPfh),
          unit: totals.bookPfh === null ? undefined : ': 1',
          hint: totals.bookPfh === null ? 'Not enough measured time and logged hours yet' : 'Hours logged ÷ measured audio',
        },
        {
          key: 'rate',
          label: 'Effective rate',
          value: formatRate(totals.effectiveRate),
          unit: totals.effectiveRate === null ? undefined : '/hr',
          hint: rateHint,
        },
      ]}
    />
  );
}

/**
 * The Production home at `/` (the research mock's Production page): the header with the verdict, the KPI row, where the book stands,
 * this week and the recording check, the chapter pipeline beside Next up and the recorded-vs-plan chart. With no manuscript it is the
 * import. It composes the pieces the earlier slices built and reads their data through the ports; the stage timer, its figures and the
 * features the mock has no equivalent for (the row menu's chapter track, status override and checks, the credits rows, the Restore list)
 * stay as built.
 */
export function ProductionPage({
  data,
  go,
  notify,
  goToScript,
  goToBooth,
  refreshBootstrap,
  onManuscriptChanged,
  dawConnectGraceMs = DAW_CONNECT_GRACE_MS,
}: {
  data: Bootstrap;
  go: (page: string) => void;
  notify: Notify;
  goToScript: (chapter: string, paragraph?: number) => void;
  /** Opens the Booth, on a chapter when one is given. */
  goToBooth: (chapterId?: string) => void;
  refreshBootstrap: () => Promise<void>;
  /** Says a chapter's status or kind changed here, so the chapter list other pages read is read again (`MANUSCRIPT_CHANGED`). */
  onManuscriptChanged?: () => void;
  /** How long after the DAW stops answering it shows as connecting rather than not running (tests pass 0). */
  dawConnectGraceMs?: number;
}) {
  const production = usePort('production');
  const store = useOptionalStoreHandle();
  const chapterSyncPort = usePort('chapterSync');
  const measurements = usePort('measurements');
  const found = Boolean(data.manuscript);
  const manuscriptKey = data.manuscript ? `${data.manuscript.id}:${data.manuscript.importedAt}` : 'no-manuscript';
  const manuscriptImport = useManuscriptImport({ data, go, notify, refreshBootstrap });
  // The overview and the plan are read apart (issue 3749): the page draws on the chapter list and the plan, and the overview, which only the timer's
  // figures come from, joins when it answers. A later read's answer is never replaced by an older one.
  const [overviewRead, setOverviewRead] = useState<OverviewRead>({ key: manuscriptKey });
  const [planRead, setPlanRead] = useState<Read<ProductionPlan>>({ key: manuscriptKey });
  // Retry on a list that could not be read: the old failure stays in the store until a read succeeds, so the page shows its skeleton while this read runs.
  const [retryingList, setRetryingList] = useState(false);
  const overviewValue = overviewRead.key === manuscriptKey ? overviewRead.value : undefined;
  const overviewFailure = overviewRead.key === manuscriptKey ? overviewRead.failure : undefined;
  const running = overviewRead.key === manuscriptKey ? overviewRead.running : undefined;
  const plan = planRead.key === manuscriptKey ? planRead.value : undefined;
  const planFailure = planRead.key === manuscriptKey ? planRead.failure : undefined;
  const rateBasis = useRateBasis(plan?.rateBasis);
  const caps = useDawStatus().caps ?? undefined;
  const today = useMemo(() => new Date(), []);

  const overviewAsk = useRef(0);
  const overviewRetry = useRef<ReturnType<typeof setTimeout>>(undefined);
  // A failed overview is read again by itself, after each of `retries`, before anything is said (#5046). A newer read ends the chain.
  const readOverview = useCallback(
    async function attempt(retries: readonly number[] = OVERVIEW_RETRY_MS): Promise<void> {
      // With no manuscript the page is the import: there is nothing to read.
      if (!found) return;
      clearTimeout(overviewRetry.current);
      const ask = ++overviewAsk.current;
      try {
        const value = await production.productionOverview();
        if (ask === overviewAsk.current) setOverviewRead({ key: manuscriptKey, value, hadTimer: hasTimerFigures(value), running: value.running });
      } catch (error) {
        if (ask !== overviewAsk.current) return;
        const [wait, ...rest] = retries;
        if (wait !== undefined) overviewRetry.current = setTimeout(() => void attempt(rest), wait);
        // The old figures go with the first failure; the failure is said when no try is left.
        setOverviewRead((last) => ({
          key: manuscriptKey,
          failure: wait === undefined ? apiErrorMessage(error) : undefined,
          hadTimer: last.hadTimer,
          running: last.key === manuscriptKey ? last.running : undefined,
        }));
      }
    },
    [found, manuscriptKey, production],
  );
  const planAsk = useRef(0);
  const readPlan = useCallback(async () => {
    if (!found) return;
    const ask = ++planAsk.current;
    try {
      const value = await production.productionPlan();
      if (ask === planAsk.current) setPlanRead({ key: manuscriptKey, value });
    } catch (error) {
      // A plan already drawn stays: the failure is said beside it.
      if (ask === planAsk.current)
        setPlanRead((last) => ({ key: manuscriptKey, value: last.key === manuscriptKey ? last.value : undefined, failure: apiErrorMessage(error) }));
    }
  }, [found, manuscriptKey, production]);
  const read = useCallback(async () => {
    await Promise.all([readOverview(), readPlan()]);
  }, [readOverview, readPlan]);

  useEffect(() => {
    const asked = overviewAsk;
    void read();
    return () => {
      // A read still out answers nobody and sets no further try.
      asked.current++;
      clearTimeout(overviewRetry.current);
    };
  }, [read]);

  // The DAW is the app's one session (`useDawStatus`) and its one connection mark (`useDawConnection`): this page keeps no copy of the capability report.
  const connection = useDawConnection({
    graceMs: dawConnectGraceMs,
    stillWorks: (name) => `Progress that comes from ${name} may be out of date until it is running again.`,
  });

  // The open lines of the Pickups page's list, so the tile, Next up and the pickup hours count what that page lists.
  // A list that cannot be read takes Next up's Pickup session row with it, so the page says so and offers to read again.
  const [pickupsFailed, setPickupsFailed] = useState(false);
  const ownToasts = useOwnToasts();
  const readPickups = useRef<() => Promise<void>>(async () => {});
  // The message goes after a while; the page keeps this Retry until the list is read (#3850).
  const pickupsAgain = useBusyUntilAnswered(() => readPickups.current());
  const openLines = useOpenPickups((error, retry) => {
    readPickups.current = retry;
    setPickupsFailed(true);
    notify(
      `The pickups could not be read: ${readableFailure(error, 'The host gave no reason.')}`,
      'error',
      retryAction(pickupsAgain.run),
      undefined,
      undefined,
      ownToasts.topic,
    );
  });
  const pickupsRead = openLines !== undefined;
  const pickupsUnread = pickupsFailed && !pickupsRead;
  useEffect(() => {
    if (pickupsRead) overlay.dismissTopic(ownToasts.topic);
  }, [pickupsRead, ownToasts]);
  const openPickups = openLines?.length ?? 0;
  const sessionIds = useMemo(() => (openLines ?? []).filter((line) => line.included).map((line) => line.id), [openLines]);

  const measured = useMeasured(measurements, '', sessionIds);
  const layout = useVoiceLayout();
  // The chapters are the shared list (the store's slot), with the host's per-chapter numbers from the overview: one list of chapters on every page.
  const shared = useChapters(found);
  const composed = useMemo(
    () => (plan && shared.chapters ? composeOverview(overviewValue ?? NO_NUMBERS, shared.chapters) : undefined),
    [plan, overviewValue, shared.chapters],
  );
  const wph = effectiveWph(rateBasis, paceChapters(composed?.chapters ?? []), chapterLengthsOf(shared.chapters));
  const pipelineSources = usePipelineSources(found, manuscriptKey);
  const lengthLimit = useFileLengthLimit();
  // The start's and the stop's own answers say whether a timer runs, before and whether or not the next overview read does.
  const sayRunning = useCallback(
    (session: ProductionOverview['running']) => setOverviewRead((last) => ({ ...last, key: manuscriptKey, running: session })),
    [manuscriptKey],
  );
  const timer = useStageTimer(production, read, sayRunning);

  const overview = found ? composed : undefined;
  const narrated = useMemo(() => (overview ? overview.chapters.filter(isNarrationChapter) : []), [overview]);
  const bookOrder = useMemo(() => narrated.map((c) => c.id), [narrated]);
  // A chapter's name wherever the page lists chapters: any chapter of the book, one with a blank heading told apart by its place in it, and never a raw id.
  const places = useMemo(() => new Map((overview?.chapters ?? []).map((chapter, at) => [chapter.id, { chapter, at }])), [overview]);
  const named = useCallback(
    (chapterId: string, name: (chapter: ProductionChapter) => string) => {
      const place = places.get(chapterId);
      if (!place) {
        // Several that the book does not hold are numbered, so they read as several.
        const unknown = [...new Set((openLines ?? []).map((line) => line.chapterId).filter((id) => !places.has(id)))];
        return unknown.length > 1 ? `Unknown chapter (${unknown.indexOf(chapterId) + 1} of ${unknown.length})` : 'Unknown chapter';
      }
      const text = name(place.chapter);
      return hasVisibleText(text) ? text : `${UNTITLED_CHAPTER} (${place.at + 1} of ${places.size})`;
    },
    [places, openLines],
  );
  const nameOf = useCallback((chapterId: string) => named(chapterId, headingName), [named]);
  // The short name ("Chapter 3", the title alone) Next up spells out.
  const labelOf = useCallback((chapterId: string) => named(chapterId, (chapter) => chapterName(chapter, 'short')), [named]);
  // Read once per change of the lines or the chapters, not on every render: a book with thousands of open lines sorts them once.
  const pickupsInput = useMemo(
    () =>
      openLines && openLines.length > 0
        ? { lines: openLines.length, chapters: pickupChapters(openLines, labelOf, bookOrder), titles: pickupChapters(openLines, nameOf, bookOrder) }
        : null,
    [openLines, labelOf, nameOf, bookOrder],
  );

  const stages = useStageRecommendations({ refreshKey: manuscriptKey, notify, onStatus: () => void read() });
  const refreshStages = stages.refresh;
  const onChanged = useCallback(() => {
    void read();
    void refreshStages();
    onManuscriptChanged?.();
  }, [read, refreshStages, onManuscriptChanged]);

  const onGo = (target: GoTarget | OverviewTarget, chapterId?: string) => {
    // The credits are chapters of the board; only Script differs, where their row is a card of its own (their text is a template).
    const credits = chapterId ? creditsCheckKind(chapterId) : undefined;
    if (target === 'script') return credits ? go(addressPath({ page: 'script', credits })) : chapterId ? goToScript(chapterId) : go('/script');
    if (target === 'booth') return goToBooth(chapterId);
    if (target === 'editing') return chapterId ? tools.openEditingCheck(chapterId) : go('/editing');
    if (target === 'proof') return go(proofAt(chapterId));
    if (target === 'pickups') return go('/pickups');
    if (target === 'master') return go(masterAt(chapterId));
    return go('/schedule');
  };

  // The credits are chapters of the overview, so they are rows, counts and hours like any chapter. The credits rows are read only for what a chapter
  // does not carry: the credits panel.
  const credits = useCreditsRows(manuscriptKey, (error, retry) => notify(describeApiError(error), 'error', retryAction(retry)));
  // With no template read the host lists no credits chapters (creditschapters.go), so a Retry reads the chapter list after the credits: their rows come back.
  const readChapters = useReadChapters();
  const [rowsFailure, setRowsFailure] = useState('');
  useOnChapterListChange(() => setRowsFailure(''));
  const creditsFailure = found ? (credits.failure ?? rowsFailure) : '';
  const creditsOut = useRef<Promise<void>>(undefined);
  // The message, the pipeline's Retry and the credits panel's are one read: a press while it is out joins it.
  const readCreditsAgain = () =>
    (creditsOut.current ??= (async () => {
      if (await credits.retry()) {
        try {
          await readChapters('afterWrite');
          setRowsFailure('');
          tools.reload();
          await read();
        } catch (error) {
          setRowsFailure(apiErrorMessage(error));
        }
      }
      sayCreditsUnread();
    })().finally(() => {
      creditsOut.current = undefined;
    }));
  const creditsAgain = useBusyUntilAnswered(readCreditsAgain);
  const sayCreditsUnread = useErrorToast(creditsFailure && `The credits could not be read: ${creditsFailure}`, creditsAgain.run);
  const pipelineRows = narrated;

  // The pipeline row a Confirm, a Revert or a Restore just changed is highlighted once (changeHighlight.ts).
  const changedRow = useJustChanged();
  const tools = useChapterTools({
    rows: pipelineRows,
    credits: { ...credits, retry: readCreditsAgain },
    notify,
    go: { script: (id) => goToScript(id), booth: (id) => goToBooth(id), proof: (id) => go(proofAt(id)), master: (id) => go(masterAt(id)) },
    active: found,
    refreshKey: manuscriptKey,
    onChanged,
    onRestored: changedRow.mark,
    daw: {
      name: caps && caps.daw !== 'none' ? caps.daw : 'your DAW',
      unavailable: !caps
        ? 'Checking the audio engine…'
        : caps.capabilities.track_select?.available
          ? undefined
          : caps.capabilities.track_select?.message || 'This audio engine cannot select a track.',
    },
  });

  // The board's Rec. column and counts come from the overview, which only a change made on this page re-read: a link made, created or cleared
  // in the Engine panel (or anywhere else) now changes the shared link detail, so the overview is read again when what it says about links does.
  const linkSignature = tools.trackLinks?.chapters
    .map((c) => `${c.chapterId}|${c.status}|${c.track?.trackGuid ?? ''}|${c.links.map((l) => l.trackGuid).join(',')}`)
    .join(';');
  const seenLinks = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (linkSignature === undefined) return;
    if (seenLinks.current !== undefined && seenLinks.current !== linkSignature) void read();
    seenLinks.current = linkSignature;
  }, [linkSignature, read]);

  // Chapter sync: the batch toast with Undo, and a re-read of the chapters on every later `chaptersync:state`.
  const sync = useChapterSyncToast({
    api: chapterSyncPort,
    notify,
    trackName: (guid) => tools.trackLinks?.tracks.find((track) => track.guid === guid)?.name,
    onState: () => {
      tools.reload();
      onChanged();
    },
  });

  // The narrator saving the project in the DAW while the page stays open.
  useRefreshOnFocus(() => {
    tools.reload();
    onChanged();
  }, stages.busy);

  // The pipeline's rows, built once per input that changes rather than on every render: a 5000-chapter book re-rendered all of them each time
  // any hook of the page resolved (#1764). The lookups are indexed, so building is linear in the chapters, not quadratic.
  const trackLinkRows = tools.trackLinks?.chapters;
  const { linksPending, linksUnread } = tools;
  const syncRows = sync?.chapters;
  const { proof: proofSource, master: masterSource, prep: prepSource } = pipelineSources;
  const { proof: proofUnread, master: masterUnread, prep: prepUnread } = pipelineSources.unread;
  const { proof: proofReading, master: masterSourceReading, prep: prepReading } = pipelineSources.reading;
  const rows = useMemo(() => {
    // Open lines per chapter from the Pickups list, so a chapter's Pickups cell and the tile above add up. Nothing is claimed until the list is read.
    let pickupsByChapter: Record<string, number> | undefined;
    if (openLines) {
      pickupsByChapter = {};
      for (const line of openLines) pickupsByChapter[line.chapterId] = (pickupsByChapter[line.chapterId] ?? 0) + 1;
      for (const c of narrated) pickupsByChapter[c.id] ??= 0;
    }
    const linkOf = new Map((trackLinkRows ?? []).map((entry) => [entry.chapterId, entry]));
    const syncOf = new Map((syncRows ?? []).map((entry) => [entry.chapterId, entry]));
    return buildPipelineRows(pipelineRows, {
      proof: proofSource,
      master: masterSource,
      unread: { proof: proofUnread, master: masterUnread, prep: prepUnread, pickups: pickupsUnread },
      reading: { proof: proofReading, master: masterSourceReading, prep: prepReading, pickups: !openLines && !pickupsUnread },
      wph,
      lengthLimit,
      layout,
      pickups: pickupsByChapter,
      notSaved: new Set((trackLinkRows ?? []).filter((entry) => entry.notSaved).map((entry) => entry.chapterId)),
      unchecked: new Map((trackLinkRows ?? []).flatMap((entry) => (entry.unchecked ? [[entry.chapterId, entry.unchecked] as const] : []))),
      // A chapter's Prep is the Script page's prep record, the credits' included ("My prep" on their card). Absent until read: "Not measured yet".
      prep: prepSource,
      checks: Object.fromEntries(
        narrated.map((c) => {
          const syncRow = syncOf.get(c.id);
          return [
            c.id,
            chapterCheckStatus(linkOf.get(c.id), syncRow, syncRow?.checking ?? false, undefined, undefined, { reading: linksPending, unread: linksUnread }),
          ];
        }),
      ),
    });
  }, [
    openLines,
    narrated,
    pipelineRows,
    trackLinkRows,
    linksPending,
    linksUnread,
    syncRows,
    proofSource,
    masterSource,
    prepSource,
    proofUnread,
    masterUnread,
    prepUnread,
    pickupsUnread,
    proofReading,
    masterSourceReading,
    prepReading,
    wph,
    layout,
    lengthLimit,
  ]);

  const listFailure = found && !retryingList && shared.error ? apiErrorMessage(shared.error) : undefined;
  const readListAgain = () => (store?.load('chapters') ?? Promise.resolve()).then(() => undefined);
  // What could not be read while the page stays drawn, each said once with its Retry (issue 3749).
  // A press answers at once: it does not wait out the automatic tries.
  const overviewAgain = useBusyUntilAnswered(() => readOverview([]));
  useErrorToast(overviewFailure && composed ? `The stage timer and hours could not be read: ${overviewFailure}` : '', overviewAgain.run);
  const planAgain = useBusyUntilAnswered(readPlan);
  useErrorToast(planFailure && composed ? `The plan could not be read: ${planFailure}` : '', planAgain.run);
  // A list kept from before and failing now: the app reads it again by itself, keeping the figures, and only reports when that does not help.
  const listStale = Boolean(listFailure && composed);
  const [listTries, setListTries] = useState(0);
  if (!listStale && listTries > 0) setListTries(0);
  useEffect(() => {
    if (!listStale) return;
    let live = true;
    const timer = setTimeout(
      () =>
        void readListAgain()
          .catch(() => undefined)
          .finally(() => live && setListTries((tries) => tries + 1)),
      LIST_RETRY_MS[Math.min(listTries, LIST_RETRY_MS.length - 1)],
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // `readListAgain` is the store's one read; a new closure on each render must not restart the wait.
  }, [listStale, listTries]); // eslint-disable-line react-hooks/exhaustive-deps
  const listSaid = listStale && listTries >= LIST_SAID_AFTER;
  const listAgain = useBusyUntilAnswered(readListAgain);
  // Not beside the credits' message, which is this same failure when the credits' Retry read the list. No button: the Retry is on the page.
  useErrorToast(listSaid && !creditsFailure && !creditsAgain.busy ? 'The chapters could not be read. The app keeps trying.' : '');

  // The pickups are read by the Retry in Next up too, the same run; here only while a Pickups cell misses them.
  const pickupCells = pickupsUnread && narrated.some((c) => stageDone(c.status, 'rec'));
  const boardAgain = [
    (overviewFailure || overviewAgain.busy) && overviewAgain,
    (listSaid || listAgain.busy) && listAgain,
    tools.linksFailed && tools.linksRetry,
    (creditsFailure || creditsAgain.busy) && creditsAgain,
    pickupCells && pickupsAgain,
    pipelineSources.again,
  ].filter((read) => !!read);

  const record = canRecord(caps);
  const narrationIds = new Set(narrated.map((c) => c.id));
  const counts = checkCounts(sync?.chapters ?? [], narrationIds);
  const masterReading = pipelineSources.reading.master;
  const toCheck = [...counts.stale, ...counts.never];

  const recordingChapter = narrated.find((c) => c.status === 'recording');

  // The jump menu's Check recordings is off for the same reason the buttons are (#2833).
  const checkGate = useCheckRecordingsGate();
  useProductionPageCommands({
    found,
    rows: pipelineRows,
    ready: Boolean(overview),
    check: { reading: !sync, chapterIds: toCheck, unavailable: checkGate, open: (ids) => openCheckRecordings(ids) },
    stages: { reading: stages.state.phase === 'loading', refresh: () => void refreshStages() },
    report: () => openReportDialog({ projectName: data.projectName, asOf: fmtDY(today, today) }),
    session: { run: () => goToBooth(recordingChapter?.id), disabledReason: record.ok ? undefined : record.reason },
    timer: { running: Boolean(running), stopping: timer.stopping, stop: () => void timer.stop(nameOf) },
    importing: { open: manuscriptImport.open, busy: manuscriptImport.busy },
  });

  if (!found) {
    return (
      <>
        {manuscriptImport.dialogs}
        <NoManuscript projectName={data.projectName} importButton={manuscriptImport.chooseButton} onSetDueDate={() => go('/schedule')} />
      </>
    );
  }

  const due = plan?.deadline ? parseIso(plan.deadline) : null;
  const k = calc(scheduleChapters(narrated), today, due, openPickups, wph);
  const start = planStart(today);
  const log = measured.answers?.takeLog ?? { ok: false as const, reason: 'Reading the take log…' };
  // One book for the figures strip, the stage bar and the week: its finished length and how much of it is recorded (#2634).
  const book = bookFigures(narrated, wph, pipelineSources.master);
  const recommendations = stages.state.byChapter;
  const pickupMinutes = measured.answers
    ? measured.answers.pickupSessionSeconds.ok
      ? { ok: true as const, value: Math.round(measured.answers.pickupSessionSeconds.value / 60) }
      : measured.answers.pickupSessionSeconds
    : { ok: false as const, reason: 'Reading the pickup sessions…' };

  // Before the page is drawn a chapter list or a plan that cannot be read is its error like any other page's. Once drawn, the page is kept
  // and the failure is said over it.
  const failure = composed ? undefined : (planFailure ?? (shared.chapters ? undefined : listFailure));
  const loading = retryingList || (found && !composed && !failure);
  if (failure !== undefined)
    return (
      <LoadError
        title="Production"
        message={failure}
        retry={() => {
          setPlanRead({ key: manuscriptKey });
          setRetryingList(true);
          void readListAgain()
            .catch(() => undefined)
            .finally(() => setRetryingList(false));
          void read();
        }}
      />
    );

  return (
    <div className="flex flex-col gap-4">
      {connection.dialog}
      <PageHeader
        loading={loading}
        chapters={narrated.length}
        words={k.words}
        k={k}
        today={today}
        due={due}
        record={record}
        timerRunning={Boolean(running)}
        timer={overview && running ? runningTimerOf({ running, chapters: overview.chapters }) : null}
        stopping={timer.stopping}
        onStopTimer={() => void timer.stop(nameOf)}
        onStartSession={() => goToBooth(recordingChapter?.id)}
        onExport={() => openReportDialog({ projectName: data.projectName, asOf: fmtDY(today, today) })}
        onOpenSchedule={() => go('/schedule')}
      />
      {manuscriptImport.dialogs}
      {manuscriptImport.creditsBanner}
      {loading && <ProductionSkeleton />}
      {timer.problem && (
        <p role="alert" className="text-sm" style={DANGER}>
          {timer.problem}
        </p>
      )}
      {timer.notice && !running && (
        <p role="status" className="text-sm">
          {timer.notice}
        </p>
      )}
      {overview && (
        <>
          <KpiRow
            k={k}
            today={today}
            book={book}
            due={due}
            openPickups={openLines ? openPickups : pickupsUnread ? 'unread' : 'reading'}
            pickupMinutes={pickupMinutes}
            delivery={masterUnread ? 'unread' : masterReading ? 'reading' : deliveryCounts([...narrationIds], pipelineSources.master)}
            onGo={(target) => onGo(target)}
            targetInfo={<TargetInfoButton />}
          />
          {/* One column under 640 px; from there to 1280 the stage card spans two columns and This week and Recording check share the row
              under it (two short lists drawn the full width put 700 px between a label and its figure); above 1280 three columns, the last
              as wide as the Next up column below it, so the right-hand cards of both rows share their edges (alignment audit XPR2-5). */}
          <div className="grid grid-cols-[minmax(0,1fr)] items-stretch gap-4 min-[640px]:grid-cols-2 min-[1281px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_22.5rem] min-[640px]:max-[1281px]:[&>:first-child]:col-span-2">
            <StageBar segments={stageSegments(narrated, wph, pipelineSources.master)} wph={wph} />
            <WeekCard figures={weekFigures(log, today, start, due, book.finishedHours)} reading={!measured.answers} />
            <CheckCountsCard counts={counts} nameOf={nameOf} reading={!sync} />
          </div>
          {/* Both columns run to the same foot: the chart card takes what the right column has left. At 1280 and below the Next up and
              chart pair comes first, under the figures, so what to do next is not 2000 px down the page (alignment audit R4TA-3). */}
          <div className="grid grid-cols-[minmax(0,1fr)] items-stretch gap-4 min-[1281px]:grid-cols-[minmax(0,1fr)_22.5rem]">
            <div className="flex min-w-0 flex-col gap-4">
              <Panel
                title="Chapter pipeline"
                flush
                className="min-[1281px]:flex-1"
                actions={
                  // One Retry for what the board misses: the track links, the credits, which have no row while their templates are unread, the pickups, and the cells' own reads.
                  boardAgain.length > 0 && (
                    <IconButton
                      ref={focusPipeline}
                      action="retry"
                      label="Read again what could not be read"
                      // Not while one of several is out: a press still reads the others.
                      pending={boardAgain.every((read) => read.busy)}
                      onClick={() => boardAgain.forEach((read) => read.run())}
                    />
                  )
                }
              >
                <div {...{ [PIPELINE_AREA]: '' }}>
                  <PipelineTable
                    rows={rows}
                    recommendations={recommendations}
                    onGo={(target, chapterId) => onGo(target, chapterId)}
                    notify={notify}
                    offerCheck
                    keepRowId={tools.openChapterId}
                    justChanged={changedRow.changed}
                    onStatus={(chapterId) => {
                      changedRow.mark(chapterId);
                      onChanged();
                    }}
                  />
                </div>
                <StageSuggestionOptions onSaved={refreshStages} />
                <RecordingCheckRules onSaved={onChanged} />
              </Panel>
              {tools.panels}
            </div>
            <div className="flex min-w-0 flex-col gap-4 max-[1281px]:order-first min-[640px]:max-[1281px]:grid min-[640px]:max-[1281px]:grid-cols-2 min-[640px]:max-[1281px]:items-stretch">
              <Panel
                title="Next up"
                actions={
                  // Where the Pickup session would be listed, in the card's title so nothing moves for it.
                  pickupsUnread && (
                    <IconButton ref={focusNextUp} action="retry" label="Read the pickups again" pending={pickupsAgain.busy} onClick={pickupsAgain.run} />
                  )
                }
              >
                <NextUp
                  pickupsUnread={pickupsUnread}
                  deliveryUnread={masterUnread}
                  reading={(!pickupsRead && !pickupsUnread) || masterReading}
                  inputs={{
                    recording: recordingChapter
                      ? {
                          chapterId: recordingChapter.id,
                          stage: recordingChapter.status as ChapterStatus,
                          name: nameOf(recordingChapter.id),
                          words: recordingChapter.wordCount,
                          share: recordedShare(recordingChapter, wph),
                          percent: recordedPercent(recordingChapter, wph),
                        }
                      : null,
                    pickups: pickupsInput,
                    // A blank heading has no name to tag the item with.
                    failing: pipelineSources.failing && {
                      ...pipelineSources.failing,
                      tag: hasVisibleText(pipelineSources.failing.tag) ? pipelineSources.failing.tag : nameOf(pipelineSources.failing.chapterId),
                    },
                    wph,
                  }}
                  onGo={(target, chapterId) => onGo(target, chapterId)}
                  timer={{
                    running: Boolean(running),
                    // Whether a timer already runs comes with the overview: none is started before that is known.
                    unavailable: overviewValue ? undefined : overviewFailure ? 'The timer could not be read.' : 'Reading the timer…',
                    starting: timer.starting,
                    onStart: (id, stage) => void timer.start(id, stage),
                  }}
                />
              </Panel>
              {/* A grid cell that takes what the column has left, so the chart card (`fill`) ends with the pipeline beside it, up to a
                  height (the plan chart is not worth more room than a screenful): a book of 60 chapters on a large screen must not stretch it. */}
              <div className={`grid min-h-0 flex-1 ${CHART_MAX_HEIGHT}`}>
                <ProgressChart
                  k={k}
                  wph={wph}
                  start={start}
                  today={today}
                  due={due}
                  recordedHours={book.recordedHours}
                  onOpenSchedule={() => go('/schedule')}
                  fill
                />
              </div>
            </div>
          </div>
          {/* At the foot: it arrives with the overview, after the page is drawn, and must move nothing. */}
          {overviewRead.key === manuscriptKey && <TimerFigures read={overviewRead} />}
        </>
      )}
    </div>
  );
}
