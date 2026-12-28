import { useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { usePort } from '../../ports/usePort';
import { apiErrorMessage } from '../../api/errorMessage';
import { useOverlay } from '../../overlay/OverlayProvider';
import { useHeldToast } from '../booth/useHeldToast';
import type { Notify } from '../primitives/Toast';
import type { CreditsSetupState } from '../../types';
import { CreditsSetupDialog } from './CreditsSetupDialog';
import { createSetupSaves, SAVE_UNFINISHED, SETUP_SAVE_TOPIC, SetupSavesContext } from './setupSaves';

/** Above the pages and the project picker, so an outstanding save and its text outlive both. */
export function CreditsSetupSavesProvider({ children }: { children: ReactNode }) {
  const overlay = useOverlay();
  const held = useHeldToast(overlay);
  const saves = useMemo(() => createSetupSaves(held, (topic) => overlay.getSnapshot().toasts.some((toast) => toast.topic === topic)), [held, overlay]);
  return <SetupSavesContext.Provider value={saves}>{children}</SetupSavesContext.Provider>;
}

/** Keeps the saves told which book is open, and reopens the dialog the failure notice's button asked for, on whatever page that is. */
export function CreditsSetupReopened({ folder, name, notify, go }: { folder: string; name: string; notify: Notify; go: (path: string) => void }) {
  const api = usePort('credits');
  const saves = useContext(SetupSavesContext)!;
  useEffect(() => saves.setProject({ folder, name }), [saves, folder, name]);
  const draft = useSyncExternalStore(saves.subscribe, saves.reopening);
  const [state, setState] = useState<CreditsSetupState>();
  useEffect(() => {
    setState(undefined);
    if (!draft) return;
    let live = true;
    api.creditsSetupState().then(
      (next) => {
        if (!live) return;
        if (next.documentId === draft.documentId && next.fields.length > 0) {
          if (draft.failed) notify(draft.unanswered ? SAVE_UNFINISHED : draft.failed, 'error', undefined, undefined, undefined, SETUP_SAVE_TOPIC);
          return setState(next);
        }
        // The values are filled in since, or the manuscript was replaced: there is nothing to reopen.
        saves.drop(draft.documentId);
        saves.closeReopened();
      },
      (error) => {
        if (!live) return;
        saves.closeReopened();
        notify(apiErrorMessage(error), 'error');
      },
    );
    return () => {
      live = false;
    };
  }, [api, saves, draft, notify]);
  if (!draft || !state) return null;
  return (
    <CreditsSetupDialog
      state={state}
      notify={notify}
      onDone={saves.closeReopened}
      onMoreFields={() => {
        saves.closeReopened();
        go('/settings#credits');
      }}
    />
  );
}
