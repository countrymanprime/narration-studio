import type { FxList } from '../../../../ports/daw';
import type { ContextMenuItem } from '../../../primitives/ContextMenu';

/** The sentence for an Add FX menu with nothing to choose: where the DAW looks is the DAW's own, so the sentence names only its source. */
const noneSentence = (source: string): string => `${source} lists no effects yet. Save one in the DAW and it appears here.`;

export interface FxMenuInput {
  /** The DAW's list, or null while it cannot list. */
  list: FxList | null;
  /** Why the DAW cannot list (the capability's own sentence), shown on the one item that stands in for the list. */
  listWhy: string;
  /** Why the chains are off for this selection, or ''. */
  refusal: string;
  /** The DAW as the narrator calls it, for "Manage in …". */
  dawName: string;
  onPick: (chainId: string) => void;
}

/** The list has not answered yet, which on a slow link is most of half a minute: not a failure. An open menu does not take the list in. */
const reading = (dawName: string): string => `Still reading the effects from ${dawName}. Open Add FX again in a moment.`;

/**
 * The menu of the DAW's effects: its source line, its chains and a disabled "Manage in <DAW>…". The chains are whatever the list holds and are
 * never named here. A chain the DAW cannot add now is disabled with the DAW's sentence; with no list the menu says why; with no chains it says the DAW lists none.
 */
export function fxMenuItems({ list, listWhy, refusal, dawName, onPick }: FxMenuInput): ContextMenuItem[] {
  const manage: ContextMenuItem = {
    key: 'fx-manage',
    label: `Manage in ${dawName}…`,
    // One short line: the two-line note made a row about where effects live read as an error (alignment audit R3ED-4).
    unavailable: `Change them in ${dawName}.`,
    onSelect: () => {},
  };
  if (!list) return [{ key: 'fx-off', label: 'Add FX', unavailable: refusal || listWhy || reading(dawName), onSelect: () => {} }, manage];
  const source: ContextMenuItem = { key: 'fx-source', label: list.source, unavailable: '', onSelect: () => {} };
  if (!list.choices.length) {
    return [source, { key: 'fx-none', label: 'No effects listed', unavailable: noneSentence(list.source), onSelect: () => {} }, manage];
  }
  return [
    source,
    ...list.choices.map((c) => ({ key: `fx:${c.id}`, label: c.name, ...(refusal ? { unavailable: refusal } : {}), onSelect: () => onPick(c.id) })),
    manage,
  ];
}

/**
 * The word menu's one "Add FX" row (the mock's submenu): `items` from `fxMenuItems` as its submenu, off with the refusal when the selection cannot take
 * an effect. When the DAW cannot list there is no submenu to open, so the row `fxMenuItems` gave in its place stands.
 */
export function addFxItem(items: ContextMenuItem[], refusal: string): ContextMenuItem {
  const off = items.find((i) => i.key === 'fx-off');
  if (off) return off;
  return { key: 'fx-add', label: 'Add FX', ...(refusal ? { unavailable: refusal } : {}), submenu: items, onSelect: () => {} };
}
