import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { EditStackList } from '../../../api/contracts/editStacks';
import { overlay, pressError } from '../../../overlay/overlayService';
import { usePort } from '../../../ports/usePort';
import type { Journal } from '../../../studio/journal/createJournal';
import { registerWordMenuSection, type WordMenuSelection } from '../menu/wordMenuRegistry';
import { canUnstack, unstackPlanOf, type StackPlan } from '../model/stacking';
import { registerTakeControl } from '../takes/takeControls';
import { StackControls } from './StackControls';
import { StackDialog } from './StackDialog';
import { unstackCommand, type StackDone } from './stackCommand';
import { planStack, type StackActing, type StackHow } from './stackPlan';
import { keptReason } from './stackedLine';
import { CHECKING, KEPT_UNSTACK, NO_ANSWER, NO_STACKED, STACK_TEXT } from './stackText';
import type { StackLine } from './types';
import { returnToScript } from '../script/returnToScript';
import { useDawCapabilities } from '../../../hooks/useDawCapabilities';

export interface StackOptions {
  journal: Pick<Journal, 'act' | 'undo'>;
  chapterId: string;
  /** The chapter's lines that have more than one take. */
  lines: readonly StackLine[];
  /** The line a word-menu selection is in, or null. */
  passageOf: (selection: WordMenuSelection) => StackLine | null;
}

export interface StackRetries {
  /** How the DAW puts a stack back, or null until it has answered. */
  how: StackHow | null;
  /** The lines as the records have them. */
  lines: readonly StackLine[];
  /** Asks first, with the positions the takes return to, then puts them back. */
  requestUnstack: (passageId: string, takeIds?: readonly string[]) => Promise<void>;
  /** Why the un-stack is off for the line, or undefined. */
  reasonFor: (line?: StackLine) => string | undefined;
}

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Un-stack: reads the chapter's stack records, registers the word menu section and the control under a line's takes, and answers the page's
 * calls. Every way in opens the same question; nothing reaches the DAW until it is answered, and the DAW is asked before anything is forgotten.
 * The app offers no new stack: a later read is not listed with where it was really recorded, so a stack could move nothing (#5131).
 */
export function useStackRetries({ journal, chapterId, lines, passageOf }: StackOptions): StackRetries {
  const daw = usePort('daw');
  const log = usePort('editStacks');
  const [stacks, setStacks] = useState<EditStackList['stacks']>([]);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const { caps: dawCaps, failed: dawFailed } = useDawCapabilities();
  const how = useMemo<StackHow | null>(() => (dawFailed ? { kind: 'refused', reason: NO_ANSWER } : dawCaps ? planStack(dawCaps) : null), [dawCaps, dawFailed]);
  const canUndo = dawCaps?.capabilities.undo_last?.available === true;

  const ids = useMemo(() => lines.map((l) => l.id).join('\n'), [lines]);
  useEffect(() => {
    let live = true;
    log.editingStacksList(chapterId).then(
      (list) => {
        if (live) setStacks(list.stacks);
      },
      (e: unknown) => {
        if (live) overlay.toast(why(e), { tone: 'error' });
      },
    );
    return () => {
      live = false;
    };
    // `ids` stands for `lines`: the records are read again when the set of lines changes, not on every render.
  }, [log, chapterId, ids, version]);

  const merged = useMemo<StackLine[]>(
    () =>
      lines.map((l) => {
        const stack = stacks.find((s) => s.passageId === l.id);
        return { ...l, stack: stack ? { base: stack.base, offsets: stack.offsets } : undefined };
      }),
    [lines, stacks],
  );

  const reasonFor = useCallback(
    (line?: StackLine): string | undefined => {
      if (!how) return CHECKING;
      if (how.kind === 'refused') return how.reason;
      return line ? keptReason(line) : undefined;
    },
    [how],
  );

  const act = useCallback(
    async (acting: StackActing, plan: StackPlan) => {
      const command = unstackCommand({ daw, log, onChange: refresh, canUndo }, acting, { chapterId, plan });
      const result = await journal.act<StackDone>(command);
      if (!result.ok) return overlay.toast(result.refusal.reason, pressError(result.refusal.code));
      const { id, value } = result.value;
      if (canUndo && acting.kind === 'daw') overlay.toastUndo(value.message, () => journal.undo(id), { entry: id });
      else overlay.toast(value.message);
    },
    [daw, log, refresh, chapterId, journal, canUndo],
  );

  const open = useCallback(
    (acting: StackActing, plan: StackPlan, source: readonly StackLine[]) => {
      const byId = new Map(source.map((l) => [l.id, l]));
      overlay.open({
        kind: 'dialog',
        dismissOnOutsidePress: false,
        returnFocus: returnToScript,
        title: STACK_TEXT.unstack,
        render: ({ close }) => (
          <StackDialog
            plan={plan}
            lines={byId}
            how={acting}
            canUndo={canUndo}
            onCancel={close}
            onConfirm={() => {
              close();
              void act(acting, plan);
            }}
          />
        ),
      });
    },
    [act, canUndo],
  );

  const requestUnstack = useCallback(
    async (passageId: string, takeIds?: readonly string[]) => {
      if (!how) return void overlay.toast(CHECKING, { tone: 'error' });
      if (how.kind === 'refused') return void overlay.toast(how.reason, { tone: 'error' });
      // The record is the truth for where the takes return to, so it is read again before asking.
      let fresh: StackLine[];
      try {
        const list = await log.editingStacksList(chapterId);
        fresh = merged.map((l) => {
          const stack = list.stacks.find((s) => s.passageId === l.id);
          return { ...l, stack: stack ? { base: stack.base, offsets: stack.offsets } : undefined };
        });
      } catch (e) {
        return void overlay.toast(why(e), { tone: 'error' });
      }
      const line = fresh.find((l) => l.id === passageId);
      if (!line) return;
      if (!canUnstack(line)) return void overlay.toast(line.kept ? KEPT_UNSTACK : NO_STACKED);
      const plan = unstackPlanOf([line], takeIds);
      if (!plan.groups.length) return void overlay.toast(NO_STACKED);
      open(how, plan, fresh);
    },
    [how, merged, log, chapterId, open],
  );

  const latest = useRef({ requestUnstack, reasonFor, merged, passageOf });
  useEffect(() => {
    latest.current = { requestUnstack, reasonFor, merged, passageOf };
  });
  useEffect(
    () =>
      registerWordMenuSection({
        order: 310,
        items: (selection) => {
          const l = latest.current;
          const found = l.passageOf(selection);
          const line = found && l.merged.find((m) => m.id === found.id);
          if (!line || !canUnstack(line)) return [];
          const off = l.reasonFor(line);
          return [{ key: 'unstack-takes', label: STACK_TEXT.unstack, ...(off ? { unavailable: off } : {}), onSelect: () => void l.requestUnstack(line.id) }];
        },
      }),
    [],
  );

  // Registered again whenever what it draws changes: the registry tells the takes under a line to draw again.
  useEffect(
    () =>
      registerTakeControl({
        id: 'stack',
        order: 40,
        render: ({ passage }): ReactNode => {
          const line = merged.find((m) => m.id === passage.id);
          return line ? <StackControls line={line} reason={reasonFor(line)} onUnstack={() => void requestUnstack(line.id)} /> : null;
        },
      }),
    [merged, reasonFor, requestUnstack],
  );

  return { how, lines: merged, requestUnstack, reasonFor };
}
