// The Script page's one data layer (SNB-7a): the hooks every part of the page reads the host through. They read the
// manuscript, marks, prep, Story Bible and dictionary ports, keep one read cache and one view store per host, bind the pure
// selectors of `script.selectors.ts` to what is loaded, and run the journalled commands of `scriptCommands.ts`. A refusal is
// the host's sentence in a toast and nothing is journalled. No other file of the page names a port.

import { askFocus } from '../../../../hooks/focusIsLost';
import { offerPlainNarrationUndo } from '../../../manuscript/offerPlainNarrationUndo';
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { isolatedIfRtl } from '../../../../visibleText';
import type { ManuscriptChapter, ManuscriptParagraph, ManuscriptSearchResult } from '../../../../api/contracts/manuscript';
import type { DictionaryLookupResult } from '../../../../api/contracts/dictionary';
import type { Mark, Marks, MarkThreadAuthor, MarkType } from '../../../../api/contracts/marks';
import type { PrepState, ScriptPrep, ScriptPrepChapter } from '../../../../api/contracts/scriptPrep';
import type { GuideDialogueCue, GuideEntity, GuideType } from '../../../../api/contracts/storyBible';
import { apiErrorMessage } from '../../../../api/errorMessage';
import type { ChapterNameInput } from '../../../../chapterName';
import { overlay } from '../../../../overlay/overlayService';
import { usePort } from '../../../../ports/usePort';
import { canSpeak } from '../../../../storyBibleTypes.selectors';
import { readChapterText } from '../../../../studio/readChapterText';
import { useJournal, useOptionalStoreHandle } from '../../../../studio/StudioProvider';
import { pronounceOwn, subscribePronunciationChanged } from '../../../../studio/commands/pronounce';
import { removeFromMyDictionary, saveToMyDictionary } from '../../../../studio/commands/userDictionary';
import type { Result } from '../../../../studio/journal/createJournal';
import * as commands from './scriptCommands';
import type { LineRange, ScriptCommandEnv } from './scriptCommands';
import { createScriptData, failedRead, type Loadable, type ScriptData, type ScriptDataState } from './scriptData';
import { createScriptView, type ScriptView, type ScriptViewState } from './scriptView';
import * as select from './script.selectors';
import { cueSpeakerEntries } from '../../../manuscript/dialogueCues.selectors';
import { plural, pluralWord, formatCount } from '../../../../plural';
import { useReadChapters } from '../../../../studio/useChapters';

/** What a read looks like to a component: its value (the last one while a reload runs), the host's sentence when it failed, and Retry. */
export type ReadView<T> = {
  status: Loadable<T>['status'];
  value: T | undefined;
  /** The host's sentence when the read failed; empty otherwise. */
  message: string;
  /** Reads again; may answer when the read settles. */
  retry: () => unknown;
};

type ScriptHost = { data: ScriptData; view: ScriptView };

/** One cache and one view per host, so every part of the page shares them; a new host (a test's mock) starts clean. */
const hosts = new WeakMap<object, ScriptHost>();

function useScriptHost(): ScriptHost {
  const manuscript = usePort('manuscript');
  const readChapters = useReadChapters();
  const store = useOptionalStoreHandle();
  // The page follows the store's list: each time the slot holds a new list, the page's chapters are that list.
  const followChapters = useMemo(
    () =>
      store
        ? (onList: (list: ManuscriptChapter[]) => void, onFailed: (error: unknown) => void) => {
            let last = store.getState().slots.chapters;
            let lastError = store.getState().errors.chapters;
            return store.subscribe(() => {
              const { slots, errors } = store.getState();
              if (slots.chapters && slots.chapters !== last) onList([...slots.chapters]);
              else if (errors.chapters && errors.chapters !== lastError) onFailed(errors.chapters);
              last = slots.chapters;
              lastError = errors.chapters;
            });
          }
        : undefined,
    [store],
  );
  const marks = usePort('marks');
  const scriptPrep = usePort('scriptPrep');
  const storyBible = usePort('storyBible');
  const system = usePort('system');
  const host = useMemo(() => {
    const found = hosts.get(marks);
    if (found) return found;
    const created = {
      data: createScriptData({
        manuscript,
        sharedText: store ? (chapterId) => readChapterText(store, manuscript, chapterId) : undefined,
        readChapters,
        followChapters,
        marks,
        scriptPrep,
        storyBible,
        system,
        store: store ?? undefined,
        pronunciation: { subscribe: subscribePronunciationChanged },
      }),
      view: createScriptView(),
    };
    hosts.set(marks, created);
    return created;
  }, [manuscript, readChapters, followChapters, marks, scriptPrep, storyBible, system, store]);
  // A project switch made while no Script page was mounted left the old project's answers in the cache: they are dropped before this page reads (#4091).
  host.data.syncProject();
  useEffect(() => host.data.start(), [host]);
  return host;
}

/** A field of the cache's state; the cache replaces only what changed, so the value is stable between changes. */
function useData<T>(data: ScriptData, pick: (state: ScriptDataState) => T): T {
  return useSyncExternalStore(data.subscribe, () => pick(data.getState()));
}

const view = <T>(loaded: Loadable<T> | undefined, retry: () => unknown): ReadView<T> => ({
  status: loaded?.status ?? 'loading',
  value: loaded?.value,
  message: loaded?.status === 'error' ? loaded.message : '',
  retry,
});

/** The manuscript's chapters, read once and again after a job ends. */
export function useChapters(): ReadView<ManuscriptChapter[]> {
  const { data } = useScriptHost();
  const loaded = useData(data, (state) => state.chapters);
  useEffect(() => data.ensure('chapters'), [data]);
  const retry = useCallback(() => void data.load('chapters'), [data]);
  return useMemo(() => view(loaded, retry), [loaded, retry]);
}

/** A chapter's paragraphs, cached per chapter and read again after a job ends. */
export function useParagraphs(chapterId: string): ReadView<ManuscriptParagraph[]> {
  const { data } = useScriptHost();
  const loaded = useData(data, (state) => state.paragraphs[chapterId]);
  useEffect(() => data.ensureParagraphs(chapterId), [data, chapterId]);
  const retry = useCallback(() => void data.loadParagraphs(chapterId), [data, chapterId]);
  return useMemo(() => view(loaded, retry), [loaded, retry]);
}

const NO_TYPES: MarkType[] = [];
const NO_MARKS: Mark[] = [];
const NO_PREP: ScriptPrepChapter[] = [];
const NO_ENTRIES: GuideEntity[] = [];
const NO_GUIDE_TYPES: GuideType[] = [];

/** The cues of every chapter read so far as one read: failed when a chapter's read failed, loading while one runs. */
function allCues(byChapter: ScriptDataState['cues']): Loadable<GuideDialogueCue[]> {
  const held = Object.values(byChapter);
  const value = held.flatMap((chapter) => chapter.value ?? []);
  const failed = held.find((chapter) => chapter.status === 'error');
  if (failed?.status === 'error') return { status: 'error', message: failed.message, value };
  return { status: held.some((chapter) => chapter.status === 'loading') ? 'loading' : 'ready', value };
}

/** A chapter's dialogue cues, asked for in one call with the other chapters wanted in the same tick. */
export function useChapterCues(chapterId: string): ReadView<GuideDialogueCue[]> {
  const { data } = useScriptHost();
  const loaded = useData(data, (state) => state.cues[chapterId]);
  useEffect(() => data.ensureCues(chapterId), [data, chapterId]);
  const retry = useCallback(() => void data.loadCues([chapterId]), [data, chapterId]);
  return useMemo(() => view(loaded, retry), [loaded, retry]);
}

export type MarksView = ReadView<Marks> & {
  types: MarkType[];
  marks: Mark[];
  isAsk: (mark: Mark) => boolean;
  inChapter: (chapterId: string) => Mark[];
  messages: typeof select.markMessages;
};

/** The mark types and every mark, in reading order. */
export function useMarks(): MarksView {
  const { data } = useScriptHost();
  const loaded = useData(data, (state) => state.marks);
  useEffect(() => data.ensure('marks'), [data]);
  const retry = useCallback(() => data.load('marks'), [data]);
  return useMemo(() => {
    const types = loaded?.value?.types ?? NO_TYPES;
    const marks = loaded?.value?.marks ?? NO_MARKS;
    return {
      ...view(loaded, retry),
      types,
      marks,
      isAsk: (mark: Mark) => select.isAsk(types, mark),
      inChapter: (chapterId: string) => select.marksInChapter(marks, chapterId),
      messages: select.markMessages,
    };
  }, [loaded, retry]);
}

export type PrepView = ReadView<ScriptPrep> & {
  prepOf: (chapterId: string) => PrepState;
};

/** Each chapter's prep state. */
export function useScriptPrep(): PrepView {
  const { data } = useScriptHost();
  const loaded = useData(data, (state) => state.prep);
  useEffect(() => data.ensure('prep'), [data]);
  const retry = useCallback(() => void data.load('prep'), [data]);
  return useMemo(() => {
    const chapters = loaded?.value?.chapters ?? NO_PREP;
    return {
      ...view(loaded, retry),
      prepOf: (chapterId: string) => chapters.find((row) => row.chapterId === chapterId)?.state ?? 'none',
    };
  }, [loaded, retry]);
}

export type EntriesView = ReadView<GuideEntity[]> & {
  entries: GuideEntity[];
  /** The Story Bible's types; none until they are read, so nothing speaks before then. */
  types: GuideType[];
  /** Whether an entry of this category can speak, by its type's Can speak flag. */
  canSpeak: (category: string) => boolean;
  entryById: (id: string | null | undefined) => GuideEntity | undefined;
  findEntries: (query: string, category: string) => GuideEntity[];
  mentionsIn: (paragraph: Pick<ManuscriptParagraph, 'text'>) => select.Mention[];
  entriesInChapter: (paragraphs: readonly Pick<ManuscriptParagraph, 'text'>[]) => GuideEntity[];
  /** The Story Bible names in a chapter's text with how each is said, for the Words tab (`chapterWords`). */
  chapterWords: (paragraphs: readonly Pick<ManuscriptParagraph, 'text'>[]) => select.ChapterWord[];
  /** The name with this key (trimmed, lower-cased), for the Words card. */
  nameByKey: (key: string) => select.ChapterWord | undefined;
};

/** The Story Bible's entries and types, read once and again after each Story Bible change this page makes or a build ends. */
export function useEntries(): EntriesView {
  const { data } = useScriptHost();
  const loaded = useData(data, (state) => state.entries);
  const typesLoaded = useData(data, (state) => state.types);
  useEffect(() => {
    data.ensure('entries');
    data.ensure('types');
  }, [data]);
  const retry = useCallback(() => {
    void data.load('entries');
    void data.load('types');
  }, [data]);
  return useMemo(() => {
    const entries = loaded?.value ?? NO_ENTRIES;
    const types = typesLoaded?.value ?? NO_GUIDE_TYPES;
    return {
      ...view(loaded, retry),
      entries,
      types,
      canSpeak: (category: string) => canSpeak(types, category),
      entryById: (id: string | null | undefined) => select.entryById(entries, id),
      findEntries: (query: string, category: string) => select.findEntries(entries, query, category),
      mentionsIn: (paragraph: Pick<ManuscriptParagraph, 'text'>) => select.mentionsIn(entries, paragraph.text),
      entriesInChapter: (paragraphs: readonly Pick<ManuscriptParagraph, 'text'>[]) => select.entriesInChapter(entries, paragraphs),
      chapterWords: (paragraphs: readonly Pick<ManuscriptParagraph, 'text'>[]) => select.chapterWords(entries, paragraphs),
      nameByKey: (key: string) => select.nameByKey(entries, key),
    };
  }, [loaded, typesLoaded, retry]);
}

export type SpeakersView = ReadView<GuideDialogueCue[]> & {
  /** The cues read so far (those of the chapters the reader has drawn), for a page that draws the quotes itself. */
  cues: GuideDialogueCue[];
  phrasesOf: (paragraph: Pick<ManuscriptParagraph, 'id' | 'chapterId'>) => select.Phrase[];
  unattributed: (chapterId: string) => number;
  /** The entries whose type can speak: the only ones a phrase can be attributed to. */
  candidates: GuideEntity[];
};

/** Quoted phrases and their speakers, from the Story Bible's entries and the dialogue cues of the chapters read so far (`useChapterCues` reads them). */
export function useSpeakers(): SpeakersView {
  const { data } = useScriptHost();
  const byChapter = useData(data, (state) => state.cues);
  const cues = useMemo(() => allCues(byChapter), [byChapter]);
  const entries = useEntries();
  const retry = useCallback(() => void data.loadCues(), [data]);
  return useMemo(() => {
    const list = cues.value ?? [];
    const candidates = select.speakerCandidates(entries.entries, entries.types);
    const named = cueSpeakerEntries(entries.entries, entries.types);
    return {
      ...view(cues, retry),
      cues: list,
      phrasesOf: (paragraph: Pick<ManuscriptParagraph, 'id' | 'chapterId'>) => select.phrasesOf(list, named, paragraph),
      unattributed: (chapterId: string) => select.unattributed(list, named, chapterId),
      candidates,
    };
  }, [cues, retry, entries.entries, entries.types]);
}

/**
 * Every read of the page's cache as one, for the page to say a failure of any of them: the host's sentence while a read stands failed
 * (other reads still running do not hide it), and a Retry that reads again each read that failed.
 */
export function useFailedReads(): Pick<ReadView<unknown>, 'message' | 'retry'> {
  const { data } = useScriptHost();
  const message = useData(data, failedRead);
  return useMemo(() => ({ message, retry: data.retryFailed }), [data, message]);
}

/** The chapter card's facts line, from the marks, the Story Bible's names and the phrases with no speaker. */
export function useChapterFacts(): (chapterId: string) => string {
  const marks = useMarks();
  const entries = useEntries();
  const speakers = useSpeakers();
  return useCallback(
    (chapterId: string) =>
      select.chapterFacts({ types: marks.types, marks: marks.marks, entries: entries.entries, unattributed: speakers.unattributed(chapterId) }, chapterId),
    [marks.types, marks.marks, entries.entries, speakers],
  );
}

/** The page's view state and its setter. The selector must return a field of the state (or a value derived only from one). */
export function useScriptView<T>(pick: (state: ScriptViewState) => T): [T, ScriptView['update']] {
  const { view: store } = useScriptHost();
  const value = useSyncExternalStore(store.subscribe, () => pick(store.getState()));
  return [value, store.update];
}

/** How many terms' answers the book search keeps, newest last. */
const SEARCHES_KEPT = 8;
const answers = new WeakMap<object, Map<string, Promise<ManuscriptSearchResult>>>();
/** The kept searches the host has answered. */
const arrived = new WeakSet<Promise<ManuscriptSearchResult>>();
/** The kept answers for one read of the chapters. */
function answersFor(read: object): Map<string, Promise<ManuscriptSearchResult>> {
  const found = answers.get(read);
  if (found) return found;
  const created = new Map<string, Promise<ManuscriptSearchResult>>();
  answers.set(read, created);
  return created;
}

/**
 * Searches the whole book on the host (`manuscriptSearch`, #2775). An answer is kept per trimmed term until the chapters are read again
 * (a job changed the manuscript), so the jump menu's rows and Find read one answer and the menu's row n is Find's match n. A failed
 * search is not kept, and neither is one not answered yet whose asker gave up (`signal` aborted: the menu stopped waiting, or the term
 * changed), so asking again asks the host again; the caller says a failure.
 */
export function useManuscriptSearch(): (term: string, signal?: AbortSignal) => Promise<ManuscriptSearchResult> {
  const manuscript = usePort('manuscript');
  const { data } = useScriptHost();
  const chapters = useData(data, (state) => state.chapters);
  return useMemo(() => {
    // A new chapters read (after a job) starts a new store of answers: the text may have changed.
    const kept = chapters ? answersFor(chapters) : new Map<string, Promise<ManuscriptSearchResult>>();
    const forget = (key: string, answer: Promise<ManuscriptSearchResult>) => {
      if (kept.get(key) === answer && !arrived.has(answer)) kept.delete(key);
    };
    return (term: string, signal?: AbortSignal) => {
      const key = term.trim();
      let answer = kept.get(key);
      if (!answer) {
        const asked = manuscript.manuscriptSearch(key);
        answer = asked;
        kept.set(key, asked);
        const oldest = kept.keys().next().value;
        if (kept.size > SEARCHES_KEPT && oldest !== undefined) kept.delete(oldest);
        asked.then(
          () => arrived.add(asked),
          () => forget(key, asked),
        );
      }
      const shared = answer;
      signal?.addEventListener('abort', () => forget(key, shared), { once: true });
      return answer;
    };
  }, [manuscript, chapters]);
}

/** Looks one word up in the offline dictionary. A failed lookup answers the host's sentence. */
export function useDictionary(): (word: string) => Promise<{ ok: true; value: DictionaryLookupResult } | { ok: false; message: string }> {
  const dictionary = usePort('dictionary');
  return useCallback(
    async (word: string) => {
      try {
        return { ok: true, value: await dictionary.systemLookup(word) };
      } catch (error) {
        return { ok: false, message: apiErrorMessage(error) };
      }
    },
    [dictionary],
  );
}

/** A refusal is the host's own sentence in a toast; nothing was journalled. */
function said<T>(result: Result<T>): T | null {
  if (result.ok) return result.value;
  overlay.toast(result.refusal.reason, { tone: 'error' });
  return null;
}

/** The page's changes, each one journal entry; each answers its value, or null when the host refused (its sentence is a toast). */
export function useScriptCommands() {
  const { data } = useScriptHost();
  const journal = useJournal();
  const marks = usePort('marks');
  const scriptPrep = usePort('scriptPrep');
  const storyBible = usePort('storyBible');
  const pronunciationSources = usePort('pronunciationSources');
  const env = useMemo<ScriptCommandEnv>(
    () => ({ journal, marks, scriptPrep, storyBible, data, announce: (text) => overlay.announce(text) }),
    [journal, marks, scriptPrep, storyBible, data],
  );

  return useMemo(() => {
    const undoOffer = (text: string, entryId: number | null) => {
      if (entryId === null) return;
      overlay.toastUndo(
        text,
        async () => {
          const undone = await journal.undo(entryId);
          return undone.ok ? { ok: true } : undone;
        },
        { entry: entryId },
      );
    };
    return {
      /** Marks a range; a query needs its question. Says what was saved, as the mock does. */
      async addMark(range: LineRange & { quote: string }, type: string, text: string) {
        const done = said(await commands.addMark(env, range, type, text));
        if (!done) return null;
        const kind = data.getState().marks?.value?.types.find((row) => row.key === type);
        overlay.toast(
          kind?.asks ? 'Note saved. Track the reply in the Notes tab.' : `Marked “${isolatedIfRtl(range.quote)}” as ${isolatedIfRtl(kind?.name ?? type)}.`,
          // One at a time: marking quickly would stack them over the lines being read. An undo of the mark takes it away (#4694).
          { topic: 'mark-saved', entry: done.entryId ?? undefined },
        );
        return done.value;
      },
      removeMark: async (id: string) => said(await commands.removeMark(env, id)) !== null,
      setMarkType: async (id: string, type: string) => said(await commands.setMarkType(env, id, type))?.value ?? null,
      reply: async (id: string, who: MarkThreadAuthor, text: string) => said(await commands.replyToMark(env, id, who, text))?.value ?? null,
      editMessage: async (id: string, index: number, text: string) => said(await commands.editMessage(env, id, index, text)) !== null,
      /** Deletes a message and offers Undo, which restores it. */
      async deleteMessage(id: string, index: number) {
        const done = said(await commands.deleteMessage(env, id, index));
        if (done) undoOffer('Message deleted.', done.entryId);
        return done !== null;
      },
      setStatus: async (id: string, status: 'open' | 'resolved') => said(await commands.setMarkStatus(env, id, status)) !== null,
      /** Resolves a query, with a last reply first when one was typed. */
      async resolve(id: string, who: MarkThreadAuthor, text: string) {
        if (text.trim() && !said(await commands.replyToMark(env, id, who, text))) return false;
        if (!said(await commands.setMarkStatus(env, id, 'resolved'))) return false;
        overlay.toast('Note resolved.');
        return true;
      },
      setPrep: async (chapter: ChapterNameInput & { id: string }, state: PrepState) => said(await commands.setPrep(env, chapter, state)) !== null,
      stepPrep: async (chapter: ChapterNameInput & { id: string }, delta: number) => said(await commands.stepPrep(env, chapter, delta)) !== null,
      /**
       * Saves how the narrator says a word no dictionary has, in their own dictionary (#2595): never the Story Bible. Answers whether it was
       * saved.
       */
      async saveToMyDictionary(word: string, say: string) {
        const done = await saveToMyDictionary(journal, pronunciationSources, word, say);
        if (!done.ok) {
          overlay.toast(done.refusal.reason, { tone: 'error' });
          return false;
        }
        undoOffer(`Saved “${word.trim()}” to your dictionary.`, done.value.id);
        return true;
      },
      /** Removes the narrator's own record of a word from their dictionary, so they can save it again; Undo puts it back. */
      async removeFromMyDictionary(word: string, say: string) {
        const done = await removeFromMyDictionary(journal, pronunciationSources, word, say);
        if (!done.ok) {
          overlay.toast(done.refusal.reason, { tone: 'error' });
          return false;
        }
        undoOffer(`Removed “${say}” from your dictionary.`, done.value.id);
        return true;
      },
      /** Says a Story Bible name the narrator's own way (the definition source's "Use"), through the one pronunciation command (#2595). */
      async pronounceName(name: Pick<select.ChapterWord, 'entryId' | 'aliasIndex' | 'name' | 'pronunciation'>, say: string) {
        const done = await pronounceOwn(
          journal,
          env.storyBible,
          { entryId: name.entryId, aliasIndex: name.aliasIndex, name: name.name, prior: name.pronunciation },
          say,
        );
        overlay.toast(done.ok ? 'Your pronunciation is in use.' : done.refusal.reason, done.ok ? undefined : { tone: 'error' });
        return done.ok;
      },
      /** Finds who speaks the quoted lines and says what moved, with Undo when something did. Answers whether the run finished. */
      async attributeSpeakers() {
        const done = said(await commands.attributeSpeakers(env));
        if (!done) return false;
        const { filled, changed, keptConfirmed, modelFilled, modelNote } = done.value;
        const moved = filled + changed;
        const kept = keptConfirmed ? ` ${formatCount(keptConfirmed)} confirmed ${pluralWord(keptConfirmed, 'line')} left as they were.` : '';
        // The model's count follows the lines it is a part of, before the confirmed ones, so "of them" has one reading.
        const model = modelFilled ? ` The local model suggested ${formatCount(modelFilled)} of them.` : '';
        const note = modelNote ? ` ${modelNote}` : '';
        if (moved === 0) overlay.toast(`No new speakers found.${kept}${note}`);
        else undoOffer(`Attributed ${plural(moved, 'line')}.${model}${kept}${note}`, done.entryId);
        return true;
      },
      confirmSpeaker: async (cueId: string, entryId: string) => {
        const ask = askFocus();
        const done = said(await commands.confirmSpeaker(env, cueId, entryId));
        const cue = Object.values(data.getState().cues)
          .flatMap((held) => held.value ?? [])
          .find((row) => row.id === cueId);
        if (done?.entryId != null) offerPlainNarrationUndo(journal, cue, entryId, done.entryId, ask);
        return done !== null;
      },
      /** Makes (or finds) the Story Bible entry for a selected name and says which, as the mock does. Answers the entry's id. */
      async createEntryFrom(category: string, text: string) {
        const done = said(await commands.createEntryFrom(env, category, text));
        if (!done) return null;
        const name = text.trim();
        const entry = data.getState().entries?.value?.find((row) => row.id === done.value);
        overlay.toast(
          done.created
            ? `Added “${isolatedIfRtl(name)}” to the Story Bible as ${category.toLowerCase()}.`
            : `Linked “${isolatedIfRtl(name)}” to ${isolatedIfRtl(entry?.canonical_name ?? name)}.`,
        );
        return done.value;
      },
    };
  }, [env, journal, data, pronunciationSources]);
}
