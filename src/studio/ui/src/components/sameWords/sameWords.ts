// The words a project's checks treat as the same (#2808): the list every opener and the Proof equals button read from the host,
// and the add and removal, each one journal entry with its message and Undo.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { EquivalenceAdded, SameWordPair, TranscriptApi } from '../../api/contracts/transcript';
import { apiErrorMessage } from '../../api/errorMessage';
import { overlay } from '../../overlay/overlayService';
import type { Journal, Result } from '../../studio/journal/createJournal';
import { isolatedIfRtl } from '../../visibleText';
import { useReadAgain } from '../layout/useReadAgain';

export type SameWordsApi = Pick<
  TranscriptApi,
  'transcriptEquivalences' | 'transcriptAddEquivalenceWords' | 'transcriptRemoveEquivalence' | 'transcriptUndoEquivalence'
>;

/** How long a change waits for the host before the button is free again. The host writes one short file, so this is a host that hung. */
export const SAME_WORDS_WAIT_MS = 15_000;

const NO_ANSWER = `The app did not answer in ${SAME_WORDS_WAIT_MS / 1000} s, so the words treated as the same may not have changed. Press again to try.`;
export const SAME_WORDS_TOPIC = 'same-words';
const CHANGED = 'narration:same-words-changed';

const changed = (): void => {
  window.dispatchEvent(new Event(CHANGED));
};

const quoted = (word: string): string => `“${isolatedIfRtl(word)}”`;
/** "“Gryphon” and “griffin”, “Griffon”". */
const named = (pair: SameWordPair): string => `${quoted(pair.written)} and ${pair.heard.map(quoted).join(', ')}`;

/** The group that holds both words, in any case: the one the equals button shows as on. */
export function groupOf(pairs: readonly SameWordPair[] | null, written: string, heard: string): SameWordPair | undefined {
  const [a, b] = [written.toLowerCase(), heard.toLowerCase()];
  return pairs?.find((pair) => {
    const words = [pair.written, ...pair.heard].map((word) => word.toLowerCase());
    return words.includes(a) && words.includes(b);
  });
}

export const groupKey = (pair: SameWordPair): string => [pair.written, ...pair.heard].join('\u0000').toLowerCase();

/** The list as the host has it: `pairs` is null until it has been read once. A failed read is read again by the app (`useReadAgain`). */
export function useSameWords(api: Pick<TranscriptApi, 'transcriptEquivalences'>) {
  const [pairs, setPairs] = useState<SameWordPair[] | null>(null);
  const [problem, setProblem] = useState('');
  const latest = useRef(0);
  const read = useCallback(async () => {
    const ticket = ++latest.current;
    try {
      const next = await api.transcriptEquivalences();
      if (ticket !== latest.current) return;
      setPairs(next);
      setProblem('');
    } catch (error) {
      if (ticket === latest.current) setProblem(apiErrorMessage(error));
    }
  }, [api]);
  useEffect(() => {
    void read();
    const again = () => void read();
    window.addEventListener(CHANGED, again);
    return () => window.removeEventListener(CHANGED, again);
  }, [read]);
  const again = useReadAgain(Boolean(problem), read, { name: 'the words treated as the same', why: problem });
  return { pairs, problem, busy: again.busy, retry: again.press, read };
}

// The changes in flight, by what asked for them (a note's finding id, the dialog's Add, a group). They live outside the components, so
// selecting another note and coming back, or closing the dialog, neither loses one nor lets a second one start.
const inFlight = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useSameWordsPending(key: string): boolean {
  return useSyncExternalStore(
    subscribe,
    useCallback(() => inFlight.has(key), [key]),
  );
}

/** What is typed in the dialog's Script and Heard as, kept while the app runs so closing the dialog loses nothing. */
export const typedDraft = { written: '', heard: '' };

/** The project changed: what was typed belongs to the one that was open. */
export function forgetTypedWords(): void {
  typedDraft.written = '';
  typedDraft.heard = '';
}

/** Forgets every request and what was typed (tests). */
export function resetSameWordsRequests(): void {
  inFlight.clear();
  forgetTypedWords();
  notify();
}

const ANSWERED = 'same-words-answered';
const TIMED_OUT = 'same-words-timed-out';

/**
 * One change of the list: `run` answers what to say and what takes it back, or `undefined` when nothing changed and it has said so
 * itself. A press while the same change runs is ignored. A refusal or a failure is the host's sentence in an error toast. Answers
 * whether the host answered.
 */
async function change(
  journal: Journal,
  api: Pick<TranscriptApi, 'transcriptUndoEquivalence'>,
  key: string,
  label: string,
  run: () => Promise<{ change: string; message: string } | { already: string }>,
): Promise<boolean> {
  if (inFlight.has(key)) return false;
  inFlight.add(key);
  notify();
  let said = '';
  const attempt = async <T>(work: () => Promise<T>): Promise<Result<T>> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(NO_ANSWER)), SAME_WORDS_WAIT_MS);
    });
    const working = work();
    try {
      return { ok: true, value: await Promise.race([working, late]) };
    } catch (error) {
      const reason = apiErrorMessage(error);
      // A host that answers late may still have changed the file: the list is read now, and again once it answers.
      if (reason === NO_ANSWER) {
        changed();
        working.then(changed, changed);
      }
      return { ok: false, refusal: { code: reason === NO_ANSWER ? TIMED_OUT : 'host-refused', reason } };
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    const result = await journal.act<string>({
      label,
      touches: ['equivalences'],
      run: async () => {
        const answer = await attempt(run);
        if (!answer.ok) return answer;
        changed();
        if ('already' in answer.value) return { ok: false, refusal: { code: ANSWERED, reason: answer.value.already } };
        said = answer.value.message;
        return { ok: true, value: answer.value.change };
      },
      undo: (taken) =>
        attempt(async () => {
          await api.transcriptUndoEquivalence(taken);
          changed();
        }),
    });
    if (result.ok) {
      const entry = result.value.id;
      overlay.toastUndo(said, () => journal.undo(entry), { entry, topic: SAME_WORDS_TOPIC });
      return true;
    }
    const { code, reason } = result.refusal;
    // One topic for every message of the list, so a refusal never stands in front of the next change's message and its Undo.
    overlay.toast(reason, { topic: SAME_WORDS_TOPIC, ...(code === ANSWERED ? {} : { tone: 'error' as const }) });
    return code === ANSWERED;
  } finally {
    inFlight.delete(key);
    notify();
  }
}

/** Adds through `ask` (a note's words or typed ones); `words` are the two as the narrator sees them. */
export function addSameWords(
  journal: Journal,
  api: Pick<TranscriptApi, 'transcriptUndoEquivalence'>,
  key: string,
  words: { written: string; heard: string },
  ask: () => Promise<EquivalenceAdded>,
): Promise<boolean> {
  return change(journal, api, key, `Treated ${quoted(words.written)} and ${quoted(words.heard)} as the same`, async () => {
    const answer = await ask();
    const both = `${quoted(answer.written)} and ${quoted(answer.heard)}`;
    if (!answer.added) return { already: `${both} are already the same.` };
    return { change: answer.change, message: `Later checks treat ${both} as the same. Notes you already have stay.` };
  });
}

/** Takes one group out. One that is already gone counts as removed, and the list is read again. */
export function removeSameWords(journal: Journal, api: SameWordsApi, pair: SameWordPair): Promise<boolean> {
  const message = `${named(pair)} are no longer the same. Check a chapter again to flag them.`;
  return change(journal, api, groupKey(pair), `Stopped treating ${named(pair)} as the same`, async () => {
    const answer = await api.transcriptRemoveEquivalence(pair);
    return answer.removed ? { change: answer.change, message } : { already: message };
  });
}
