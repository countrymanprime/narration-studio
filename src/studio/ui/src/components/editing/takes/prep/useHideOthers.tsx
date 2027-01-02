import { askFocus, type AskedFocus } from '../../../../hooks/focusIsLost';
import { menuKey, useKeymapInView } from '../../../../input/commandKey';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { DawResult } from '../../../../api/contracts/daw';
import { apiErrorMessage } from '../../../../api/errorMessage';
import { overlay, pressError } from '../../../../overlay/overlayService';
import { usePort } from '../../../../ports/usePort';
import type { DawClient } from '../../../../ports/daw';
import { dawUndoRefusal, type Command, type Journal, type Result } from '../../../../studio/journal/createJournal';
import type { EditingKeyHandlers } from '../../keys/useEditingKeys';
import { registerWordMenuSection, type WordMenuSelection } from '../../menu/wordMenuRegistry';
import { LINE_BUSY, createLineBusy, type LineBusy } from '../keepTake';
import { registerTakeControl } from '../takeControls';
import { choosableTakes, type LinePassage, type LineTake, type TakesGate } from '../types';
import { useTakesGate } from '../useTakesGate';
import { HideOthersConfirmBody } from './HideOthersConfirm';
import { HideButton } from './PrepControls';
import { useDawCapabilities } from '../../../../hooks/useDawCapabilities';
import { pluralWord, plural, formatCount } from '../../../../plural';

/** Why a hide has no Undo where the DAW has none to give (the built-in recorder). */
export const HIDE_STAYS = 'The app cannot undo this hide. Nothing was deleted, and you can look at the takes again here.';
const KEEP_FIRST = 'Keep a take first.';
const NO_OTHERS = 'There are no other takes to hide.';

export interface HideOthersOptions {
  journal: Pick<Journal, 'act' | 'undo'>;
  /** The take the DAW said it kept for each line, by line id (`useKeepTakes`). */
  kept: Readonly<Record<string, string>>;
  /** The line the keys are on, or null. */
  current: () => LinePassage | null;
  /** The line a word-menu selection is in, or null. */
  passageOf: (selection: WordMenuSelection) => LinePassage | null;
  /** The lines a Keep or a Hide is changing, shared with `useKeepTakes` so neither starts under the other. */
  busy?: LineBusy;
}

export interface HideOthers {
  /** The takes hidden for a line, by take id. */
  hiddenIds: (passageId: string) => readonly string[];
  /** The passage as the page draws it: its hidden takes left out unless the narrator is looking at them. */
  shown: (passage: LinePassage) => LinePassage;
  /** Asks, then mutes every take but the kept one. Needs a kept take. */
  hideOthers: (passage: LinePassage) => Promise<void>;
  /** H: hides the others; with them hidden, looks at them or puts them away. No DAW call for the looking. */
  toggle: (passage: LinePassage) => Promise<void>;
  /** The key the Editing page binds. */
  handlers: Required<Pick<EditingKeyHandlers, 'hideOthers'>>;
}

const refusal = (r: DawResult): Result<never> => {
  const sentence = (r.refused ?? r.message ?? '').trim();
  return { ok: false, refusal: { code: r.code ?? 'daw_refused', reason: sentence || 'Could not hide the other takes.' } };
};

/**
 * Mutes the other takes in the DAW (one undo step there). Nothing is deleted. A DAW that muted nothing is a refusal, so no entry is made.
 * Undo takes that step back in the DAW, then `onUndone` shows the takes in the page again.
 */
function hideCommand(daw: DawClient, passage: LinePassage, keptId: string, count: number, canUndo: boolean, onUndone: () => void): Command<DawResult> {
  return {
    label: `Hid ${formatCount(count)} other ${pluralWord(count, 'take')}`,
    touches: [`takes/${passage.id}`],
    daw: true,
    async run() {
      let result: DawResult;
      try {
        result = await daw.hideTakes(passage.chapterId, passage.firstToken, passage.lastToken, keptId);
      } catch (error) {
        return { ok: false, refusal: { code: 'daw_failed', reason: `Could not hide the other takes: ${apiErrorMessage(error)}` } };
      }
      if (!result.ok || !result.changed) return refusal(result);
      return { ok: true, value: result };
    },
    ...(canUndo
      ? {
          dawAction: () => ({ kind: 'hide_takes' as const, steps: 1 }),
          async undo() {
            const res = await daw.undoLast('hide_takes', 1).catch((error: unknown) => ({ ok: false, message: apiErrorMessage(error), code: 'unconfirmed' }));
            if (!res.ok) return dawUndoRefusal(res);
            onUndone();
            return { ok: true as const, value: res };
          },
        }
      : { notUndoableReason: HIDE_STAYS }),
  };
}

/**
 * Hide the other takes once one is kept: the DAW mutes them, asked first, and nothing is deleted. "Look at them again" shows and hides them in the
 * page without a DAW call. Registers the "Hide the other takes" and "Look at hidden takes" controls in the footer of the line's takes and the word
 * menu item.
 */
export function useHideOthers({ journal, kept, current, passageOf, busy: shared }: HideOthersOptions): HideOthers {
  const own = useRef<LineBusy>(createLineBusy());
  const busy = shared ?? own.current;
  const daw = usePort('daw');
  const gate = useTakesGate();
  const [hidden, setHidden] = useState<Record<string, readonly string[]>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const { caps: dawCaps } = useDawCapabilities();
  const dawName = dawCaps ? (dawCaps.daw === 'none' ? 'the built-in recorder' : dawCaps.daw) : 'the DAW';
  const canUndo = dawCaps?.capabilities.undo_last?.available === true;

  // The focus a hide or its Undo asked for, until the page has drawn the button that takes the removed one's place.
  const focusAfter = useRef<{ ask: AskedFocus; from: Element | null; button: string } | null>(null);
  useLayoutEffect(() => {
    const asked = focusAfter.current;
    if (!asked) return;
    focusAfter.current = null;
    // Judged on the page as now drawn: a keyboard whose control is still there and on stays, or goes back there when the question closes.
    if (hasNoPlace(asked.from)) asked.ask.give(() => takeButton(asked.button));
    asked.ask.cancel();
  }, [hidden]);

  const hiddenIds = useCallback((id: string): readonly string[] => hidden[id] ?? [], [hidden]);
  const othersOf = (passage: LinePassage): string[] => {
    const keptId = kept[passage.id];
    return choosableTakes(passage.takes)
      .filter((t) => t.id !== keptId && !(hidden[passage.id] ?? []).includes(t.id))
      .map((t) => t.id);
  };

  const shown = useCallback(
    (passage: LinePassage): LinePassage => {
      const ids = hidden[passage.id] ?? [];
      return ids.length === 0 || revealed[passage.id] ? passage : { ...passage, takes: passage.takes.filter((t) => !ids.includes(t.id)) };
    },
    [hidden, revealed],
  );

  const hideAsked = useCallback(
    async (passage: LinePassage, keptTake: LineTake, others: string[]) => {
      // Read before the question takes the keyboard: from the script, the question gives it back there.
      const from = document.activeElement;
      const yes = await overlay.confirm({
        title: 'Hide the other takes?',
        body: <HideOthersConfirmBody keptLabel={keptTake.label} count={others.length} dawName={dawName} canUndo={canUndo} />,
        confirmLabel: 'Hide takes',
      });
      if (!yes) return;
      // The button that was pressed goes with the takes it hides, so focus is asked for here and given to what takes its place.
      const ask = askFocus();
      const showAgain = () => {
        // The look-at button goes with the hide; Hide the other takes stands in its place.
        const look = takeButton(`${passage.id}-look`);
        if (look && document.activeElement === look) focusAfter.current = { ask: askFocus(), from: look, button: passage.id };
        setHidden((h) => ({ ...h, [passage.id]: (h[passage.id] ?? []).filter((id) => !others.includes(id)) }));
      };
      const result = await journal.act(hideCommand(daw, passage, keptTake.id, others.length, canUndo, showAgain));
      if (!result.ok) {
        ask.cancel();
        return void overlay.toast(result.refusal.reason, pressError(result.refusal.code));
      }
      focusAfter.current = { ask, from, button: `${passage.id}-look` };
      setHidden((h) => ({ ...h, [passage.id]: [...(h[passage.id] ?? []), ...others] }));
      setRevealed((r) => ({ ...r, [passage.id]: false }));
      const { id, value } = result.value;
      // The DAW's own sentence alone: two lines beside Undo, and one count.
      if (canUndo) overlay.toastUndo(value.message, () => journal.undo(id), { entry: id });
      else overlay.toast(value.message);
    },
    [daw, dawName, canUndo, journal],
  );

  const hideOthers = useCallback(
    async (passage: LinePassage) => {
      const keptId = kept[passage.id];
      const keptTake = passage.takes.find((t) => t.id === keptId);
      if (!keptTake) return void overlay.toast(KEEP_FIRST);
      const others = othersOf(passage);
      if (others.length === 0) return void overlay.toast(NO_OTHERS);
      // Before the question: a DAW that cannot do it says so now, and one that is off opens its dialog (#5053).
      if (!gate.ok) return void overlay.toast(gate.reason, pressError(gate.code));
      const doing = busy.get(passage.id);
      if (doing) {
        // The same Hide pressed again is already on its way; a Keep still pending would change which take the others are the others of.
        if (doing === 'keep') overlay.toast(LINE_BUSY);
        return;
      }
      busy.set(passage.id, 'hide');
      try {
        await hideAsked(passage, keptTake, others);
      } finally {
        busy.delete(passage.id);
      }
    },
    // `othersOf` reads `kept` and `hidden`, both listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kept, hidden, busy, hideAsked, gate],
  );

  const toggle = useCallback(
    async (passage: LinePassage) => {
      if (!kept[passage.id]) return void overlay.toast(KEEP_FIRST);
      if (othersOf(passage).length > 0) return hideOthers(passage);
      if ((hidden[passage.id] ?? []).length > 0) setRevealed((r) => ({ ...r, [passage.id]: !r[passage.id] }));
      else overlay.toast(NO_OTHERS);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kept, hidden, hideOthers],
  );

  const keymap = useKeymapInView();
  const latest = useRef({ toggle, hideOthers, current, passageOf, othersOf, gate, kept, hidden, revealed, keymap });
  latest.current = { toggle, hideOthers, current, passageOf, othersOf, gate, kept, hidden, revealed, keymap };

  useEffect(() => {
    const offHide = registerTakeControl({
      id: 'hide-others',
      order: 10,
      render: ({ passage }): ReactNode => {
        const l = latest.current;
        const others = l.othersOf(passage).length;
        if (choosableTakes(passage.takes).length < 2 || others === 0) return null;
        const reason = reasonToHold(l.gate, l.kept[passage.id]);
        return <HideButton id={passage.id} label={`Hide the other ${plural(others, 'take')}`} reason={reason} onPress={() => void l.hideOthers(passage)} />;
      },
    });
    const offLook = registerTakeControl({
      id: 'look-at-hidden',
      order: 11,
      render: ({ passage }): ReactNode => {
        const l = latest.current;
        const count = (l.hidden[passage.id] ?? []).length;
        if (count === 0) return null;
        const label = `${l.revealed[passage.id] ? 'Put away' : 'Look at'} ${formatCount(count)} hidden ${pluralWord(count, 'take')}`;
        return <HideButton id={`${passage.id}-look`} label={label} onPress={() => void l.toggle(passage)} />;
      },
    });
    const offMenu = registerWordMenuSection({
      order: 310,
      items: (selection) => {
        const l = latest.current;
        const passage = l.passageOf(selection);
        if (!passage || choosableTakes(passage.takes).length < 2) return [];
        const hiddenCount = (l.hidden[passage.id] ?? []).length;
        const hiding = l.othersOf(passage).length > 0;
        if (!hiding && hiddenCount === 0) return [];
        const label = hiding ? 'Hide the other takes' : `${l.revealed[passage.id] ? 'Put away' : 'Look at'} the hidden takes`;
        const off = hiding ? reasonToHold(l.gate, l.kept[passage.id]) : undefined;
        return [
          {
            key: 'hide-others',
            label,
            ...menuKey(l.keymap, 'editing.hide-others'),
            ...(off !== undefined ? { unavailable: off } : {}),
            onSelect: () => void l.toggle(passage),
          },
        ];
      },
    });
    return () => {
      offHide();
      offLook();
      offMenu();
    };
  }, [gate, kept, hidden, revealed]);

  const hideKey = useCallback(() => {
    const passage = latest.current.current();
    if (passage) void latest.current.toggle(passage);
  }, []);

  return { hiddenIds, shown, hideOthers, toggle, handlers: { hideOthers: hideKey } };
}

/** Whether the keyboard asked from `from` has no place to stay: it was nowhere or in a menu, or its control has gone or is off. */
const hasNoPlace = (from: Element | null): boolean =>
  !from || from === document.body || !from.isConnected || from.matches('main, :disabled') || from.closest('[role="menu"], [hidden], [inert]') !== null;

const takeButton = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-thide="${id}"]`);

/** Why Hide the others is off now: the DAW cannot mute, or no take is kept. */
function reasonToHold(gate: TakesGate, keptId: string | undefined): string | undefined {
  if (!gate.ok) return gate.reason;
  return keptId === undefined ? KEEP_FIRST : undefined;
}
