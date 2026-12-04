// How a typed search finds an entry or a character: by its name, or by another name the Story Bible gives it. One rule for the speaker lists, the voice list,
// the Story Bible's pickers and its Merge suggestions, so what is typed in full (a name, or a nickname that is exactly it) heads the list instead of a longer name that merely contains it.

const fold = (text: string) => text.normalize('NFC').toLocaleLowerCase().trim();

/**
 * How well `needle` finds a character: 0 for its exact name, 1 for an exact nickname, 2 for a name that starts with it, 3 for a name that holds it,
 * 4 for a nickname that holds it; null when it does not find the character. An empty search finds everyone at the same rank.
 */
export function searchRank(needle: string, name: string, aliases: readonly string[] = []): number | null {
  const want = fold(needle);
  if (!want) return 0;
  const own = fold(name);
  const others = aliases.map(fold);
  if (own === want) return 0;
  if (others.includes(want)) return 1;
  if (own.startsWith(want)) return 2;
  if (own.includes(want)) return 3;
  return others.some((alias) => alias.includes(want)) ? 4 : null;
}

/** The items a search finds, best match first; items of one rank keep their order. */
export function searchOrder<T>(items: readonly T[], needle: string, nameOf: (item: T) => string, aliasesOf: (item: T) => readonly string[] = () => []): T[] {
  return items
    .flatMap((item, at) => {
      const rank = searchRank(needle, nameOf(item), aliasesOf(item));
      return rank === null ? [] : [{ item, rank, at }];
    })
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map((found) => found.item);
}
