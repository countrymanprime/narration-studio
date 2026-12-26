import { createContext } from 'react';
import type { PressKey } from './pressKey';

/**
 * What a text editor in the Booth tells the narrator about its keys (#4708): the take keys that act inside its boxes (Space types there, so it is not
 * one) and the key that presses its buttons. None outside the Booth, where Enter is the editor's own.
 */
export const EditorKeysContext = createContext<{ take: readonly string[][]; press: PressKey } | undefined>(undefined);
