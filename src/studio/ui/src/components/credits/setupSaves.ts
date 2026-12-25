// The credits setup dialog may be left while its Save is out (#4497, council round 4 on #4529), so what the save needs to survive the
// dialog lives here, above the pages: the typed text until a save succeeds, and the notice for one that failed with nobody looking.
// Everything is kept by project and manuscript, so one book's text is never offered to, or sent from, another.
import { createContext } from 'react';
import { apiErrorMessage } from '../../api/errorMessage';
import { folderKey, isSameProject } from '../../projectFolder';
import { isolatedIfRtl } from '../../visibleText';
import { projectDataChanged } from '../settings/data/projectDataSignal';
import { SaveTimeout, withinSaveLimit } from '../../studio/drafts/unsavedDrafts';
import type { createHeldToast } from '../booth/useHeldToast';
import type { CreditsSetupState, CreditValues } from '../../types';

export type SetupValues = Partial<Record<keyof CreditValues, string>>;
type Project = { folder: string; name: string };
export type SetupDraft = {
  project: Project;
  documentId: string;
  values: SetupValues;
  useForAll: boolean;
  /** The save the host has not answered yet. */
  out?: Promise<CreditsSetupState>;
  /** Why the save counts as failed: refused, or unanswered at the save limit. Cleared by the next Save. */
  failed?: string;
  /** `failed` because the host has not answered. */
  unanswered?: boolean;
};

const TITLE_SHOWN = 32;

/** The topic of the messages about one open dialog's save: they go when Save is pressed again and with the dialog. */
export const SETUP_SAVE_TOPIC = 'credits-setup-save-answer';
export const SAVE_UNFINISHED = 'The save did not finish. What you typed is still here.';

/** `isUp` is whether a notice on `topic` is still there: one the narrator dismissed is not raised again. */
export function createSetupSaves(held: Pick<ReturnType<typeof createHeldToast>, 'toast' | 'release'>, isUp: (topic: string) => boolean) {
  const drafts = new Map<string, SetupDraft>();
  const shown = new Set<string>();
  const listeners = new Set<() => void>();
  let current: Project = { folder: '', name: '' };
  let reopening: SetupDraft | null = null;
  // The start-up path and the recent list spell one folder differently, so the key is the folder's own.
  const keyOf = (documentId: string) => `${folderKey(current.folder)}\u0000${documentId}`;
  const topicOf = (key: string) => `credits-setup-save:${key}`;
  const reopen = (next: SetupDraft | null) => {
    reopening = next;
    for (const listener of [...listeners]) listener();
  };
  // A long title is cut, so the end of the sentence always shows in the notice.
  const named = (draft: SetupDraft) => {
    const chars = [...draft.project.name];
    if (chars.length === 0) return 'another book';
    const title = chars.length > TITLE_SHOWN ? `${chars.slice(0, TITLE_SHOWN).join('').trimEnd()}…` : draft.project.name;
    return `“${isolatedIfRtl(title)}”`;
  };
  // The notice stays until it is answered. Its button is there only while its own book is open, so nothing is opened or written in another.
  const hold = (key: string) => {
    const draft = drafts.get(key);
    if (!draft?.failed || shown.has(key)) return;
    const what = `The credits of ${named(draft)} were not saved`;
    const here = isSameProject(draft.project.folder, current.folder);
    // With the button the sentence stays short and the reason comes as the dialog opens; with no button there is room for it.
    held.toast(here ? `${what}.` : `${what}: ${draft.failed}`, {
      topic: topicOf(key),
      returns: true,
      tone: 'error',
      ...(here ? { action: { label: 'Open credits setup', onAction: () => reopen(draft) } } : {}),
    });
  };
  const drop = (documentId: string) => {
    const key = keyOf(documentId);
    drafts.delete(key);
    held.release(topicOf(key));
  };
  return {
    setProject(next: Project) {
      current = next;
      for (const key of drafts.keys()) if (isUp(topicOf(key))) hold(key);
      if (reopening && !isSameProject(reopening.project.folder, next.folder)) reopen(null);
    },
    draft: (documentId: string) => drafts.get(keyOf(documentId)),
    /** What is typed now, for a draft a save has started. */
    keep(documentId: string, values: SetupValues, useForAll: boolean) {
      const draft = drafts.get(keyOf(documentId));
      if (draft) Object.assign(draft, { values, useForAll });
    },
    send(documentId: string, values: SetupValues, useForAll: boolean, call: Promise<CreditsSetupState>): Promise<CreditsSetupState> {
      const key = keyOf(documentId);
      const draft: SetupDraft = { project: current, documentId, values, useForAll, out: call };
      drafts.set(key, draft);
      held.release(topicOf(key));
      const sent = JSON.stringify(values);
      const failed = (error: unknown) => {
        if (drafts.get(key) !== draft) return;
        draft.unanswered = error instanceof SaveTimeout;
        draft.failed = draft.unanswered ? 'the host did not answer' : apiErrorMessage(error);
        hold(key);
      };
      // A good answer, however late, takes the notice and the kept text away.
      call.then(
        () => {
          draft.out = undefined;
          if (drafts.get(key) !== draft) return;
          drafts.delete(key);
          held.release(topicOf(key));
          // Not under an open dialog that holds typing the save did not send: the pages would read "nothing missing" and close it.
          if (!shown.has(key) || JSON.stringify(draft.values) === sent) projectDataChanged();
        },
        (error: unknown) => {
          draft.out = undefined;
          failed(error);
        },
      );
      withinSaveLimit(call).catch((error: unknown) => error instanceof SaveTimeout && draft.out && failed(error));
      return call;
    },
    /** A dialog for this book is on screen: it says what happens itself, so no notice is held. Returns the way to say it has gone. */
    attach(documentId: string) {
      const key = keyOf(documentId);
      shown.add(key);
      held.release(topicOf(key));
      return () => {
        shown.delete(key);
        // Left after the save went past its limit: the notice says so. Waits a tick, as a remount (StrictMode) is not a leave.
        if (drafts.get(key)?.out && drafts.get(key)?.failed) setTimeout(() => hold(key));
      };
    },
    /** The narrator discarded the text, or nothing is left to fill. */
    drop,
    reopening: () => reopening,
    closeReopened: () => reopen(null),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type SetupSaves = ReturnType<typeof createSetupSaves>;
export const SetupSavesContext = createContext<SetupSaves | null>(null);
