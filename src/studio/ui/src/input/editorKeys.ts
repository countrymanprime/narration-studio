import { createContext } from 'react';
import type { PressKey } from './pressKey';

/**
 * What the Booth tells a text editor over its text. Its keys (#4708): the take keys that act inside its boxes (Space types there, so it is not one)
 * and the key that presses its buttons. Its place (#4742): whether a take or cold read runs, and where the editor may stand. None outside the Booth,
 * where Enter is the editor's own.
 */
export const EditorKeysContext = createContext<
  | {
      take: readonly string[][];
      press: PressKey;
      reading: boolean;
      /** The take that runs was started in the DAW, not from this app. */
      startedInDaw: boolean;
      place: () => { top: number; above?: number };
    }
  | undefined
>(undefined);
