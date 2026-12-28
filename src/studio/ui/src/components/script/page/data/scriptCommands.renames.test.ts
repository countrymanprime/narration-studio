// A mark made again (a delete's Undo, a change of type) has a new id: the steps journalled before follow it (#4684).
import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../../api/mockApi';
import { withoutCredits } from '../../../../chapterKinds';
import { createJournal } from '../../../../studio/journal/createJournal';
import { addMark, removeMark, replyToMark, setMarkType, type ScriptCommandEnv } from './scriptCommands';

async function setup() {
  const api = createMockApi();
  const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
  let marks = await api.marksList();
  const data = {
    getState: () => ({ marks: { value: marks } }),
    load: async () => void (marks = await api.marksList()),
    loadCues: async () => undefined,
  } as unknown as ScriptCommandEnv['data'];
  const env = { journal, marks: api, data, announce: () => undefined } as unknown as ScriptCommandEnv;
  const [chapter] = withoutCredits((await api.manuscriptChapters()).chapters);
  const [line] = await api.manuscriptParagraphs(chapter!.id);
  const before = new Set((await api.marksList()).marks.map((mark) => mark.id));
  const mine = async () => (await api.marksList()).marks.filter((mark) => !before.has(mark.id));
  const range = { chapterId: chapter!.id, paragraphId: line!.id, start: 0, end: 4 };
  return { api, env, journal, range, mine, type: marks.types.find((type) => !type.asks)!.key, other: marks.types.filter((type) => !type.asks)[1]!.key };
}

describe('the steps before a mark was made again still take it back', () => {
  it('add, reply, delete, then Ctrl+Z three times: back, reply gone, mark gone', async () => {
    const s = await setup();
    const added = await addMark(s.env, s.range, s.type, 'n');
    const id = added.ok ? added.value.value.id : '';
    await replyToMark(s.env, id, 'you', 'and this');
    await removeMark(s.env, id);
    expect((await s.journal.undoLast()).ok).toBe(true);
    expect((await s.mine())[0]!.thread.map((message) => message.text)).toContain('and this');
    expect((await s.journal.undoLast()).ok).toBe(true);
    expect((await s.mine())[0]!.thread.map((message) => message.text)).not.toContain('and this');
    expect((await s.journal.undoLast()).ok).toBe(true);
    expect(await s.mine()).toEqual([]);
  });

  it('add, change of type, then Ctrl+Z twice: old type, gone', async () => {
    const s = await setup();
    const added = await addMark(s.env, s.range, s.type, 'n');
    await setMarkType(s.env, added.ok ? added.value.value.id : '', s.other);
    expect((await s.journal.undoLast()).ok).toBe(true);
    expect(await s.mine()).toMatchObject([{ type: s.type }]);
    expect((await s.journal.undoLast()).ok).toBe(true);
    expect(await s.mine()).toEqual([]);
  });

  it.each(['add', 'change of type'])('the undo of a %s still works when the read after it failed', async (change) => {
    const s = await setup();
    await s.env.data.load('marks');
    let id = '';
    if (change === 'change of type') {
      const added = await addMark(s.env, s.range, s.type, 'n');
      id = added.ok ? added.value.value.id : '';
    }
    const load = s.env.data.load;
    s.env.data.load = async () => undefined;
    if (change === 'add') await addMark(s.env, s.range, s.type, 'n');
    else await setMarkType(s.env, id, s.other);
    s.env.data.load = load;
    expect((await s.journal.undoLast()).ok).toBe(true);
    expect(await s.mine()).toMatchObject(change === 'add' ? [] : [{ type: s.type }]);
  });

  it('keeps the step while the host cannot say whether the mark is there', async () => {
    const s = await setup();
    await s.env.data.load('marks');
    const load = s.env.data.load;
    s.env.data.load = async () => undefined;
    await addMark(s.env, s.range, s.type, 'n');
    s.env.data.load = load;
    vi.spyOn(s.api, 'marksList').mockRejectedValueOnce(new Error('the file was busy'));
    expect(await s.journal.undoLast()).toMatchObject({ ok: false, refusal: { reason: 'the file was busy' } });
    expect(await s.journal.entries()).toHaveLength(1);
  });

  it('a change back to a kind that now asks, with no text for its question, says so and lets the older step run (#4697)', async () => {
    const s = await setup();
    const added = await addMark(s.env, s.range, s.type, '');
    await setMarkType(s.env, added.ok ? added.value.value.id : '', s.other);
    const { types } = await s.api.marksList();
    await s.api.marksSaveTypes(
      types.map((type) => (type.key === s.type ? { ...type, asks: true } : type)),
      false,
    );
    expect(await s.journal.undoLast()).toMatchObject({
      ok: false,
      refusal: { reason: expect.stringContaining('now asks a question, so the change cannot be undone') },
    });
    expect((await s.journal.undoLast()).ok).toBe(true);
    expect(await s.mine()).toEqual([]);
  });

  it.each(['a delete', 'a change of type'])('a deleted kind is named when the undo of %s needs it (#4697)', async (step) => {
    const s = await setup();
    const added = await addMark(s.env, s.range, s.type, 'n');
    const id = added.ok ? added.value.value.id : '';
    const { types } = await s.api.marksList();
    const name = types.find((type) => type.key === s.type)!.name;
    if (step === 'a delete') await removeMark(s.env, id);
    else await setMarkType(s.env, id, s.other);
    await s.api.marksSaveTypes(
      types.filter((type) => type.key !== s.type),
      true,
    );
    const rest = step === 'a delete' ? 'cannot come back' : 'keeps its type';
    expect(await s.journal.undoLast()).toMatchObject({ ok: false, refusal: { reason: `The kind “${name}” was deleted, so the mark ${rest}.` } });
  });

  it('a step whose mark is not there says so and is let go', async () => {
    const s = await setup();
    const added = await addMark(s.env, s.range, s.type, 'n');
    await s.api.marksRemove(added.ok ? added.value.value.id : '');
    await s.env.data.load('marks');
    expect(await s.journal.undoLast()).toMatchObject({ ok: false, refusal: { reason: 'That mark is no longer there.' } });
    expect(await s.journal.entries()).toEqual([]);
  });
});
