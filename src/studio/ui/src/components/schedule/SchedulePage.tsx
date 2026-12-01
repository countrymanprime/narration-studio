import { useEffect, useRef } from 'react';
import { apiErrorMessage } from '../../api/errorMessage';
import type { ProductionMilestone, ProductionPayment, ProductionPlan } from '../../api/contracts/production';
import { openModalLayer } from '../../input/targets';
import { overlay } from '../../overlay/overlayService';
import { isolatedIfRtl } from '../../visibleText';
import { useOpenPickups } from '../pickups/useOpenPickups';
import { usePort } from '../../ports/usePort';
import type { Command, Journal } from '../../studio/journal/createJournal';
import { planStart, recordedSeries } from '../production/measured/measured.selectors';
import { ProgressChart } from '../production/overview/ProgressChart';
import { Button } from '../primitives/Button';
import { LoadError } from '../layout/LoadError';
import { NeedManuscript } from '../layout/NeedManuscript';
import { ScheduleSkeleton } from './ScheduleSkeleton';
import { SCHEDULE_GRID, SCHEDULE_SIDE } from './layout';
import { Heading } from '../primitives/Heading';
import { IconButton } from '../primitives/IconButton';
import { Panel } from '../primitives/Panel';
import { ContractPanel } from './ContractPanel';
import { agoText, daysText, dueDateProblem, fmtDY, isIsoDate, parseIso } from './dates';
import { milestoneFromDraft } from './draft';
import { createLiveBounds } from './liveBounds';
import { maxMinutes } from './measures';
import { MilestoneTable } from './MilestoneTable';
import { openMilestoneDialog } from './openMilestoneDialog';
import { useEffectiveWph } from './useEffectiveWph';
import { calc, numberedCount, recordedHoursOf } from './progress';
import { useScheduleReading } from './useScheduleReading';
import { saveMilestonesCommand, setAmountCommand, setDueDateCommand, setPaymentCommand } from './scheduleCommands';
import { VerdictPill, verdictLabel } from './VerdictPill';
import { WorkedOut } from './WorkedOut';

/** How long a write waits for the one before it to be answered, before it goes ahead anyway. */
export const WRITE_WAIT_MS = 15_000;

/**
 * After the next paint, puts focus on the first selector that matches, if focus has fallen to the page (a button that was pressed has gone). Not while a modal layer is open (any dialog or alert
 * dialog): the page is behind it, and a toast's Undo pressed over one (the Add milestone dialog, say) leaves focus to the toast's hand-back, which stays inside the layer.
 */
function focusSoon(...selectors: string[]): void {
  window.requestAnimationFrame(() => {
    const active = document.activeElement;
    if ((active && active !== document.body) || openModalLayer()) return;
    for (const selector of selectors) {
      const el = document.querySelector<HTMLElement>(selector);
      if (el) return el.focus();
    }
  });
}

/** What the page needs of the command journal: run a change as one entry, take an entry back, and hear of a change made from elsewhere (the history panel's Undo). */
/** The topic of the page's refusals: a newer one replaces the old, and a change that goes through takes it away. */
const REFUSAL = 'schedule-refusal';

type ScheduleJournal = Pick<Journal, 'act' | 'undo' | 'subscribe'>;

export type SchedulePageProps = {
  journal: ScheduleJournal;
  /** The day the estimates start from. The page uses the real date; a test fixes it. */
  today?: Date;
  /** False when the project has no manuscript: the page asks for one whatever the estimates a cached word count could still give. */
  hasManuscript?: boolean;
  /** Opens the manuscript import from the empty state, when the shell offers one. */
  onImport?: () => void;
};

/**
 * The Schedule page body (the mock's Schedule): the verdict for the due date, the recorded audio against the plan, how the book pays, the work left and how it is worked out,
 * and the milestones. Every change is one journalled command, so one
 * undo step; a refusal from the host is shown as its own sentence and nothing is changed.
 */
export function SchedulePage({ journal, today, hasManuscript = true, onImport }: SchedulePageProps) {
  const production = usePort('production');
  const openLines = useOpenPickups();
  const { state, refreshFailure, day, reload, keepPlan, now } = useScheduleReading(today, journal);
  const wph = useEffectiveWph(state.phase === 'ready' ? state.plan.rateBasis : undefined);
  // Writes go one after another, each built from the newest plan, so two quick changes never start from the same old list.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // The rows whose change is on its way to the host: a second press on the same row while one is pending is the same press.
  const pending = useRef(new Set<string>());
  /** The close of the milestone dialog this page opened: it reads this page's chapters and saves through this page, so it goes when the page does. */
  const closeDialog = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => closeDialog.current?.(), []);
  /** The range of an N as the chapter list stands now: a dialog open while the list is read again checks the newest. */
  const liveBounds = useRef(createLiveBounds({ chapters: 0, minutes: 0 })).current;
  // Told after every draw, so a dialog open over the page follows the chapter list when it is read again.
  useEffect(() => liveBounds.notify());

  if (state.phase === 'loading') return <ScheduleSkeleton />;
  if (state.phase === 'error') return <LoadError title="Schedule" message={state.message} retry={() => void reload()} />;
  const { plan, chapters, profileId, takeLog, readAt } = state;

  if (!hasManuscript || chapters.length === 0) return <NeedManuscript title="Schedule" onImport={onImport} />;

  /**
   * Runs a change as one journal entry, after the ones before it. `build` gets the newest plan; `stale` may refuse when what the narrator
   * acted on has changed since it was drawn. A refusal shows the host's sentence and changes nothing; the answer is the plan it left.
   */
  const run = (
    build: (latest: ProductionPlan) => Command<ProductionPlan>,
    undoText?: string,
    stale?: (latest: ProductionPlan) => string | undefined,
    restoreFocus?: () => void,
  ): Promise<string | undefined> => {
    // A host that never answers one write must not hold every later one forever: after a wait the next write goes ahead.
    const task = Promise.race([queue.current, new Promise((resolve) => window.setTimeout(resolve, WRITE_WAIT_MS))]).then(
      async (): Promise<string | undefined> => {
        // Every write starts from what the host holds now, not from what the page last drew: a list saved whole would otherwise overwrite another writer's.
        let latest: ProductionPlan;
        try {
          latest = await production.productionPlan();
        } catch (error) {
          const reason = `The schedule could not be read before the change, so nothing was changed: ${apiErrorMessage(error)}`;
          overlay.toast(reason, { tone: 'error', topic: REFUSAL });
          return reason;
        }
        const changed = stale?.(latest);
        if (changed) {
          overlay.toast(changed, { tone: 'error', topic: REFUSAL });
          return changed;
        }
        const result = await journal.act(build(latest));
        if (!result.ok) {
          overlay.toast(result.refusal.reason, { tone: 'error', topic: REFUSAL });
          return result.refusal.reason;
        }
        keepPlan(result.value.value);
        // A refusal is about the change before: once one goes through, it is no longer true.
        overlay.dismissTopic(REFUSAL);
        if (undoText)
          overlay.toastUndo(
            undoText,
            async () => {
              const undone = await journal.undo(result.value.id);
              await reload();
              // Undo takes its own button away, and a refused one (an older toast, when the row has since changed) leaves focus on the page: put it somewhere that exists.
              (restoreFocus ?? (() => focusSoon('button[aria-label="Add milestone"]')))();
              return undone;
            },
            { entry: result.value.id },
          );
        return undefined;
      },
    );
    queue.current = task.catch(() => undefined);
    return task;
  };
  const saveList = (
    label: string,
    milestones: (latest: ProductionMilestone[]) => ProductionMilestone[],
    undoText?: string,
    stale?: (latest: ProductionPlan) => string | undefined,
    restoreFocus?: () => void,
  ) => run((latest) => saveMilestonesCommand(production, label, latest, milestones(latest.milestones)), undoText, stale, restoreFocus);

  // A plan edited by hand can hold a date that is not one; the page treats it as no due date and says so.
  const due = plan.deadline && isIsoDate(plan.deadline) ? parseIso(plan.deadline) : null;
  const k = calc(chapters, day, due, openLines?.length ?? 0, wph);
  const bounds = { chapters: numberedCount(chapters), minutes: maxMinutes(k.words, wph) };
  liveBounds.set(bounds);
  const same = (a: ProductionMilestone | undefined, b: ProductionMilestone | undefined) => JSON.stringify(a) === JSON.stringify(b);
  const sameList = (a: readonly ProductionMilestone[], b: readonly ProductionMilestone[]) => a.length === b.length && a.every((m, i) => same(m, b[i]));
  const CHANGED = 'The milestones changed since this was shown. Look at them again and redo it.';
  /** The row the narrator acted on is still at its place in the newest list, as it was drawn. */
  const rowMoved = (index: number, shown: ProductionMilestone) => (latest: ProductionPlan) => (same(latest.milestones[index], shown) ? undefined : CHANGED);
  const edit = (index: number | null, focus?: 'note') => {
    const opened = plan.milestones;
    const existing = index === null ? undefined : opened[index];
    closeDialog.current = openMilestoneDialog({
      existing,
      profileId,
      bounds: liveBounds,
      focusNote: focus === 'note',
      onSave: async (draft) => {
        const made = milestoneFromDraft(draft, existing, liveBounds.get());
        if ('refusal' in made) return made.refusal;
        // An edit saves the whole list, so one that changed since the dialog opened would be overwritten: refuse it. An add only appends.
        const stale = index === null ? undefined : (latest: ProductionPlan) => (sameList(latest.milestones, opened) ? undefined : CHANGED);
        return saveList(
          index === null ? 'Add milestone' : 'Edit milestone',
          (list) => (index === null ? [...list, made.milestone] : list.map((m, i) => (i === index ? made.milestone : m))),
          index === null ? 'Milestone added.' : undefined,
          stale,
        );
      },
    });
  };
  /** Runs a row's change unless the same row's is still pending. */
  const once = (key: string, change: () => Promise<unknown>) => {
    if (pending.current.has(key)) return;
    pending.current.add(key);
    void change().finally(() => pending.current.delete(key));
  };
  const toggleDone = (index: number) => {
    const m = plan.milestones[index];
    // A milestone that is not done carries no flag, as the host writes it.
    const next: ProductionMilestone = { ...m, done: !m.done };
    if (!next.done) delete next.done;
    void saveList(
      m.done ? `Mark ${isolatedIfRtl(m.name)} open again` : `Mark ${isolatedIfRtl(m.name)} done`,
      (list) => list.map((x, i) => (i === index ? next : x)),
      undefined,
      rowMoved(index, m),
    );
  };
  const remove = (index: number) => {
    const m = plan.milestones[index];
    once(`remove:${index}`, () =>
      saveList(
        `Remove ${isolatedIfRtl(m.name)}`,
        (list) => list.filter((_, i) => i !== index),
        `Removed ${isolatedIfRtl(m.name)}.`,
        rowMoved(index, m),
        // Undo takes its own button away, which drops focus on the page: the milestone that came back takes it, on its Edit button.
        () => focusSoon(`[data-edit="${index}"]`),
      ).then((refusal) => {
        // The row's own button went with it: focus stays in the list, on the row that took its place, or on Add milestone when no row is left.
        if (refusal === undefined) focusSoon(`[data-remove="${index}"]`, 'button[aria-label="Add milestone"]');
      }),
    );
  };
  const changeDue = async (text: string): Promise<boolean> => {
    const problem = dueDateProblem(text);
    if (problem) {
      overlay.toast(problem, { tone: 'error', topic: REFUSAL });
      return false;
    }
    const date = text.trim();
    const refusal = await run((latest) => setDueDateCommand(production, latest, date));
    if (refusal !== undefined) return false;
    // The header and the pill change silently: say the saved date and what it makes the verdict.
    const saved = date === '' ? null : parseIso(date);
    const verdict = verdictLabel(calc(chapters, day, saved, openLines?.length ?? 0, wph), day, saved);
    overlay.announce(saved ? `Due date saved: ${fmtDY(saved, day)}. ${verdict}.` : `Due date cleared. ${verdict}.`);
    return true;
  };

  return (
    <div className="flex flex-col gap-4">
      {refreshFailure && (
        <div role="status" className="flex flex-wrap items-center gap-3 text-[0.88rem]" style={{ color: 'var(--danger-text)' }}>
          <span>{`Couldn't read the schedule again: ${refreshFailure}. This is what was read ${agoText(now - readAt)}.`}</span>
          <Button variant="secondary" onClick={() => void reload()}>
            Retry
          </Button>
        </div>
      )}
      {/* The verdict stands on the due-date line it is about (XSH-13), and only when there is one to give: with no due date the line already says so (R3SH-2). */}
      <div className="flex flex-col gap-1.5">
        <Heading title="Schedule" />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.8125rem] text-[var(--text-muted)]">
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {due && k.daysLeft !== null
              ? `Due ${fmtDY(due, day)} · ${daysText(k.daysLeft)}`
              : plan.deadline
                ? `The plan's due date, ${plan.deadline}, is not a real date`
                : 'No due date set'}
          </span>
          {(k.finished || (due && k.verdict)) && (
            <span data-verdict className="inline-flex">
              <VerdictPill k={k} today={day} due={due} />
            </span>
          )}
        </div>
      </div>
      <div className={SCHEDULE_GRID}>
        <ProgressChart
          title="Recorded audio vs plan"
          height={280}
          fill
          k={k}
          wph={wph}
          start={planStart(day)}
          today={day}
          due={due}
          recordedHours={recordedHoursOf(chapters, wph)}
          series={recordedSeries(takeLog, planStart(day))}
        />
        <div className={SCHEDULE_SIDE}>
          <ContractPanel
            plan={plan}
            wph={wph}
            words={k.words}
            onPayment={(payment: ProductionPayment) => void run((latest) => setPaymentCommand(production, latest, payment))}
            onRefuse={(sentence) => overlay.toast(sentence, { tone: 'error', topic: REFUSAL })}
            onAccepted={() => overlay.dismissTopic(REFUSAL)}
            onAmount={(amount) => void run((latest) => setAmountCommand(production, latest, amount))}
          />
          <WorkedOut k={k} today={day} wph={wph} />
        </div>
      </div>
      <Panel title="Milestones" flush actions={<IconButton action="add" label="Add milestone" onClick={() => edit(null)} />}>
        <MilestoneTable
          wph={wph}
          openPickups={openLines?.length ?? 0}
          milestones={plan.milestones}
          chapters={chapters}
          today={day}
          due={plan.deadline}
          onToggleDone={toggleDone}
          onEdit={edit}
          onRemove={remove}
          onDueChange={changeDue}
        />
      </Panel>
    </div>
  );
}
