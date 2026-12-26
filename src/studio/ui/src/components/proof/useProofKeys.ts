import { useCallback, useState } from 'react';
import { useCommandProvider } from '../../input/commandProviders';
import { useCommand } from '../../input/useCommand';
import { HEAR_LABEL, STOP_HEARING_LABEL } from './inspector/HearIt';
import { clamp } from '../../clamp';

/** The Inspector's decision buttons by name: a key presses the button, so the stale-evidence guard and the toast are the button's own. */
export const DECISIONS = { pickup: 'Needs pickup', edit: 'Fix in edit', waive: 'Fine as read', defer: 'Defer' } as const;

/** A dialog, menu or popover is showing: Escape is theirs. */
const layerOpen = () => document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]') !== null;

/**
 * Presses the Inspector's control whose text or label starts with one of `names` ("Show in " for "Show in REAPER"), unless it is disabled. A control
 * off with a reason (`aria-disabled`) takes the press and does nothing but say why, as a click does.
 * Several names find a toggle under whichever label it has now (Hear it, or Stop hearing it).
 */
export function press(...names: string[]): void {
  const inspector = document.querySelector('aside[aria-label="Note"]');
  const button = [...(inspector?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) =>
    names.some((name) => b.getAttribute('aria-label')?.startsWith(name) || b.textContent?.startsWith(name)),
  );
  if (button && !button.disabled) button.click();
}

/** Whether any of `el` can be seen: not scrolled out of the window, nor under the header or the key bar. Where nothing is laid out it counts as seen. */
function onScreen(el: Element | null): boolean {
  if (!el) return false;
  if (typeof document.elementFromPoint !== 'function') return true;
  const box = el.getBoundingClientRect();
  const top = Math.max(box.top, 0);
  const bottom = Math.min(box.bottom, window.innerHeight);
  if (bottom <= top) return false;
  return el.contains(document.elementFromPoint(box.left + box.width / 2, (top + bottom) / 2));
}

const BROUGHT_INTO_VIEW = 'Note brought into view. Press the key again to mark it.';
const SELECTED_FIRST = 'Note selected. Press the key again to mark it.';

/** The notes panel steps its own rows while focus is in it; the page's keys step only from elsewhere, so a key never moves twice. */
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
  select: (id: string) => void;
  step: (direction: -1 | 1) => void;
  allChapters: boolean;
  toAllChapters: () => void;
}): string {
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
      select(first);
      setSelectedFirst(first);
      requestAnimationFrame(() => document.querySelector('section[aria-label="Notes"] tr[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }));
      return;
    }
    setSelectedFirst(null);
    const row = document.querySelector('section[aria-label="Notes"] tr[aria-selected="true"]');
    if (row && !onScreen(row) && !onScreen(document.querySelector('aside[aria-label="Note"]'))) {
      row.scrollIntoView?.({ block: 'center' });
      setShownFirst(selectedId);
      return;
    }
    setShownFirst(null);
    press(name);
  };
  const move = (delta: -1 | 1, target: EventTarget | null) => {
    if (inNotes(target) || order.length === 0) return;
    const at = selectedId === null ? -1 : order.indexOf(selectedId);
    const next = order[at < 0 ? (delta > 0 ? 0 : order.length - 1) : clamp(at + delta, 0, order.length - 1)];
    if (next !== undefined) select(next);
  };
  useCommand('proof.note.next', ({ target }) => move(1, target));
  useCommand('proof.note.prev', ({ target }) => move(-1, target));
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
      if (!layerOpen()) toAllChapters();
    },
    !allChapters,
  );
  // The jump menu offers the chapter steps with their keys while Proof is showing (mock `registerCommands`).
  useCommandProvider(
    useCallback(
      () => [
        { id: 'proof.jump.chapter.next', group: 'Proof', label: 'Next chapter', hint: '→', run: () => step(1) },
        { id: 'proof.jump.chapter.prev', group: 'Proof', label: 'Previous chapter', hint: '←', run: () => step(-1) },
      ],
      [step],
    ),
  );
  if (selectedFirst !== null && selectedFirst === selectedId) return SELECTED_FIRST;
  return shownFirst !== null && shownFirst === selectedId ? BROUGHT_INTO_VIEW : '';
}
