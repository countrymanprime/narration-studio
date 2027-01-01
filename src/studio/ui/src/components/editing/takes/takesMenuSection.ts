import { menuKey } from '../../../input/commandKey';
import type { Keymap } from '../../../input/keymap';
import type { ContextMenuItem } from '../../primitives/ContextMenu';
import { registerWordMenuSection, type WordMenuSelection } from '../menu/wordMenuRegistry';
import { choosableTakes, type LinePassage, type LineTake, type TakesGate } from './types';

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
      // A line with one take in its place has nothing to choose between: no Keep for it. A take that cannot be chosen yet is listed, off.
      const several = choosableTakes(passage.takes).length > 1;
      const offered = passage.takes.filter((t) => several || t.retake);
      const gate = source.gate();
      const keepItems = offered.map((t): ContextMenuItem => {
        const off = t.useReason ?? (!gate.ok ? gate.reason : !t.usable ? (t.reason ?? 'This take cannot be chosen.') : undefined);
        return {
          key: `keep-take-${t.id}`,
          label: t.retake ? `Use the new read (${t.label})…` : `Keep ${t.label}${t.active ? ' (active)' : ''}`,
          ...(off !== undefined ? { unavailable: off } : {}),
          onSelect: () => source.keep(passage, t),
        };
      });
      return [show, ...keepItems];
    },
  });
}
