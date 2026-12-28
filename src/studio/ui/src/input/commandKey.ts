/**
 * The key a command has now, for whatever names it: a tip, `aria-keyshortcuts`, a hint line. A command can be given another key or none in
 * Settings, so nothing writes one out (#4855): it asks here, with the command's id.
 */
import { createContext, useContext } from 'react';
import type { CommandId } from './commands.catalog';
import { ariaKeyShortcuts, gestureKeys } from './hints';
import { defaultKeymap, type Keymap } from './keymap';

/** The narrator's keymap (`useUserKeymap`), provided once by the app. Outside it (a story, a test of one component) the defaults stand. */
export const KeymapContext = createContext<Keymap | null>(null);

let defaults: Keymap | undefined;

/** The command's first key as a tip writes it ("Ctrl+Z", "Alt+↑") and as `aria-keyshortcuts` does; empty and undefined with no key or no command. */
export function commandKey(keymap: Keymap, command: CommandId | undefined): { label: string; keys: string[]; aria: string | undefined } {
  const first = command === undefined ? undefined : keymap[command]?.[0];
  const keys = first ? gestureKeys(first) : [];
  return { label: keys.join('+'), keys, aria: first ? ariaKeyShortcuts([first]) : undefined };
}

export const useKeymapInView = (): Keymap => useContext(KeymapContext) ?? (defaults ??= defaultKeymap());

export function useCommandKey(command: CommandId | undefined): ReturnType<typeof commandKey> {
  return commandKey(useKeymapInView(), command);
}

/** The command's key as a menu row draws it (`ContextMenuItem.shortcut`): nothing where it has none. */
export const menuKey = (keymap: Keymap, command: CommandId): { shortcut?: string[] } => {
  const { keys } = commandKey(keymap, command);
  return keys.length > 0 ? { shortcut: keys } : {};
};
