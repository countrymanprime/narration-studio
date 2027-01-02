import { useCallback, useState, type KeyboardEvent } from 'react';
import { useCommandProvider } from '../../input/commandProviders';
import { useCommand } from '../../input/useCommand';
import { gestureKeys } from '../../input/hints';
import { useUserKeymap } from '../../input/useUserKeymap';
import { keyLayerOpen } from '../../input/targets';
import { HEAR_LABEL, STOP_HEARING_LABEL } from './inspector/HearIt';
import { clamp } from '../../clamp';
import { onScreen } from '../../hooks/onScreen';
import { clickForPress } from '../primitives/echoGuard';

/** The Inspector's decision buttons by name: a key presses the button, so the stale-evidence guard and the toast are the button's own. */
export const DECISIONS = { pickup: 'Needs pickup', edit: 'Fix in edit', waive: 'Fine as read', defer: 'Defer' } as const;

/**
 * Presses the Inspector's control whose text or label starts with one of `names` ("Show in " for "Show in REAPER"), unless it is disabled. A control
 * off with a reason (`aria-disabled`) takes the press and does nothing but say why, as a click does.
 * Several names find a toggle under whichever label it has now (Hear it, or Stop hearing it).
 */
export function press(...names: string[]): void {
  const button = inspectorButton(...names);
  if (button && !button.disabled) clickForPress(button);
}

/** The Inspector's button whose text or label starts with one of `names`. */
export function inspectorButton(...names: string[]): HTMLButtonElement | undefined {
  const inspector = document.querySelector('aside[aria-label="Note"]');
  return [...(inspector?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) =>
    names.some((name) => b.getAttribute('aria-label')?.startsWith(name) || b.textContent?.startsWith(name)),
  );
}

const BROUGHT_INTO_VIEW = 'Note brought into view. Press the key again to mark it.';
const SELECTED_FIRST = 'Note selected. Press the key again to mark it.';

/** Whether the keyboard is in the notes list, which then goes to the row a note key moved to. */
const inNotes = (target: EventTarget | null) => target instanceof Element && target.closest('section[aria-label="Notes"]') !== null;

/**
 * Proof's keys as catalogue commands (mock `registerKeys('proof')`): Up and Down (J and K) move through the notes, Left and Right step
 * the chapter, Space hears the selected note (or stops it), P E W D decide it, and Escape goes back to All chapters (Ctrl+F is the shell's jump menu, which searches the notes). Registered while the
 * page is mounted, so the footer, the shortcut sheet and Settings show them from the catalogue.
 */
export function useProofKeys({
  order,
  selectedId,
  select,
  step,
  allChapters,
  toAllChapters,
}: {
  order: readonly string[];
  selectedId: string | null;
  /** `inList`: the key was pressed in the notes list, which the keyboard then stays with. `key`: the keyboard key that is down for this move. */
  select: (id: string, inList: boolean, key?: string) => void;
  step: (direction: -1 | 1) => void;
  allChapters: boolean;
  toAllChapters: () => void;
}): { notice: string; onRowKeyDown: (event: KeyboardEvent<HTMLElement>) => void } {
  // Said to a screen reader when a decision key only showed the note, for the note it showed.
  const [shownFirst, setShownFirst] = useState<string | null>(null);
  const [selectedFirst, setSelectedFirst] = useState<string | null>(null);
  // Opening a chapter leaves the page at the top (#4631), so the selected note can be below the window. A decision key never acts on a note
  // nobody can see: with neither its row nor the Note panel on screen, the first press only brings the row into view.
  // Nor on a note the list does not show (#4672): the first press selects the first listed one (asking first about unsaved text, as J and K do).
  const decide = (name: string) => {
    if (selectedId !== null && !order.includes(selectedId)) {
      const first = order[0];
      if (first === undefined) return;
      select(first, false);
      setSelectedFirst(first);
      requestAnimationFrame(() => document.querySelector('section[aria-label="Notes"] tr[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' }));
      return;
    }
    setSelectedFirst(null);
    const row = document.querySelector('section[aria-label="Notes"] tr[aria-current="true"]');
    if (row && !onScreen(row) && !onScreen(document.querySelector('aside[aria-label="Note"]'))) {
      row.scrollIntoView?.({ block: 'center' });
      setShownFirst(selectedId);
      return;
    }
    setShownFirst(null);
    press(name);
  };
  const move = (delta: -1 | 1, target: EventTarget | null, key?: string) => {
    if (order.length === 0) return;
    const at = selectedId === null ? -1 : order.indexOf(selectedId);
    const next = order[at < 0 ? (delta > 0 ? 0 : order.length - 1) : clamp(at + delta, 0, order.length - 1)];
    if (next === undefined) return;
    select(next, inNotes(target), key);
  };
  useCommand('proof.note.next', ({ target, key }) => move(1, target, key));
  useCommand('proof.note.prev', ({ target, key }) => move(-1, target, key));
  useCommand('proof.chapter.next', () => step(1));
  useCommand('proof.chapter.prev', () => step(-1));
  useCommand('proof.note.hear', () => press(HEAR_LABEL, STOP_HEARING_LABEL), selectedId !== null);
  useCommand('proof.decide.pickup', () => decide(DECISIONS.pickup), selectedId !== null);
  useCommand('proof.decide.edit', () => decide(DECISIONS.edit), selectedId !== null);
  useCommand('proof.decide.waive', () => decide(DECISIONS.waive), selectedId !== null);
  useCommand('proof.decide.defer', () => decide(DECISIONS.defer), selectedId !== null);
  useCommand(
    'proof.escape',
    () => {
      // A dialog, menu or popover that is showing has Escape; one already closing does not.
      if (!keyLayerOpen()) toAllChapters();
    },
    !allChapters,
  );
  // The jump menu offers the chapter steps with their keys while Proof is showing (mock `registerCommands`).
  const keymap = useUserKeymap();
  const next = keymap['proof.chapter.next']?.[0];
  const prev = keymap['proof.chapter.prev']?.[0];
  useCommandProvider(
    useCallback(
      () => [
        { id: 'proof.jump.chapter.next', group: 'Proof', label: 'Next chapter', keys: next && gestureKeys(next), run: () => step(1) },
        { id: 'proof.jump.chapter.prev', group: 'Proof', label: 'Previous chapter', keys: prev && gestureKeys(prev), run: () => step(-1) },
      ],
      [step, next, prev],
    ),
  );
  // Home and End from a note's row go to the first and last listed note, as on Master & QC and in the Story Bible (#4984).
  const onRowKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if ((event.key !== 'Home' && event.key !== 'End') || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!(event.target as Element).matches('section[aria-label="Notes"] tr[data-row]')) return;
    event.preventDefault();
    const end = order[event.key === 'Home' ? 0 : order.length - 1];
    if (end !== undefined) select(end, true, event.code);
  };
  let notice = '';
  if (selectedFirst !== null && selectedFirst === selectedId) notice = SELECTED_FIRST;
  else if (shownFirst !== null && shownFirst === selectedId) notice = BROUGHT_INTO_VIEW;
  return { notice, onRowKeyDown };
}
