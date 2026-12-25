import { useCallback, useEffect, useRef, useState } from 'react';
import type { WordFx } from '../../../api/contracts/wordFx';
import { focusIsLost } from '../../../hooks/focusIsLost';
import { returnToScript } from '../script/returnToScript';

/** Where the narrator stands on the page: the cursor and the selection, by word key. */
export interface FxRemovalPlace {
  cursor: string | null;
  sel: { anchor: string; head: string } | null;
}

/** The drawer's selected tab: a control of the section that takes no page key. */
const DRAWER_TAB = '#drawer [role="tab"][aria-selected="true"]';

const samePlace = (a: FxRemovalPlace, b: FxRemovalPlace): boolean => a.cursor === b.cursor && a.sel?.anchor === b.sel?.anchor && a.sel?.head === b.sel?.head;

/**
 * Where focus goes when taking an effect off removed the control that was pressed (the last effect's row or inspector button, the marker in
 * the script): to the script at the words the effect was on, or, pressed in a drawer that lies over the text, to the drawer's tab (#4493).
 * A control that stayed, or one a list moved focus to, keeps it, and a cursor or selection moved since the press stays where it is.
 * Returns what to call as a removal is asked for; that returns what to call once the DAW has taken the effect off.
 */
export function useFocusAfterFxRemoval(
  effects: readonly WordFx[],
  place: FxRemovalPlace,
  placeCursor: (key: string) => void,
  drawerCoversText: boolean,
): (fx: WordFx) => () => void {
  const [removed, setRemoved] = useState<{ fx: WordFx; at: FxRemovalPlace; inDrawer: boolean } | null>(null);
  const latest = useRef({ place, drawerCoversText });
  useEffect(() => {
    latest.current = { place, drawerCoversText };
  });
  useEffect(() => {
    // Wait for the draw without the effect: its controls are still on screen until then.
    if (!removed || effects.some((f) => f.id === removed.fx.id)) return;
    setRemoved(null);
    const script = returnToScript();
    const lost = focusIsLost();
    if (!lost && document.activeElement !== script) return;
    if (lost && removed.inDrawer && latest.current.drawerCoversText) {
      document.querySelector<HTMLElement>(DRAWER_TAB)?.focus();
      return;
    }
    const key = removed.fx.keys[0];
    const now = latest.current.place;
    // A selection that already holds the word is the narrator's own, and stays.
    const move = key !== undefined && samePlace(removed.at, now) && !(now.sel && removed.fx.keys.some((k) => k === now.sel?.anchor || k === now.sel?.head));
    if (move) placeCursor(key);
    script?.focus({ preventScroll: true });
    if (move) script?.querySelector(`[data-k="${CSS.escape(key)}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [removed, effects, placeCursor]);
  return useCallback((fx: WordFx) => {
    const at = latest.current.place;
    const inDrawer = document.activeElement?.closest('#drawer') != null;
    return () => setRemoved({ fx, at, inDrawer });
  }, []);
}
