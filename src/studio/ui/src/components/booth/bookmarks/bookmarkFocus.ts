import { outOfTabSight } from '../../primitives/tabbables';

/** The flags drawn in the Booth's text, in reading order. */
const flags = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-booth-text] [data-bm]')];

/** The flag of a bookmark, when it can be read where the text stands: focus never scrolls the text to reach one. */
export function flagInSight(id: string): HTMLElement | undefined {
  return flags().find((flag) => flag.dataset.bm === id && !outOfTabSight(flag));
}

/** Where the keyboard goes once this bookmark's flag has gone: read before the delete, answered after it with the next flag in sight, else the one before. */
export function flagAfter(id: string): () => HTMLElement | undefined {
  const ids = flags().map((flag) => flag.dataset.bm ?? '');
  const at = ids.indexOf(id);
  const near = at < 0 ? [] : [...ids.slice(at + 1), ...ids.slice(0, at).reverse()];
  return () => near.map(flagInSight).find((flag) => flag !== undefined);
}
