// A mark made again (a delete's Undo, a change of type) has a new id: the steps journalled before follow it (#4684).
import { describe, expect, it } from 'vitest';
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

  it('a step whose mark is not there says so and is let go', async () => {
    const s = await setup();
    const added = await addMark(s.env, s.range, s.type, 'n');
    await s.api.marksRemove(added.ok ? added.value.value.id : '');
    await s.env.data.load('marks');
    expect(await s.journal.undoLast()).toMatchObject({ ok: false, refusal: { reason: 'That mark is no longer there.' } });
    expect(await s.journal.entries()).toEqual([]);
  });
});
