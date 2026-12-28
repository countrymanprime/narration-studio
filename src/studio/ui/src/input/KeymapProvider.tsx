import type { ReactNode } from 'react';
import { KeymapContext } from './commandKey';
import { useUserKeymap } from './useUserKeymap';

/** Gives everything under it the narrator's keymap. It sits above the overlay, whose dialogs and panels name keys too. */
export function KeymapProvider({ children }: { children: ReactNode }) {
  return <KeymapContext.Provider value={useUserKeymap()}>{children}</KeymapContext.Provider>;
}
