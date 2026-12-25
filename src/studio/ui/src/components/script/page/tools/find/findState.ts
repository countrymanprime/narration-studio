// The Script search's state changes: show a search the jump menu chose, close it, step through its matches with wrap. Each returns the patch
// for the Script view store (`ScriptView.update`), so they are pure and the page decides when to apply them. The state itself (`find`) lives in
// `scriptView.ts`. `find.open` means a search is showing in the reader: every match marked, the current one in view.

import { isolatedIfRtl } from '../../../../../visibleText';
import type { ScriptViewState } from '../../data/scriptView';

type Patch = (state: ScriptViewState) => Partial<ScriptViewState>;

/** Characters of a term quoted in a sentence about it; a longer term (a pasted page) is cut with an ellipsis. */
const QUOTED = 40;

/** The term in curly quotes, as a sentence about the search says it. */
export const quoteTerm = (term: string): string => `“${isolatedIfRtl(term.length > QUOTED ? `${term.slice(0, QUOTED)}…` : term)}”`;

/** Shows the search for `term` with the match at `index` current. */
export const openFind =
  (term: string, index = 0): Patch =>
  (state) => ({ find: { ...state.find, open: true, q: term, i: index, asked: (state.find.asked ?? 0) + 1 } });

export const closeFind: Patch = (state) => ({ find: { ...state.find, open: false } });

/** Moves to the next (1) or previous (-1) of `count` matches, wrapping at either end. */
export const stepFind =
  (delta: number, count: number): Patch =>
  (state) =>
    count === 0 ? {} : { find: { ...state.find, i: (Math.min(state.find.i, count - 1) + delta + count) % count, asked: (state.find.asked ?? 0) + 1 } };

/**
 * Whether Escape closes the search: only when nothing else is open. A menu or popover takes the key first, then a drawer; the page's
 * Escape handler asks this and, when it is false, lets that layer close instead.
 */
export const escapeClosesFind = (state: ScriptViewState, otherLayerOpen: boolean): boolean => state.find.open && !otherLayerOpen && state.drawer === null;
