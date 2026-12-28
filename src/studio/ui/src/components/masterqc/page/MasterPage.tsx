import { useUserKeymap } from '../../../input/useUserKeymap';
import { isNarrationChapter } from '../../../chapterKinds';
import { CommandScope } from '../../../input/router';
import { useCommand } from '../../../input/useCommand';
import { headingName } from '../../../chapterHeading';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { apiErrorMessage, readableFailure } from '../../../api/errorMessage';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { usePort } from '../../../ports/usePort';
import type { DeliveryProfile, ManuscriptChapter } from '../../../types';
import { chapterForFile, fileOf } from '../../master/chapterFile';
import { profileStandIn } from '../../master/profileStandIn';
import { deliveryProfileKey } from '../../master/deliveryProfile';
import { DiagnosticsSection } from '../../master/DiagnosticsSection';
import { FileRulesPanel } from '../../master/FileRulesPanel';
import { MasteringChain, useMasteringProviders } from '../../master/MasteringChain';
import { MasterToSpecPanel } from '../../master/MasterToSpecPanel';
import { ReportExportPanel } from '../../master/ReportExportPanel';
import { useExportJobs } from '../../master/useExportJobs';
import { Button } from '../../primitives/Button';
import { focusWhatCameIn } from '../../layout/focusWhatCameIn';
import { useBusyUntilAnswered } from '../../layout/useBusyUntilAnswered';
import { IconButton } from '../../primitives/IconButton';
import { ChapterStepper } from '../../primitives/ChapterStepper';
import { HeaderChip } from '../../primitives/HeaderChip';
import { Heading } from '../../primitives/Heading';
import { Panel } from '../../primitives/Panel';
import { useOpenPickups } from '../../pickups/useOpenPickups';
import { NeedManuscript } from '../../layout/NeedManuscript';
import type { FileActions } from '../files/FileActions';
import { FileChecks } from '../files/FileChecks';
import { FilesTable } from '../files/FilesTable';
import { buildChapterRows, type TextMatches } from '../files/rows';
import { useTextMatches } from '../files/textMatch';
import { Consistency, rangeOf } from './Consistency';
import { CHECK_UNREAD, hasMeasureProgress, MeasureControls, MeasureProgress, useMeasureErrors, useMeasureRun } from './MeasureRun';
import { PackageChecks } from './PackageChecks';
import { profileName } from './packageItems';
import { loadSharedChapter, saveSharedChapter } from '../../../sharedChapter';
import { PAGE_COLUMN_CLASS } from '../../primitives/pageColumn';
import { useFileActions } from './useFileActions';
import { useMasterPageCommands } from './useMasterPageCommands';
import { DawConnectionChip } from '../../connection/DawConnectionChip';
import { DawToolsButton } from '../../engine/DawToolsButton';
import { answerOrder } from '../../../studio/answerOrder';
import { useDawGates } from '../files/useDawGates';
import { useChapters, useOnChapterListChange, useReadChapters } from '../../../studio/useChapters';

const MUTED = { color: 'var(--text-muted)' };

/** After a Retry that works the keyboard goes to the files' table: the selected row, else the first. */
const focusRows = focusWhatCameIn({ within: 'tbody' });

/**
 * Master & QC (the research mock's Master page, at `/master`): the chapter bar over the per-file checks (selecting a file moves the
 * shared chapter and the bar follows; without a manuscript the page asks for one), the per-file checks and their detail, the book's consistency
 * against the profile, and the delivery package beside them. The profile pill and "Open Delivery" call `onOpenDelivery`; this page
 * navigates nowhere itself. The run controls, a file's every-rule list, mastering to spec, the mastering chain, the diagnostics, the
 * multi-platform export and the report export have no equivalent in the mock (D98) and stay as built, beside its sections. Playing a stretch of a file
 * and opening it in the DAW go to the DAW port (`useFileActions`) unless the caller gives its own (`fileActions`).
 */
export function MasterPage({
  hasManuscript = true,
  projectFolder = '',
  onImport = () => undefined,
  ...rest
}: {
  /** False shows the manuscript gate instead of the page. */
  hasManuscript?: boolean;
  /** Keys the shared chapter (`sharedChapter.ts`). */
  projectFolder?: string;
  /** The manuscript gate's "Import manuscript". */
  onImport?: () => void;
} & BodyProps) {
  if (!hasManuscript) return <NeedManuscript title="Master & QC" onImport={onImport} />;
  return <MasterBody projectFolder={projectFolder} {...rest} />;
}

type BodyProps = {
  onOpenDelivery: () => void;
  openSettings: () => void;
  /** What a link names (`masterLink.ts`): a file's path, or the id of a chapter (Delivery's chapter links). The table opens on that file, else the first failing file. */
  focusFile?: string;
  fileActions?: Pick<FileActions, 'onPlayQuietest' | 'onOpenInDaw'>;
};

/**
 * A muted status line of the files card, named by `label`: its text, and the one button it offers at the card's right edge. A read that
 * failed is not one of these but a toast with Retry (rule 7, #2632).
 */
function Notice({ label, children: [text, action] }: { label?: string; children: [ReactNode, ReactNode] }) {
  return (
    <div role="status" aria-label={label} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
      <p className="min-w-0 flex-[1_1_20rem]" style={MUTED}>
        {text}
      </p>
      {action}
    </div>
  );
}

/** `prefix` and the reason, without saying the same thing twice when the reason is already a whole sentence about it (R4MS2-12). */
function sayOnce(prefix: string, reason: string): string {
  return /delivery profiles? could not be read/i.test(reason) ? reason : `${prefix}: ${reason}`;
}

function MasterBody({ projectFolder, onOpenDelivery, openSettings, fileActions, focusFile }: BodyProps & { projectFolder: string }) {
  const keymap = useUserKeymap();
  const readChapters = useReadChapters(projectFolder);
  // The first frame already has the store's list when it holds one (the read below is async, so seeding from it avoids a frame of the loading box and a table that then appears).
  const held = useChapters(false).chapters;
  const [chapters, setChapters] = useState<ManuscriptChapter[]>(() => (held ? [...held] : []));
  const [chaptersProblem, setChaptersProblem] = useState<string>();
  const [chaptersRead, setChaptersRead] = useState(held !== undefined);
  const profilesPort = usePort('deliveryProfiles');
  const run = useMeasureRun();
  useMeasureErrors(run);
  const jobs = useExportJobs();
  const mastering = useMasteringProviders();
  const [chosen, setChosen] = useState<DeliveryProfile>();
  const [profileProblem, setProfileProblem] = useState<string>();
  // Whether that problem is a read that failed (Retry reads again) or a profile the project names that the list lacks (reading again would not change it).
  const [profileReadFailed, setProfileReadFailed] = useState(false);
  // The number of the read sent last: an answer to an older one, or one that comes after the page has gone, is dropped.
  const profileRead = useRef(0);
  // The chapters' answers in the order they were asked for: an older one never replaces a newer.
  const [chapterOrder] = useState(answerOrder);
  const alive = useRef(true);
  // A file's path, or a chapter's id when that chapter has no file yet. The chapter bar is read off it.
  const [picked, setPicked] = useState<string | undefined>(focusFile);
  // A link that arrives while the page is open (the narrator follows another one) moves the selection too.
  useEffect(() => {
    if (focusFile !== undefined) setPicked(focusFile);
  }, [focusFile]);
  // The file whose every-rule list the narrator closed; selecting another file shows its list again.
  const [rulesClosed, setRulesClosed] = useState<string>();

  const readProfile = useCallback(() => {
    const mine = ++profileRead.current;
    return profilesPort.deliveryProfiles().then(
      (state) => {
        if (mine !== profileRead.current) return;
        setProfileReadFailed(false);
        const found = state.profiles.find((candidate) => deliveryProfileKey(candidate) === state.projectProfile);
        if (found) {
          setChosen(found);
          setProfileProblem(undefined);
        } else setProfileProblem(`the profile ${state.projectProfile} is not in the list`);
      },
      (error) => {
        if (mine !== profileRead.current) return;
        setProfileProblem(apiErrorMessage(error));
        setProfileReadFailed(true);
      },
    );
  }, [profilesPort]);
  useEffect(() => {
    void readProfile();
    return () => {
      profileRead.current += 1;
    };
  }, [readProfile]);

  const readChapterList = useCallback(
    (fresh: boolean) => {
      const answer = chapterOrder();
      return readChapters(fresh).then(
        (list) => {
          if (!alive.current || !answer.show()) return;
          setChapters(list);
          setChaptersProblem(undefined);
          setChaptersRead(true);
        },
        (error) => {
          if (!alive.current || answer.late()) return;
          setChaptersProblem(apiErrorMessage(error));
          setChaptersRead(true);
        },
      );
    },
    [readChapters, chapterOrder],
  );
  useEffect(() => {
    alive.current = true;
    void readChapterList(false);
    return () => {
      alive.current = false;
    };
  }, [readChapterList]);

  // The profile a measurement was judged against wins over the project's current choice until it is measured again.
  const profile = run.job?.profile ?? chosen;
  // The host judges by another profile when it cannot use the project's own, and says why with the measurement.
  const standIn = profileStandIn(run.job?.profileNotice, run.job?.profile ?? undefined);
  const unreadProfile = standIn?.cause === 'unreadable' ? run.job?.profileNotice : undefined;
  // One read of the check at a time from a Retry: the profile's asks for it too, since the host names the profile with it.
  const checkOut = useRef<Promise<void>>(undefined);
  const readCheck = () =>
    (checkOut.current ??= run.checkAgain().finally(() => {
      checkOut.current = undefined;
    }));
  // A failure stands until its read works, so a Retry keeps what is on screen, and its button, until the answer is in.
  const profileAgain = useBusyUntilAnswered(() => (unreadProfile ? Promise.all([readProfile(), readCheck()]) : readProfile()));
  const chaptersAgain = useBusyUntilAnswered(() => readChapterList(true));
  // Another page, a job or the window's focus reads the list too: what it brought is taken, and the failure here is over.
  useOnChapterListChange(() => {
    if (chaptersProblem) void readChapterList(false);
  });
  const measurementAgain = useBusyUntilAnswered(readCheck);
  const [pickupsProblem, setPickupsProblem] = useState<string>();
  const readPickups = useRef<() => Promise<void>>(async () => {});
  const pickupsAgain = useBusyUntilAnswered(() => readPickups.current());
  // One row per chapter (the credits are chapters) and the retail sample, with a file or without; the open pickups come from the Pickups page's own list.
  const openLines = useOpenPickups((error, retry) => {
    readPickups.current = retry;
    setPickupsProblem(readableFailure(error, 'The host gave no reason.'));
  });
  const { texts: checkedTexts, failure: textsProblem, readAgain: readTexts } = useTextMatches(chapters, run.files);
  const textsAgain = useBusyUntilAnswered(readTexts);
  // Every read of the files card that failed: what it says, and its own Retry (#3850).
  // The host's notice, when it is the reason, is said as the chip says it: which profile is used instead.
  const profileWhy = profileReadFailed ? profileProblem : unreadProfile && standIn?.sentence;
  const reads = [
    {
      why: profileWhy,
      said: profileReadFailed && profileWhy ? sayOnce('The delivery profile could not be read', profileWhy) : profileWhy,
      again: profileAgain,
    },
    { why: chaptersProblem, said: `The chapters could not be read, so the files keep their file names: ${chaptersProblem}`, again: chaptersAgain },
    { why: run.jobError, said: run.running ? undefined : `The last check could not be read: ${run.jobError}`, again: measurementAgain },
    { why: openLines ? undefined : pickupsProblem, said: `The pickups could not be read: ${pickupsProblem}`, again: pickupsAgain },
    { why: textsProblem, said: `The recording checks could not be read: ${textsProblem}`, again: textsAgain },
  ];
  const unread = reads.filter((read) => read.why);
  const readAgain = () => unread.forEach((read) => read.again.run());
  // A read that failed is a toast, with Retry where reading again could change it, not a line that opens in the files card (rule 7, #2632). One toast
  // for them all: each part goes while it is read, and comes back if it is still unread.
  const failed = unread.filter((read) => read.said && !read.again.busy);
  useErrorToast(failed.length > 1 ? `Parts of Master & QC could not be read: ${failed[0]?.why}` : failed[0]?.said, readAgain);
  useErrorToast(profileReadFailed ? undefined : profileProblem && sayOnce('The delivery profile could not be read', profileProblem));
  useErrorToast(standIn?.cause === 'gone' ? standIn.sentence : undefined);
  // No check has been heard of: whether files are measured is not known, so nothing is called unmeasured.
  const checkUnread = !run.job && !!run.jobError;

  const openPickups = useMemo(() => {
    if (!openLines) return undefined;
    const counts: Record<string, number> = {};
    for (const line of openLines) counts[line.chapterId] = (counts[line.chapterId] ?? 0) + 1;
    return counts;
  }, [openLines]);
  // The list a failed read left: none, unless the app held one already. Without chapters a file has no chapter to have a check of.
  const chaptersUnread = !!chaptersProblem && chapters.length === 0;
  const texts = useMemo<TextMatches>(
    () => (chaptersUnread ? Object.fromEntries(run.files.map((file) => [file.path, 'unread'])) : checkedTexts),
    [chaptersUnread, run.files, checkedTexts],
  );
  const rows = useMemo(
    () => (profile && !checkUnread ? buildChapterRows(run.files, profile, chapters, openPickups, texts) : []),
    [run.files, profile, checkUnread, chapters, openPickups, texts],
  );
  // With no file asked for, the page opens on the project's last chapter (the one every chapter page shares), once the book's chapters are read and still have it (#4099).
  // Read when the page opens: only a narrator's pick, a link or a step writes it, never the table's own opening pick. Not used up by a failed read (a Retry that succeeds still restores), and never moves the page over what the
  // narrator has picked since.
  const [keptChapter] = useState(() => loadSharedChapter(projectFolder));
  const restoredChapter = useRef(false);
  const narratorPicked = useRef(false);
  useEffect(() => {
    if (restoredChapter.current || !chaptersRead || chaptersProblem) return;
    restoredChapter.current = true;
    if (focusFile !== undefined || narratorPicked.current) return;
    if (keptChapter && chapters.some((candidate) => candidate.id === keptChapter)) setPicked(keptChapter);
  }, [chaptersRead, chaptersProblem, chapters, focusFile, keptChapter]);
  const opening = useCallback((id: string) => setPicked(id), []);
  // A link by chapter id lands on that chapter's file once the files are known.
  const selected = useMemo(() => {
    const chapter = chapters.find((candidate) => candidate.id === picked);
    return (chapter && fileOf(chapter, run.files, chapters)?.path) ?? picked;
  }, [picked, chapters, run.files]);
  const current = rows.find((row) => row.id === selected);
  // A link that names neither a file of this check nor a chapter (a stale or mistyped address) is said so, with a way out; it is never
  // drawn as an empty "Not mastered" panel. Judged only once the files and the chapter list are both known.
  const staleLink =
    picked !== undefined &&
    run.lastHeard !== undefined &&
    !run.running &&
    chaptersRead &&
    !chaptersProblem &&
    !current &&
    !chapters.some((chapter) => chapter.id === picked)
      ? picked
      : undefined;
  const chapterOfSelection = useMemo(() => {
    const file = run.files.find((candidate) => candidate.path === selected);
    return (file && chapterForFile(file, chapters)) ?? chapters.find((candidate) => candidate.id === selected);
  }, [selected, run.files, chapters]);
  const remember = useCallback((chapter: ManuscriptChapter | undefined) => chapter && saveSharedChapter(projectFolder, chapter.id), [projectFolder]);
  // The chapter came from the files table, whose row a screen reader reads itself: the stepper does not say it too (#4644).
  const [fromTable, setFromTable] = useState(true);
  const select = useCallback(
    (id: string) => {
      narratorPicked.current = true;
      setFromTable(true);
      setPicked(id);
      const file = run.files.find((candidate) => candidate.path === id);
      remember(file ? chapterForFile(file, chapters) : chapters.find((candidate) => candidate.id === id));
    },
    [run.files, chapters, remember],
  );
  const bar = useMemo(() => chapters.filter(isNarrationChapter).map((chapter) => ({ id: chapter.id, name: headingName(chapter) })), [chapters]);
  const goToChapter = (id: string) => {
    const chapter = chapters.find((candidate) => candidate.id === id);
    if (!chapter) return;
    narratorPicked.current = true;
    setFromTable(false);
    setPicked(fileOf(chapter, run.files, chapters)?.path ?? chapter.id);
    remember(chapter);
  };
  useMasterPageCommands({ chapters, current: chapterOfSelection?.id, choose: goToChapter });
  const stepChapter = (direction: -1 | 1) => {
    const next = bar[bar.findIndex((candidate) => candidate.id === chapterOfSelection?.id) + direction];
    if (next) goToChapter(next.id);
  };
  // The keys step wherever the keyboard is, the chapter arrows included (#4703). From a table row the row the keyboard moves to is read itself.
  const stepByKey = (direction: -1 | 1, target: EventTarget | null) => {
    // The retail sample is no chapter: Up goes back to the last one. The keys are still taken there, or the page scrolls to its end.
    const last = bar[bar.length - 1];
    if (chapterOfSelection) stepChapter(direction);
    else if (direction === -1 && last) goToChapter(last.id);
    if (target instanceof Element && target.closest('tr[data-row]')) setFromTable(true);
  };
  useCommand('editing.chapter.next', (e) => stepByKey(1, e.target), bar.length > 0);
  useCommand('editing.chapter.prev', (e) => stepByKey(-1, e.target), bar.length > 0);
  const currentFile = run.files.find((file) => file.path === selected && file.status === 'measured');
  const chain = mastering.providers?.providers.find((row) => row.name === mastering.providers?.effective);
  const gates = useDawGates();
  const actions: FileActions = {
    ...useFileActions(),
    ...fileActions,
    onRecheck: () => void run.check(),
  };

  return (
    <CommandScope kind="page">
      <div className={PAGE_COLUMN_CLASS}>
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(19rem,22.4rem)]">
          {/* Below xl the page is one column: the files and their checks, then the delivery package (the answer to "can I deliver?",
            XMS-5), then the rest. The left column's own box gives way (`contents`) so the package can sit between its parts. */}
          <div className="flex min-w-0 flex-col gap-4 max-xl:contents">
            {/* The mock's header row lives in the table's panel: the title, the chapter bar, the profile as a pill, then "Check the files again". The
              run controls and Master to spec have no equivalent in the mock and stay as built, beside the icon. */}
            {(() => {
              const heading = (
                <>
                  <Heading title="Master & QC" />
                  {bar.length > 0 && chapterOfSelection && (
                    <ChapterStepper
                      chapters={bar}
                      value={chapterOfSelection.id}
                      stepKeys={[keymap['editing.chapter.prev'] ?? [], keymap['editing.chapter.next'] ?? []]}
                      onChange={goToChapter}
                      onStep={stepChapter}
                      quiet={fromTable}
                    />
                  )}
                  {profile && (
                    <HeaderChip title={standIn?.sentence ?? 'Open Delivery'} tone={standIn ? 'warning' : 'neutral'} onClick={onOpenDelivery}>
                      {profileName(profile)}
                    </HeaderChip>
                  )}
                </>
              );
              const controls = (
                <>
                  {/* A failed read's message goes after a while; one way to read again stays for all of them, first in the row so no other button moves (#3850). */}
                  {unread.length > 0 && (
                    <IconButton
                      ref={focusRows}
                      action="retry"
                      label="Read again what could not be read"
                      pending={unread.every((read) => read.again.busy)}
                      onClick={readAgain}
                    />
                  )}
                  {/* Picks the files for Master to spec below (no mock equivalent, kept as built): the secondary way in, beside Check files…;
                    the card's own labelled "Choose files to master…" is the primary (#2931). */}
                  <IconButton
                    action="masterAllToSpec"
                    label="Master all to spec…"
                    onClick={() => void jobs.pick()}
                    pending={jobs.picking}
                    disabledReason={jobs.exportRunning ? 'An export is running' : undefined}
                  />
                  <DawConnectionChip stillWorks={(name) => `You can measure files and read reports. Chapters that live in ${name} wait until it is running.`} />
                  <MeasureControls run={run} />
                  {/* #2820: with nothing measured the next step is to render the chapters in the DAW, so its structure tools sit beside Check files. */}
                  {run.files.length === 0 && <DawToolsButton groups={['structure']} />}
                </>
              );
              // What the card says under its controls, at its own inset: what could not be read with Retry at the card's right edge, a
              // link that names nothing here, and the run's progress and outcome, under the button that started it (R3MS-1, XMS-10, XMS-19).
              const notices = [
                staleLink !== undefined && (
                  <Notice key="stale" label="Link not found">
                    {run.files.length === 0
                      ? `The link names ${staleLink}, but no files are measured yet. Check files to measure them.`
                      : `The link names ${staleLink}, which this check does not include. It may have been renamed, moved or not measured yet.`}
                    <Button variant="secondary" size="sm" onClick={() => setPicked(undefined)}>
                      Show the first file instead
                    </Button>
                  </Notice>
                ),
                checkUnread && (
                  <p key="unread" role="status" style={MUTED}>
                    {CHECK_UNREAD}
                  </p>
                ),
                hasMeasureProgress(run) && <MeasureProgress key="run" run={run} />,
              ];
              // One element either way, so the header's buttons survive the profile and the chapters arriving.
              return (
                <FilesTable
                  files={run.files}
                  profile={profile && chaptersRead && !checkUnread ? profile : undefined}
                  slots={chapters}
                  openPickups={openPickups}
                  texts={texts}
                  heading={heading}
                  controls={controls}
                  notices={notices}
                  selected={selected}
                  onSelect={select}
                  onOpening={opening}
                  actions={actions}
                  gates={gates}
                  linked={picked === focusFile ? selected : undefined}
                />
              );
            })()}
            {profile && chaptersRead && (
              <>
                {staleLink === undefined && (current || run.files.length > 0) && (
                  <FileChecks row={current} chapterLabel={chapterOfSelection && headingName(chapterOfSelection)} actions={actions} gates={gates} />
                )}
                {currentFile && rulesClosed !== currentFile.path && (
                  <FileRulesPanel file={currentFile} profile={profile} onClose={() => setRulesClosed(currentFile.path)} />
                )}
              </>
            )}
            <div className="flex min-w-0 flex-col gap-4 max-xl:order-2">
              <Panel title="Book consistency" subtitle={profile ? `RMS by file against ${rangeOf(profile)}` : undefined}>
                <Consistency files={run.files} profile={profile} unread={checkUnread} />
              </Panel>
              <MasterToSpecPanel jobs={jobs} chain={chain} onStartRefused={mastering.reload} onCheckFiles={() => void run.chooseOther()} />
              <MasteringChain
                providers={mastering.providers}
                problem={mastering.problem}
                saveProblem={mastering.saveProblem}
                saving={mastering.saving}
                locked={jobs.exportRunning || jobs.starting}
                onChoose={mastering.choose}
                retry={mastering.reload}
              />
              <DiagnosticsSection measuredPaths={run.paths} openSettings={openSettings} projectFolder={projectFolder} />
              <ReportExportPanel busy={run.running} measured={run.files.length > 0} unread={checkUnread} />
            </div>
          </div>
          {/* Beside a left column ten screens long the package stays in view (XMS-4). */}
          <div className="flex min-w-0 flex-col gap-4 max-xl:order-1 xl:sticky xl:top-0">
            <PackageChecks
              profile={profile}
              chapters={chapters}
              files={run.files}
              loading={!chaptersRead || (!profile && !profileProblem)}
              checkUnread={checkUnread}
              chaptersUnread={chaptersUnread}
              encoded={
                jobs.unread
                  ? 'unread'
                  : chaptersRead && !chaptersUnread
                    ? { done: jobs.exportJob?.files.filter((file) => file.status === 'done' && file.encodedPath).length ?? 0, total: chapters.length }
                    : undefined
              }
              onOpenDelivery={onOpenDelivery}
            />
          </div>
        </div>
      </div>
    </CommandScope>
  );
}
