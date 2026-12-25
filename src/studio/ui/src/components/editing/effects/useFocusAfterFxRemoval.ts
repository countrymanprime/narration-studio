import { useCallback, useEffect, useState } from 'react';
import type { WordFx } from '../../../api/contracts/wordFx';
import { focusIsLost } from '../../../hooks/focusIsLost';
import { returnToScript } from '../script/returnToScript';

/**
 * Where focus goes when taking an effect off removed the control that was pressed (the last effect's row or inspector button, the marker in
 * the script): to the script, with the cursor on the words the effect was on (#4493). A control that stayed, or one a list moved focus to,
 * keeps it. Returns what to call once the DAW has taken the effect off.
 */
export function useFocusAfterFxRemoval(effects: readonly WordFx[], place: (key: string) => void): (fx: WordFx) => void {
  const [removed, setRemoved] = useState<WordFx | null>(null);
  useEffect(() => {
    // Wait for the draw without the effect: its controls are still on screen until then.
    if (!removed || effects.some((f) => f.id === removed.id)) return;
    setRemoved(null);
    const script = returnToScript();
    // The marker's menu has already given focus to the script; the cursor still has to go to the words.
    if (!focusIsLost() && document.activeElement !== script) return;
    const key = removed.keys[0];
    if (key) place(key);
    script?.focus({ preventScroll: true });
    if (key) script?.querySelector(`[data-k="${CSS.escape(key)}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [removed, effects, place]);
  return useCallback((fx: WordFx) => setRemoved(fx), []);
}
