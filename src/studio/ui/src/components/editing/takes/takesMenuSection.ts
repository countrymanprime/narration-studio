import { menuKey } from '../../../input/commandKey';
import type { Keymap } from '../../../input/keymap';
import type { ContextMenuItem } from '../../primitives/ContextMenu';
import { registerWordMenuSection, type WordMenuSelection } from '../menu/wordMenuRegistry';
import type { LinePassage, LineTake, TakesGate } from './types';

/** What the word menu's take section needs of the page that holds the takes. */
export interface TakesMenuSource {
  /** The line the selection is in, or null when it has no line with more than one take. */
  passageOf: (selection: WordMenuSelection) => LinePassage | null;
  /** Opens the line's takes under it. */
  show: (passage: LinePassage) => void;
  keep: (passage: LinePassage, take: LineTake) => void;
  gate: () => TakesGate;
  keymap: () => Keymap;
}

/** "Show takes of this line" (its key drawn at the row's end like every other menu shortcut) and one "Keep <take>" per take, the active one marked; off with the DAW's sentence when it cannot choose. */
export function registerTakesMenuSection(source: TakesMenuSource): () => void {
  return registerWordMenuSection({
    order: 300,
    items: (selection): ContextMenuItem[] => {
      const passage = source.passageOf(selection);
      if (!passage || passage.takes.length < 1) return [];
      const show: ContextMenuItem = {
        key: 'show-takes',
        label: 'Show takes of this line',
        ...menuKey(source.keymap(), 'editing.takes.next'),
        onSelect: () => source.show(passage),
      };
      // A line with one take has nothing to choose between: the menu opens its takes and offers no Keep.
      if (passage.takes.length < 2) return [show];
      const gate = source.gate();
      const keepItems = passage.takes.map((t): ContextMenuItem => {
        const off = !gate.ok ? gate.reason : !t.usable ? (t.reason ?? 'This take cannot be chosen.') : undefined;
        return {
          key: `keep-take-${t.id}`,
          label: `Keep ${t.label}${t.active ? ' (active)' : ''}`,
          ...(off !== undefined ? { unavailable: off } : {}),
          onSelect: () => source.keep(passage, t),
        };
      });
      return [show, ...keepItems];
    },
  });
}
