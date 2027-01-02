import { startingDetail, startingStatement, startingTitle } from '../../../daw/dawSession';
import { useReadAgain } from '../../layout/useReadAgain';
import { isolatedIfRtl } from '../../../visibleText';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ChoosableDaw, DawChoice, DawChoiceOption } from '../../../api/contracts/daw';
import { apiErrorMessage, describeApiError } from '../../../api/errorMessage';
import { useDawSession } from '../../../daw/useDawSession';
import { useProjectDawChoiceState } from '../data/useProjectDaw';
import { usePort } from '../../../ports/usePort';
import { startDaw } from '../../connection/startDaw';
import { Button } from '../../primitives/Button';
import { ConfirmDialog } from '../../primitives/ConfirmDialog';
import { InsetCard } from '../../primitives/InsetCard';
import { RadioGroup, type RadioOption } from '../../primitives/RadioGroup';
import { StatusBadge, type StatusTone } from '../../primitives/StatusBadge';
import { useSecondsSince } from '../../layout/CheckLine';
import { engineChangeStarted } from '../data/engineSignal';
import { AudacityLinkCard } from '../../engine/AudacityLinkCard';
import { useAudacityLink } from '../../engine/useAudacityLink';
import { HelpButton } from '../../primitives/HelpButton';
import { useFocusWhatCameIn } from '../../../hooks/useFocusWhatCameIn';
import { keepFocusOnRemoval } from '../../layout/keepFocusOnRemoval';
import { UnreadLine } from '../../layout/UnreadLine';
import { overlay } from '../../../overlay/overlayService';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { useSettingsHost } from '../row/SettingsHost';

const TEST_TOPIC = 'daw-connection-test';
const ACTION_TOPIC = 'daw-choice-action';
const NOT_CHANGED = 'The recording choice was not changed';

/** What the "?" under a radio that cannot record yet says: the press still switches the project. */
const choosingHelp = (daw: string) => `${daw} cannot record yet, but choosing it still switches this project to ${daw} and shows its connection card.`;

/** One engine's honest state under its radio: not found on this computer, or why it cannot record now, in the host's sentence. `carded`: the
 * connection card below says this engine's state, so no second line comes and goes under the radio as the DAW drops and answers (#4060). */
function optionDescription(option: DawChoiceOption, carded: boolean): ReactNode {
  const lines: ReactNode[] = [];
  if (option.installed === false) {
    lines.push(
      <span key="installed">
        {option.daw === 'Audacity'
          ? 'Audacity 3 was not found on this computer. Install it to record with it. '
          : `${option.daw} was not found on this computer. Install it, or set where it is under Advanced, in the REAPER program setting below. `}
      </span>,
    );
  }
  const { record } = option;
  if (!record.available && !carded && record.message) lines.push(<span key="record">{record.message}</span>);
  // The radio still switches the project (the link card and the other tools are behind it): a "?" says so, so the line is not instruction prose and does not go stale once chosen (#3339).
  if (!record.available && record.level === 'not_yet_available')
    lines.push(
      <span key="still" className="ml-1">
        <HelpButton label={`About choosing ${option.daw}`}>{choosingHelp(option.daw)}</HelpButton>
      </span>,
    );
  return lines.length > 0 ? <>{lines}</> : undefined;
}

/** Whether the project records into a DAW whose project file is linked: then the built-in recorder is a last resort, behind a confirm. */
function dawLinked(choice: DawChoice): boolean {
  return choice.daw !== 'Built-in' && choice.daw !== 'none' && choice.state !== 'not_linked' && (choice.daw !== 'REAPER' || choice.linkedFile !== null);
}

function optionsFor(choice: DawChoice, disabled: boolean): RadioOption<ChoosableDaw>[] {
  const linked = dawLinked(choice);
  return choice.options.map((option) => {
    const lastResort = linked && option.daw === 'Built-in';
    const carded = option.daw === choice.daw && option.daw === 'REAPER' && choice.state !== 'not_linked';
    const detail = optionDescription(option, carded);
    return {
      value: option.daw,
      label: option.daw === 'Built-in' ? 'Built-in recorder. Recordings live in the app.' : `${option.daw}. Recordings live in the DAW.`,
      description: (detail || lastResort) && (
        <span className="text-[0.8125rem]">
          {lastResort && (
            <HelpButton label="About the built-in recorder">{`Only if ${choice.daw} cannot be used at all: takes already in ${choice.daw} stay there and this app stops reading them.`}</HelpButton>
          )}
          {detail}
        </span>
      ),
      disabled,
    };
  });
}

/** `detail` is the card's visible line. `help` is the state's explanation, behind the "?": a DAW that drops or answers keeps the card's height (#4060). */
type Status = { tone: StatusTone; title: string; detail: string; help?: string };

/** What the connection card says, from the host's state for the project's engine. `undefined`: nothing to show (no engine, or none
 * chosen yet). A DAW short of connected is the app's to connect: the card says what the app is doing, never steps for the narrator,
 * and never offers another recorder. */
function statusOf(choice: DawChoice, opts: { projectMatches?: boolean; startedFor?: number }): Status | undefined {
  const { daw, state, foundFiles } = choice;
  if (state === 'app') return { tone: 'neutral', title: 'Built-in recorder', detail: 'Recording happens in the app. Nothing to connect.' };
  if (state === 'none') return undefined;
  const linkedFile = daw === 'REAPER' ? choice.linkedFile : null;
  const installed = choice.options.find((option) => option.daw === daw)?.installed;
  if (installed === false)
    return { tone: 'warning', title: 'Not found', detail: `${daw} was not found on this computer. Install it, and this app connects to it.` };
  if (state === 'connected') {
    const mismatch = daw === 'REAPER' && opts.projectMatches === false ? ' Its open project does not match the one linked here.' : '';
    return {
      tone: 'success',
      title: `${daw} linked`,
      detail: `${linkedFile ? `Linked to ${linkedFile}.` : ''}${mismatch}`.trim(),
      help: `${daw} is open and answering. Record goes through ${daw}.`,
    };
  }
  if (state === 'not_linked') {
    return {
      tone: 'warning',
      title: `${daw} not linked`,
      detail:
        foundFiles.length === 1
          ? `${foundFiles[0]} is in the project folder.`
          : foundFiles.length > 1
            ? `${foundFiles.length} ${daw} project files are in the project folder. Choose the one this project records into.`
            : `No ${daw} project file is in the project folder yet. Save one there from ${daw}, then link it.`,
    };
  }
  const linked = linkedFile ? `Linked to ${linkedFile}.` : '';
  if (state === 'starting') {
    const since = opts.startedFor === undefined ? '' : ` Opened ${opts.startedFor} s ago.`;
    return {
      tone: 'neutral',
      title: startingTitle(daw),
      detail: linked,
      help: `${startingDetail(daw)}${since}`,
    };
  }
  const off = choice.launcherAutoStart ? '' : ` "Start the launcher script with REAPER" is off below, so ${daw} does not connect until it is on.`;
  if (state === 'linked') return { tone: 'neutral', title: 'Not running', detail: linked, help: `${daw} is not running. Start it here and it connects.${off}` };
  return { tone: 'warning', title: 'Not answering', detail: linked, help: `${daw} is not answering. Start it here and it connects.${off}` };
}

/**
 * The body of "Record with": the project's engine as radios (REAPER, Audacity, the built-in recorder), each with its honest state, and a
 * connection card with the one action that moves the project on (link the .rpp found in the folder, choose a file, start the DAW) and
 * Test connection, which reads the host again. The host refuses a choice with its own sentence; the choice stays where it was. A DAW that is
 * not running stays chosen.
 */
export function EngineBody() {
  const dawChoice = usePort('dawChoice');
  const session = useDawSession();
  const project = usePort('project');
  const system = usePort('system');
  const catalog = usePort('dawCatalog');
  const { data, notify, onLinkDawFile } = useSettingsHost();
  const audacity = useAudacityLink();
  // The one holder of the project's choice (the header chip's and the Booth's too): this card reads it, asks it again, and shows why a read failed.
  const { choice, error: readError, reread: read } = useProjectDawChoiceState();
  useReadAgain(Boolean(readError), read, { name: 'how this project records' });
  // The app's bridge in REAPER, as the host reports it: installed and started by REAPER itself is the usual state (the "?" on Record with says so), and only a problem is told.
  const bridgeProblem = choice?.daw === 'REAPER' ? (choice.bridge?.problem ?? '') : '';
  const sayBridge = useErrorToast(bridgeProblem);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [confirmBuiltIn, setConfirmBuiltIn] = useState(false);
  const [testing, setTesting] = useState(false);
  // The project file the last test was about: its result goes once another is linked.
  const testedFile = useRef<string | null>(undefined);
  const dismissTest = useCallback(() => {
    testedFile.current = undefined;
    overlay.dismissTopic(TEST_TOPIC);
  }, []);
  const shownFile = choice?.daw === 'REAPER' ? choice.linkedFile : null;
  useEffect(() => {
    if (testedFile.current !== undefined && testedFile.current !== shownFile) dismissTest();
  }, [shownFile, dismissTest]);
  // A test answered after the card left raises no result there: the one already shown goes with it.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      dismissTest();
    };
  }, [dismissTest]);
  const startedAt = choice?.starting ? Date.parse(choice.starting.since) : undefined;
  const startedFor = useSecondsSince(startedAt !== undefined && Number.isFinite(startedAt) ? startedAt : undefined);

  // The holder reads on mount, on a capability change, an attach and a Record-with change; the link of the project file moving is this card's own cause.
  useEffect(() => {
    void read();
  }, [read, data.dawFileLinked]);

  /** `refusal`: what did not happen, said before the host's sentence. */
  const act = useCallback(
    async (call: () => Promise<DawChoice>, refusal: string) => {
      setBusy(true);
      try {
        const announce = engineChangeStarted();
        announce(await call());
        overlay.dismissTopic(ACTION_TOPIC);
        dismissTest();
      } catch (failure) {
        // Raised here and not by the card, so a refusal that lands after the narrator left is still told.
        overlay.toast(`${refusal}: ${apiErrorMessage(failure)}`, { tone: 'error', topic: ACTION_TOPIC });
      } finally {
        setBusy(false);
      }
    },
    [dismissTest],
  );

  const [linking, setLinking] = useState(false);
  // Link goes once the file is linked: the keyboard goes to the first button of the row, which is Start.
  const actions = useRef<HTMLDivElement>(null);
  const cameIn = useFocusWhatCameIn(actions, busy ? undefined : choice?.daw === 'REAPER' && choice.linkedFile !== null ? 'linked' : 'unlinked');
  const linkFound = async (pressed: Element) => {
    cameIn.ask('linked', pressed);
    setLinking(true);
    await act(() => dawChoice.dawLinkFound(), 'The project file was not linked');
    setLinking(false);
  };

  const start = async () => {
    setStarting(true);
    const started = await startDaw({ project, system }, choice?.daw ?? 'none');
    if (started.ok) notify(`Started ${choice?.daw ?? 'the DAW'} (${isolatedIfRtl(started.path, 'ltr')}).`);
    else notify(`${choice?.daw ?? 'The DAW'} was not started: ${started.message}`, 'error');
    setStarting(false);
  };

  const check = async () => {
    // The button stays focusable while busy, so a second press is ignored here.
    if (testing) return;
    setTesting(true);
    dismissTest();
    const began = performance.now();
    // The one check route: the report is read again for every screen, and the header's facts follow it.
    void session.checkConnection();
    const next = await read();
    setTesting(false);
    // The same bridge trouble as before changes nothing for the toasts to see, so the press says it again. A failed read says so on its line.
    sayBridge();
    if (!next || gone.current) return;
    overlay.dismissTopic(ACTION_TOPIC);
    testedFile.current = next.daw === 'REAPER' ? next.linkedFile : null;
    // A toast, so what the test found moves nothing under the press.
    if (next.state === 'connected') overlay.toast(`Connected. Answered in ${Math.max(1, Math.round(performance.now() - began))} ms.`, { topic: TEST_TOPIC });
    else overlay.toast(`No answer from ${next.daw}.`, { tone: 'error', topic: TEST_TOPIC });
  };

  const getIt = async () => {
    try {
      const entries = await catalog.dawCatalogList();
      const entry = entries.find((candidate) => candidate.name === choice?.daw) ?? entries[0];
      if (entry) await catalog.dawCatalogOpenDownloadPage(entry.id);
    } catch (failure) {
      notify(`The download page did not open: ${describeApiError(failure)}`, 'error');
    }
  };

  if (!choice) {
    return <UnreadLine failed={Boolean(readError)} reading="Reading how this project records…" unread="No recording choice to show." retry={read} />;
  }

  const { daw, state, foundFiles } = choice;
  const linkedFile = daw === 'REAPER' ? choice.linkedFile : null;
  const overridden = choice.source === 'launch' && choice.chosen !== null && choice.chosen !== daw;
  const status = statusOf(choice, {
    projectMatches: data.dawReachable ? data.dawProjectMatches : undefined,
    startedFor: choice.starting ? (startedFor ?? undefined) : undefined,
  });
  const notInstalled = choice.options.find((option) => option.daw === daw)?.installed === false;
  const linkable = state === 'not_linked' || linkedFile !== null;
  const choose = (next: ChoosableDaw) => {
    if (next === 'Built-in' && next !== daw && dawLinked(choice)) setConfirmBuiltIn(true);
    else void act(() => dawChoice.dawChoose(next), NOT_CHANGED);
  };

  return (
    <div className="flex w-full min-w-0 flex-col gap-3">
      {!choice.hasProject && <p className="text-[0.8125rem] text-[var(--text-muted)]">Open a project to choose how it records.</p>}
      <RadioGroup<ChoosableDaw>
        label="Record with"
        value={daw === 'none' ? ('' as ChoosableDaw) : daw}
        onChange={choose}
        options={optionsFor(choice, busy || !choice.hasProject)}
      />
      {overridden && (
        <p className="text-[0.8125rem] text-[var(--text-muted)]">
          This window was opened from {daw}, so it records with {daw} until the app is opened another way. The choice saved for this project is {choice.chosen}.
        </p>
      )}
      {daw === 'Audacity' && state !== 'app' && <AudacityLinkCard view={audacity} notify={notify} />}
      {daw !== 'Audacity' && status && (
        // The card is on the card surface with a border, so a neutral badge's own fill shows (alignment audit XSE2-7). Its buttons are one row in
        // one order, the step that moves the project on first and Test connection last (XSE2-6).
        <InsetCard role="group" aria-label="Connection" data-daw-status={state} className="flex flex-col items-start gap-2 text-[0.8125rem]">
          <span className="flex min-h-6 flex-wrap items-center gap-2">
            <StatusBadge tone={status.tone} label={status.title} />
            {status.help && <HelpButton label="About this connection">{status.help}</HelpButton>}
            {bridgeProblem && (
              <span data-bridge="problem" className="inline-flex items-center gap-2">
                <StatusBadge tone="warning" label="Bridge problem" />
                <HelpButton label="What is wrong with the bridge">{bridgeProblem}</HelpButton>
              </span>
            )}
          </span>
          {status.detail && <span className="max-w-[60ch] text-[var(--text-muted)]">{status.detail}</span>}
          <div ref={actions} className="flex flex-wrap items-center gap-2">
            {!notInstalled && state === 'not_linked' && foundFiles.length === 1 && (
              <Button
                ref={keepFocusOnRemoval}
                variant="primary"
                size="sm"
                pending={linking}
                disabled={busy}
                onClick={(event) => void linkFound(event.currentTarget)}
              >
                Link {foundFiles[0]}
              </Button>
            )}
            {/* Always in the row once a file is linked, so a DAW dropping or answering adds no button and wraps no row (#4060). */}
            {!notInstalled && linkedFile !== null && (
              <Button
                ref={keepFocusOnRemoval}
                variant="secondary"
                size="sm"
                pending={starting}
                disabled={busy}
                disabledReason={state === 'connected' ? `${daw} is already running.` : state === 'starting' ? startingStatement(daw) : ''}
                onClick={() => void start()}
              >
                {`Start ${daw}`}
              </Button>
            )}
            {notInstalled && daw === 'REAPER' && (
              <Button variant="secondary" size="sm" onClick={() => void getIt()}>
                Get REAPER
              </Button>
            )}
            {!notInstalled && linkable && (
              <Button variant="secondary" size="sm" disabled={busy} onClick={onLinkDawFile}>
                {linkedFile ? 'Change linked file' : 'Choose a project file'}
              </Button>
            )}
            {/* Busy without a spinner: one would widen the button, and can wrap it onto another line under the pointer. */}
            {state !== 'app' && (
              <Button variant="secondary" size="sm" aria-busy={testing || undefined} aria-disabled={testing || undefined} onClick={() => void check()}>
                {notInstalled ? 'Check again' : 'Test connection'}
              </Button>
            )}
          </div>
        </InsetCard>
      )}
      {confirmBuiltIn && (
        <ConfirmDialog
          title={`Stop recording with ${daw}?`}
          body={
            <>
              <p>
                New takes would be recorded by this app and kept in the project’s own folder, not in {daw}
                {linkedFile ? ` (${linkedFile})` : ''}.
              </p>
              <p className="mt-2">
                Takes already recorded in {daw} stay in {daw}, but the Booth, Editing and Proof stop reading them, and nothing from {daw} reaches the app while
                the built-in recorder is chosen. The link to {daw} is kept: choosing {daw} again brings those takes back.
              </p>
              <p className="mt-2">Use this only when {daw} cannot be used at all.</p>
            </>
          }
          confirmLabel="Switch to the built-in recorder"
          confirmVariant="danger"
          cancelLabel={`Keep ${daw}`}
          focusCancel
          confirm={() => {
            setConfirmBuiltIn(false);
            void act(() => dawChoice.dawChoose('Built-in'), NOT_CHANGED);
          }}
          cancel={() => setConfirmBuiltIn(false)}
        />
      )}
    </div>
  );
}
