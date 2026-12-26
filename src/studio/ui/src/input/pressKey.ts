import { createContext } from 'react';

/** The narrator's key for pressing a focused control in the Booth (`booth.focused.press`): as a hint shows it and as `aria-keyshortcuts` says it. */
export type PressKey = { label: string; aria: string; matches: (event: KeyboardEvent) => boolean };

/** The key, for the labels and flags in the Booth's text; `null` during a take, when nothing there shows a hint, and none outside the Booth (the Script's flags). */
export const PressKeyContext = createContext<PressKey | null | undefined>(undefined);

/** A control's hint, "Change speaker (Shift+Enter)"; empty with no key, which draws none. */
export const withPressKey = (action: string, key: PressKey | null | undefined): string => (key ? `${action} (${key.label})` : '');
