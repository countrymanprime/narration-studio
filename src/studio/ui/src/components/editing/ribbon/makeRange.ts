// A range on the waveform made from the words selected in the script, so it needs no pointer (#4844). The waveform's menu and the jump menu
// offer it under the same words, and are off for the same reasons.
import { askFocus } from '../../../hooks/focusIsLost';
import { rangeKeys, summarize } from '../model/selection';
import type { ChapterDoc } from '../model';
import type { PageAction, PageState } from '../script/scriptState';

export const MAKE_RANGE = 'Make a range of the selected words';

/** The range the selected words make, from the start of the first that is heard to the end of the last, or why there is none. */
export function rangeOfSelection(
  doc: ChapterDoc,
  state: PageState,
): { action: Extract<PageAction, { type: 'selectSpan' }>; unavailable?: undefined } | { unavailable: string } {
  const { sel } = state;
  if (!sel) return { unavailable: 'Select words in the script first.' };
  const summary = summarize(doc, rangeKeys(doc, sel.anchor, sel.head), [], (s) => s);
  if (!summary.audible.length) return { unavailable: 'The selected words have no audio.' };
  return { action: { type: 'selectSpan', span: { start: summary.start, end: summary.end }, anchor: sel.anchor, head: sel.head } };
}

/** Why the waveform has nothing to draw a range on, in the words its lane shows; undefined when it is drawn (or the page has none). */
function noLane(): string | undefined {
  const dock = document.getElementById('wavedock');
  if (!dock || dock.querySelector('[data-ribbon-surface]')) return undefined;
  if (dock.querySelector('[data-ribbon-loading]')) return 'The waveform is still being read.';
  return dock.querySelector('[data-ribbon-empty]')?.textContent ?? undefined;
}

/**
 * `rangeOfSelection` for a press that comes from outside the waveform (the jump menu, a key), which also needs the waveform to be there.
 * Read at the press, from what the lane shows then; the waveform's own menu opens on the lane, so it needs no such check.
 */
export function rangeFromAnywhere(doc: ChapterDoc, state: PageState): ReturnType<typeof rangeOfSelection> {
  const why = noLane();
  return why === undefined ? rangeOfSelection(doc, state) : { unavailable: why };
}

/**
 * Puts the keyboard on the range's start handle once it is drawn (the handle brings itself into view). Asked at the press that makes the
 * range, and given again for a few frames: the menu it was chosen in is still closing, and hands the keyboard back as it goes. A press or a
 * key of the narrator's own ends it.
 */
export function focusRangeStart(): void {
  const ask = askFocus();
  const give = (frames: number): void => {
    requestAnimationFrame(() => {
      ask.give(() => document.querySelector<HTMLElement>('[data-handle="start"]'), { also: () => true });
      if (frames > 1) give(frames - 1);
      else ask.cancel();
    });
  };
  give(30);
}
