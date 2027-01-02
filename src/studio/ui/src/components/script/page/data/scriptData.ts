// The Script page's read cache: the chapter list, each chapter's paragraphs and dialogue cues, the marks, the prep record and the Story
// Bible's entries and types, each read once through its port and kept until something says it changed. The cues are read for the
// chapters the reader draws and those holding a bookmark (its words name it), never for the whole book. A failed read is
// a state holding the host's sentence, never a throw, and a reload keeps the last value on show while it runs. Of two reads of the
// same thing only the one started last is kept, whichever answers last. When a job ends
// (an import, a Story Bible build) everything loaded is read again; a project switch drops the old answers and reads the same
// lists for the new project. The hooks in
// `useScriptData.ts` own one cache per host and are the only readers.

import type { ManuscriptApi, ManuscriptChapter, ManuscriptParagraph } from '../../../../api/contracts/manuscript';
import type { Marks, MarksApi } from '../../../../api/contracts/marks';
import type { ScriptPrep, ScriptPrepApi } from '../../../../api/contracts/scriptPrep';
import type { GuideDialogueCue, GuideEntity, GuideType, StoryBibleApi } from '../../../../api/contracts/storyBible';
import type { SystemApi } from '../../../../api/contracts/system';
import { readableFailure } from '../../../../api/errorMessage';

export type ScriptPorts = {
  manuscript: Pick<ManuscriptApi, 'manuscriptParagraphs'>;
  /** A chapter's text as the store holds it for every page (`readChapterText`), for the first read of a chapter here. A re-read (a job ended, a switch, a Retry) asks the host, as the port does. */
  sharedText?: (chapterId: string) => Promise<ManuscriptParagraph[]>;
  /** The chapter list, from the store every page shares (`useReadChapters`): the first read serves what it holds, a later one (a job ended, a Retry) reads it now. */
  readChapters: (fresh: boolean) => Promise<ManuscriptChapter[]>;
  /** The store's list as it changes (a job ends, a take, a link, the window used again): the page's `chapters` follows it, so Script has no refresh rules of its own for the list. */
  followChapters?: (onList: (list: ManuscriptChapter[]) => void, onFailed: (error: unknown) => void) => () => void;
  marks: Pick<MarksApi, 'marksList'>;
  scriptPrep: Pick<ScriptPrepApi, 'scriptPrepList'>;
  storyBible: Pick<StoryBibleApi, 'guideEntities' | 'guideTypes' | 'guideDialogueCuesIn'>;
  system: Pick<SystemApi, 'subscribeJobEnded' | 'subscribeProjectAttach'>;
  /**
   * The store every page shares. It is emptied on every attach, and when the bootstrap names another project before the attach event arrives (#4220), so
   * the page hears a project switch from it; a cache that missed one (no page was reading) knows by the generation that it holds another project's answers.
   * Without one, the attach event is the switch.
   */
  store?: {
    generation(): number;
    unheard(): boolean;
    project(): string | undefined;
    subscribe(listener: () => void): () => void;
  };
  /** Says a name's pronunciation changed, on this page or another, or was undone from History: the Story Bible is the one store of
   * pronunciations (#2595), so its entries are read again. */
  pronunciation?: { subscribe: (listener: () => void) => () => void };
};

/** One read: loading (with the last value while a reload runs), ready, or failed with the host's sentence. */
export type Loadable<T> = { status: 'loading'; value?: T } | { status: 'ready'; value: T } | { status: 'error'; message: string; value?: T };

/** The lists read once for the whole page. */
export type ScriptList = 'chapters' | 'marks' | 'prep' | 'entries' | 'types';

export type ScriptDataState = {
  chapters?: Loadable<ManuscriptChapter[]>;
  marks?: Loadable<Marks>;
  prep?: Loadable<ScriptPrep>;
  entries?: Loadable<GuideEntity[]>;
  /** The Story Bible's types: which of them speak and their colours (SN-B95). */
  types?: Loadable<GuideType[]>;
  /** The dialogue cues of each chapter asked for; a chapter with none holds an empty list. */
  cues: Readonly<Record<string, Loadable<GuideDialogueCue[]>>>;
  paragraphs: Readonly<Record<string, Loadable<ManuscriptParagraph[]>>>;
};

export type ScriptData = {
  getState(): ScriptDataState;
  subscribe(listener: () => void): () => void;
  /** Reads a list now; resolves when the answer (or the failure) is in the state. */
  load(list: ScriptList): Promise<void>;
  /** Reads a chapter's paragraphs now. */
  loadParagraphs(chapterId: string): Promise<void>;
  /** Reads a list unless it is loaded or loading. */
  ensure(list: ScriptList): void;
  ensureParagraphs(chapterId: string): void;
  /**
   * Drops everything held when the project changed while no page was reading (the page listens for a switch only while it is mounted), so the next read is the new
   * project's and never serves the old project's chapters or paragraphs. Silent: with no reader there is nobody to tell. Cheap to call on every render.
   */
  syncProject(): void;
  /** Reads the cues of these chapters (every chapter held, when none are named) in one call. */
  loadCues(chapterIds?: readonly string[]): Promise<void>;
  /** Reads a chapter's cues unless they are held or asked for; the chapters asked in one tick share one call. */
  ensureCues(chapterId: string): void;
  /** Reads again every read that failed: the lists, the chapters' paragraphs, and the cues of the chapters whose read failed in one call. Settles once each has answered. */
  retryFailed(): Promise<unknown>;
  /** Wires the host's job and project events while a page reads; returns the stop function. Counted, so several readers share one wiring. */
  start(): () => void;
};

const LISTS: readonly ScriptList[] = ['chapters', 'marks', 'prep', 'entries', 'types'];

/** What a failed read says when the host's failure carried no words. */
const NO_REASON = 'Part of this page could not be read. The host gave no reason.';

/** What each read holds, as a failure's message begins. */
const UNREAD: Record<ScriptList, string> = {
  chapters: 'The chapters',
  marks: 'The notes',
  prep: 'The prep',
  entries: 'The Story Bible',
  types: 'The Story Bible’s kinds',
};

/**
 * What failed and the host's sentence, or nothing when no read did. Reads still running do not hide it; a read being retried is
 * loading, not failed, so its sentence goes while the retry runs and is said again if that fails.
 */
export function failedRead(state: ScriptDataState): string {
  const reads: (readonly [string, Loadable<unknown> | undefined])[] = [
    ...LISTS.map((list) => [UNREAD[list], state[list]] as const),
    ...Object.values(state.cues).map((read) => ['The speakers', read] as const),
    ...Object.values(state.paragraphs).map((read) => ['The text', read] as const),
  ];
  for (const [what, read] of reads) {
    if (read?.status === 'error') return read.message === NO_REASON ? NO_REASON : `${what} could not be read: ${read.message}`;
  }
  return '';
}

const failedIn = (reads: Readonly<Record<string, Loadable<unknown>>>) => Object.keys(reads).filter((id) => reads[id].status === 'error');

/** The lists the Story Bible page also edits. */
const STORY_BIBLE_LISTS: readonly ScriptList[] = ['entries', 'types'];

export function createScriptData(ports: ScriptPorts): ScriptData {
  let state: ScriptDataState = { cues: {}, paragraphs: {} };
  /** The number of the read started last for each thing read (a list, `cues:<chapter>`, `paragraphs:<chapter>`); emptied by a project switch. */
  const latest = new Map<string, number>();
  let reads = 0;
  /** Starts a read of `key`; the answer is kept only while it `isLatest`, so an older read's answer, or one for the old project, is dropped. */
  const begin = (key: string) => {
    const at = ++reads;
    latest.set(key, at);
    return { isLatest: () => latest.get(key) === at };
  };
  const listeners = new Set<() => void>();
  const set = (next: ScriptDataState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  const readers: { [L in ScriptList]: () => Promise<NonNullable<ScriptDataState[L]> extends Loadable<infer T> ? T : never> } = {
    chapters: () => ports.readChapters(state.chapters !== undefined),
    marks: () => ports.marks.marksList(),
    prep: () => ports.scriptPrep.scriptPrepList(),
    entries: () => ports.storyBible.guideEntities(),
    types: () => ports.storyBible.guideTypes(),
  };

  /** What is on show from before the host answered an attach, by read key: it stays while it is read again, and goes if that read fails (#4220). */
  const unconfirmed = new Set<string>();
  /** The value a failed read leaves on show: the last one, unless that may be another project's. */
  const kept = <T>(key: string, value: T | undefined) => (unconfirmed.delete(key) ? undefined : value);

  /** Runs one read into the state through `put`, keeping the last value while it runs. */
  async function read<T>(key: string, current: Loadable<T> | undefined, put: (value: Loadable<T>) => void, call: () => Promise<T>): Promise<void> {
    const { isLatest } = begin(key);
    put({ status: 'loading', value: current?.value });
    try {
      const value = await call();
      if (!isLatest()) return;
      unconfirmed.delete(key);
      put({ status: 'ready', value });
    } catch (error) {
      if (isLatest()) put({ status: 'error', message: readableFailure(error, NO_REASON), value: kept(key, current?.value) });
    }
  }

  const load = <L extends ScriptList>(list: L): Promise<void> =>
    read(list, state[list] as Loadable<unknown> | undefined, (value) => set({ ...state, [list]: value }), readers[list]);

  const readText = (chapterId: string, from: (chapterId: string) => Promise<ManuscriptParagraph[]>): Promise<void> =>
    read(
      `paragraphs:${chapterId}`,
      state.paragraphs[chapterId],
      (value) => set({ ...state, paragraphs: { ...state.paragraphs, [chapterId]: value } }),
      () => from(chapterId),
    );
  const loadParagraphs = (chapterId: string): Promise<void> => readText(chapterId, (id) => ports.manuscript.manuscriptParagraphs(id));

  async function loadCues(chapterIds: readonly string[] = Object.keys(state.cues)): Promise<void> {
    if (chapterIds.length === 0) return;
    const started = chapterIds.map((chapterId) => ({ chapterId, ...begin(`cues:${chapterId}`) }));
    // The answer goes to the chapters this call is still the latest read of: a newer call may have asked for some of them again.
    const put = (of: (chapterId: string) => Loadable<GuideDialogueCue[]>) => {
      const mine = started.filter((read) => read.isLatest()).map(({ chapterId }) => [chapterId, of(chapterId)]);
      if (mine.length > 0) set({ ...state, cues: { ...state.cues, ...Object.fromEntries(mine) } });
    };
    put((chapterId) => ({ status: 'loading', value: state.cues[chapterId]?.value }));
    try {
      const cues = await ports.storyBible.guideDialogueCuesIn(chapterIds);
      put((chapterId) => {
        unconfirmed.delete(`cues:${chapterId}`);
        return { status: 'ready', value: cues.filter((cue) => cue.chapterId === chapterId) };
      });
    } catch (error) {
      const message = readableFailure(error, NO_REASON);
      put((chapterId) => ({ status: 'error', message, value: kept(`cues:${chapterId}`, state.cues[chapterId]?.value) }));
    }
  }

  /** The chapters whose cues were asked for in this tick. */
  const asked = new Set<string>();

  /** Everything loaded is read again: a job may have replaced the manuscript or rebuilt the Story Bible. */
  const reloadLoaded = () => {
    // The chapter list is the store's: it reads itself on a job end and the page follows it.
    (Object.keys(readers) as ScriptList[]).filter((list) => list !== 'chapters' && state[list]).forEach((list) => void load(list));
    Object.keys(state.paragraphs).forEach((chapterId) => void loadParagraphs(chapterId));
    void loadCues();
  };

  let started = 0;
  let seen = ports.store?.generation();
  /** The project what is held was read under; undefined between an attach and the host's answer. */
  let readUnder = ports.store?.project();
  /** The reads still out and the cue chapters queued for the old project: their answers and ids must never reach the new one. Both paths of a switch call it. */
  const forgetOldProjectReads = () => {
    latest.clear();
    asked.clear();
  };
  let stop: (() => void) | null = null;

  /** The old project's answers are dropped and what the page was reading is read for the new one. */
  const switchProject = () => {
    const hadChapters = Boolean(state.chapters);
    const lists = (Object.keys(readers) as ScriptList[]).filter((list) => list !== 'chapters' && state[list]);
    const chapterIds = Object.keys(state.paragraphs);
    const cueChapterIds = Object.keys(state.cues);
    forgetOldProjectReads();
    unconfirmed.clear();
    // The old project's list goes with it; the page follows what the store reads for the new project (`followChapters`).
    set({ cues: {}, paragraphs: {}, chapters: undefined });
    if (hadChapters) void load('chapters');
    lists.forEach((list) => void load(list));
    chapterIds.forEach((chapterId) => void loadParagraphs(chapterId));
    void loadCues(cueChapterIds);
  };

  /**
   * The host answered an attach: what was read since then is read again, as the store does with its own values that carry no project. It stays on screen
   * meanwhile, so the narrator's place, selection and open note do not move when it was right all along.
   */
  const confirmProject = () => {
    const lists = (Object.keys(readers) as ScriptList[]).filter((list) => state[list]);
    const chapterIds = Object.keys(state.paragraphs);
    const cueChapterIds = Object.keys(state.cues);
    [...lists, ...chapterIds.map((id) => `paragraphs:${id}`), ...cueChapterIds.map((id) => `cues:${id}`)].forEach((key) => unconfirmed.add(key));
    // The store's list is stamped with its project, so it is taken as held, not read again from the host.
    const put = (value: Loadable<ManuscriptChapter[]>) => set({ ...state, chapters: value });
    if (state.chapters) void read('chapters', state.chapters, put, () => ports.readChapters(false));
    lists.filter((list) => list !== 'chapters').forEach((list) => void load(list));
    chapterIds.forEach((chapterId) => void loadParagraphs(chapterId));
    void loadCues(cueChapterIds);
  };

  /** What is held was read between an attach and the host's answer: the host may have answered from a project the window had not heard of. */
  let gap = false;
  /**
   * A switch heard from the store: an attach emptied it, the host's answer to one arrived (what was read meanwhile has no project on it, so it is read
   * again, as the store does with its own such values), or the host named another project than what is held was read under.
   */
  const followProject = (store: NonNullable<ScriptPorts['store']>) => {
    const heard = () => {
      const emptied = store.generation() !== seen;
      seen = store.generation();
      if (store.unheard()) {
        gap = true;
        if (emptied) switchProject();
        return;
      }
      const project = store.project();
      const answered = gap;
      const another = emptied && readUnder !== undefined && project !== readUnder;
      gap = false;
      readUnder = project;
      if (answered) confirmProject();
      else if (another) switchProject();
    };
    const off = store.subscribe(heard);
    // A switch between the page's render and this subscription is heard now.
    heard();
    return off;
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load,
    loadParagraphs,
    ensure(list) {
      if (!state[list]) void load(list);
    },
    syncProject() {
      // A reader that is wired hears the switch itself (`start` below), so this is for the switch it was not there to hear.
      if (started > 0) return;
      const now = ports.store?.generation();
      if (now === seen) return;
      seen = now;
      readUnder = ports.store?.project();
      gap = ports.store?.unheard() ?? false;
      forgetOldProjectReads();
      state = { cues: {}, paragraphs: {} };
    },
    ensureParagraphs(chapterId) {
      if (!state.paragraphs[chapterId]) void (ports.sharedText ? readText(chapterId, ports.sharedText) : loadParagraphs(chapterId));
    },
    loadCues,
    ensureCues(chapterId) {
      if (state.cues[chapterId] || asked.has(chapterId)) return;
      // The reader asks for each chapter it draws in one effect: they wait for the end of the tick and go in one call.
      if (asked.size === 0) {
        queueMicrotask(() => {
          const chapterIds = [...asked];
          asked.clear();
          void loadCues(chapterIds);
        });
      }
      asked.add(chapterId);
    },
    retryFailed() {
      const { paragraphs, cues } = state;
      return Promise.all([
        ...LISTS.filter((list) => state[list]?.status === 'error').map((list) => load(list)),
        ...failedIn(paragraphs).map(loadParagraphs),
        loadCues(failedIn(cues)),
      ]);
    },
    start() {
      if (started++ === 0) {
        // The cache outlives the page, and the Story Bible edits entries, types and cues without telling it: opening Script reads again what it holds.
        STORY_BIBLE_LISTS.filter((list) => state[list]).forEach((list) => void load(list));
        void loadCues();
        const offJob = ports.system.subscribeJobEnded(reloadLoaded);
        const offProject = ports.store
          ? followProject(ports.store)
          : ports.system.subscribeProjectAttach((attach) => {
              if (attach.attached) switchProject();
            });
        const offChapters = ports.followChapters?.(
          (list) => set({ ...state, chapters: { status: 'ready', value: list } }),
          // A failed read of the store's list keeps the list on screen and says why, with the page's Retry (a failure never replaces a held value).
          (error) => set({ ...state, chapters: { status: 'error', message: readableFailure(error, NO_REASON), value: state.chapters?.value } }),
        );
        const offPronunciation = ports.pronunciation?.subscribe(() => {
          if (state.entries) void load('entries');
        });
        stop = () => {
          offJob();
          offProject();
          offChapters?.();
          offPronunciation?.();
        };
      }
      return () => {
        if (--started === 0) {
          stop?.();
          stop = null;
        }
      };
    },
  };
}
