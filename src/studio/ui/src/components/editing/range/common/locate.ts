import { reasonSentence } from '../../../../api/errorMessage';
import type { EditCut } from '../../../../api/contracts/editCuts';
import { HEADING_PARAGRAPH, type AlignmentPort } from '../../../../ports/alignment';
import type { ChapterDoc, DocCut, DocItem, Range, SelSummary } from '../../model';

/**
 * Where the page's words are for the DAW. The document knows words by key and seconds now; the DAW names words by the tokens of the chapter's
 * stored alignment and snaps in an item's own source, so the page that holds the alignment answer supplies this.
 */
export interface RangeLocator {
  /** The alignment token a word of the script is; undefined for a word said and not in the script. */
  token(key: string): number | undefined;
  /** The index among the alignment's added words of a word said and not in the script, when its place in the audio is known. */
  said?(key: string): number | undefined;
  /** The token of a word the page shows as added but the check heard as a script word (a misread the page's aligner set apart). */
  spoken?(key: string): number | undefined;
  /** The item a moment (seconds now) is heard in and that moment in the item's source, or null when it is not known. */
  source(at: number): { itemGuid: string; sourceTime: number } | null;
  /** Where the words sit, as the DAW names it: its track (`track “Chapter 1”`), or the recorder's file. */
  place(range: Range): string;
}

/** Said for Delete, Mute, Add FX and Replace over the chapter title's words: no record names the title, so the host refuses them (#4561). */
export const inTitleReason = (dawName: string | null): string =>
  `The chapter title’s words cannot be changed here. Leave them out of the selection${dawName ? `, or change them in ${dawName}` : ''}.`;
export const inTitle = (sum: Pick<SelSummary, 'items'>): boolean => sum.items.some((i) => i.pid === HEADING_PARAGRAPH);

/** The first and last alignment tokens of a range's script words, or null when it has none (only words said and not in the script). */
export function tokensOf(locator: RangeLocator, range: Range): { firstToken: number; lastToken: number } | null {
  const tokens = range.keys.map((k) => locator.token(k)).filter((t): t is number => t !== undefined);
  return tokens.length ? { firstToken: Math.min(...tokens), lastToken: Math.max(...tokens) } : null;
}

/**
 * What a cut of a range asks the DAW for: the first and last tokens of its script words (-1, -1 with none) and the added words it holds, or
 * null when nothing in it has a place in the audio.
 */
export function cutWordsOf(locator: RangeLocator, range: Pick<Range, 'keys'>): { firstToken: number; lastToken: number; said?: number[] } | null {
  const said = range.keys.map((k) => locator.said?.(k)).filter((n): n is number => n !== undefined);
  const rest = range.keys.filter((k) => locator.said?.(k) === undefined);
  const tokens = tokensOf({ ...locator, token: (k) => locator.token(k) ?? locator.spoken?.(k) }, { keys: rest } as Range);
  if (!said.length) return tokens;
  return { ...(tokens ?? { firstToken: -1, lastToken: -1 }), said };
}

/**
 * The selection a cut acts on: the DAW names words by their place in the alignment, so a word with none at the edge of a paragraph's
 * selection stays (between placed words its audio is cut with them), and is returned so the question can say so. A selection with no placed
 * word at all is left as it is: asking about it is refused with its own sentence.
 */
export function cutScope(doc: ChapterDoc, keys: readonly string[], locator: Pick<RangeLocator, 'token'>): { keys: string[]; stays: DocItem[] } {
  const items = keys.map((k) => doc.items[doc.index.get(k) ?? -1]).filter((i): i is DocItem => !!i);
  if (!items.some((i) => locator.token(i.key) !== undefined)) return { keys: [...keys], stays: [] };
  const groups = new Map<string, DocItem[]>();
  items.forEach((i) => groups.set(i.pid + '|' + (i.takeId ?? ''), [...(groups.get(i.pid + '|' + (i.takeId ?? '')) ?? []), i]));
  const isScript = (i: DocItem) => locator.token(i.key) !== undefined;
  const kept = new Set<string>();
  for (const group of groups.values()) {
    const first = group.findIndex(isScript);
    const last = group.length - 1 - [...group].reverse().findIndex(isScript);
    if (first >= 0) group.slice(first, last + 1).forEach((i) => kept.add(i.key));
  }
  return { keys: keys.filter((k) => kept.has(k)), stays: items.filter((i) => !kept.has(i.key)) };
}

/** One end of a range after the snap: where it is now, how far it moved (seconds), and why it stayed when the snap was refused. */
export interface SnappedEnd {
  time: number;
  moved: number;
  refused?: string;
}

const UNKNOWN_ITEM = 'The item this time is heard in is not known.';

/** Moves a time (seconds now) to the nearest zero crossing through the port. A refusal, or an item the page cannot name, keeps the time. */
export async function snapEnd(alignment: Pick<AlignmentPort, 'snap'>, chapterId: string, locator: RangeLocator, at: number): Promise<SnappedEnd> {
  const src = locator.source(at);
  if (!src) return { time: at, moved: 0, refused: UNKNOWN_ITEM };
  try {
    const r = await alignment.snap(chapterId, src.itemGuid, src.sourceTime);
    return r.snapped ? { time: at + r.moved, moved: r.moved } : { time: at, moved: 0, refused: r.message };
  } catch (e) {
    return { time: at, moved: 0, refused: e instanceof Error ? e.message : String(e) };
  }
}

const ms = (s: number): string => `${Math.abs(s * 1000).toFixed(1)} ms`;
const endText = (name: string, end: SnappedEnd): string =>
  end.refused
    ? `The ${name} was not moved to a zero crossing: ${reasonSentence(end.refused)}`
    : end.moved
      ? `The ${name} moved ${ms(end.moved)} to a zero crossing.`
      : '';

/** What the snap did to a range's ends, or '' when both were on a crossing already. */
export function snapText(start: SnappedEnd, end: SnappedEnd): string {
  return [endText('start', start), endText('end', end)].filter(Boolean).join(' ');
}

/** The document's cuts from the stored ones: a stale cut is left out, so its words are never struck onto the words that took their place. */
export function docCutsOf(cuts: readonly EditCut[]): DocCut[] {
  return cuts
    .filter((c) => !c.stale)
    .map((c) => ({ id: c.id, a: c.a, b: c.b, mode: c.mode, keys: c.keys, off0: c.off0, off1: c.off1, ...(c.takeId ? { takeId: c.takeId } : {}) }));
}
