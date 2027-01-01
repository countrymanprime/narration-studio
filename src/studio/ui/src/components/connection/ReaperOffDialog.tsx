import { startingDetail, startingTitle } from '../../daw/dawSession';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { apiErrorMessage } from '../../api/errorMessage';
import type { DawCapabilities, DawChoice, DawKind } from '../../api/contracts/daw';
import { useDawState } from '../../daw/useDawSession';
import { OPEN_LAYER_SELECTOR } from '../../overlay/overlayService';
import { useProjectDawChoiceState } from '../settings/data/useProjectDaw';
import { capitalised, connectSentence, recorderName } from '../../studio/dawNames';
import { isolatedIfRtl } from '../../visibleText';
import { useSecondsSince } from '../layout/CheckLine';
import { ResolveShell } from './ResolveShell';
import { useLinkDawFile } from './linkDawFile';
import { dawPressOrigin } from './useDawToast';
import { useReaperLaunch } from './useReaperLaunch';

/** What the host knows about the project's DAW beyond "not answering": closed, open with no bridge, or answered once and went quiet. */
const noProjectFile = (name: string) =>
  `No ${name === 'the DAW' ? 'DAW' : name} project file is linked to this project yet, so it cannot be started from here.`;

function choiceSentence(choice: DawChoice | undefined, name: string): string | null {
  switch (choice?.state) {
    case 'linked':
      return `The project is linked, but ${name} has not connected: it is closed, or its bridge has not started yet.`;
    case 'starting':
      return startingDetail(name);
    case 'not_running':
      return `${name} connected before and has stopped answering.`;
    case 'not_linked':
      return noProjectFile(name);
    default:
      return null;
  }
}

/**
 * Where the dialog hands focus back: where the keyboard was at the press that opened it, else, when its opener (often the toast's Show details) is gone. Into a layer still open under it first (the Audio engine panel the narrator
 * pressed Show details over: qa-breaker B3 on #4186, focus went behind the panel's scrim and Escape no longer closed it), its first control; else the header's engine chip;
 * the Booth has no app header, so there it is the page: the narrator never went to Record (#4339).
 */
function dawDialogReturn(): HTMLElement | null {
  const pressed = dawPressOrigin();
  if (pressed) return pressed;
  const active = document.activeElement;
  const under = [...document.querySelectorAll<HTMLElement>(OPEN_LAYER_SELECTOR)].filter(
    (layer) => !layer.contains(active) && !layer.matches('[data-ending-style], [data-closed]') && layer.getClientRects().length > 0,
  );
  const layer = under.at(-1);
  const inside = layer?.querySelector<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])');
  if (inside) return inside;
  return document.querySelector<HTMLElement>('[data-engine-chip] button');
}

export type ReaperOffDialogProps = {
  daw: DawKind;
  /** The host's own sentence for why the DAW is off (the record capability's message, or "<DAW> is not running."). Shown only where Start cannot answer it. */
  sentence: string;
  /** `sentence` says something Start does not (the DAW turned the project away), so it stays. */
  keepSentence?: boolean;
  /** What still works while it is off, said once. */
  stillWorks: string;
  /** When the DAW was last asked (ms since the epoch); null before the first read. */
  checkedAt: number | null;
  /** When the DAW last answered; null when it has not since the app opened. */
  heardAt?: number | null;
  /** The last read failed, so the dialog says it cannot tell instead of giving the last answer as fact. */
  readFailed?: boolean;
  /** The visible Check again: a fresh read now. */
  onCheckAgain: () => Promise<unknown> | void;
  /** Each capabilities read made while waiting for a started DAW, so the page's picture follows. */
  onCaps?: (caps: DawCapabilities) => void;
  /** What the DAW is called when `daw` does not say (a launch with no DAW: the Booth words REAPER from its connect guide). */
  name?: string;
  /** What the dialog waits for: the DAW to `answer` (it went quiet) or to `connect` (its bridge was never up). */
  waitingFor?: 'answer' | 'connect';
  /** The primary action's label; the default names the DAW. */
  startLabel?: string;
  /** Whether the project's DAW file is linked, when the page knows it; absent, the host's choice (`dawChoice`) says. Start is off while it is not. */
  linked?: boolean;
  /** The host started the DAW (`DawLaunch` answered) with this executable path. */
  onLaunched?: (path: string) => void;
  /** How long the dialog waits for the DAW to answer after Start before it says it has not (stories and tests shorten it). */
  waitMs?: number;
  /** The app is still connecting to the DAW on its own (the connecting label of `useDawConnecting`, which the toast says too): the title says that, not that it is not connected (walkthrough B6 on #4186). */
  connectingTitle?: string;
  /** The way out the header X takes. */
  onClose: () => void;
  /** More for the body: the Booth's connect steps. */
  children?: ReactNode;
};

/**
 * Variant 1 of the resolve dialog: the DAW is not connected. It says in the host's words what is wrong, what still works and when it last
 * looked, and offers Start <DAW> (the host's launcher) with a Check again. The page closes it by no longer drawing it once the DAW answers.
 */
export function ReaperOffDialog({
  daw,
  sentence,
  keepSentence,
  stillWorks,
  checkedAt,
  heardAt,
  readFailed,
  onCheckAgain,
  onCaps,
  name: nameOverride,
  waitingFor = 'answer',
  startLabel,
  linked,
  onLaunched,
  waitMs,
  connectingTitle,
  onClose,
  children,
}: ReaperOffDialogProps) {
  const name = nameOverride ?? recorderName(daw);
  // The session's reading (the "starting" episode of a DAW that is not answering) is what the toast and the page say, so it is what the dialog says first;
  // otherwise the project's choice from the one holder, which is read again with every check, so "linked" turns into "connected" at once.
  const sessionChoice = useDawState((state) => state.choice);
  const { choice: heldChoice, error: choiceError, reread } = useProjectDawChoiceState();
  // A held choice whose last re-read failed may be a step behind, so the host's own sentence from the capability report stands instead (the gate below keeps what the held choice said).
  const choice: DawChoice | undefined = sessionChoice ?? (choiceError ? undefined : heldChoice);
  useEffect(() => {
    void reread();
  }, [reread, checkedAt]);
  const launch = useReaperLaunch({ daw, name, onCaps, onLaunched, waitMs });
  const [checking, setChecking] = useState(false);
  // "Link project file…" is the app's one link action (the same one the engine panel and Settings press); the dialog follows it with a check, so the page
  // and every other page that draws this dialog read the new link without a reload.
  const linkFile = useLinkDawFile();
  const [linking, setLinking] = useState(false);
  const [linkProblem, setLinkProblem] = useState('');
  const problemRef = useRef<HTMLParagraphElement>(null);
  // In a small window the dialog body scrolls and the sentence lands under the fold: bring it into view when it appears.
  useEffect(() => {
    if (linkProblem) problemRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [linkProblem]);
  const checkedFor = useSecondsSince(checkedAt);
  const heardFor = useSecondsSince(heardAt);
  // The held choice is dropped for its sentence only; that no project file is linked is a gate (Start stays off, Link project file stays primary) and is not forgotten with it.
  const gate = sessionChoice ?? heldChoice;
  const unlinked = linked === undefined ? gate?.state === 'not_linked' : !linked;
  const detail = choiceSentence(choice, name);
  const starting = choice?.state === 'starting';
  // With Start REAPER below, the narrator is not sent to open it by hand (#5053). Audacity keeps its sentence, which holds setup steps Start does not do.
  const why =
    unlinked || keepSentence || daw !== 'REAPER'
      ? sentence
      : `${isolatedIfRtl(capitalised(name))} is not running or not connected. Start it here; the app connects by itself.`;

  const check = () => {
    setChecking(true);
    void Promise.resolve(onCheckAgain()).finally(() => setChecking(false));
  };
  const link = () => {
    setLinking(true);
    setLinkProblem('');
    void linkFile()
      .then((outcome) => {
        if (outcome.kind === 'linked') check();
        else if (outcome.kind === 'refused') setLinkProblem(outcome.message);
        else if (outcome.kind === 'busy') setLinkProblem('The app is already choosing a project file. Finish or cancel that picker first.');
        else if (outcome.kind === 'failed') setLinkProblem(`The project file could not be linked: ${apiErrorMessage(outcome.error)}`);
      })
      .finally(() => setLinking(false));
  };
  const busy = launch.state.phase === 'starting' || launch.state.phase === 'waiting';
  const start = {
    label: launch.state.phase === 'waiting' ? 'Connecting…' : (startLabel ?? `Start ${name}`),
    onPress: launch.start,
    // The host is already starting the DAW: a second press would be a second launch, so Start waits with it (#3668).
    pending: busy || starting,
    disabled: unlinked,
    // Said on the button too, not only in the sentence above it: the sentence may be gone (a re-read failed) and a button that does nothing explains itself.
    disabledReason: noProjectFile(name),
  };
  const last = checkedFor === null ? 'Not checked yet.' : `Last checked ${checkedFor} s ago.`;
  const heard = heardFor === null ? '' : ` Last heard ${heardFor} s ago.`;

  return (
    <ResolveShell
      // While the host is starting the DAW the dialog says so and does not tell the narrator to open it: that is what the app is doing (#3668).
      title={starting ? startingTitle(name) : (connectingTitle ?? connectSentence(name, 'title'))}
      description={starting ? (detail ?? sentence) : why}
      onClose={onClose}
      // What opened it is often a toast, gone by the time it closes: focus goes to the header's engine chip, the one place that always says the DAW's state.
      returnFocus={dawDialogReturn}
      primary={unlinked ? { label: 'Link project file…', onPress: link, pending: linking } : start}
      extra={unlinked ? start : undefined}
      secondary={{ label: 'Check again', onPress: check, pending: checking }}
    >
      {!starting && detail && <p>{detail}</p>}
      {/* The host's own account of a start that went nowhere: REAPER was opened but its bridge never answered. */}
      {choice?.bridge?.problem && <p>{choice.bridge.problem}</p>}
      <p className="text-[var(--text-muted)]">{stillWorks}</p>
      {linkProblem && (
        <p ref={problemRef} role="alert" className="text-[var(--danger-text)]">
          {linkProblem}
        </p>
      )}
      {launch.state.phase === 'refused' && (
        <p role="alert" className="text-[var(--danger-text)]">
          {name} could not be started: {launch.state.message}
        </p>
      )}
      {/* While the host says it is starting the DAW, "has not answered yet" would be false: it has not had its time yet. */}
      {launch.state.phase === 'failed' && !starting && (
        <p role="alert" className="text-[var(--danger-text)]">
          {launch.state.message}
        </p>
      )}
      {children}
      {/* Only the sentence is announced; the seconds tick every second. */}
      <p className="text-[var(--text-muted)]">
        <span role="status">
          {readFailed ? `Can't tell whether ${name} is ${waitingFor === 'answer' ? 'answering' : 'connected'}.` : `Waiting for ${name} to ${waitingFor}.`}
        </span>
        {readFailed && heardFor !== null ? heard : ` ${last}`}
      </p>
    </ResolveShell>
  );
}
