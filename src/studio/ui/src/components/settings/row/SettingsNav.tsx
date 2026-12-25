import { createContext, useContext } from 'react';
import type { CategoryId } from '../registry/types';

/** What a row can ask the page to do: go to another page of the app (through the leave guard), show another category here, or bring a row into view. */
export type SettingsNav = {
  go: (path: string) => void;
  showCategory: (id: CategoryId) => void;
  /** Scrolls to a row, lights it and focuses its control, as a link from another page does. A row of the category on show keeps what is open in it. */
  showRow: (id: CategoryId, rowId: string) => void;
};

const Context = createContext<SettingsNav>({ go: () => {}, showCategory: () => {}, showRow: () => {} });

export const SettingsNavProvider = Context.Provider;
export const useSettingsNav = (): SettingsNav => useContext(Context);
