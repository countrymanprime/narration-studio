import { useMemo } from 'react';
import { useContextProvider, type ContextProvider } from '../../../../registries/context';

/** The attribute a ribbon carries: its bookmark's id. */
const RIBBON = '[data-bm]';

/**
 * The right-click menu of a bookmark ribbon: Edit bookmark (opens the ribbon's editor by pressing the ribbon) and Delete bookmark; on a stop's, Edit stopping place and Clear stopping place.
 * It matches a ribbon and nothing else.
 */
function bookmarkContextProvider(onRemove: (id: string) => unknown): ContextProvider {
  const ribbon = (target: Element): HTMLElement | null => target.closest<HTMLElement>(RIBBON);
  return {
    match: (target) => ribbon(target)?.dataset.bm !== undefined,
    items: (target) => {
      const el = ribbon(target);
      const id = el?.dataset.bm ?? '';
      const stop = el?.dataset.bmKind === 'stop';
      return [
        { key: 'bookmark-edit', label: stop ? 'Edit stopping place' : 'Edit bookmark', onSelect: () => el?.click() },
        { key: 'bookmark-delete', label: stop ? 'Clear stopping place' : 'Delete bookmark', onSelect: () => void onRemove(id) },
      ];
    },
  };
}

/** Registers the ribbon menu while the page that draws ribbons is mounted. */
export function useBookmarkContextMenu(onRemove: (id: string) => unknown): void {
  useContextProvider(useMemo(() => bookmarkContextProvider(onRemove), [onRemove]));
}
