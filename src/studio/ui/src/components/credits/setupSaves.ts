// The credits setup dialog may be left while its Save is out (#4497, council round 4 on #4529), so what the save needs to survive the
// dialog lives here, above the pages: the typed text until a save succeeds, and the notice for one that failed with nobody looking.
// Everything is kept by project and manuscript, so one book's text is never offered to, or sent from, another.
import { createContext } from 'react';
import { apiErrorMessage } from '../../api/errorMessage';
import { isSameProject } from '../../projectFolder';
import { isolatedIfRtl } from '../../visibleText';
import { projectDataChanged } from '../settings/data/projectDataSignal';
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
};

export function createSetupSaves(held: Pick<ReturnType<typeof createHeldToast>, 'toast' | 'release'>) {
  const drafts = new Map<string, SetupDraft>();
  const shown = new Set<string>();
  const listeners = new Set<() => void>();
  let current: Project = { folder: '', name: '' };
  let reopening: SetupDraft | null = null;
  const keyOf = (documentId: string, folder = current.folder) => `${folder}\u0000${documentId}`;
  const topicOf = (key: string) => `credits-setup-save:${key}`;
  const reopen = (next: SetupDraft | null) => {
    reopening = next;
    for (const listener of [...listeners]) listener();
  };
  const hold = (key: string, draft: SetupDraft, text: string) =>
    held.toast(text, {
      topic: topicOf(key),
      tone: 'error',
      action: {
        label: 'Show',
        onAction: () => {
          if (isSameProject(draft.project.folder, current.folder)) reopen(draft);
          // The press dismissed the notice; it is raised again once that has happened.
          else setTimeout(() => hold(key, draft, `Open ${named(draft)} to finish its credits. What you typed is kept.`));
        },
      },
    });
  const named = (draft: SetupDraft) => (draft.project.name ? `“${isolatedIfRtl(draft.project.name)}”` : 'the other book');
  const drop = (documentId: string) => {
    const key = keyOf(documentId);
    drafts.delete(key);
    held.release(topicOf(key));
  };
  return {
    setProject(next: Project) {
      current = next;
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
      call.then(
        () => {
          if (drafts.get(key) !== draft) return;
          drafts.delete(key);
          held.release(topicOf(key));
          projectDataChanged();
        },
        (error: unknown) => {
          draft.out = undefined;
          if (drafts.get(key) === draft && !shown.has(key)) hold(key, draft, `The credits for ${named(draft)} were not saved. ${apiErrorMessage(error)}`);
        },
      );
      return call;
    },
    /** A dialog for this book is on screen: it says what happens itself, so no notice is held. Returns the way to say it has gone. */
    attach(documentId: string) {
      const key = keyOf(documentId);
      shown.add(key);
      held.release(topicOf(key));
      return () => void shown.delete(key);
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
