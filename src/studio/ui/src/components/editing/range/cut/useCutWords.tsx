import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { EditCut } from '../../../../api/contracts/editCuts';
import { overlay, pressError } from '../../../../overlay/overlayService';
import { usePort } from '../../../../ports/usePort';
import type { Journal } from '../../../../studio/journal/createJournal';
import { registerSelectionAction } from '../../bar/selectionActions';
import { registerFlagAction } from '../../flags/flagActions';
import type { ContextMenuItem } from '../../../primitives/ContextMenu';
import { registerWordMenuSection } from '../../menu/wordMenuRegistry';
import { summarize, type SelSummary } from '../../model';
import { useEditingPage } from '../../script/EditingPageState';
import { cutScope, docCutsOf, snapEnd, type RangeLocator, inTitle, inTitleReason } from '../common/locate';
import { spanForKeys } from '../common/spanRequest';
import type { Span } from '../../ribbon/rangeMath';
import { BUILT_IN, planRange, type RangePlan } from '../common/rangePlan';
import { DeleteButton, MuteButton, RestoreButton } from './CutButtons';
import { CutDialog, cutTitle } from './CutDialog';
import { cutCommand, cutRefusal, type CutOptions } from './cutCommand';
import { returnToScript } from '../../script/returnToScript';
import { useDawCapabilities } from '../../../../hooks/useDawCapabilities';

export interface CutWordsOptions {
  journal: Pick<Journal, 'act' | 'undo' | 'subscribe'>;
  chapterId: string;
  chapterName: string;
  /** The chapter's stored cuts as the page last read them. */
  cuts: readonly EditCut[];
  locator: RangeLocator;
  /** The chapter's cuts after a cut, an undo or a forgotten record; the page rebuilds its document from them. */
  onCuts: (cuts: EditCut[]) => void;
  /** The caps of the narrator's Undo key (`undo.last` in their keymap), shown beside the delete toast's Undo; none when it has no keyboard gesture. */
  undoKeys?: readonly string[];
  /** The same key as an `aria-keyshortcuts` value. */
  undoShortcut?: string;
}

export interface CutWords {
  /** The plan for the DAW now, or null until it has answered. */
  plan: RangePlan | null;
  /** Asks first, then cuts (or mutes) the words. A refusal is a toast and nothing opens. */
  ask: (keys: readonly string[], mute: boolean) => void;
  /** Puts cut words back through the history, or says where to undo them and offers to forget the record. */
  restore: (keys: readonly string[]) => Promise<void>;
  /** The Delete and M key handlers for `useEditingKeys`, on the page's selection. */
  remove: () => void;
  mute: () => void;
  /** Why Delete and Mute are off for a selection, or ''. */
  refusalOf: (summary: SelSummary) => string;
}

const NO_ANSWER = 'Could not ask the DAW what it can do.';

/** The DAW's own sentence for an undo it must make, and the offer to forget the record once it has. */
const undoThere = (dawName: string): string => `Undo it in ${dawName} (Edit > Undo). The app can only undo what it did this session.`;

/**
 * Delete words and audio, and Mute: registers the bar and toolbar actions, the word menu section and the flag card's slot, and answers the
 * Delete and M keys. Every way in opens the same question; nothing reaches the DAW until it is answered.
 */
export function useCutWords({ journal, chapterId, chapterName, cuts, locator, onCuts, undoKeys, undoShortcut }: CutWordsOptions): CutWords {
  const { doc, selected, state } = useEditingPage();
  const daw = usePort('daw');
  const log = usePort('editCuts');
  const alignment = usePort('alignment');
  const { caps: dawCaps, failed: dawFailed } = useDawCapabilities();
  const plan = useMemo<RangePlan | null>(
    () => (dawFailed ? { kind: 'refused', reason: NO_ANSWER } : dawCaps ? planRange(dawCaps, 'cut_range') : null),
    [dawCaps, dawFailed],
  );
  const dawName = dawCaps ? (dawCaps.daw === 'none' || dawCaps.daw === 'Built-in' ? BUILT_IN : dawCaps.daw) : 'the DAW';
  /** The history entry each cut made this session was recorded in. */
  const entries = useRef(new Map<string, number>());

  // An Undo can land after the page was left and opened again (a slow link), when the cut's own `onCuts` belongs to the page that is gone:
  // every change of the history reads the records again (#3752).
  const held = useRef(cuts);
  useEffect(() => {
    held.current = cuts;
  }, [cuts]);
  useEffect(() => {
    let live = true;
    // Only the newest read is passed on: an older answer may come after a newer one and take a new cut off the page.
    let latest = 0;
    const read = async () => {
      const mine = ++latest;
      try {
        const change = await log.editingCutsList(chapterId);
        if (mine !== latest) return;
        // Only a difference is passed on: the page rebuilds its document from the list it is given.
        if (live && JSON.stringify(change.cuts) !== JSON.stringify(held.current)) onCuts(change.cuts);
      } catch {
        // The cuts on screen stay: the page's own read says when they cannot be read.
      }
    };
    const stop = journal.subscribe(() => void read());
    return () => {
      live = false;
      stop();
    };
  }, [journal, log, chapterId, onCuts]);

  const docCuts = useMemo(() => docCutsOf(cuts), [cuts]);
  const refusalOf = useCallback((sum: SelSummary) => cutRefusal(plan, sum, locator), [plan, locator]);

  const run = useCallback(
    async (summary: SelSummary, options: CutOptions, mute: boolean, span?: Span) => {
      if (!plan || plan.kind === 'refused') return;
      const result = await journal.act(cutCommand({ daw, log, onCuts }, plan, { chapterId, summary, options, mute, locator, ...(span ? { span } : {}) }));
      if (!result.ok) return overlay.toast(result.refusal.reason, pressError(result.refusal.code));
      const { id, value } = result.value;
      value.ids.forEach((cut) => entries.current.set(cut, id));
      overlay.toastUndo(
        value.message,
        async () => {
          const undone = await journal.undo(id);
          if (undone.ok) value.ids.forEach((cut) => entries.current.delete(cut));
          return undone;
        },
        // The narrator's Undo key beside the Undo: the toast is short-lived and far from the script in Tab order, and the key reaches it from where the narrator is (#4246).
        { entry: id, ...(undoKeys ? { keys: undoKeys } : {}), ...(undoShortcut ? { shortcut: undoShortcut } : {}) },
      );
      if (value.refused) overlay.toast(value.refused, { tone: 'error' });
    },
    [plan, journal, daw, log, onCuts, chapterId, locator, undoKeys, undoShortcut],
  );

  const ask = useCallback(
    (asked: readonly string[], mute: boolean) => {
      // Words with no place in the audio at the edge of the selection cannot be named to the DAW, so the question is about the others.
      const { keys, stays } = cutScope(doc, asked, { token: (k) => locator.said?.(k) ?? locator.token(k) ?? locator.spoken?.(k) });
      const span = spanForKeys(state.span, asked, selected);
      const sum = summarize(doc, [...keys], docCuts, (t) => t);
      // Asked of every word asked for: the title's words may have no token, and would be dropped above before anyone looked (#4561).
      const title = plan && plan.kind !== 'refused' && inTitle(summarize(doc, [...asked], docCuts, (t) => t));
      const why = title ? inTitleReason(plan.kind === 'recorder' ? null : plan.dawName) : refusalOf(sum);
      if (why) return overlay.toast(why, pressError(plan?.kind === 'refused' ? plan.code : undefined));
      if (!plan || plan.kind === 'refused') return;
      const snap = (at: number) => snapEnd(alignment, chapterId, locator, at);
      overlay.open({
        kind: 'dialog',
        dismissOnOutsidePress: false,
        returnFocus: returnToScript,
        title: cutTitle(sum.audible.length, mute),
        render: ({ close }) => (
          <CutDialog
            doc={doc}
            keys={keys}
            stays={stays}
            cuts={docCuts}
            mute={mute}
            plan={plan}
            chapterName={chapterName}
            locator={locator}
            span={span}
            snap={snap}
            onCancel={close}
            onConfirm={(summary, options) => {
              close();
              void run(summary, options, mute, span);
            }}
          />
        ),
      });
    },
    [doc, docCuts, refusalOf, plan, alignment, chapterId, chapterName, locator, run, state.span, selected],
  );

  const restore = useCallback(
    async (keys: readonly string[]) => {
      const ids = [...new Set(keys.map((k) => doc.items[doc.index.get(k) ?? -1]?.cut).filter((c): c is string => !!c))];
      const done = new Set<number>();
      for (const cut of ids) {
        const entry = entries.current.get(cut);
        // One entry holds every range of one cut: undoing it once restores them all.
        if (entry !== undefined && done.has(entry)) continue;
        const undone = entry === undefined ? null : await journal.undo(entry);
        if (undone?.ok && entry !== undefined) {
          done.add(entry);
          entries.current.forEach((e, c) => e === entry && entries.current.delete(c));
          overlay.toast('Restored the words and their audio.');
          continue;
        }
        // Another project is open: the other cuts are not looked for there, where their ids name other records (#4069).
        if (undone && !undone.ok && ['project-changed', 'gone'].includes(undone.refusal.code)) {
          overlay.toast(undone.refusal.reason, { tone: 'error' });
          break;
        }
        if (undone && !undone.ok && !['daw-last-action', 'daw-unchecked', 'not-undoable', 'already-undone'].includes(undone.refusal.code)) {
          overlay.toast(undone.refusal.reason, { tone: 'error' });
          continue;
        }
        // No answer about the DAW's last action is said as that. The record can still be forgotten after an undo made in the DAW.
        const why = undone && !undone.ok && undone.refusal.code === 'daw-unchecked' ? undone.refusal.reason : undoThere(dawName);
        overlay.toast(why, {
          action: {
            label: 'Forget the cut',
            onAction: () =>
              void log.editingCutRemove(chapterId, cut).then(
                (change) => onCuts(change.cuts),
                (e: unknown) => overlay.toast(e instanceof Error ? e.message : String(e), { tone: 'error' }),
              ),
          },
        });
      }
    },
    [doc, journal, dawName, log, chapterId, onCuts],
  );

  const latest = useRef({ ask, restore, refusalOf });
  useEffect(() => {
    latest.current = { ask, restore, refusalOf };
  });
  useEffect(() => {
    const removers = [
      registerSelectionAction({
        id: 'cut.restore',
        order: 5,
        where: 'both',
        render: ({ keys, allCut }) =>
          allCut ? (
            <RestoreButton
              onClick={() => {
                // The button goes with the cut: the keyboard goes to the script, not the page, where Enter is Keep take.
                returnToScript()?.focus();
                void latest.current.restore(keys);
              }}
            />
          ) : null,
      }),
      registerSelectionAction({
        id: 'cut.mute',
        order: 20,
        where: 'both',
        render: ({ keys, summary, allCut }) =>
          allCut ? null : <MuteButton reason={latest.current.refusalOf(summary) || undefined} onClick={() => latest.current.ask(keys, true)} />,
      }),
      registerSelectionAction({
        id: 'cut.delete',
        order: 30,
        where: 'both',
        render: ({ keys, summary, allCut, place }) =>
          allCut ? null : (
            <DeleteButton
              separated={place === 'toolbar'}
              reason={latest.current.refusalOf(summary) || undefined}
              onClick={() => latest.current.ask(keys, false)}
            />
          ),
      }),
      registerWordMenuSection({
        order: 100,
        items: ({ keys, summary }): ContextMenuItem[] => {
          const why = latest.current.refusalOf(summary);
          const off = why ? { unavailable: why } : {};
          const allCut = summary.items.length > 0 && summary.items.every((i) => i.cut);
          return [
            { key: 'cut-mute', label: 'Mute these words (keep the audio)', icon: 'hideExample', ...off, onSelect: () => latest.current.ask(keys, true) },
            { key: 'cut-delete', label: 'Delete words and audio…', icon: 'delete', ...off, onSelect: () => latest.current.ask(keys, false) },
            ...(allCut ? [{ key: 'cut-restore', label: 'Restore these words', icon: 'undo' as const, onSelect: () => void latest.current.restore(keys) }] : []),
          ];
        },
      }),
      registerFlagAction('deleteWords', (keys) => latest.current.ask(keys, false)),
    ];
    return () => removers.forEach((off) => off());
  }, [plan]);

  const remove = useCallback(() => ask(selected, false), [ask, selected]);
  const mute = useCallback(() => ask(selected, true), [ask, selected]);
  return { plan, ask, restore, remove, mute, refusalOf };
}
