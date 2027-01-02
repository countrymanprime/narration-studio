import { leftOutSentence, nothingChangedSentence } from '../../levelMatchWords';
import type { LevelMatchPreviewResult } from '../../../../api/contracts/cleanup';
import { useCallback, useEffect, useRef, useState, type ReactNode, useMemo } from 'react';
import type { DawCapabilities } from '../../../../api/contracts/daw';
import type { TakeEvidenceResult } from '../../../../api/contracts/takeEvidence';
import { describeApiError } from '../../../../api/errorMessage';
import { useApi } from '../../../../api/ApiContext';
import { overlay, pressError } from '../../../../overlay/overlayService';
import { useOwnToasts } from '../../../../hooks/useErrorToast';
import { saveOrAsk } from '../../../layout/saveOrAsk';
import { usePort } from '../../../../ports/usePort';
import type { Journal } from '../../../../studio/journal/createJournal';
import { suggestionFor } from '../evidence';
import { registerTakeControl } from '../takeControls';
import { choosableTakes, type LinePassage, type LineTake } from '../types';
import { PrepConfirmBody } from './PrepConfirm';
import { PrepStatus, PrepStepButton, PrepStepDone } from './PrepControls';
import {
  LEVEL_METRIC,
  LEVEL_TARGET_DB,
  LEVEL_TOLERANCE,
  STEP_TEXT,
  isTrim,
  normaliseCommand,
  trimCommand,
  type TrimOutcome,
  type LevelMatcher,
  type PrepStepId,
} from './prepSteps';
import { LineUnplaced, type Trims } from './useTrims';
import { useDawCapabilities } from '../../../../hooks/useDawCapabilities';
import { useRequestOut } from '../../../../hooks/useRequestOut';
import { LEVELS_STILL_OUT, levelMatchKey } from '../../levelMatchKey';
import { useChapterTrackProject } from '../../../chapterTracks/ChapterTrackState';

export interface PrepOptions {
  journal: Pick<Journal, 'act' | 'undo'>;
  /** The takes hidden for a line (`useHideOthers`): they take no part in which steps are offered. */
  hidden?: (passageId: string) => readonly string[];
  /** Where a passage's long pauses and breaths are, and how they are cut (`useTrims`). */
  trims: Trims;
}

export interface PrepSteps {
  /** The passage with the evidence measured after the steps run here, and none at all while it is being measured again. */
  prepared: (passage: LinePassage) => LinePassage;
  /** Asks first, then runs the step; the evidence is asked for again afterwards. */
  run: (passage: LinePassage, step: PrepStepId) => Promise<void>;
}

type Status = 'updating' | 'stale';

const omitEvidence = ({ evidence: _evidence, ...rest }: LineTake): LineTake => rest;

const STEPS: readonly PrepStepId[] = ['trim-silence', 'trim-breaths', 'normalise'];
const CHECKING = 'Checking what the DAW can do.';
/** A question that takes longer than this to ask shows its button busy. */
const BUSY_AFTER_MS = 300;

/**
 * The three prep steps (trim white space, trim breaths, normalise) as footer controls under a line's takes. Each is offered when the suggestion would
 * be surer for it and runs only after the narrator accepts its confirmation. A trim is Clean up's gap trim on the line's stretches;
 * normalise is the item-gain path. One history entry per step; afterwards the evidence is asked for again, so the suggestion is worked out again, and
 * while that runs the passage shows no figures. A refusal changes nothing.
 */
export function usePrepSteps({ journal, hidden, trims }: PrepOptions): PrepSteps {
  const daw = usePort('daw');
  const takes = usePort('takes');
  const api = useApi();
  const project = useChapterTrackProject();
  const { isOut, during } = useRequestOut(api);
  // A level match of this chapter still out, from here or from Match levels, is not sent again (#4972).
  const matcher = useMemo<LevelMatcher>(
    () => ({
      levelMatchPreview: (...args) => api.levelMatchPreview(...args),
      levelMatchApply: async (chapterId, ...args) => {
        const key = levelMatchKey(project, chapterId);
        if (isOut(key)) throw new Error(LEVELS_STILL_OUT);
        return during(key, () => api.levelMatchApply(chapterId, ...args));
      },
    }),
    [api, project, isOut, during],
  );
  const { caps: heard, failed } = useDawCapabilities();
  const caps: DawCapabilities | 'error' | null = failed ? 'error' : heard;
  const [fresh, setFresh] = useState<Record<string, TakeEvidenceResult>>({});
  const [status, setStatus] = useState<Record<string, Status | undefined>>({});
  const [done, setDone] = useState<Record<string, readonly PrepStepId[]>>({});
  const running = useRef(new Set<string>());
  const { alive } = useOwnToasts();
  // The step of a passage whose question is slow to come.
  const [slow, setSlow] = useState<Record<string, PrepStepId | undefined>>({});
  // The newest read of each passage's figures: an Undo starts one while the step's own may still be out.
  const reads = useRef(new Map<string, number>());

  const dawName = caps && caps !== 'error' ? (caps.daw === 'none' ? 'the built-in recorder' : caps.daw) : 'the DAW';
  const canUndo = caps !== null && caps !== 'error' && caps.capabilities.undo_last?.available === true;
  /** Why the step cannot run now, or undefined. */
  const holdOf = (step: PrepStepId): string | undefined => {
    if (caps === null) return CHECKING;
    if (caps === 'error') return 'Could not ask the DAW what it can do.';
    const support = caps.capabilities[STEP_TEXT[step].capability];
    if (!support?.available) return support?.message ?? `${caps.daw} cannot do this now.`;
    return isTrim(step) ? trims.hold(step) : undefined;
  };

  const prepared = useCallback(
    (passage: LinePassage): LinePassage => {
      const wait = status[passage.id] !== undefined;
      const result = fresh[passage.id];
      return {
        ...passage,
        takes: passage.takes.map((t) => {
          const evidence = wait ? undefined : (result?.takes.find((e) => e.id === t.id) ?? t.evidence);
          return evidence ? { ...t, evidence } : omitEvidence(t);
        }),
      };
    },
    [fresh, status],
  );

  const run = useCallback(
    async (passage: LinePassage, step: PrepStepId) => {
      if (running.current.has(passage.id)) return;
      const hold = holdOf(step);
      if (hold) return void overlay.toast(hold, { tone: 'error' });
      running.current.add(passage.id);
      const busy = window.setTimeout(() => setSlow((s) => ({ ...s, [passage.id]: step })), BUSY_AFTER_MS);
      const answered = () => {
        window.clearTimeout(busy);
        setSlow((s) => ({ ...s, [passage.id]: undefined }));
      };
      try {
        const asked = await ask(passage, step, answered);
        if (!asked) return;
        setStatus((s) => ({ ...s, [passage.id]: 'updating' }));
        const result = await journal.act<unknown>(asked.command);
        if (!result.ok) {
          setStatus((s) => ({ ...s, [passage.id]: undefined }));
          return void overlay.toast(result.refusal.reason, pressError(result.refusal.code));
        }
        const { id, value } = result.value;
        const stopped = (value as TrimOutcome).stopped;
        // A step that stopped part way is still there to finish.
        if (!stopped) setDone((d) => ({ ...d, [passage.id]: [...(d[passage.id] ?? []), step] }));
        const hint = `Undo it in ${dawName}.`;
        const undo = () => journal.undo(id);
        const tone = stopped ? ('error' as const) : undefined;
        const text = stopped ?? `${STEP_TEXT[step].entry}.`;
        const said = () => (canUndo ? overlay.toastUndo(text, undo, { entry: id, tone }) : overlay.toast(`${text} ${hint}`, tone ? { tone } : undefined));
        const lead = stopped ? `${stopped} But` : `${STEP_TEXT[step].entry}, but`;
        // The step is made whether or not it can be measured, so its Undo is offered either way.
        const unmeasured = canUndo ? (failure: string) => overlay.toastUndo(failure, undo, { entry: id, tone: 'error' }) : undefined;
        await measureAgain(passage, said, lead, unmeasured);
      } finally {
        answered();
        running.current.delete(passage.id);
      }
    },
    // `ask` and `holdOf` read only what is listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [caps, journal, takes, trims, matcher, daw, dawName],
  );

  /** The figures are measured again after the audio changed; `said` runs once they are, and `lead` opens the sentence when they cannot be. */
  async function measureAgain(
    passage: LinePassage,
    said: () => void,
    lead: string,
    failed: (text: string) => void = (text) => overlay.toast(text, { tone: 'error' }),
  ) {
    setStatus((s) => ({ ...s, [passage.id]: 'updating' }));
    const mine = (reads.current.get(passage.id) ?? 0) + 1;
    reads.current.set(passage.id, mine);
    const late = () => reads.current.get(passage.id) !== mine;
    try {
      const again = await takes.evidence(passage.chapterId, passage.firstToken, passage.lastToken);
      if (late()) return;
      setFresh((f) => ({ ...f, [passage.id]: again }));
      setStatus((s) => ({ ...s, [passage.id]: undefined }));
      said();
    } catch (error) {
      if (late()) return;
      setStatus((s) => ({ ...s, [passage.id]: 'stale' }));
      failed(`${lead} the figures could not be measured again: ${describeApiError(error)}`);
    }
  }

  /** After a step's Undo: the step is offered again and the figures are read again. */
  const undone = (passage: LinePassage, step: PrepStepId) => () => {
    setDone((d) => ({ ...d, [passage.id]: (d[passage.id] ?? []).filter((s) => s !== step) }));
    void measureAgain(passage, () => {}, 'Undone, but');
  };

  /** The confirmation for the step, then the command to run, or null when the narrator said no or there is nothing to do. */
  async function ask(passage: LinePassage, step: PrepStepId, answered: () => void) {
    const label = STEP_TEXT[step].label;
    if (isTrim(step)) {
      let rows;
      try {
        rows = await trims.stretches(passage, step);
      } catch (error) {
        const why =
          error instanceof LineUnplaced ? `Nothing was trimmed: ${dawName} could not say where this line plays now. Try again.` : describeApiError(error);
        overlay.toast(why, { tone: 'error' });
        return null;
      }
      if (rows.length === 0) {
        overlay.toast(`Nothing to trim: no ${step === 'trim-silence' ? 'long pauses' : 'breaths'} were found in this passage.`);
        return null;
      }
      answered();
      const yes = await overlay.confirm({
        title: `${label}?`,
        body: <PrepConfirmBody step={step} dawName={dawName} cuts={rows.length} canUndo={canUndo} />,
        confirmLabel: label,
      });
      // Where the DAW cannot take a step back, the entry says where to undo it.
      const deps = canUndo ? trims.deps! : { ...trims.deps!, takeBack: undefined };
      return yes ? { command: trimCommand(passage, step, rows, deps, dawName, undone(passage, step)) } : null;
    }
    let found: LevelMatchPreviewResult | undefined;
    // Listing changes nothing: asked again once by itself, then in a dialog (#5046).
    const listed = await saveOrAsk(overlay, {
      of: `prep-levels:${passage.id}`,
      failed: 'The levels could not be read',
      wanted: () => alive.current,
      save: async () => {
        found = await matcher.levelMatchPreview(passage.chapterId, LEVEL_METRIC, LEVEL_TARGET_DB, LEVEL_TOLERANCE);
      },
    });
    if (!listed || !found) return null;
    const items = found.candidates.length;
    if (items === 0) {
      overlay.toast(nothingChangedSentence(found) ?? 'Nothing to change: every take is already within the level.');
      return null;
    }
    answered();
    const yes = await overlay.confirm({
      title: `${label}?`,
      body: <PrepConfirmBody step={step} dawName={dawName} items={items} leftOut={leftOutSentence(found)} canUndo={canUndo} />,
      confirmLabel: label,
    });
    const takeBack = canUndo ? { undoLast: daw.undoLast.bind(daw), onUndone: undone(passage, step) } : undefined;
    return yes ? { command: normaliseCommand(matcher, passage, dawName, takeBack) } : null;
  }

  const latest = useRef({ run, prepared, hidden, hold: holdOf, done, status, slow });
  latest.current = { run, prepared, hidden, hold: holdOf, done, status, slow };

  useEffect(() => {
    const offs = STEPS.map((step, i) =>
      registerTakeControl({
        id: `prep-${step}`,
        order: 20 + i,
        render: ({ passage }): ReactNode => {
          const l = latest.current;
          if (choosableTakes(passage.takes).length < 2) return null;
          const state = l.status[passage.id];
          const shown = l.prepared(passage).takes.filter((t) => !(l.hidden?.(passage.id) ?? []).includes(t.id));
          const needed = state === undefined && suggestionFor(shown).steps.some((s) => s.id === step && s.needed);
          if (needed)
            return (
              <PrepStepButton
                id={step}
                label={STEP_TEXT[step].label}
                reason={l.hold(step)}
                busy={l.slow[passage.id] === step}
                onRun={() => void l.run(passage, step)}
              />
            );
          return (l.done[passage.id] ?? []).includes(step) ? <PrepStepDone id={step} label={STEP_TEXT[step].label} /> : null;
        },
      }),
    );
    const offStatus = registerTakeControl({
      id: 'prep-status',
      order: 29,
      render: ({ passage }): ReactNode => {
        const state = latest.current.status[passage.id];
        return state ? <PrepStatus state={state} /> : null;
      },
    });
    return () => {
      offs.forEach((off) => off());
      offStatus();
    };
  }, [caps, fresh, status, done, slow, trims, hidden]);

  return { prepared, run };
}
