import { createContext, useContext } from 'react';

/** What a Booth list's pick line names: `pickKeysOf` over the narrator's keymap, provided by the Booth page. Outside a page (a story, a test) it is the default keymap's. */
const BoothPickKeysContext = createContext<string[]>(['Shift', 'Enter']);

export const BoothPickKeysProvider = BoothPickKeysContext.Provider;
export const useBoothPickKeys = (): string[] => useContext(BoothPickKeysContext);
