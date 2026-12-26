// @vitest-environment jsdom
// The Script page's data layer over the browser mock (`createMockApi`) and over fakes that refuse: reads and their error
// state, the journalled commands and their inverses, prep announcements, words, speakers and Story Bible entries.
import { pronounceOwn } from '../../../../studio/commands/pronounce';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { ApiProvider } from '../../../../api/ApiContext';
import { withoutCredits } from '../../../../chapterKinds';
import type { JobEnded } from '../../../../api/contracts/system';
import { createMockApi } from '../../../../api/mockApi';
import { overlay } from '../../../../overlay/overlayService';
import { StudioProvider, useJournal } from '../../../../studio/StudioProvider';
import type { NarrationApi } from '../../../../types';
import { PREP_LABELS } from './scriptCommands';
import {
  useChapterCues,
  useChapterFacts,
  useChapters,
  useDictionary,
  useEntries,
  useMarks,
  useParagraphs,
  useScriptCommands,
  useScriptPrep,
  useScriptView,
  useSpeakers,
} from './useScriptData';

let api: NarrationApi;
const jobEnded = new Set<(event: JobEnded) => void>();

/** The mock host, with the job-ended subscription caught so a test can end a job. */
function host(overrides: Partial<NarrationApi> = {}): NarrationApi {
  const base = createMockApi();
  return {
    ...base,
    subscribeJobEnded: (onEnded) => {
      jobEnded.add(onEnded);
      return () => void jobEnded.delete(onEnded);
    },
    ...overrides,
  };
}

const refusing = (sentence: string) => () => Promise.reject(new Error(sentence));

function setup() {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api}>
      <StudioProvider>{children}</StudioProvider>
    </ApiProvider>
  );
  return renderHook(
    () => ({
      chapters: useChapters(),
      paragraphs: useParagraphs('chapter-1'),
      marks: useMarks(),
      prep: useScriptPrep(),
      entries: useEntries(),
      speakers: useSpeakers(),
      // The cues are read for the chapters the reader draws: these two stand for it.
      cues: [useChapterCues('chapter-1'), useChapterCues('chapter-6')],
      facts: useChapterFacts(),
      commands: useScriptCommands(),
      journal: useJournal(),
      view: useScriptView((s) => s.tab),
      lookup: useDictionary(),
    }),
    { wrapper },
  );
}

type Hook = ReturnType<typeof setup>;
const ready = async (hook: Hook) =>
  waitFor(() => {
    const r = hook.result.current;
    expect([r.chapters, r.paragraphs, r.marks, r.prep, r.entries, r.speakers].every((v) => v.status === 'ready')).toBe(true);
  });

const lastEntry = async (hook: Hook) => (await hook.result.current.journal.entries())[0];
const undoLast = (hook: Hook) => act(async () => void (await hook.result.current.journal.undoLast()));

let toast: MockInstance<typeof overlay.toast>;
let announce: MockInstance<typeof overlay.announce>;
let toastUndo: MockInstance<typeof overlay.toastUndo>;
beforeEach(() => {
  jobEnded.clear();
  api = host();
  toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
  announce = vi.spyOn(overlay, 'announce').mockImplementation(() => undefined);
  toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The first line of chapter 1 with a range at its start. */
async function range(paragraph = 0, length = 5) {
  const line = (await api.manuscriptParagraphs('chapter-1'))[paragraph]!;
  return { chapterId: line.chapterId, paragraphId: line.id, start: 0, end: length, quote: line.text.slice(0, length) };
}

describe('chapters-and-paragraphs-load-once-and-follow-a-change', () => {
  it('reads each once, caches per chapter and reads again when a job ends', async () => {
    const chapters = vi.spyOn(api, 'manuscriptChapters');
    const paragraphs = vi.spyOn(api, 'manuscriptParagraphs');
    const hook = setup();
    await ready(hook);
    const second = renderHook(() => useParagraphs('chapter-1'), {
      wrapper: ({ children }) => (
        <ApiProvider api={api}>
          <StudioProvider>{children}</StudioProvider>
        </ApiProvider>
      ),
    });
    expect(second.result.current.value).toBe(hook.result.current.paragraphs.value);
    expect(chapters).toHaveBeenCalledTimes(1);
    expect(paragraphs).toHaveBeenCalledTimes(1);
    expect(withoutCredits(hook.result.current.chapters.value ?? [])[0]?.id).toBe('chapter-1');

    act(() => jobEnded.forEach((onEnded) => onEnded({ id: 'j', kind: 'manuscript_import', outcome: 'success', message: '', durationMs: 1 })));
    await waitFor(() => expect(paragraphs).toHaveBeenCalledTimes(2));
    // The shell's own chapter slot reads on a job end too, so only a second read is asserted.
    expect(chapters.mock.calls.length).toBeGreaterThan(1);
    await ready(hook);
  });

  it('a mark reads the marks again', async () => {
    const list = vi.spyOn(api, 'marksList');
    const hook = setup();
    await ready(hook);
    await act(async () => void (await hook.result.current.commands.addMark(await range(), 'stress', '')));
    expect(list).toHaveBeenCalledTimes(2);
    expect(hook.result.current.marks.marks).toHaveLength(1);
  });

  it('a failed read is a state with the host sentence and Retry, not a throw', async () => {
    let fail = true;
    const base = host();
    api = { ...base, manuscriptChapters: () => (fail ? Promise.reject(new Error('The manuscript could not be read.')) : base.manuscriptChapters()) };
    const hook = setup();
    await waitFor(() => expect(hook.result.current.chapters.status).toBe('error'));
    expect(hook.result.current.chapters.message).toBe('The manuscript could not be read.');
    fail = false;
    act(() => hook.result.current.chapters.retry());
    await waitFor(() => expect(hook.result.current.chapters.status).toBe('ready'));
    expect(hook.result.current.chapters.message).toBe('');
  });
});

describe('marks-and-threads-are-journalled', () => {
  async function withQuery(hook: Hook) {
    await ready(hook);
    let id = '';
    await act(async () => void (id = (await hook.result.current.commands.addMark(await range(), 'ask', 'Which spelling?'))!.id));
    return id;
  }
  const markOf = (hook: Hook, id: string) => hook.result.current.marks.marks.find((m) => m.id === id);

  it('add and remove each journal with their inverse', async () => {
    const hook = setup();
    await ready(hook);
    await act(async () => void (await hook.result.current.commands.addMark(await range(), 'stress', 'lean on this')));
    expect(hook.result.current.marks.marks[0]).toMatchObject({ type: 'stress', text: 'lean on this' });
    expect(toast).toHaveBeenCalledWith(`Marked “${(await range()).quote}” as Word stress.`, { topic: 'mark-saved', entry: expect.any(Number) });
    expect((await lastEntry(hook))?.label).toMatch(/^Marked “.+” as /);
    await undoLast(hook);
    expect(hook.result.current.marks.marks).toEqual([]);

    const id = await withQuery(hook);
    expect(toast).toHaveBeenCalledWith('Note saved. Track the reply in the Notes tab.', { topic: 'mark-saved', entry: expect.any(Number) });
    await act(async () => void (await hook.result.current.commands.reply(id, 'author', 'This one.')));
    await act(async () => void (await hook.result.current.commands.removeMark(id)));
    expect(hook.result.current.marks.marks).toEqual([]);
    await undoLast(hook);
    expect(hook.result.current.marks.marks[0]).toMatchObject({ type: 'ask', text: 'Which spelling?', thread: [{ who: 'author', text: 'This one.' }] });
  });

  it('a query needs its question, and journals nothing without it', async () => {
    const hook = setup();
    await ready(hook);
    await act(async () => void (await hook.result.current.commands.addMark(await range(), 'ask', '  ')));
    expect(toast).toHaveBeenCalledWith('Write the query first.', { tone: 'error' });
    expect(await hook.result.current.journal.entries()).toEqual([]);
  });

  it('change type keeps the thread and the status; undo changes it back', async () => {
    const hook = setup();
    const id = await withQuery(hook);
    await act(async () => void (await hook.result.current.commands.reply(id, 'author', 'This one.')));
    await act(async () => void (await hook.result.current.commands.setStatus(id, 'resolved')));
    let changed = '';
    await act(async () => void (changed = (await hook.result.current.commands.setMarkType(id, 'stress'))!.id));
    // In place (#4696): the same mark, its reply with the time it had.
    expect(changed).toBe(id);
    expect(markOf(hook, changed)).toMatchObject({ type: 'stress', text: 'Which spelling?', thread: [{ text: 'This one.' }] });
    expect(markOf(hook, changed)?.status).toBeUndefined();
    await undoLast(hook);
    expect(hook.result.current.marks.marks).toHaveLength(1);
    expect(hook.result.current.marks.marks[0]).toMatchObject({ type: 'ask', status: 'resolved', thread: [{ text: 'This one.' }] });
  });

  it('reply, edit, delete (with Undo offered), resolve and reopen each undo', async () => {
    const hook = setup();
    const id = await withQuery(hook);
    const run = (fn: () => Promise<unknown>) => act(async () => void (await fn()));

    await run(() => hook.result.current.commands.reply(id, 'author', 'They meant the animals.'));
    expect(markOf(hook, id)?.thread.at(-1)).toMatchObject({ who: 'author', text: 'They meant the animals.' });
    await undoLast(hook);
    expect(markOf(hook, id)?.thread).toEqual([]);

    await run(() => hook.result.current.commands.reply(id, 'author', 'First.'));
    await run(() => hook.result.current.commands.editMessage(id, 0, 'Changed wording'));
    expect(markOf(hook, id)?.thread[0]?.text).toBe('Changed wording');
    await undoLast(hook);
    expect(markOf(hook, id)?.thread[0]?.text).toBe('First.');

    await run(() => hook.result.current.commands.deleteMessage(id, 0));
    expect(markOf(hook, id)?.thread).toEqual([]);
    expect(toastUndo).toHaveBeenCalledWith('Message deleted.', expect.any(Function), { entry: expect.any(Number) });
    const offer = toastUndo.mock.calls[0]![1];
    await act(async () => expect(await offer()).toEqual({ ok: true }));
    await waitFor(() => expect(markOf(hook, id)?.thread[0]?.text).toBe('First.'));

    await run(() => hook.result.current.commands.resolve(id, 'you', ''));
    expect(markOf(hook, id)?.status).toBe('resolved');
    expect(toast).toHaveBeenCalledWith('Note resolved.');
    expect((await lastEntry(hook))?.label).toMatch(/^Resolved the query on “.+”$/);
    await undoLast(hook);
    expect(markOf(hook, id)?.status).toBe('open');
    await run(() => hook.result.current.commands.setStatus(id, 'resolved'));
    await run(() => hook.result.current.commands.setStatus(id, 'open'));
    expect((await lastEntry(hook))?.label).toMatch(/^Reopened the query on “.+”$/);
  });

  it('every mark change names the words it is about, in the history and so in the message (#4777)', async () => {
    const hook = setup();
    await ready(hook);
    const { quote } = await range();
    const on = `the mark on “${quote}”`;
    const run = (fn: () => Promise<unknown>) => act(async () => void (await fn()));
    const said = async () => (await lastEntry(hook))!.label;
    const c = () => hook.result.current.commands;
    let id = '';
    await run(async () => (id = (await c().addMark(await range(), 'ask', 'Which spelling?'))!.id));
    expect(await said()).toBe(`Marked “${quote}” as Query for author`);
    await run(() => c().reply(id, 'author', 'This one.'));
    expect(await said()).toBe(`Replied to ${on}`);
    await run(() => c().editMessage(id, 0, 'That one.'));
    expect(await said()).toBe(`Edited a message on ${on}`);
    await run(() => c().deleteMessage(id, 0));
    expect(await said()).toBe(`Deleted a message on ${on}`);
    await run(() => c().setStatus(id, 'resolved'));
    expect(await said()).toBe(`Resolved the query on “${quote}”`);
    await run(() => c().setMarkType(id, 'stress'));
    expect(await said()).toBe(`Changed ${on} to Word stress`);
    await run(() => c().removeMark(id));
    expect(await said()).toBe(`Removed ${on}`);
  });

  it('the opening message is edited by a replacement that undo reverses', async () => {
    const hook = setup();
    const id = await withQuery(hook);
    let ok = false;
    await act(async () => void (ok = await hook.result.current.commands.editMessage(id, -1, 'Which one?')));
    expect(ok).toBe(true);
    expect(hook.result.current.marks.marks[0]).toMatchObject({ text: 'Which one?', status: 'open' });
    await undoLast(hook);
    expect(hook.result.current.marks.marks[0]).toMatchObject({ text: 'Which spelling?' });
  });

  it('a refusal is the host sentence in a toast and journals nothing', async () => {
    api = host({ marksReply: refusing('a message needs its text'), marksSetStatus: refusing('only a query has a status') });
    const hook = setup();
    const id = await withQuery(hook);
    const before = await hook.result.current.journal.entries();
    await act(async () => void (await hook.result.current.commands.reply(id, 'you', '')));
    await act(async () => void (await hook.result.current.commands.setStatus(id, 'resolved')));
    expect(toast).toHaveBeenCalledWith('a message needs its text', { tone: 'error' });
    expect(toast).toHaveBeenCalledWith('only a query has a status', { tone: 'error' });
    expect(await hook.result.current.journal.entries()).toEqual(before);
  });
});

describe('prep-state-is-journalled-and-announced', () => {
  it('sets, steps within the ends, announces "{chapter}: {state}" and undoes to the earlier state', async () => {
    const hook = setup();
    await ready(hook);
    const chapter = withoutCredits(hook.result.current.chapters.value!)[0]!;
    await act(async () => void (await hook.result.current.commands.setPrep(chapter, 'prepped')));
    expect(hook.result.current.prep.prepOf(chapter.id)).toBe('prepped');
    expect(announce).toHaveBeenLastCalledWith(`${chapter.title}: ${PREP_LABELS.prepped}`);
    expect((await lastEntry(hook))?.label).toBe(`${chapter.title}: Prepped`);
    await undoLast(hook);
    expect(hook.result.current.prep.prepOf(chapter.id)).toBe('none');
    expect(announce).toHaveBeenLastCalledWith(`${chapter.title}: Not started`);

    const step = (delta: number) => act(async () => void (await hook.result.current.commands.stepPrep(chapter, delta)));
    const entries = (await hook.result.current.journal.entries()).length;
    await act(async () => void (await hook.result.current.commands.setPrep(chapter, 'none')));
    await step(-1);
    expect(await hook.result.current.journal.entries()).toHaveLength(entries);
    await step(1);
    expect(hook.result.current.prep.prepOf(chapter.id)).toBe('progress');
    await step(1);
    await step(1);
    expect(hook.result.current.prep.prepOf(chapter.id)).toBe('prepped');
    await step(-1);
    expect(hook.result.current.prep.prepOf(chapter.id)).toBe('progress');
  });
});

describe('a-pronunciation-is-the-story-bible-names (#2595)', () => {
  it('a change made through the shared command is what the Script reads, with no job event, and Undo puts it back', async () => {
    const hook = setup();
    await ready(hook);
    await waitFor(() => expect(hook.result.current.entries.nameByKey('alice')).toBeTruthy());
    const name = hook.result.current.entries.nameByKey('alice')!;
    const target = { entryId: name.entryId, name: name.name, prior: name.pronunciation };
    await act(async () => void (await pronounceOwn(hook.result.current.journal, api, target, 'AL-iss')));
    await waitFor(() => expect(hook.result.current.entries.nameByKey('alice')).toMatchObject({ status: 'set', pronunciation: { ipa: 'AL-iss' } }));
    await undoLast(hook);
    await waitFor(() => expect(hook.result.current.entries.nameByKey('alice')?.pronunciation.ipa).toBe(name.pronunciation.ipa));
  });
});

describe('save-to-my-dictionary', () => {
  it('saves a word no dictionary has to the user dictionary, never the Story Bible; Undo removes it', async () => {
    const create = vi.spyOn(api, 'guideCreate');
    const save = vi.spyOn(api, 'userDictionarySave');
    const hook = setup();
    await ready(hook);
    let saved = false;
    await act(async () => void (saved = await hook.result.current.commands.saveToMyDictionary('zarvex', 'ZAR-vex')));
    expect(saved).toBe(true);
    expect(save).toHaveBeenCalledWith('zarvex', 'ZAR-vex');
    expect(create).not.toHaveBeenCalled();
    expect((await api.pronunciationCandidates('zarvex')).candidates).toEqual([expect.objectContaining({ sourceId: 'user_dictionary', say: 'ZAR-vex' })]);
    await undoLast(hook);
    expect((await api.pronunciationCandidates('zarvex')).candidates.filter((row) => row.sourceId === 'user_dictionary')).toEqual([]);
  });
});

describe('confirm-a-speaker', () => {
  it('corrects the cue as a journal entry whose undo restores the earlier speaker, and reads the Story Bible again', async () => {
    const entities = vi.spyOn(api, 'guideEntities');
    const restore = vi.spyOn(api, 'guideRestoreCue');
    const hook = setup();
    await ready(hook);
    const line = { id: 'p-3', chapterId: 'chapter-1' };
    const [before] = hook.result.current.speakers.phrasesOf(line);
    expect(before?.state).toBe('suggested');
    const other = hook.result.current.speakers.candidates.find((e) => e.id !== before?.speaker?.id)!;
    await act(async () => void (await hook.result.current.commands.confirmSpeaker(before!.cueId, other.id)));
    expect(hook.result.current.speakers.phrasesOf(line)[0]).toMatchObject({ state: 'confirmed', speaker: { id: other.id } });
    expect(entities).toHaveBeenCalledTimes(2);
    await undoLast(hook);
    expect(restore).toHaveBeenLastCalledWith(before!.cueId, expect.objectContaining({ speakerEntityId: before!.speaker!.id, corrected: false }));
    // As it looked at first: still a suggestion, not confirmed (#4765).
    expect(hook.result.current.speakers.phrasesOf(line)[0]).toMatchObject({ state: 'suggested', speaker: { id: before!.speaker!.id } });
    expect(hook.result.current.speakers.unattributed('chapter-6')).toBe(1);
    expect(hook.result.current.facts('chapter-6')).toBe('0 notes · 0 without pronunciation · 1 without a speaker');
  });
});

describe('speaker-changes-read-the-held-cues-again', () => {
  const line = { id: 'p-3', chapterId: 'chapter-1' };
  const speakerOf = (hook: Hook) => hook.result.current.speakers.phrasesOf(line)[0]?.speaker?.id;

  it('confirming a speaker and its undo ask for the held chapters again and show the new speaker, never reading the whole book', async () => {
    const some = vi.spyOn(api, 'guideDialogueCuesIn');
    const all = vi.spyOn(api, 'guideDialogueCues');
    const hook = setup();
    await ready(hook);
    expect(some).toHaveBeenCalledTimes(1);
    expect([...some.mock.calls[0]![0]].sort()).toEqual(['chapter-1', 'chapter-6']);
    const { cueId, speaker } = hook.result.current.speakers.phrasesOf(line)[0]!;
    const other = hook.result.current.speakers.candidates.find((entry) => entry.id !== speaker?.id)!;

    await act(async () => void (await hook.result.current.commands.confirmSpeaker(cueId, other.id)));
    expect(some).toHaveBeenCalledTimes(2);
    expect(speakerOf(hook)).toBe(other.id);
    await undoLast(hook);
    expect(some).toHaveBeenCalledTimes(3);
    expect(speakerOf(hook)).toBe(speaker!.id);

    // A run fills only a line with no confirmed speaker: the undo above left this one confirmed, so the run and its undo are shown on a fresh page below.
    for (const [chapterIds] of some.mock.calls) expect([...chapterIds].sort()).toEqual(['chapter-1', 'chapter-6']);
    expect(all).not.toHaveBeenCalled();
  });

  it('an attribution run and its undo ask for the held chapters again and show what moved', async () => {
    await api.guideRestoreSpeakers([{ cueId: 'cue-1', speakerEntityId: null, speakerSource: 'unknown' }]);
    const some = vi.spyOn(api, 'guideDialogueCuesIn');
    const all = vi.spyOn(api, 'guideDialogueCues');
    const hook = setup();
    await ready(hook);
    expect(speakerOf(hook)).toBeUndefined();
    await act(async () => void (await hook.result.current.commands.attributeSpeakers()));
    expect(some).toHaveBeenCalledTimes(2);
    expect(speakerOf(hook)).toBe('mad-hatter');
    await undoLast(hook);
    expect(some).toHaveBeenCalledTimes(3);
    expect(speakerOf(hook)).toBeUndefined();
    expect(all).not.toHaveBeenCalled();
  });

  it('a failed read is the error view with the host sentence, and Retry asks for the held chapters again', async () => {
    const hook = setup();
    await ready(hook);
    const some = vi.spyOn(api, 'guideDialogueCuesIn').mockRejectedValueOnce(new Error('The Story Bible could not be read.'));
    await act(async () => hook.result.current.speakers.retry());
    await waitFor(() => expect(hook.result.current.speakers.status).toBe('error'));
    expect(hook.result.current.speakers.message).toBe('The Story Bible could not be read.');
    // The cues read before the failure stay on show.
    expect(speakerOf(hook)).toBeDefined();
    await act(async () => hook.result.current.speakers.retry());
    await waitFor(() => expect(hook.result.current.speakers.status).toBe('ready'));
    expect(some).toHaveBeenCalledTimes(2);
    expect([...some.mock.calls[1]![0]].sort()).toEqual(['chapter-1', 'chapter-6']);
  });
});

describe('attribute-speakers', () => {
  const blankFirstSuggestion = () => api.guideRestoreSpeakers([{ cueId: 'cue-1', speakerEntityId: null, speakerSource: 'unknown' }]);

  it('fills the unconfirmed lines, leaves a confirmed one alone, says the count with an Undo, and a re-run is a no-op', async () => {
    const hook = setup();
    await ready(hook);
    await blankFirstSuggestion();
    await act(async () => void (await hook.result.current.commands.confirmSpeaker('cue-2', 'alice')));
    const confirmed = (await api.guideDialogueCues()).find((cue) => cue.id === 'cue-2');
    await act(async () => void (await hook.result.current.commands.attributeSpeakers()));
    expect(toastUndo).toHaveBeenCalledWith('Attributed 1 line. 1 confirmed line left as they were.', expect.any(Function), { entry: expect.any(Number) });
    expect((await api.guideDialogueCues()).find((cue) => cue.id === 'cue-2')).toEqual(confirmed);
    expect((await api.guideDialogueCues()).find((cue) => cue.id === 'cue-1')).toMatchObject({ speaker_entity_id: 'mad-hatter', corrected: false });
    toastUndo.mockClear();
    const entries = (await hook.result.current.journal.entries()).length;
    await act(async () => void (await hook.result.current.commands.attributeSpeakers()));
    expect(toast).toHaveBeenLastCalledWith('No new speakers found. 1 confirmed line left as they were.');
    expect(toastUndo).not.toHaveBeenCalled();
    expect(await hook.result.current.journal.entries()).toHaveLength(entries);
  });

  it('says how many lines the local model suggested, and why it stopped when it did', async () => {
    const hook = setup();
    await ready(hook);
    const result = {
      cues: 3,
      attributed: 2,
      filled: 2,
      changed: 0,
      keptConfirmed: 0,
      previous: [{ cueId: 'cue-1', speakerEntityId: null, speakerSource: 'unknown' as const }],
    };
    const run = vi.spyOn(api, 'guideAttributeSpeakers');
    run.mockResolvedValueOnce({ ...result, keptConfirmed: 3, modelFilled: 1, modelNote: 'The local model stopped before it finished.' });
    await act(async () => void (await hook.result.current.commands.attributeSpeakers()));
    // "of them" follows the attributed lines, never the confirmed ones.
    expect(toastUndo).toHaveBeenLastCalledWith(
      'Attributed 2 lines. The local model suggested 1 of them. 3 confirmed lines left as they were. The local model stopped before it finished.',
      expect.any(Function),
      { entry: expect.any(Number) },
    );
    run.mockResolvedValueOnce({ ...result, filled: 0, previous: [], modelFilled: 0, modelNote: 'The local model could not be asked.' });
    await act(async () => void (await hook.result.current.commands.attributeSpeakers()));
    expect(toast).toHaveBeenLastCalledWith('No new speakers found. The local model could not be asked.');
    run.mockRestore();
  });

  it('Undo puts the earlier suggestion back but never overwrites a line confirmed since', async () => {
    const hook = setup();
    await ready(hook);
    await blankFirstSuggestion();
    await act(async () => void (await hook.result.current.commands.attributeSpeakers()));
    await undoLast(hook);
    expect((await api.guideDialogueCues()).find((cue) => cue.id === 'cue-1')).toMatchObject({ speaker_entity_id: null, corrected: false });
    await act(async () => void (await hook.result.current.commands.attributeSpeakers()));
    await act(async () => void (await hook.result.current.commands.confirmSpeaker('cue-1', 'alice')));
    // The narrator confirmed cue-1 after the run; an undo of that run must not take the confirmation back.
    await act(async () => void (await api.guideRestoreSpeakers([{ cueId: 'cue-1', speakerEntityId: null, speakerSource: 'unknown' }])));
    expect((await api.guideDialogueCues()).find((cue) => cue.id === 'cue-1')).toMatchObject({ speaker_entity_id: 'alice', corrected: true });
  });

  it('a refused run is a toast, journals nothing and leaves the confirmed lines as they were', async () => {
    api = host({ guideAttributeSpeakers: refusing('The Story Bible could not be read.') });
    const hook = setup();
    await ready(hook);
    await act(async () => void (await hook.result.current.commands.confirmSpeaker('cue-2', 'alice')));
    const entries = (await hook.result.current.journal.entries()).length;
    let finished: boolean | undefined;
    await act(async () => void (finished = await hook.result.current.commands.attributeSpeakers()));
    expect(finished).toBe(false);
    expect(toast).toHaveBeenCalledWith('The Story Bible could not be read.', { tone: 'error' });
    expect(await hook.result.current.journal.entries()).toHaveLength(entries);
    expect((await api.guideDialogueCues()).find((cue) => cue.id === 'cue-2')).toMatchObject({ speaker_entity_id: 'alice', corrected: true });
  });
});

describe('entities-and-mentions', () => {
  it('reads the entries once and offers the lookups', async () => {
    const entities = vi.spyOn(api, 'guideEntities');
    const hook = setup();
    await ready(hook);
    const queen = hook.result.current.entries.entryById('queen-of-hearts')!;
    expect(queen.canonical_name).toBe('Queen of Hearts');
    expect(hook.result.current.entries.findEntries('queen', 'All')).toContain(queen);
    expect(hook.result.current.entries.mentionsIn({ text: 'Off went the queen of hearts.' })).toMatchObject([{ entryId: queen.id, start: 13 }]);
    const lines = hook.result.current.paragraphs.value!;
    expect(hook.result.current.entries.entriesInChapter(lines).length).toBeGreaterThan(0);
    expect(entities).toHaveBeenCalledTimes(1);
  });

  it('an entry from a selection is journalled with a delete inverse; an existing name journals nothing', async () => {
    const hook = setup();
    await ready(hook);
    let id: string | null = null;
    await act(async () => void (id = await hook.result.current.commands.createEntryFrom('Character', ' Mock Turtle ')));
    expect(hook.result.current.entries.entryById(id)).toMatchObject({ canonical_name: 'Mock Turtle', category: 'Character' });
    expect(toast).toHaveBeenCalledWith('Added “Mock Turtle” to the Story Bible as character.');
    await undoLast(hook);
    expect(hook.result.current.entries.entryById(id)).toBeUndefined();

    const entries = (await hook.result.current.journal.entries()).length;
    await act(async () => void (id = await hook.result.current.commands.createEntryFrom('Character', 'queen of hearts')));
    expect(id).toBe('queen-of-hearts');
    expect(toast).toHaveBeenCalledWith('Linked “queen of hearts” to Queen of Hearts.');
    expect(await hook.result.current.journal.entries()).toHaveLength(entries);
  });

  it('journals an entry from a right-to-left selection with its name isolated (#4129)', async () => {
    const hook = setup();
    await ready(hook);
    // An Arabic name, written with escapes so no right-to-left character sits in the source.
    const name = '\u0627\u0644\u0633\u0644\u062D\u0641\u0627\u0629';
    await act(async () => void (await hook.result.current.commands.createEntryFrom('Character', name)));
    const labels = (await hook.result.current.journal.entries()).map((row) => row.label);
    expect(labels).toEqual([`Added \u201C\u2068${name}\u2069\u201D to the Story Bible`]);
  });

  it('a refused create is the host sentence and journals nothing', async () => {
    api = host({ guideCreate: refusing('The Story Bible is being rebuilt.') });
    const hook = setup();
    await ready(hook);
    await act(async () => void (await hook.result.current.commands.createEntryFrom('Character', 'Gryphon')));
    expect(toast).toHaveBeenCalledWith('The Story Bible is being rebuilt.', { tone: 'error' });
    expect(await hook.result.current.journal.entries()).toEqual([]);
  });
});

describe('contract-kit', () => {
  it('every read refusing leaves an error state per list, never a throw', async () => {
    const no = refusing('The project folder could not be read.');
    api = host({ manuscriptChapters: no, manuscriptParagraphs: no, marksList: no, scriptPrepList: no, guideEntities: no, guideDialogueCuesIn: no });
    const hook = setup();
    await waitFor(() => {
      const r = hook.result.current;
      expect([r.chapters, r.paragraphs, r.marks, r.prep, r.entries, r.speakers].map((v) => v.status)).toEqual(Array(6).fill('error'));
    });
    expect(hook.result.current.marks.message).toBe('The project folder could not be read.');
    expect(hook.result.current.facts('chapter-1')).toBe('0 notes · 0 without pronunciation');
  });

  it('every command refusing is a toast and an empty journal', async () => {
    const no = refusing('No.');
    api = host({ marksAdd: no, scriptPrepSetChapter: no, guideCorrectCue: no, userDictionarySave: no });
    const hook = setup();
    await ready(hook);
    const c = hook.result.current.commands;
    await act(async () => {
      expect(await c.addMark(await range(), 'stress', '')).toBeNull();
      expect(await c.setPrep(hook.result.current.chapters.value![0]!, 'prepped')).toBe(false);
      expect(await c.confirmSpeaker('cue-1', 'alice')).toBe(false);
      expect(await c.saveToMyDictionary('quorlen', 'x')).toBe(false);
    });
    expect(toast.mock.calls.filter(([text]) => text === 'No.')).toHaveLength(4);
    expect(announce).not.toHaveBeenCalled();
    expect(await hook.result.current.journal.entries()).toEqual([]);
  });

  it('the dictionary answers the host or its sentence', async () => {
    const hook = setup();
    await ready(hook);
    const found = await hook.result.current.lookup('rabbit');
    expect(found.ok).toBe(true);
    api = host({ systemLookup: refusing('Look up one word at a time.') });
    const refused = setup();
    expect(await refused.result.current.lookup('two words')).toEqual({ ok: false, message: 'Look up one word at a time.' });
  });

  it('the view state is shared by every reader of the same host', async () => {
    const hook = setup();
    expect(hook.result.current.view[0]).toBe('pron');
    act(() => hook.result.current.view[1]({ tab: 'marks' }));
    expect(hook.result.current.view[0]).toBe('marks');
  });
});
