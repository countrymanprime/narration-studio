import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { handFocusToPage } from '../../primitives/focusReturn';
import type { DawCapabilities, DawKind } from '../../../api/contracts/daw';
import { apiErrorMessage } from '../../../api/errorMessage';
import { usePort } from '../../../ports/usePort';
import { useLinkDawFile } from '../../connection/linkDawFile';
import { OPEN_BOOK_LABEL, stillOpening, useOpenLinkedProject } from '../../connection/useOpenLinkedProject';
import { Button } from '../../primitives/Button';
import { CheckLine } from '../../layout/CheckLine';
import { claimAttachRefusal } from '../../connection/attachRefusal';
import { ConnectionIndicator } from '../../connection/ConnectionIndicator';
import { ConnectionResolveDialog } from '../../connection/ConnectionResolveDialog';
import { useDawConnecting, useReopenOnBridgeProblem } from '../../connection/useDawConnecting';
import { useDawToast } from '../../connection/useDawToast';
import { connectSentence } from '../../../studio/dawNames';

import { useOpenOnce, useReopenOnAsk } from '../../connection/useOpenOnce';
import { ResolveShell } from '../../connection/ResolveShell';
import { recordSetupFor, type RecordSetupFacts, type RecordSetupPlan } from './recordSetupModel';
import { capitalised } from '../../../studio/dawNames';
import { recordingATakeNow } from './takeWords';

/** How long the Booth leaves a DAW that stopped answering before it asks: the Booth has always given it longer than the pages (a take can be running when the DAW goes quiet). */
const BOOTH_CONNECT_GRACE_MS = 20_000;

/** What a notice says as a toast. `topic` names what the message is about, so a newer message on it replaces the old. */
type Say = (sentence: string, tone?: 'error', topic?: string) => void;

/**
 * The Booth's one-time recording setup, shown beside the Record control only while Record is unavailable for a reason the narrator
 * can fix from here (`recordSetupFor`): connecting the DAW by the steps of its own guide (`dawConnectGuide`), which words them. Every button says what
 * it did or why it could not, and nothing here records or arms anything.
 */
export function RecordSetup({
  capabilities,
  facts,
  say,
  onSettings,
  onChanged,
  checkedAt,
  readFailed,
  factsFailed,
  onCheckAgain,
  graceMs = BOOTH_CONNECT_GRACE_MS,
  asked = 0,
}: {
  capabilities: DawCapabilities;
  facts: RecordSetupFacts;
  say: Say;
  /** Open Settings at the DAW Integration panel. */
  onSettings: () => void;
  /** Read the capabilities again after a setting the host changed. */
  onChanged: () => void;
  /** When the DAW last answered (ms since the epoch); null before it has. Shown as "Last checked N s ago". */
  checkedAt?: number | null;
  /** The last read of the DAW failed, so the notice says it cannot tell instead of giving the last answer as fact. */
  readFailed?: boolean;
  /** The link state could not be read, so the link step is not claimed missing. */
  factsFailed?: boolean;
  /** The visible Check again: a fresh read now. */
  onCheckAgain?: () => void;
  /** How long a linked project's connect notice waits for the app to connect on its own before it shows the steps. */
  graceMs?: number;
  /** How many times Record was pressed while it could not start: each press opens the dialog of the notice that is up. */
  asked?: number;
}) {
  const plan = recordSetupFor(capabilities, facts);
  // A press on Open this book's project holds its dialog: a DAW asking a question, or loading a big project, stops answering, and the
  // plan would turn into the connect one and take the dialog, and the answer, away.
  const [holding, setHolding] = useState(false);
  const other = useRef<OtherPlan | null>(null);
  if (plan?.kind === 'other-project') other.current = plan;
  const shown = holding && facts.openProject !== 'same' && other.current ? other.current : plan;
  if (!shown) return null;
  const check = { checkedAt, readFailed, onCheckAgain };
  if (shown.kind === 'other-project')
    return <OtherProject plan={shown} onHold={setHolding} say={say} onSettings={onSettings} onChanged={onChanged} check={check} asked={asked} />;
  return (
    <Connect
      asked={asked}
      plan={shown}
      say={say}
      onChanged={onChanged}
      check={check}
      factsFailed={factsFailed}
      graceMs={graceMs}
      message={capabilities.capabilities.record?.message}
      daw={capabilities.daw}
    />
  );
}

type OtherPlan = Extract<RecordSetupPlan, { kind: 'other-project' }>;

type CheckProps = { checkedAt?: number | null; readFailed?: boolean; onCheckAgain?: () => void };

function useBusy(): [boolean, (work: () => Promise<void>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }, []);
  return [busy, run];
}

/** The Booth top bar's place for a notice's chip (`BoothTop`); without one (a test, a story) the chip is drawn where the notice is. */
export const NoticeSlot = createContext<HTMLElement | null>(null);

/** A chip that goes while the keyboard is on it (the problem is fixed) hands focus to the page, not to the document. */
function keepFocus(node: HTMLElement | null) {
  if (!node) return undefined;
  return () => {
    if (node.contains(document.activeElement)) handFocusToPage();
  };
}

/** A notice's chip, in the top bar: it comes and goes without moving the text. */
export function NoticeChip({ id, label, onOpen, muted }: { id: string; label: string; onOpen: () => void; muted?: boolean }) {
  const slot = useContext(NoticeSlot);
  const chip = (
    <span ref={keepFocus} className="inline-flex flex-none">
      <ConnectionIndicator id={id} label={label} onOpen={onOpen} muted={muted} compact />
    </span>
  );
  return slot ? createPortal(chip, slot) : chip;
}

/**
 * The DAW has another project open than the one linked here, so a take would not land where the book expects it. The narrator links the
 * open project (the project picker, the same action as Settings' link of a different project file; the app writes no path the DAW
 * reports, the narrator chooses the file), or opens the linked one in the DAW; either way the next read clears this.
 */
function OtherProject({
  plan,
  onHold,
  say,
  onSettings,
  onChanged,
  check,
  asked,
}: {
  plan: OtherPlan;
  /** Told while a press is out or its answer is shown, so the dialog is kept up. */
  onHold: (held: boolean) => void;
  say: Say;
  onSettings: () => void;
  onChanged: () => void;
  check: CheckProps;
  asked: number;
}) {
  const link = useLinkDawFile();
  const [busy, run] = useBusy();
  const { dawName, recording } = plan;
  const Name = capitalised(dawName);
  // A take would land in the wrong project: that is news, so the dialog opens by itself once, and on every press of Record.
  const dialog = useOpenOnce(`other-project:${dawName}`, false, { forgetOnUnmount: true });
  useReopenOnAsk(asked, dialog.reopen);
  const linkOpen = () =>
    run(async () => {
      const outcome = await link();
      // A closed picker is not a failure: nothing was asked for, so nothing is said. A link already open somewhere else is that one's to finish.
      if (outcome.kind === 'cancelled' || outcome.kind === 'busy') return;
      if (outcome.kind === 'refused') return say(outcome.message, 'error');
      if (outcome.kind === 'failed') return say(`The project could not be linked: ${apiErrorMessage(outcome.error)}`, 'error');
      say(outcome.note ? `${Name} project linked. ${outcome.note}` : `${Name} project linked.`);
      book.clear();
      dialog.close();
      onChanged();
    });
  const book = useOpenLinkedProject('[data-resolve-primary]');
  const { held } = book;
  useEffect(() => {
    onHold(held);
    return () => onHold(false);
  }, [held, onHold]);
  const close = () => {
    book.clear();
    dialog.close();
  };
  const openBook = async () => {
    const result = await book.open();
    // Not opened: the dialog stays, with the reason in its text.
    if (!result) return;
    say(result.message);
    dialog.close();
    onChanged();
    check.onCheckAgain?.();
  };
  const recordingReason = `${Name} is recording in the other project. Stop that take first.`;
  const findFile = book.failed?.next === 'find-file';
  const linkLabel = 'Link the open project';
  const actions = book.available
    ? {
        primary: findFile
          ? // `disabledReason` on every form of this button: without it in one, the button is a new element and the keyboard is lost.
            { label: 'Find the file…', onPress: () => void linkOpen(), pending: busy, disabledReason: recordingReason }
          : {
              label: book.failed?.next === 'retry' ? 'Retry' : OPEN_BOOK_LABEL,
              onPress: () => void openBook(),
              pending: book.busy,
              // Taken by the DAW and not confirmed: the next read settles it, so it is not sent again.
              disabled: recording || book.failed?.next === 'wait',
              disabledReason: book.failed?.next === 'wait' && !recording ? book.failed.reason : recordingReason,
            },
        // With the file gone the main button is the link picker already, so the other one looks again.
        secondary: findFile
          ? {
              label: 'Check again',
              // The file may be back: the old answer goes, and Open this book's project is offered again.
              onPress: () => {
                book.clear();
                check.onCheckAgain?.();
              },
            }
          : { label: linkLabel, onPress: () => void linkOpen(), pending: busy },
      }
    : {
        primary: { label: linkLabel, onPress: () => void linkOpen(), pending: busy },
        secondary: { label: 'Check again', onPress: () => check.onCheckAgain?.() },
      };
  return (
    <>
      <NoticeChip id="brec-setup" label={`${Name} has another project open`} onOpen={dialog.reopen} />
      {dialog.open && (
        <ResolveShell
          title={`${Name} has a different project open`}
          description={
            book.available
              ? "A take would not land in this book's project. Opening it leaves your other project open in its own tab, unchanged."
              : `${recording ? `${recordingATakeNow(Name)} ` : ''}A take would not land in the project linked here. Open the linked project in ${dawName}, or link the open project.`
          }
          onClose={close}
          // Once it is open the notice goes with this dialog: focus goes to Record, and no take starts by itself.
          returnFocus={() => document.getElementById('brec')}
          {...actions}
        >
          {/* One line, so what the DAW says takes the caption's place and the buttons stay where they are. */}
          {book.failed ? (
            <p role="alert" className="text-[var(--danger-text)]">
              {book.failed.reason}
            </p>
          ) : book.available && recording ? (
            <p role="status">{recordingReason}</p>
          ) : book.asking ? (
            <p role="status">{stillOpening(Name)}</p>
          ) : (
            <p className="text-[var(--text-muted)]">Link the open project asks you to choose the project file {dawName} has open.</p>
          )}
          <p className="flex flex-wrap items-center gap-2 text-[var(--text-muted)]">
            The file linked now is in
            <Button variant="secondary" onClick={onSettings}>
              DAW settings
            </Button>
          </p>
          {check.onCheckAgain && (
            <CheckLine
              waiting={`Waiting for ${dawName} to open the linked project`}
              unknown={`${dawName} has the linked project open`}
              checkedAt={check.checkedAt}
              readFailed={check.readFailed}
            />
          )}
          {book.available && check.readFailed && check.onCheckAgain && (
            <Button variant="secondary" className="self-start" onClick={check.onCheckAgain}>
              Check again
            </Button>
          )}
        </ResolveShell>
      )}
    </>
  );
}

function Connect({
  asked,
  plan,
  say,
  onChanged,
  check,
  factsFailed,
  graceMs,
  message,
  daw,
}: {
  asked: number;
  plan: Extract<RecordSetupPlan, { kind: 'connect' }>;
  daw: DawKind;
  say: Say;
  onChanged: () => void;
  check: CheckProps;
  factsFailed?: boolean;
  graceMs: number;
  /** The host's own sentence for why Record is off, when it sent one. */
  message?: string;
}) {
  const system = usePort('system');
  const { guide } = plan;
  const name = guide.dawName;
  // A launch hands its project to this app, which turns it away while it is busy (the host's `system:attached` with a reason). Nothing else on the
  // page would say why the dialog is still needed, so the dialog says it, and what to do, until a project is taken or the narrator checks again.
  const [turnedAway, setTurnedAway] = useState<string | null>(null);
  // A linked project connects on its own (the app runs the launcher in the open DAW), so the dialog waits while the host says it is starting
  // the DAW and for the grace after it stopped answering; the same state every page's chip reads (#3668). An unlinked project asks at once.
  const connecting = useDawConnecting(plan.linked, graceMs, { askAtOnceWhenUnlinked: true });
  const settling = connecting.connecting;
  const dialog = useOpenOnce(`reaper-off:${name}`, settling && !turnedAway);
  const reopen = dialog.reopen;
  useReopenOnAsk(asked, reopen);
  useReopenOnBridgeProblem(reopen);
  // This dialog says why in its own alert, so App does not toast the same sentence over the script (R4BO2-4).
  useEffect(() => claimAttachRefusal(), []);
  useEffect(
    () =>
      system.subscribeProjectAttach((state) => {
        if (state.attached) setTurnedAway(null);
        else if (state.reason) setTurnedAway(state.reason);
      }),
    [system],
  );
  // A project turned away is news the narrator has to see, whether or not they closed the dialog before.
  useEffect(() => {
    if (turnedAway) reopen();
  }, [turnedAway, reopen]);
  const copy = () =>
    void navigator.clipboard
      .writeText(plan.launcherPath)
      .then(() => say('Launcher file path copied.'))
      .catch(() => say('Could not copy the launcher file path.', 'error'));
  const installStep = (
    <li>
      {guide.install}
      {plan.launcherPath ? ':' : `: ${guide.installFile}.`}
      {plan.launcherPath && (
        <span className="mt-1 flex flex-wrap items-center gap-2">
          <code className="rounded bg-[var(--surface-2)] px-2 py-1 text-xs break-all text-[var(--text)]">{plan.launcherPath}</code>
          <Button variant="secondary" onClick={copy}>
            Copy path
          </Button>
        </span>
      )}
      <span className="mt-1 block">{guide.installAgain}</span>
    </li>
  );
  // The DAW's connect state is a toast, as on every page (#4060), not a chip above the footer: its Show details opens this dialog.
  const sentence = connectSentence(name, turnedAway ? 'turnedAway' : 'notConnected');
  const label = turnedAway || !settling ? sentence : connecting.label(name);
  useDawToast(label, Boolean(turnedAway) || !settling, dialog.reopen, dialog.open);
  return (
    <>
      {dialog.open && (
        <ConnectionResolveDialog
          variant="reaper-off"
          daw={daw}
          name={name}
          waitingFor={plan.notAnswering ? 'answer' : 'connect'}
          sentence={turnedAway ? sentence : (message ?? sentence)}
          keepSentence={Boolean(turnedAway)}
          stillWorks="You can still read the script and rehearse. Record turns on here once it connects."
          checkedAt={check.checkedAt ?? null}
          readFailed={check.readFailed}
          onCheckAgain={() => {
            setTurnedAway(null);
            check.onCheckAgain?.();
          }}
          onCaps={() => onChanged()}
          startLabel={guide.launch.label}
          linked={factsFailed ? undefined : plan.linked}
          onClose={dialog.close}
        >
          {turnedAway && (
            <p role="alert" className="text-[var(--danger-text)]">
              {turnedAway} Finish or cancel what is running, then press {guide.launch.label} again.
            </p>
          )}
          {factsFailed && <p className="text-[var(--text-muted)]">Could not read whether a project file is linked. The app keeps checking.</p>}
          <p className="text-[var(--text-muted)]">{plan.linked ? guide.launch.note : null}</p>
          <ol className="list-decimal space-y-2 pl-5 text-[var(--text-muted)]">
            {installStep}
            <li>{guide.run}</li>
          </ol>
        </ConnectionResolveDialog>
      )}
    </>
  );
}
