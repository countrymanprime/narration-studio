import { apiErrorMessage, describeApiError } from '../../api/errorMessage';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useApi } from '../../api/ApiContext';
import { useOverlay } from '../../overlay/OverlayProvider';
import { calendarDay } from '../../calendarDay';
import { usePendingAction } from '../../hooks/usePendingAction';
import { useSaidLate } from '../../hooks/useSaidLate';
import { OVERDUE_LINE, OVERDUE_MS } from '../primitives/overdue';
import { useWorkJob } from '../../hooks/useWorkJob';
import type { CreditsSetupState, DeliveryProfilesState, ManuscriptImportSelection, WorkJob } from '../../types';
import type { Bootstrap } from '../../types';
import { onProjectDataChanged } from '../settings/data/projectDataSignal';
import { CreditsSetupBanner } from '../credits/CreditsSetupBanner';
import { CreditsSetupDialog } from '../credits/CreditsSetupDialog';
import { NEUTRAL_PROFILE, PLATFORM_PROFILES } from '../schedule/profiles';
import { Button } from '../primitives/Button';
import { retryAction } from '../primitives/Toast';
import { Checkbox } from '../primitives/Checkbox';
import { ImportChooseDialog, type DroppedManuscript } from './ImportChooseDialog';
import { ImportReview, importDescription } from './ImportReview';
import { REPLACE_CLEARS } from './replaceClears';
import { endedImport, forgetImport, leaveImport, leftImport, takeLeftImport, wasLeft } from './leftImport';
import { subtitleOverridesToCommit, type ReviewGroupKey, type ReviewGroupOpen } from './importReviewModel';
import { ConfirmDialog } from '../primitives/ConfirmDialog';
import { Dialog } from '../primitives/Dialog';
import { WorkDialog } from '../primitives/WorkDialog';
import { TooltipTarget } from '../primitives/Tooltip';
import type { Notify } from '../primitives/Toast';

// Import runs as a host-side job; the UI only ever displays the percent and log
// lines the host reports while polling - it never invents progress.
const IMPORT_POLL_MS = 200;
const RESET_QUESTION = `This project already has a manuscript. Importing this one replaces it and ${REPLACE_CLEARS}`;
// The press that raised the question may be pressed again: no Enter or Space answers it for this long.
const RESET_IGNORES_ENTER_MS = 600;
// From the press on Import until the answer, the review cannot be left: the host does not stop an import that writes (#4940).
const STARTED_HINT = 'The import has started';
// Candidate manuscripts the user has said no to. Module scope, not storage, so a
// declined offer stays quiet for the rest of the session and is offered again
// the next time the app starts.
const declinedCandidates = new Set<string>();
const IMPORT_POLLED_PHASES: WorkJob['phase'][] = ['preparing', 'committing'];

/**
 * The manuscript import and the credits prompt (the import
 * flow and the manuscript candidate offer are the Production page's empty state). A hook, not a component, so the Production home can put the
 * choose-a-file button in its empty state or its header while the dialogs stay mounted in one place: an import that finishes turns
 * the empty state into the board, and must not lose the job it is following when it does.
 */
export function useManuscriptImport({
  data,
  go,
  notify,
  refreshBootstrap,
}: {
  data: Bootstrap;
  go: (page: string) => void;
  notify: Notify;
  refreshBootstrap: () => Promise<void>;
}): {
  chooseButton: ReactNode;
  dialogs: ReactNode;
  creditsBanner: ReactNode;
  /** Opens step 1, as the choose button does (the jump menu's Import manuscript). */
  open: () => void;
  /** A choose or review dialog is already open, or the host is reading a file. */
  busy: boolean;
} {
  const api = useApi();
  const overlay = useOverlay();
  const found = Boolean(data.manuscript);
  // A project that holds a manuscript is replaced, not imported into: the review says what that clears before it asks, not after. It is
  // settled when a file is chosen: a refresh that finds a manuscript later (the window regaining focus) must not turn the review's Import
  // into Replace and reset under the keyboard. The host then asks for the reset, and that gets its own question (#4922).
  const [replacing, setReplacing] = useState(found);
  const foundRef = useRef(found);
  foundRef.current = found;
  // The import's own job is polled while the host prepares or commits it; its success stays set, for the effect below to act on once.
  const [importJob, setImportJob] = useWorkJob({
    poll: async (job) => {
      const next = await api.manuscriptImportState(job.id!);
      // A left import's review never comes back. `ready` until the host takes the commit up: the progress stays. Once it has been said
      // that nothing will be imported, the progress closes (below).
      if (next.phase !== 'ready' || !wasLeft(job.id!)) return next;
      return leftImport(job.id!) ? job : { ...job, phase: 'cancelled' };
    },
    pollingPhases: IMPORT_POLLED_PHASES,
    intervalMs: IMPORT_POLL_MS,
  });
  // The file dialog is the host's, and pressing again while it is open would open a second one.
  const choosing = usePendingAction();
  // Step 1 of the flow (the mock's "Choose your manuscript"): open from the choose button until a file is chosen or the narrator cancels.
  const [step1Open, setStep1Open] = useState(false);
  // Why the host refused a file dropped on step 1 (the host checks it and begins the import itself; the page never sees the path).
  const [dropRefusal, setDropRefusal] = useState<string>();
  const [importSelection, setImportSelection] = useState<ManuscriptImportSelection>({});
  // Which review groups the narrator opened or closed by hand. It lives here, above the review dialog, which is swapped for a progress
  // dialog while a Markdown heading level is read again, and is reset only when a new file is chosen (a group has its own default until then).
  const [groupOpen, setGroupOpen] = useState<ReviewGroupOpen>({});
  const [headingLevel, setHeadingLevel] = useState(1);
  const [, setDeclineCount] = useState(0);
  // The delivery profile is asked for on a first import of a project with none chosen, never on a replace (SNM-Q1). The host's profile
  // state is read when a review opens; `profileToSave` holds the choice from the commit until the import has succeeded.
  const [profiles, setProfiles] = useState<DeliveryProfilesState>();
  const [profileChoice, setProfileChoice] = useState(NEUTRAL_PROFILE);
  const profileToSave = useRef<string | null>(null);
  const asksProfile = !found && profiles !== undefined && profiles.projectChoice === null;
  const reviewing = importJob?.phase === 'ready';
  // General.close_import_when_done, an app setting (on by default): the finished import closes itself unless the narrator unchecks the box
  // in the review. The ref carries the answer to the success effect below, which runs after the review is gone.
  const [closeWhenDone, setCloseWhenDone] = useState(true);
  const closeWhenDoneRef = useRef(true);
  useEffect(() => {
    if (!reviewing) return;
    void api
      .settingsForScope('global')
      .then((tools) => {
        const field = tools.General?.find((candidate) => candidate.key === 'close_import_when_done');
        const on = (field?.effectiveValue ?? 'true') !== 'false';
        closeWhenDoneRef.current = on;
        setCloseWhenDone(on);
      })
      .catch(() => undefined);
  }, [api, reviewing]);
  const changeCloseWhenDone = (next: boolean) => {
    closeWhenDoneRef.current = next;
    setCloseWhenDone(next);
    // Retry writes the same value again (issue #2919).
    const save = (): void =>
      void api.saveSettings('General', 'global', { close_import_when_done: String(next) }).catch((error) =>
        notify(
          apiErrorMessage(error),
          'error',
          retryAction(() => closeWhenDoneRef.current === next && save()),
        ),
      );
    // A later change of the box has already saved its own value, so a stale Retry must not write the old one over it.
    save();
  };
  useEffect(() => {
    if (!reviewing || found) return;
    void api
      .deliveryProfiles()
      .then((state) => {
        setProfiles(state);
        // Starts on the Global default when the table lists it, else on none: always a value, so the review can be committed.
        setProfileChoice(PLATFORM_PROFILES.some((profile) => profile.id === state.globalDefault.id) ? state.globalDefault.id : NEUTRAL_PROFILE);
      })
      .catch(() => setProfiles(undefined));
  }, [api, reviewing, found]);
  const candidate = data.manuscriptCandidate;
  const offerCandidate = !found && candidate && !declinedCandidates.has(candidate.path) && !importJob && !leftImport();
  // The "Set up the credits" prompt: CreditsSetupState
  // is not part of Bootstrap, so it is read here, keyed on the same manuscript identity as the effect below - it is
  // re-read on first load, after an import commits (data.manuscript?.importedAt changes once refreshBootstrap runs) and
  // after Replace manuscript (a new documentId). Whether to show it (`needed`) is answered entirely by the host.
  const [creditsSetup, setCreditsSetup] = useState<CreditsSetupState>();
  // "Fill in" on the banner forces the dialog open even though `needed` is false (the narrator already said
  // "Not now" or "Don't ask", or only some tokens remain), independent of the auto-open condition below.
  const [fillingInCredits, setFillingInCredits] = useState(false);
  useEffect(() => {
    const read = () =>
      void api
        .creditsSetupState()
        .then(setCreditsSetup)
        .catch(() => setCreditsSetup(undefined));
    read();
    // A save that ends after its dialog was left changes what is missing (#4497).
    return onProjectDataChanged(read);
  }, [api, data.manuscript?.id, data.manuscript?.importedAt]);
  // The host finishes writing the manuscript before it reports success, so the shared application state is refreshed
  // exactly once, on that transition. The Story Bible is not built here: the narrator scans the manuscript or imports entries from its page.
  // The choice is saved once, after the import is written; a refusal is said in the host's words and never undoes the import.
  const saveProfile = useCallback(async () => {
    const id = profileToSave.current;
    profileToSave.current = null;
    // A platform the host has no profile for ("Other / none") leaves the project on the Global default.
    const profile = id === null ? undefined : profiles?.profiles.find((candidate) => candidate.id === id);
    if (!profile) return;
    try {
      await api.deliverySelectProfile('project', profile.id, profile.builtIn ? profile.version : '');
    } catch (error) {
      notify(`Manuscript imported. The delivery profile was not saved: ${apiErrorMessage(error)}`, 'error');
    }
  }, [api, notify, profiles]);
  useEffect(() => {
    if (importJob?.phase !== 'success') return;
    const refreshed = refreshBootstrap();
    void saveProfile();
    if (!closeWhenDoneRef.current) return;
    // Progress opened again from the choose button closes once the page has read the manuscript: that button is gone by then, so the
    // keyboard goes to the page, as after any import, and not to a button about to leave.
    const jobId = importJob.id;
    // Only this job's progress: the narrator may have closed it and chosen another file while the page was still reading.
    if (jobId && wasLeft(jobId)) void refreshed.finally(() => setImportJob((current) => (current?.id === jobId ? undefined : current)));
    else setImportJob(undefined);
  }, [importJob?.phase, importJob?.id, refreshBootstrap, saveProfile, setImportJob]);
  useEffect(() => {
    if (importJob?.phase === 'cancelled' && importJob.id && wasLeft(importJob.id)) setImportJob(undefined);
  }, [importJob?.phase, importJob?.id, setImportJob]);
  const beginImportPreview = async (jobId: string) => {
    forgetImport(jobId);
    setReplacing(foundRef.current);
    setHeadingLevel(1);
    setImportSelection({});
    setGroupOpen({});
    setImportJob({ id: jobId, kind: 'manuscript_import', phase: 'preparing', message: 'Preparing manuscript import…', percent: 0, logs: [], elapsed: 0 });
    try {
      setImportJob(await api.manuscriptImportPreview(jobId, { markdownHeadingLevel: 1 }));
    } catch (error) {
      const message = apiErrorMessage(error);
      setImportJob((current) => (current ? { ...current, phase: 'error', error: message, message } : current));
    }
  };
  // Another Markdown heading level means other sections, so the choices made for the old ones are dropped and the host reads the file again.
  const changeHeadingLevel = (level: number) => {
    setHeadingLevel(level);
    setImportSelection({});
    void api
      .manuscriptImportPreview(importJob!.id!, { markdownHeadingLevel: level })
      .then(setImportJob)
      .catch((error) => notify(error.message, 'error'));
  };
  // The offer's Import and the review's confirm each ask the host once (#3318): the dialog stays up until it answers, and a second press
  // would register the file again, or commit it twice.
  const acting = usePendingAction();
  // Its own action: the offer can be closed with this still out (#4913), and a review opened since must still take its presses.
  const offering = usePendingAction();
  const importUnderWay = useRef(false);
  importUnderWay.current = step1Open || importJob !== undefined;
  const importCandidate = (path: string) =>
    void offering.run('begin', async () => {
      try {
        const result = await api.manuscriptBeginImport(path);
        if (!result.selected || !result.jobId) return;
        // The offer was closed, and another import was started or finished since: this file's review does not take its place.
        if (declinedCandidates.has(path) && (importUnderWay.current || foundRef.current))
          return void api.manuscriptImportCancel(result.jobId).catch((error) => notify(describeApiError(error), 'error'));
        void beginImportPreview(result.jobId);
      } catch (error) {
        notify(describeApiError(error), 'error');
      }
    });
  // `confirmedReset` is what the review said before this press: a replacement it announced, or the answer to the question below.
  const commitImport = async (confirmedReset = replacing || Boolean(importJob?.requiresReset)) => {
    if (!importJob?.id) return;
    profileToSave.current = asksProfile ? profileChoice : null;
    const jobId = importJob.id;
    try {
      const selectedCharacterCandidateIds =
        importSelection.characterCandidateIds ?? importJob.preview?.characterCandidates?.map((candidate) => candidate.id) ?? [];
      // Returns at once: the job is 'committing' and polling shows its real
      // stages, or it is still 'ready' with requiresReset asking for a confirm.
      const answer = await api.manuscriptImportCommit(jobId, {
        confirmedReset,
        selection: {
          sectionKinds: importSelection.sectionKinds,
          characterCandidateIds: selectedCharacterCandidateIds,
          // The review's default and the rows set by hand, resolved: every section whose subtitle is turned off.
          subtitleOverrides: importJob.preview ? subtitleOverridesToCommit(importJob.preview, importSelection) : undefined,
        },
      });
      // The host found a manuscript the page did not know of. It is asked in a question of its own, and the review is left as it was, so
      // its button never turns into the confirmation under the keyboard (#4922).
      const unannounced = answer.phase === 'ready' && Boolean(answer.requiresReset) && !confirmedReset;
      // The narrator left before this answer: the review never comes back, and the app says the end when it comes.
      if (wasLeft(jobId)) {
        if (unannounced && takeLeftImport(jobId)) notify('The manuscript was not imported: this project already has a manuscript.', 'error');
        return;
      }
      setImportJob(unannounced ? { ...answer, requiresReset: false } : answer);
      if (unannounced) void askReset();
    } catch (error) {
      const message = apiErrorMessage(error);
      if (wasLeft(jobId)) {
        if (takeLeftImport(jobId)) notify(`The manuscript was not imported: ${message}`, 'error');
        return;
      }
      setImportJob((current) => (current ? { ...current, phase: 'error', error: message, message } : current));
    }
  };
  const committing = acting.isPending('commit') && reviewing;
  const overdue = useSaidLate(committing, importJob?.id ?? '', OVERDUE_MS);
  // Closes the review without cancelling anything: the host is writing, or may yet.
  const leave = () => {
    const jobId = importJob?.id;
    if (!jobId) return;
    leaveImport({ jobId, onImported: () => void saveProfile(), closeWhenDone: closeWhenDoneRef.current });
    setImportJob(undefined);
    // It may have ended while its own answer was still out: that is said now.
    const done = endedImport(jobId);
    if (!done || !takeLeftImport(jobId)) return;
    if (done.outcome === 'success') void saveProfile();
    void refreshBootstrap();
    notify(done.message, done.outcome === 'error' ? 'error' : 'info');
  };
  // The choose button and the jump menu: step 1, or the progress of an import left running, so that no second one starts.
  const open = () => {
    const running = leftImport();
    if (!running) return setStep1Open(true);
    closeWhenDoneRef.current = running.closeWhenDone;
    setImportJob({ id: running.jobId, kind: 'manuscript_import', phase: 'committing', message: 'Importing manuscript…', percent: 0, logs: [], elapsed: 0 });
  };
  // The question goes with its review: when the page leaves or another file is chosen it is answered No.
  const question = useRef<AbortController>(undefined);
  // A page that left while the first commit was still out raises no question at all.
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  useEffect(() => () => question.current?.abort(), [importJob?.id]);
  const askReset = async () => {
    if (!onPage.current) return;
    question.current?.abort();
    question.current = new AbortController();
    const { signal } = question.current;
    const reset = await overlay.confirm(
      {
        title: 'Replace the manuscript?',
        body: RESET_QUESTION,
        confirmLabel: 'Replace and reset',
        confirmVariant: 'danger',
        cancelLabel: 'Keep the current manuscript',
        safeDefault: true,
        ignoreEnterAfterMs: RESET_IGNORES_ENTER_MS,
      },
      signal,
    );
    if (reset && !signal.aborted) await acting.run('commit', () => commitImport(true));
  };
  // The host's file chooser, from step 1's "Choose a file…". Pressing again while it is open would open a second one.
  const chooseFile = () =>
    void choosing.run('choose', async () => {
      try {
        const result = await api.selectManuscript();
        if (result.selected && result.jobId) {
          setStep1Open(false);
          setImportSelection({});
          void beginImportPreview(result.jobId);
        } else notify('No manuscript selected');
      } catch (error) {
        notify(describeApiError(error), 'error');
      }
    });
  // A file dropped on step 1. The host reads a manuscript from a path, and a browser's File carries none, so a drop that has no path says
  // so and points at the button (docs/architecture/import-review.md, "Deviations from the mock").
  useEffect(() => {
    if (!step1Open) return undefined;
    setDropRefusal(undefined);
    return api.subscribeManuscriptDropped((event) => {
      if ('message' in event) return setDropRefusal(event.message);
      setStep1Open(false);
      setImportSelection({});
      void beginImportPreview(event.jobId);
    });
    // beginImportPreview is a fresh closure each render; the subscription only needs to follow the dialog opening and closing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, step1Open]);
  const dropFile = (file: DroppedManuscript): string | undefined => {
    if (!file.path) return `This window cannot read where "${file.name}" is. Use Choose a file… instead.`;
    setStep1Open(false);
    void api
      .manuscriptBeginImport(file.path)
      .then((result) => (result.selected && result.jobId ? beginImportPreview(result.jobId) : undefined))
      .catch((error) => notify(describeApiError(error), 'error'));
    return undefined;
  };
  // Replacing clears what the narrator has built on the manuscript, so the button says so before anything opens: the
  // mock's danger "Replace manuscript…" (Settings, its one place), with the ellipsis of a control that asks before it acts.
  const button = (
    <Button variant={found ? 'danger' : 'primary'} onClick={open}>
      {found ? 'Replace manuscript…' : 'Import manuscript'}
    </Button>
  );
  const chooseButton = found ? <TooltipTarget text="Replacing clears everything made from the current manuscript">{button}</TooltipTarget> : button;
  // Drops the host's job for the file under review and closes the review; Back follows it with step 1.
  const cancelImport = () => {
    if (!importJob?.id) return;
    void api
      .manuscriptImportCancel(importJob.id)
      .then(() => setImportJob(undefined))
      .catch((error) => notify(error.message, 'error'));
  };
  const dialogs = (
    <>
      {step1Open && !importJob && (
        <ImportChooseDialog
          replacing={found}
          importedOn={data.manuscript?.importedAt ? calendarDay(data.manuscript.importedAt) : undefined}
          choosing={choosing.isPending('choose')}
          onChoose={chooseFile}
          onDrop={dropFile}
          hostProblem={dropRefusal}
          cancel={() => setStep1Open(false)}
        />
      )}
      {offerCandidate && (
        <ConfirmDialog
          title="Import manuscript?"
          body={`Found ${candidate.name} in this project folder. Import it now? You can also choose a different file with the import button.`}
          confirmLabel="Import"
          pending={offering.isPending('begin')}
          confirm={() => importCandidate(candidate.path)}
          cancel={() => {
            declinedCandidates.add(candidate.path);
            setDeclineCount((count) => count + 1);
          }}
        />
      )}
      {importJob?.phase === 'ready' && importJob.preview && (
        // Step 2 of 2: one secondary action (Back drops the job and returns to step 1) and the confirm, which writes the manuscript.
        // The Close button in the header drops the job too, so there is no separate Cancel. An alertdialog, as every confirm: Escape cancels, a press on the backdrop does nothing.
        <Dialog
          title={`Import ${importJob.preview.sourceName} · step 2 of 2`}
          size="wide"
          variant="alert"
          dismissOnOutsidePress={false}
          onClose={overdue ? leave : cancelImport}
          closeHeld={committing && !overdue ? STARTED_HINT : ''}
          description={importDescription(replacing || Boolean(importJob.requiresReset))}
          actions={
            <>
              <Button
                variant="secondary"
                disabledReason={committing ? STARTED_HINT : ''}
                onClick={() => {
                  cancelImport();
                  setStep1Open(true);
                }}
              >
                Back
              </Button>
              <Checkbox checked={closeWhenDone} onChange={changeCloseWhenDone}>
                Close when the import finishes
              </Checkbox>
              <Button
                variant={replacing || importJob.requiresReset ? 'danger' : 'primary'}
                pending={acting.isPending('commit')}
                onClick={() => void acting.run('commit', () => commitImport())}
              >
                {replacing || importJob.requiresReset ? 'Replace and reset' : 'Import'}
              </Button>
              {/* Always there, so that it is announced when the words arrive; it takes no room until then. Drawn above the buttons, and
                  last in the row's order so that Back stays the row's first. */}
              <p role="status" className={overdue ? 'order-first basis-full text-sm text-[var(--text-muted)]' : 'sr-only'}>
                {overdue ? OVERDUE_LINE : ''}
              </p>
            </>
          }
        >
          <ImportReview
            preview={importJob.preview}
            selection={importSelection}
            onSelectionChange={setImportSelection}
            headingLevel={headingLevel}
            onHeadingLevelChange={changeHeadingLevel}
            groupOpen={groupOpen}
            onGroupOpenChange={(group: ReviewGroupKey, open: boolean) => setGroupOpen((current) => ({ ...current, [group]: open }))}
            deliveryProfile={asksProfile ? { value: profileChoice, onChange: setProfileChoice } : undefined}
          />
        </Dialog>
      )}
      {importJob && importJob.phase !== 'ready' && (
        <WorkDialog
          title="Import manuscript"
          job={importJob}
          cancel={
            importJob.phase === 'preparing'
              ? () =>
                  void api
                    .manuscriptImportCancel(importJob.id!)
                    .then(() => setImportJob(undefined))
                    .catch((error) => notify(describeApiError(error), 'error'))
              : undefined
          }
          close={() => setImportJob(undefined)}
          // The progress of a left import, opened again, can be left again: the app says how it ends.
          background={importJob.id && leftImport(importJob.id) ? () => setImportJob(undefined) : undefined}
        />
      )}
      {/* The manuscript offer comes first and the credits prompt follows the import: held
          back while that offer or an import is on screen, so the two dialogs never stack. */}
      {!offerCandidate && !importJob && creditsSetup && (creditsSetup.needed || fillingInCredits) && (
        <CreditsSetupDialog
          state={creditsSetup}
          notify={notify}
          onDone={(next) => {
            setCreditsSetup(next);
            setFillingInCredits(false);
          }}
          onMoreFields={() => go('/settings#credits')}
        />
      )}
    </>
  );
  const creditsBanner = (
    <>
      {/* The way back: shown whenever the host says tokens are still unresolved and the narrator has not
          said "Don't ask" - never while the dialog above is already open, auto or by hand. */}
      {!offerCandidate && !importJob && creditsSetup?.banner && !creditsSetup.needed && !fillingInCredits && (
        <CreditsSetupBanner state={creditsSetup} notify={notify} onDone={setCreditsSetup} onFillIn={() => setFillingInCredits(true)} />
      )}
    </>
  );
  return { chooseButton, dialogs, creditsBanner, open, busy: step1Open || importJob !== undefined };
}
