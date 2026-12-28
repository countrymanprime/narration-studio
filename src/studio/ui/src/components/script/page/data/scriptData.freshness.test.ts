// @vitest-environment node
// Audit cluster 14 (docs/research/ui-function-audit.md): the Script page keeps its Story Bible lists for as long as the app runs, so an entry edited in the
// Story Bible stayed old on Script until a job ended. Opening Script reads the lists it already holds again.
import { describe, expect, it, vi } from 'vitest';
import { createScriptData, failedRead } from './scriptData';
import { chaptersOf } from '../../../../api/chaptersOf';
import { createStudioStore } from '../../../../studio/store/createStudioStore';

function ports() {
  let name = 'Alice';
  let epoch = 0;
  const jobEnded = new Set<() => void>();
  const storeHeard = new Set<() => void>();
  let unheard = false;
  const storyBible = {
    guideEntities: vi.fn(async () => [{ id: 'e1', canonical_name: name }]),
    guideTypes: vi.fn(async () => []),
    guideDialogueCuesIn: vi.fn(async (chapterIds: readonly string[]) =>
      chapterIds.filter((id) => id !== 'silent').map((chapterId) => ({ id: `cue-${chapterId}`, chapterId })),
    ),
  };
  let gate: Promise<void> | null = null;
  const manuscript = {
    manuscriptChapters: async () => chaptersOf([]),
    manuscriptParagraphs: vi.fn(async (chapterId: string) => {
      await gate;
      return [{ id: `p-${chapterId}` }];
    }),
  };
  const data = createScriptData({
    store: {
      generation: () => epoch,
      unheard: () => unheard,
      project: () => undefined,
      subscribe: (listener: () => void) => {
        storeHeard.add(listener);
        return () => storeHeard.delete(listener);
      },
    },
    readChapters: async () => [],
    manuscript,
    marks: { marksList: async () => ({ marks: [] }) },
    scriptPrep: { scriptPrepList: async () => ({ chapters: [], words: [] }) },
    storyBible,
    system: {
      subscribeJobEnded: (listener: () => void) => {
        jobEnded.add(listener);
        return () => jobEnded.delete(listener);
      },
      subscribeProjectAttach: () => () => undefined,
    },
  } as never);
  return {
    data,
    storyBible,
    manuscript,
    rename: (next: string) => (name = next),
    /** The store reset a project switch makes, with no page reading. */
    switchProject: () => (epoch += 1),
    /** Holds the answers of the paragraph reads started from now on until the returned function is called. */
    holdParagraphs: () => {
      let open!: () => void;
      gate = new Promise<void>((resolve) => (open = resolve));
      return () => {
        open();
        gate = null;
      };
    },
    endJob: () => jobEnded.forEach((listener) => listener()),
    /** An attach as a wired page hears it: the store is emptied and has not heard which project it was. */
    attachProject: () => {
      epoch += 1;
      unheard = true;
      storeHeard.forEach((listener) => listener());
      unheard = false;
    },
  };
}

const names = (data: ReturnType<typeof ports>['data']) =>
  (data.getState().entries?.value as Array<{ canonical_name: string }> | undefined)?.map((e) => e.canonical_name);

describe('the Story Bible lists on Script', () => {
  it('are read again when Script opens, so an edit made in the Story Bible shows without a job ending', async () => {
    const { data, rename } = ports();
    const leave = data.start();
    await data.load('entries');
    expect(names(data)).toEqual(['Alice']);
    leave();

    rename('Alice Liddell'); // edited in the Story Bible while Script was not open
    const stop = data.start();
    await vi.waitFor(() => expect(names(data)).toEqual(['Alice Liddell']));
    stop();
  });

  it('reads only what was loaded, and a second reader of the same open page does not read again', async () => {
    const { data, storyBible } = ports();
    const first = data.start();
    expect(storyBible.guideTypes).not.toHaveBeenCalled();
    await data.load('entries');
    const second = data.start();
    await Promise.resolve();
    expect(storyBible.guideEntities).toHaveBeenCalledTimes(1);
    first();
    second();
  });
});

describe('the dialogue cues on Script', () => {
  const cueIds = (data: ReturnType<typeof ports>['data'], chapterId: string) => data.getState().cues[chapterId]?.value?.map((cue) => cue.id);
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve));

  it('are asked for once for the chapters wanted in one tick, split by chapter, and a held chapter is not asked again', async () => {
    const { data, storyBible } = ports();
    data.ensureCues('a');
    data.ensureCues('silent');
    data.ensureCues('b');
    data.ensureCues('a');
    await tick();
    expect(storyBible.guideDialogueCuesIn.mock.calls).toEqual([[['a', 'silent', 'b']]]);
    expect(cueIds(data, 'a')).toEqual(['cue-a']);
    expect(cueIds(data, 'b')).toEqual(['cue-b']);
    // A chapter with no cues is held as read, so it is not asked for again either.
    expect(data.getState().cues.silent).toEqual({ status: 'ready', value: [] });

    data.ensureCues('a');
    data.ensureCues('silent');
    data.ensureCues('c');
    await tick();
    expect(storyBible.guideDialogueCuesIn.mock.calls.slice(1)).toEqual([[['c']]]);
  });

  it('are read again for the held chapters when Script opens, and not read when none are held', async () => {
    const { data, storyBible } = ports();
    data.start()();
    await tick();
    expect(storyBible.guideDialogueCuesIn).not.toHaveBeenCalled();

    await data.loadCues(['a', 'b']);
    const stop = data.start();
    await tick();
    expect(storyBible.guideDialogueCuesIn.mock.calls).toEqual([[['a', 'b']], [['a', 'b']]]);
    stop();
  });

  it('are asked for again, for exactly the held chapters, when a job ends and when the project changes', async () => {
    const { data, storyBible, endJob, attachProject } = ports();
    const stop = data.start();
    await data.loadCues(['a', 'b']);
    endJob();
    await tick();
    expect(storyBible.guideDialogueCuesIn.mock.calls.slice(1)).toEqual([[['a', 'b']]]);
    attachProject();
    // The old project's cues are off the page before the new project's arrive.
    expect(cueIds(data, 'a')).toBeUndefined();
    await tick();
    expect(storyBible.guideDialogueCuesIn.mock.calls.slice(2)).toEqual([[['a', 'b']]]);
    expect(cueIds(data, 'a')).toEqual(['cue-a']);
    stop();
  });

  it('drop an answer that arrives after the project changed', async () => {
    const { data, storyBible, attachProject } = ports();
    const stop = data.start();
    let answerOld: (cues: never[]) => void = () => undefined;
    storyBible.guideDialogueCuesIn.mockImplementationOnce(() => new Promise((resolve) => (answerOld = resolve)));
    const old = data.loadCues(['a']);
    attachProject();
    await tick();
    expect(cueIds(data, 'a')).toEqual(['cue-a']);
    answerOld([{ id: 'cue-of-the-old-project', chapterId: 'a' } as never]);
    await old;
    expect(cueIds(data, 'a')).toEqual(['cue-a']);
    stop();
  });
});

describe('a failed read of the dialogue cues (#3824)', () => {
  const SENTENCE = 'The dialogue cues could not be read.';
  const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));

  it('of a chapter drawn later is the failure while the chapters read before keep their cues, and Retry asks for that chapter alone', async () => {
    const { data, storyBible } = ports();
    await data.loadCues(['c1', 'c2']);
    expect(failedRead(data.getState())).toBe('');
    let refuse: (reason: Error) => void = () => {};
    storyBible.guideDialogueCuesIn.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    data.ensureCues('c3');
    await tick();
    // Its own sentence is not there while it is being read.
    expect(data.getState().cues.c3?.status).toBe('loading');
    expect(failedRead(data.getState())).toBe('');
    refuse(new Error(SENTENCE));
    await vi.waitFor(() => expect(failedRead(data.getState())).toBe(`The speakers could not be read: ${SENTENCE}`));
    expect(data.getState().cues.c1).toEqual({ status: 'ready', value: [{ id: 'cue-c1', chapterId: 'c1' }] });

    storyBible.guideDialogueCuesIn.mockClear();
    data.retryFailed();
    expect(storyBible.guideDialogueCuesIn.mock.calls).toEqual([[['c3']]]);
    await vi.waitFor(() => expect(data.getState().cues.c3?.status).toBe('ready'));
    expect(failedRead(data.getState())).toBe('');
  });

  it('is no longer the failure once a change to the cues reads them again and the host answers', async () => {
    const { data, storyBible } = ports();
    storyBible.guideDialogueCuesIn.mockRejectedValueOnce(new Error(SENTENCE));
    await data.loadCues(['c1']);
    expect(failedRead(data.getState())).toBe(`The speakers could not be read: ${SENTENCE}`);
    // What a command that changes the cues does after its write (scriptCommands.ts).
    await data.loadCues();
    expect(failedRead(data.getState())).toBe('');
    expect(data.getState().cues.c1?.status).toBe('ready');
  });

  it('a failed read is said while another read is still running', async () => {
    const { data, storyBible } = ports();
    storyBible.guideDialogueCuesIn.mockRejectedValueOnce(new Error(SENTENCE));
    storyBible.guideEntities.mockImplementationOnce(() => new Promise(() => {}));
    void data.load('entries');
    await data.loadCues(['c1']);
    expect(data.getState().entries?.status).toBe('loading');
    expect(failedRead(data.getState())).toBe(`The speakers could not be read: ${SENTENCE}`);

    // A Retry that never answers hides its own read's sentence (it is being read), not another read's.
    storyBible.guideTypes.mockRejectedValueOnce(new Error('The types could not be read.'));
    await data.load('types');
    storyBible.guideDialogueCuesIn.mockImplementationOnce(() => new Promise(() => {}));
    storyBible.guideTypes.mockRejectedValueOnce(new Error('The types could not be read.'));
    data.retryFailed();
    await vi.waitFor(() => expect(data.getState().types?.status).toBe('error'));
    expect(data.getState().cues.c1?.status).toBe('loading');
    expect(failedRead(data.getState())).toBe('The Story Bible’s kinds could not be read: The types could not be read.');
  });

  it("an older read's answer never replaces a newer one's", async () => {
    const { data, storyBible, manuscript } = ports();
    /** Starts a slow read that is refused by hand, then a newer one the host answers at once. */
    const overlap = async <T>(port: { mockImplementationOnce: (call: () => Promise<T>) => unknown }, load: () => Promise<void>) => {
      let refuse: (reason: Error) => void = () => {};
      port.mockImplementationOnce(() => new Promise<T>((_, reject) => (refuse = reject)));
      const older = load();
      await load();
      return { refuse: (reason: Error) => refuse(reason), older };
    };

    // An older failure after a newer success, for the cues, a list and a chapter's paragraphs.
    const cues = await overlap(storyBible.guideDialogueCuesIn as never, () => data.loadCues(['c1']));
    const entries = await overlap(storyBible.guideEntities as never, () => data.load('entries'));
    const paragraphs = await overlap(manuscript.manuscriptParagraphs as never, () => data.loadParagraphs('c1'));
    for (const read of [cues, entries, paragraphs]) {
      read.refuse(new Error('Too late.'));
      await read.older;
    }
    expect(failedRead(data.getState())).toBe('');
    expect(data.getState().cues.c1).toEqual({ status: 'ready', value: [{ id: 'cue-c1', chapterId: 'c1' }] });
    expect(data.getState().entries).toEqual({ status: 'ready', value: [{ id: 'e1', canonical_name: 'Alice' }] });
    expect(data.getState().paragraphs.c1).toEqual({ status: 'ready', value: [{ id: 'p-c1' }] });

    // An older success after a newer failure: the failure stands.
    const late = async <T>(port: ReturnType<typeof vi.fn>, load: () => Promise<void>, stale: T) => {
      let answer: (value: T) => void = () => {};
      port.mockImplementationOnce(() => new Promise<T>((resolve) => (answer = resolve)));
      port.mockImplementationOnce(() => Promise.reject(new Error(SENTENCE)));
      const older = load();
      await load();
      answer(stale);
      await older;
    };
    await late(storyBible.guideDialogueCuesIn, () => data.loadCues(['c1']), [{ id: 'stale', chapterId: 'c1' }]);
    await late(storyBible.guideEntities, () => data.load('entries'), [{ id: 'stale' }]);
    await late(manuscript.manuscriptParagraphs, () => data.loadParagraphs('c1'), [{ id: 'stale' }]);
    expect(data.getState().cues.c1?.status).toBe('error');
    expect(data.getState().entries?.status).toBe('error');
    expect(data.getState().paragraphs.c1?.status).toBe('error');
    expect(JSON.stringify(data.getState())).not.toContain('stale');
  });

  it("an older read of several chapters' cues still answers for the chapters no newer read asked for", async () => {
    const { data, storyBible } = ports();
    let answer: (cues: never[]) => void = () => {};
    storyBible.guideDialogueCuesIn.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const older = data.loadCues(['c1', 'c2']);
    await data.loadCues(['c2']);
    answer([
      { id: 'old-c1', chapterId: 'c1' },
      { id: 'old-c2', chapterId: 'c2' },
    ] as never[]);
    await older;
    expect(data.getState().cues.c1?.value).toEqual([{ id: 'old-c1', chapterId: 'c1' }]);
    expect(data.getState().cues.c2?.value).toEqual([{ id: 'cue-c2', chapterId: 'c2' }]);
  });

  it('a failure with no sentence is still said', async () => {
    for (const nothing of [new Error(''), new Error('   '), undefined, null, { code: 5 }, '']) {
      const { data, storyBible } = ports();
      storyBible.guideDialogueCuesIn.mockRejectedValueOnce(nothing);
      storyBible.guideEntities.mockRejectedValueOnce(nothing);
      await data.loadCues(['c1']);
      expect(failedRead(data.getState())).toBe('Part of this page could not be read. The host gave no reason.');
      await data.loadCues(['c1']);
      await data.load('entries');
      expect(failedRead(data.getState())).toBe('Part of this page could not be read. The host gave no reason.');
    }
  });

  it('with nothing failed, Retry asks the host for nothing', async () => {
    const { data, storyBible } = ports();
    await data.loadCues(['c1']);
    storyBible.guideDialogueCuesIn.mockClear();
    data.retryFailed();
    expect(storyBible.guideDialogueCuesIn).not.toHaveBeenCalled();
  });
});

describe('a project switch made while no Script page reads', () => {
  it("drops the cached chapters and paragraphs, so the next open reads the new project's", async () => {
    const { data, switchProject, manuscript } = ports();
    const leave = data.start();
    await data.load('chapters');
    await data.loadParagraphs('c1');
    expect(data.getState().chapters?.status).toBe('ready');
    expect(data.getState().paragraphs.c1?.status).toBe('ready');
    leave();

    switchProject();
    data.syncProject();
    expect(data.getState().chapters).toBeUndefined();
    expect(data.getState().paragraphs).toEqual({});
    data.ensureParagraphs('c1');
    await vi.waitFor(() => expect(manuscript.manuscriptParagraphs).toHaveBeenCalledTimes(2));
  });

  it('keeps what is held when the project did not change', async () => {
    const { data } = ports();
    const leave = data.start();
    await data.load('chapters');
    leave();
    data.syncProject();
    expect(data.getState().chapters?.status).toBe('ready');
  });

  it("never writes an old project's pending answer into the new project's cache", async () => {
    const { data, switchProject, holdParagraphs } = ports();
    const leave = data.start();
    const answer = holdParagraphs();
    void data.loadParagraphs('c1'); // project A's read, still out
    leave();
    switchProject();
    data.syncProject();
    answer();
    await vi.waitFor(() => expect(data.getState().paragraphs).toEqual({}));
    await Promise.resolve();
    expect(data.getState().paragraphs).toEqual({});
  });

  it("never sends the chapters queued for the old project to the new project's cue read", async () => {
    const { data, switchProject, storyBible } = ports();
    data.ensureCues('c1'); // queued for the end of the tick
    switchProject();
    data.syncProject();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(storyBible.guideDialogueCuesIn).not.toHaveBeenCalledWith(expect.arrayContaining(['c1']));
  });

  it('leaves a page that is reading alone: its own attach listener does the work', async () => {
    const { data, switchProject } = ports();
    const leave = data.start();
    await data.load('chapters');
    switchProject();
    data.syncProject();
    expect(data.getState().chapters?.status).toBe('ready');
    leave();
  });

  it('drops the chapters queued for the old project in the attach listener too', async () => {
    const { data, attachProject, holdParagraphs, storyBible } = ports();
    const leave = data.start();
    const answer = holdParagraphs();
    void data.loadParagraphs('c1');
    data.ensureCues('c2');
    attachProject();
    answer();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(storyBible.guideDialogueCuesIn).not.toHaveBeenCalledWith(expect.arrayContaining(['c2']));
    leave();
  });
});

describe('Script over the store when the host does not answer its first read of the chapters', () => {
  it('a list held by the store is not replaced by the host-did-not-answer card', async () => {
    vi.useFakeTimers();
    try {
      const chapters = [{ id: 'c1', title: 'One' }];
      const load = vi
        .fn()
        .mockReturnValueOnce(new Promise(() => undefined)) // Script's own mount read never answers
        .mockResolvedValue({ chapters });
      const schema = { '~standard': { version: 1 as const, vendor: 'test', validate: (value: unknown) => ({ value }) } };
      const store = createStudioStore({
        registry: { chapters: { schema, load } },
        subscribe: () => () => undefined,
        subscribeFocus: () => () => undefined,
        onError: () => undefined,
      });
      const heldChapters = () => (store.getState().slots.chapters as unknown as { chapters: never[] } | undefined)?.chapters;
      const data = createScriptData({
        store,
        // The page's own reader, as `useReadChapters` builds it.
        readChapters: async (fresh?: boolean) => {
          await (fresh ? store.load('chapters') : store.ensure('chapters'));
          const held = heldChapters();
          if (!held) throw store.getState().errors.chapters ?? new Error('The chapter list could not be read just now. Try again.');
          return [...held];
        },
        followChapters: (onList: (list: never[]) => void) => store.subscribe(() => heldChapters() && onList([...heldChapters()!])),
        manuscript: {},
        marks: { marksList: async () => ({ marks: [] }) },
        scriptPrep: { scriptPrepList: async () => ({ chapters: [], words: [] }) },
        storyBible: { guideEntities: async () => [], guideTypes: async () => [], guideDialogueCuesIn: async () => [] },
        system: { subscribeJobEnded: () => () => undefined, subscribeProjectAttach: () => () => undefined },
      } as never);
      const stop = data.start();
      data.ensure('chapters');
      await vi.advanceTimersByTimeAsync(1_000);
      void store.ensure('chapters'); // another page reads the list: it is served by the replacement read at the stuck age
      await vi.advanceTimersByTimeAsync(5_000);
      expect(data.getState().chapters?.status).toBe('ready');
      await vi.advanceTimersByTimeAsync(20_000); // past the give-up time of the read the page started
      expect(data.getState().chapters?.status).toBe('ready');
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the chapter text on Script when the store hears of another project (#4220)', () => {
  const schema = { '~standard': { version: 1 as const, vendor: 'test', validate: (value: unknown) => ({ value }) } };
  function rig() {
    let project = '/a';
    const store = createStudioStore({
      registry: { chapters: { schema, load: async () => ({ chapters: [] }) } },
      subscribe: () => () => undefined,
      subscribeFocus: () => () => undefined,
      onError: () => undefined,
    });
    store.setProject(project);
    const manuscriptParagraphs = vi.fn(async (chapterId: string) => [{ id: `${project}:${chapterId}` }]);
    const readChapters = vi.fn(async (_fresh?: boolean) => []);
    const data = createScriptData({
      store,
      readChapters,
      manuscript: { manuscriptParagraphs },
      marks: { marksList: async () => ({ marks: [] }) },
      scriptPrep: { scriptPrepList: async () => ({ chapters: [], words: [] }) },
      storyBible: { guideEntities: async () => [], guideTypes: async () => [], guideDialogueCuesIn: async () => [] },
      system: { subscribeJobEnded: () => () => undefined, subscribeProjectAttach: () => () => undefined },
    } as never);
    data.start();
    return {
      data,
      store,
      manuscriptParagraphs,
      readChapters,
      host: (next: string) => (project = next),
      text: () => data.getState().paragraphs.c1?.value?.map((line) => line.id),
      /** Every text on show after this call, `undefined` where the page had none. */
      watchText: () => {
        const shown: unknown[] = [];
        data.subscribe(() => shown.push(data.getState().paragraphs.c1?.value));
        return shown;
      },
    };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('is read again when the bootstrap names the project before the attach event arrives', async () => {
    const { data, store, host, text } = rig();
    await data.loadParagraphs('c1');
    host('/b');
    store.setProject('/b');
    await settle();
    expect(text()).toEqual(['/b:c1']);
  });

  it('takes the chapter list as held when the host answers an attach', async () => {
    const { data, store, readChapters } = rig();
    await data.load('chapters');
    store.reset();
    await settle();
    readChapters.mockClear();
    store.setProject('/a');
    await settle();
    expect(readChapters.mock.calls).toEqual([[false]]);
  });

  it('is read again when the host answers an attach, so text read before that answer is never kept', async () => {
    const { data, store, host, manuscriptParagraphs, text } = rig();
    await data.loadParagraphs('c1');
    host('/b');
    store.reset();
    await settle();
    // Back to A before the window hears B: the bootstrap answers A ahead of A's attach event.
    host('/a');
    store.setProject('/a');
    await settle();
    expect(text()).toEqual(['/a:c1']);
    expect(manuscriptParagraphs).toHaveBeenCalledTimes(3);
  });

  it('stays on screen while it is read again at the answer, so the narrator keeps their place', async () => {
    const { data, store, host, text, watchText } = rig();
    await data.loadParagraphs('c1');
    store.reset();
    await settle();
    const shown = watchText();
    host('/b');
    store.setProject('/a');
    await settle();
    expect(shown.length).toBeGreaterThan(0);
    expect(shown).not.toContain(undefined);
    expect(text()).toEqual(['/b:c1']);
  });

  it('goes, with the reason, when that second read fails: text that may be another book’s is never left standing', async () => {
    const { data, store, manuscriptParagraphs, text } = rig();
    store.reset();
    await data.loadParagraphs('c1');
    manuscriptParagraphs.mockRejectedValueOnce(new Error('the book is locked'));
    store.setProject('/a');
    await settle();
    expect(text()).toBeUndefined();
    expect(data.getState().paragraphs.c1).toMatchObject({ status: 'error', message: 'the book is locked' });
  });
});
