// Selecting words of the script by keyboard (#4382), with the keys Editing extends its selection by: Shift+Right takes the first word on screen (or of the
// line the keyboard is on) and then one more, Shift+Left gives one back, and with words selected Right and Left move to the next word. A selection stays in
// its paragraph, as a mark does. It is the browser's own selection, so the toolbar, the menu and the marks read it as they read a mouse's.
import { getSelection, selectPlace } from './getSelection';
import { openContextMenu } from '../../../../primitives/openContextMenu';

export type WordStep = 'extend' | 'shrink' | 'next' | 'previous';
type Span = { start: number; end: number };

// Marks belong to their letter: a decomposed accent, a vowel sign or a Hebrew point never ends a word.
const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['\u2019-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu;
const wordsOf = (text: string): Span[] => Array.from(text.matchAll(WORD), (match) => ({ start: match.index, end: match.index + match[0].length }));

/** The selection after `step` from `from`, or `from` where the paragraph has no further word. Null for a paragraph with no words. */
export function stepWords(text: string, from: Span | null, step: WordStep): Span | null {
  const words = wordsOf(text);
  if (!words.length) return null;
  if (!from) return words[0];
  const after = words.find((word) => word.end > from.end);
  const before = [...words].reverse().find((word) => word.start < from.start);
  if (step === 'next') return words.find((word) => word.start >= from.end) ?? from;
  if (step === 'previous') return before ?? from;
  if (step === 'extend') return after ? { start: from.start, end: after.end } : from;
  // Give back the last word; with one word left, take the one before it instead.
  const kept = words.filter((word) => word.start >= from.start && word.end < from.end).pop();
  if (kept) return { start: from.start, end: kept.end };
  return before ? { start: before.start, end: from.end } : from;
}

/** A run of words in one paragraph of the reader. */
export type Words = Span & { paragraphId: string };

const paragraphsIn = (scroller: HTMLElement): HTMLElement[] => Array.from(scroller.querySelectorAll<HTMLElement>('p[data-pid]'));
const paragraphIn = (scroller: HTMLElement, id: string): HTMLElement | undefined => paragraphsIn(scroller).find((item) => item.dataset.pid === id);

/** Selects the words and answers whether they are wholly in sight (a range with no size is one not measured, and counts). */
function selectShown(paragraph: HTMLElement, span: Span, view: DOMRect): boolean {
  selectPlace(paragraph, span.start, span.end);
  const box = window.getSelection()?.getRangeAt(0).getBoundingClientRect?.();
  return !box?.height || (box.top >= view.top && box.bottom <= view.bottom);
}

function outOfSight(scroller: HTMLElement): boolean {
  const box = window.getSelection()?.getRangeAt(0).getBoundingClientRect?.();
  const view = scroller.getBoundingClientRect();
  return Boolean(box?.height) && (box!.bottom <= view.top || box!.top >= view.bottom);
}

/** The current search match of a paragraph, as offsets in its text. The reader's layers can split one match over several elements. */
function matchIn(paragraph: HTMLElement): Span | null {
  const parts = paragraph.querySelectorAll('.a-find-cur');
  if (!parts.length) return null;
  const before = document.createRange();
  before.selectNodeContents(paragraph);
  before.setEnd(parts[0], 0);
  const start = before.toString().length;
  return { start, end: start + Array.from(parts, (part) => part.textContent ?? '').join('').length };
}

/**
 * Where a new selection begins: the words just left (`left`) if they are still in sight, else on the line `from` (the search match, or its first word on
 * screen), else the first word on screen after it.
 */
function beginAt(from: string | undefined, left: Words | null, scroller: HTMLElement): { paragraph: HTMLElement; span: Span } | null {
  const view = scroller.getBoundingClientRect();
  const all = paragraphsIn(scroller);
  const old = left && all.find((item) => item.dataset.pid === left.paragraphId);
  if (old && left && selectShown(old, left, view)) return { paragraph: old, span: left };
  const first = Math.max(
    0,
    all.findIndex((item) => item.dataset.pid === from),
  );
  for (const paragraph of all.slice(first)) {
    const box = paragraph.getBoundingClientRect();
    if (box.height && (box.bottom <= view.top || box.top >= view.bottom)) continue;
    const match = matchIn(paragraph);
    for (const span of match ? [match] : wordsOf(paragraph.textContent ?? '')) if (selectShown(paragraph, span, view)) return { paragraph, span };
  }
  return null;
}

/** The word on the far side of a paragraph's end: the first of the next line, or the last of the one before. */
function acrossLines(paragraph: HTMLElement, step: 'next' | 'previous', scroller: HTMLElement): { paragraph: HTMLElement; span: Span } | null {
  const all = paragraphsIn(scroller);
  const way = step === 'next' ? 1 : -1;
  for (let i = all.indexOf(paragraph) + way; i >= 0 && i < all.length; i += way) {
    const words = wordsOf(all[i].textContent ?? '');
    if (words.length) return { paragraph: all[i], span: step === 'next' ? words[0] : words[words.length - 1] };
  }
  return null;
}

/**
 * Takes a step of the keyboard's selection in the reader `scroller`. `from` is the line a new selection begins on, `left` the words Escape last dropped.
 * Answers the words now selected, or null when the step selected nothing (no selection to move, or one across paragraphs).
 */
export function selectWords(step: WordStep, scroller: HTMLElement, from: string | undefined, left: Words | null): (Words & { text: string }) | null {
  let picked = getSelection();
  if (picked?.multi) return null;
  // Words scrolled wholly out of sight (F3, the wheel) are left where they are: Shift with an arrow then begins on what is on screen.
  if (picked && (step === 'extend' || step === 'shrink') && outOfSight(scroller)) picked = null;
  let found: { paragraph: HTMLElement; span: Span } | null = null;
  if (picked) {
    const paragraph = paragraphIn(scroller, picked.paragraphId);
    if (!paragraph) return null;
    // Right to left, the arrow that points along the reading goes forward.
    const rtl = getComputedStyle(paragraph).direction === 'rtl';
    const way = rtl ? ({ extend: 'shrink', shrink: 'extend', next: 'previous', previous: 'next' } as const)[step] : step;
    const span = stepWords(paragraph.textContent ?? '', picked, way);
    const stuck = span && span.start === picked.start && span.end === picked.end;
    found = stuck && (way === 'next' || way === 'previous') ? acrossLines(paragraph, way, scroller) : span && { paragraph, span };
  } else if (step === 'extend' || step === 'shrink') found = beginAt(from, left, scroller);
  if (!found) return null;
  const { paragraph, span } = found;
  selectPlace(paragraph, span.start, span.end);
  // The text moves only as far as it takes to show the end that moved.
  const box = window.getSelection()?.getRangeAt(0).getBoundingClientRect?.();
  const view = scroller.getBoundingClientRect();
  if (box?.height) {
    if (box.bottom > view.bottom) scroller.scrollTop += box.bottom - view.bottom;
    else if (box.top < view.top) scroller.scrollTop -= view.top - box.top;
  }
  return { paragraphId: paragraph.dataset.pid as string, start: span.start, end: span.end, text: (paragraph.textContent ?? '').slice(span.start, span.end) };
}

/** The selection toolbar's first button that can be pressed, or null when no toolbar shows. */
export const selectionToolbarButton = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[role="toolbar"][aria-label="Selection tools"] button:not([disabled])');

/** Asks for the right-click menu of the selected words, at the words (Shift+F10 and the menu key). False with nothing selected. */
export function openSelectionMenu(): boolean {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  const line = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest('p[data-pid]');
  if (!line) return false;
  const box = range.getBoundingClientRect?.() ?? line.getBoundingClientRect();
  openContextMenu(line, box);
  return true;
}
