import { isolatedIfRtl } from './visibleText';
// The one place a count and its noun are joined, so "1 take", "2 takes" and "1,234 words" read the same on every page (issue 3277).

/** The noun in its number: `one` for exactly 1, else `many` (default: `one` plus "s"). "take", "takes". */
export const pluralWord = (count: number, one: string, many = `${one}s`): string => (count === 1 ? one : many);

/**
 * A count with its noun, the count with thousands separators: "1 take", "2 takes", "1,234 words". A count the host did not send (undefined, NaN, infinite)
 * reads 0 and never throws, so one missing field cannot blank a page.
 */
export const plural = (count: number, one: string, many?: string): string => {
  const n = Number.isFinite(count) ? count : 0;
  return `${formatCount(n)} ${pluralWord(n, one, many)}`;
};

/** The bare noun for exactly one, else the count with its noun ("chapter", "4 chapters"): for a sentence that reads "the first chapter" but "the first 4 chapters". */
export const pluralOrBare = (count: number, one: string, many?: string): string => (count === 1 ? one : plural(count, one, many));

/** A count on its own, with thousands separators ("5,002", "0 of 5,002 encoded"): for a number that does not sit before a noun `plural` can join. */
export const formatCount = (count: number): string => ((Number.isFinite(count) ? count : 0) + 0).toLocaleString('en-US');

/** Names as a sentence says them, "Alice, Hatter and White Rabbit"; past `most` names a count of `noun` ("6 characters"). Each name keeps its own direction. */
export function nameList(names: readonly string[], noun = 'character', most = 5): string {
  const shown = names.map((name) => isolatedIfRtl(name));
  if (shown.length > most) return plural(shown.length, noun);
  if (shown.length < 2) return shown[0] ?? '';
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

/** A name holding the joiner of a list (" and ", a comma, the Arabic "و" and "،") makes "War and Peace and Pride and Prejudice" read as 2, 3 or 4 names. */
const AMBIGUOUS = /\sand\s|\s&\s|,|،|\sو\s/i;

/**
 * `nameList` while the sentence stays one line and says each name once, else null: the caller says the count (or offers the whole list). Null past `most`
 * names or `fit` characters, for two names that read the same, and among two or more for a name that holds a joiner. A blank name is the caller's to word.
 */
export function shortNameList(names: readonly string[], noun: string, most: number, fit = 40): string | null {
  if (names.length > most || new Set(names).size < names.length || (names.length > 1 && names.some((name) => AMBIGUOUS.test(name)))) return null;
  const named = nameList(names, noun, most);
  return Array.from(named.replace(/[\u2066-\u2069]/g, '')).length <= fit ? named : null;
}
