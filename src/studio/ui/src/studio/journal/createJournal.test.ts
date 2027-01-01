import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createJournal, dawUndoRefusal, DAW_NOTICE_MS, DAW_SLOW_MS, type Command, type DawLastAction, type Journal, type Result } from './createJournal';

const ok = <R>(value: R): Result<R> => ({ ok: true, value });
const refuse = (reason: string, code = 'refused'): Result<never> => ({ ok: false, refusal: { code, reason } });

/** A command with an inverse that records its calls. */
function cmd(label: string, touches: string[], extra: Partial<Command<null>> = {}) {
  const undo = vi.fn(async () => ok<unknown>(undefined));
  const command: Command<null> = { label, touches, run: async () => ok(null), undo, ...extra };
  return { command, undo };
}

function setup(dawLastAction: DawLastAction = async () => 'unknown') {
  return createJournal({ dawName: () => 'REAPER', dawLastAction });
}

async function added(journal: ReturnType<typeof setup>, command: Command<null>): Promise<number> {
  const result = await journal.act(command);
  if (!result.ok) throw new Error('act refused');
  return result.value.id;
}

describe('journal.act', () => {
  it('act-journals-one-entry-per-action: a successful run adds one entry, a refused run adds none', async () => {
    const journal = setup();
    const { command } = cmd('Added a bookmark', ['bookmarks/12'], { daw: true });
    const result = await journal.act(command);
    expect(result.ok).toBe(true);
    expect(await journal.entries()).toEqual([
      expect.objectContaining({ id: expect.any(Number), label: 'Added a bookmark', daw: true, touches: ['bookmarks/12'], undoable: true }),
    ]);

    const refusal = { code: 'stale', reason: 'The evidence changed.' };
    const refused = await journal.act({ label: 'Nope', touches: ['findings/f-1'], run: async () => ({ ok: false, refusal }) });
    expect(refused).toEqual({ ok: false, refusal });
    expect(await journal.entries()).toHaveLength(1);
  });

  it('hands the command value back with the entry id so a toast can offer Undo for exactly this change', async () => {
    const journal = setup();
    const result = await journal.act({ label: 'Added', touches: ['bookmarks/7'], run: async () => ok({ newId: 7 }), undo: async () => ok(undefined) });
    expect(result).toEqual({ ok: true, value: { id: expect.any(Number), value: { newId: 7 } } });
  });

  it('forty-entries-cleared-on-switch: the 41st entry drops the oldest and clear() empties the journal', async () => {
    const journal = setup();
    const ids: number[] = [];
    for (let i = 0; i < 41; i++) ids.push(await added(journal, cmd(`E${i}`, [`k/${i}`]).command));
    const rows = await journal.entries();
    expect(rows).toHaveLength(40);
    expect(rows.map((r) => r.id)).not.toContain(ids[0]);
    expect(rows[0]!.label).toBe('E40');
    journal.clear();
    expect(await journal.entries()).toEqual([]);
  });

  it('history-listing-is-newest-first: rows carry label, daw flag and the refusal Undo would give now', async () => {
    const journal = setup();
    await added(journal, cmd('First', ['bookmarks/1']).command);
    await added(journal, cmd('Second', ['bookmarks']).command);
    await added(journal, cmd('Third', ['findings/f-3']).command);
    const rows = await journal.entries();
    expect(rows.map((r) => r.label)).toEqual(['Third', 'Second', 'First']);
    expect(rows.map((r) => r.refusal)).toEqual([null, null, "Undo 'Second' first. It changed the same thing."]);
    expect(rows.every((r) => r.daw === false)).toBe(true);
  });

  it('tells subscribers when the journal changes and stops after unsubscribe', async () => {
    const journal = setup();
    const listener = vi.fn();
    const stop = journal.subscribe(listener);
    const id = await added(journal, cmd('A', ['a']).command);
    expect(listener).toHaveBeenCalledTimes(1);
    // An Undo tells them twice: that the row is running, and that it has gone.
    await journal.undo(id);
    expect(listener).toHaveBeenCalledTimes(3);
    journal.clear();
    expect(listener).toHaveBeenCalledTimes(4);
    stop();
    await added(journal, cmd('B', ['b']).command);
    expect(listener).toHaveBeenCalledTimes(4);
  });
});

describe('journal.has', () => {
  it('has-follows-the-entry: true while the entry is there, false once undone, cleared or pushed out', async () => {
    const journal = setup();
    const first = await added(journal, cmd('One', ['a/1']).command);
    const second = await added(journal, cmd('Two', ['b/1']).command);
    expect(journal.has(first)).toBe(true);
    expect(journal.has(999)).toBe(false);
    await journal.undo(first);
    expect(journal.has(first)).toBe(false);
    expect(journal.has(second)).toBe(true);
    journal.clear();
    expect(journal.has(second)).toBe(false);
  });

  it('a refused undo keeps the entry', async () => {
    const journal = setup();
    const { command } = cmd('One', ['a/1'], { undo: async () => refuse('No.') });
    const id = await added(journal, command);
    await journal.undo(id);
    expect(journal.has(id)).toBe(true);
  });
});

describe('journal.undo', () => {
  it('undo-by-name-restores-and-removes: calls the inverse with the run value, removes the entry; a second undo refuses', async () => {
    const journal = setup();
    const undo = vi.fn(async () => ok<unknown>(undefined));
    const result = await journal.act({ label: 'Added a bookmark', touches: ['bookmarks/12'], run: async () => ok({ id: 12 }), undo });
    if (!result.ok) throw new Error('act refused');
    const { id } = result.value;

    expect(await journal.undo(id)).toEqual({ ok: true, value: undefined });
    expect(undo).toHaveBeenCalledExactlyOnceWith({ id: 12 }, expect.any(Function));
    expect(await journal.entries()).toEqual([]);

    expect(await journal.undo(id)).toEqual({ ok: false, refusal: { code: 'already-undone', reason: 'Already undone.' } });
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('same-thing-refusal: names the newest overlapping later entry and changes nothing', async () => {
    const journal = setup();
    const a = cmd('Edited a bookmark', ['bookmarks/12']);
    const b = cmd('Cleared bookmarks', ['bookmarks']);
    const c = cmd('Added a finding', ['bookmarks/12']);
    const idA = await added(journal, a.command);
    await added(journal, b.command);
    await added(journal, c.command);
    expect(await journal.undo(idA)).toEqual({
      ok: false,
      refusal: { code: 'same-thing', reason: "Undo 'Added a finding' first. It changed the same thing." },
    });
    expect(a.undo).not.toHaveBeenCalled();
    expect(await journal.entries()).toHaveLength(3);
  });

  it('treats keys as overlapping on a whole segment prefix, not a string prefix', async () => {
    const journal = setup();
    const idA = await added(journal, cmd('A', ['bookmarks/1']).command);
    await added(journal, cmd('B', ['bookmarks/12']).command);
    expect((await journal.undo(idA)).ok).toBe(true);
  });

  it('disjoint-entries-undo-out-of-order: entries on different keys undo in either order', async () => {
    for (const order of [
      [0, 1],
      [1, 0],
    ] as const) {
      const journal = setup();
      const ids = [await added(journal, cmd('A', ['bookmarks/12']).command), await added(journal, cmd('B', ['findings/f-3']).command)];
      expect((await journal.undo(ids[order[0]]!)).ok).toBe(true);
      expect((await journal.undo(ids[order[1]]!)).ok).toBe(true);
      expect(await journal.entries()).toEqual([]);
    }
  });

  it('undoLast undoes the newest entry and refuses on an empty journal', async () => {
    const journal = setup();
    expect(await journal.undoLast()).toEqual({ ok: false, refusal: { code: 'nothing-to-undo', reason: 'Nothing to undo' } });
    const a = cmd('A', ['a']);
    const b = cmd('B', ['b']);
    await added(journal, a.command);
    await added(journal, b.command);
    expect((await journal.undoLast()).ok).toBe(true);
    expect(b.undo).toHaveBeenCalledTimes(1);
    expect(a.undo).not.toHaveBeenCalled();
  });

  it('refuses a second undo of an entry whose inverse is still running', async () => {
    const journal = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = cmd('Slow', ['a'], { undo: vi.fn(async () => (await gate, ok<unknown>(undefined))) });
    const id = await added(journal, slow.command);
    const first = journal.undo(id);
    expect(await journal.undo(id)).toMatchObject({ ok: false, refusal: { reason: 'Already undone.' } });
    release();
    expect((await first).ok).toBe(true);
    expect(slow.command.undo).toHaveBeenCalledTimes(1);
  });
});

describe('DAW entries (docs/architecture/ui-state-and-journal.md#the-journal-and-undo)', () => {
  it('daw-entry-only-if-last: an entry followed by any entry refuses "came after this", naming the newest', async () => {
    const dawLastAction = vi.fn<DawLastAction>(async () => 'this');
    const journal = setup(dawLastAction);
    const daw = cmd('Put back a backup', ['backups/b1'], { daw: true });
    const idDaw = await added(journal, daw.command);
    await added(journal, cmd('Added a bookmark', ['bookmarks/1']).command);
    expect(await journal.undo(idDaw)).toEqual({
      ok: false,
      refusal: { code: 'daw-came-after', reason: "Undo 'Added a bookmark' first. It came after this." },
    });
    expect(dawLastAction).not.toHaveBeenCalled();
    expect(daw.undo).not.toHaveBeenCalled();
  });

  it.each(['unknown', 'other'] as const)("refuses the DAW's own Edit > Undo sentence when the DAW reports '%s'", async (answer) => {
    const journal = setup(async () => answer);
    const daw = cmd('Put back a backup', ['backups/b1'], { daw: true });
    const id = await added(journal, daw.command);
    const expected = {
      ok: false,
      refusal: { code: 'daw-last-action', reason: "REAPER's last action is not this one, so it was left alone. Use Edit > Undo in REAPER." },
    };
    expect(await journal.undo(id)).toEqual(expected);
    expect((await journal.entries())[0]!.refusal).toBe(expected.refusal.reason);
    expect(daw.undo).not.toHaveBeenCalled();
    expect(await journal.entries()).toHaveLength(1);
  });

  it('undoes the last DAW entry when the DAW reports it is still its last action', async () => {
    const journal = setup(async () => 'this');
    const daw = cmd('Put back a backup', ['backups/b1'], { daw: true });
    const id = await added(journal, daw.command);
    expect((await journal.entries())[0]!.refusal).toBeNull();
    expect((await journal.undo(id)).ok).toBe(true);
    expect(daw.undo).toHaveBeenCalledTimes(1);
  });

  it('names the DAW at the time of the refusal', async () => {
    let name = 'REAPER';
    const journal = createJournal({ dawName: () => name, dawLastAction: async () => 'unknown' });
    const id = await added(journal, cmd('X', ['x'], { daw: true }).command);
    name = 'Audacity';
    expect(await journal.undo(id)).toMatchObject({ refusal: { reason: expect.stringContaining("Audacity's last action") } });
  });

  it('asks the DAW about the action the entry made, as the command named it from its result', async () => {
    const dawLastAction = vi.fn<DawLastAction>(async () => 'this');
    const journal = setup(dawLastAction);
    const cut: Command<number> = {
      label: 'Deleted 3 words',
      touches: ['cuts'],
      daw: true,
      run: async () => ok(3),
      dawAction: (steps) => ({ kind: 'cut_range', steps }),
      undo: async () => ok(undefined),
    };
    const made = await journal.act(cut);
    if (!made.ok) throw new Error('act refused');
    await journal.undo(made.value.id);
    expect(dawLastAction).toHaveBeenCalledWith({ kind: 'cut_range', steps: 3 });
    dawLastAction.mockClear();
    await journal.undo(await added(journal, cmd('Put back a backup', ['backups/b1'], { daw: true }).command));
    expect(dawLastAction).toHaveBeenCalledWith(undefined);
  });

  it('treats a thrown DAW check as unknown', async () => {
    const journal = setup(async () => {
      throw new Error('bridge down');
    });
    const id = await added(journal, cmd('X', ['x'], { daw: true }).command);
    expect(await journal.undo(id)).toMatchObject({ refusal: { code: 'daw-last-action' } });
  });
});

describe('the host may refuse an inverse (rule 5)', () => {
  it("host-refusal-is-shown-as-it-comes: keeps the entry and returns the host's sentence", async () => {
    const journal = setup();
    const refusal = { code: 'evidence-changed', reason: 'The evidence for this finding changed.' };
    const c = cmd('Dismissed a line', ['findings/f-3'], { undo: async () => ({ ok: false, refusal }) });
    const id = await added(journal, c.command);
    expect(await journal.undo(id)).toEqual({ ok: false, refusal });
    expect(await journal.entries()).toHaveLength(1);
  });

  it.each([
    [
      'throws',
      async () => {
        throw new Error('boom');
      },
    ],
    ['rejects', () => Promise.reject(new Error('boom'))],
    ['answers nothing', async () => undefined],
    ['answers a refusal with no sentence', async () => ({ ok: false, refusal: { code: 'x' } })],
    ['answers a non-boolean ok', async () => ({ ok: 'yes' })],
  ])('says "That change could not be undone." when the inverse %s, and keeps the entry', async (_name, undo) => {
    const journal = setup();
    const id = await added(journal, cmd('A', ['a'], { undo: undo as never }).command);
    expect(await journal.undo(id)).toEqual({ ok: false, refusal: { code: 'undo-failed', reason: 'That change could not be undone.' } });
    expect(await journal.entries()).toHaveLength(1);
  });
});

describe('commands with no safe inverse (rule 7)', () => {
  it('not-undoable-entries-are-listed: journalled with undoable:false and a reason; undo refuses with it', async () => {
    const journal = setup();
    const id = await added(
      journal,
      cmd('Merged A into B', ['bible/a', 'bible/b'], { undo: undefined, notUndoableReason: 'No command splits an entity back.' }).command,
    );
    const [row] = await journal.entries();
    expect(row).toMatchObject({ id, label: 'Merged A into B', undoable: false, refusal: 'No command splits an entity back.' });
    expect(await journal.undo(id)).toEqual({ ok: false, refusal: { code: 'not-undoable', reason: 'No command splits an entity back.' } });
    expect(await journal.entries()).toHaveLength(1);
  });

  it("names the DAW's Edit > Undo for a DAW change with no reason of its own, and a plain sentence otherwise", async () => {
    const journal = setup();
    const daw = await added(journal, cmd('Put back a backup', ['backups/b1'], { daw: true, undo: undefined }).command);
    expect(await journal.undo(daw)).toMatchObject({
      refusal: { code: 'not-undoable', reason: 'This change was made in REAPER and the app cannot undo it. Use Edit > Undo in REAPER.' },
    });
    const plain = await added(journal, cmd('Merged', ['bible/a'], { undo: undefined }).command);
    expect(await journal.undo(plain)).toMatchObject({
      refusal: { code: 'not-undoable', reason: 'This change cannot be undone in the app.' },
    });
    // A permanent reason is not hidden behind "undo the later change first": undoing that would not help.
    expect((await journal.entries())[1]!.refusal).toContain('Use Edit > Undo in REAPER.');
  });
});

describe('inverses that recreate (rule 6)', () => {
  it('new-id-after-recreate: the replacement id comes back from undo; a later entry naming the old id is refused by the host stub', async () => {
    const live = new Set([12]);
    let next = 100;
    const journal = setup();
    // Delete bookmark 12; the inverse recreates it under a new id.
    await journal.act({
      label: 'Deleted a bookmark',
      touches: ['bookmarks/12'],
      run: async () => (live.delete(12), ok(null)),
      undo: async () => (live.add(++next), ok({ newId: next })),
    });
    // An earlier-looking edit of the old id exists as a separate entry on another key; its inverse targets id 12.
    const editId = await added(
      journal,
      cmd('Moved bookmark 12', ['positions/12'], {
        undo: async () => (live.has(12) ? ok(undefined) : refuse('That bookmark no longer exists.', 'gone')),
      }).command,
    );

    const undone = await journal.undoLast();
    expect(undone).toEqual({ ok: false, refusal: { code: 'gone', reason: 'That bookmark no longer exists.' } });
    expect(await journal.entries()).toHaveLength(2);
    expect((await journal.entries()).map((r) => r.id)).toContain(editId);

    const rows = await journal.entries();
    const deleteRow = rows.find((r) => r.label === 'Deleted a bookmark')!;
    expect(await journal.undo(deleteRow.id)).toEqual({ ok: true, value: { newId: 101 } });
    expect(live.has(101)).toBe(true);
  });
});

describe('undo-then-original-property', () => {
  it('act then undo of UI-only commands, newest first, leaves the value equal to the original', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string(), fc.array(fc.string(), { minLength: 1, maxLength: 12 }), async (original, writes) => {
        const journal = setup();
        let value = original;
        for (const [i, next] of writes.entries()) {
          await journal.act({
            label: `Set ${i}`,
            touches: ['ui/value'],
            run: async () => {
              const previous = value;
              value = next;
              return ok(previous);
            },
            undo: async (previous: string) => ((value = previous), ok(undefined)),
          });
        }
        for (let i = 0; i < writes.length; i++) expect((await journal.undoLast()).ok).toBe(true);
        expect(value).toBe(original);
        expect(await journal.entries()).toEqual([]);
      }),
    );
  });

  it('refuses every out-of-order undo on one key, so a stale inverse never overwrites a newer value', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 2, max: 8 }), async (count) => {
        const journal = setup();
        const ids: number[] = [];
        for (let i = 0; i < count; i++) ids.push(await added(journal, cmd(`E${i}`, ['ui/value']).command));
        for (const id of ids.slice(0, -1)) expect(await journal.undo(id)).toMatchObject({ refusal: { code: 'same-thing' } });
        expect(await journal.entries()).toHaveLength(count);
      }),
    );
  });
});

describe('a DAW that answers late (#3752)', () => {
  afterEach(() => vi.useRealTimers());

  /** A DAW whose answer about its last action is given when the test says. */
  const held = (onDawWait?: (label: string) => () => void) => {
    let answer: (a: 'this' | 'other' | 'unknown') => void = () => undefined;
    const journal = createJournal({
      dawName: () => 'REAPER',
      dawLastAction: () => new Promise((resolve) => (answer = resolve)),
      onDawWait,
    });
    return { journal, answer: (a: 'this' | 'other' | 'unknown') => answer(a) };
  };
  const dawEntry = async (journal: Journal) => {
    const made = cmd('Cut words', ['cuts/1'], { daw: true, dawAction: () => ({ kind: 'cut_range', steps: 1 }) });
    return { id: await added(journal, made.command), made };
  };

  it('lists the row with its Undo offered rather than waiting for the answer', async () => {
    const { journal } = held();
    await dawEntry(journal);
    vi.useFakeTimers();
    const rows = journal.entries();
    await vi.advanceTimersByTimeAsync(DAW_SLOW_MS);
    expect(await rows).toEqual([expect.objectContaining({ label: 'Cut words', refusal: null })]);
  });

  it('says it is still asking, takes that down, and undoes on the late answer', async () => {
    const down = vi.fn();
    const onDawWait = vi.fn(() => down);
    const { journal, answer } = held(onDawWait);
    const { id, made } = await dawEntry(journal);
    vi.useFakeTimers();
    const result = journal.undo(id);
    await vi.advanceTimersByTimeAsync(DAW_NOTICE_MS);
    expect(onDawWait).toHaveBeenCalledWith('Cut words', id);
    expect(down).not.toHaveBeenCalled();
    const again = journal.undoLast();
    answer('this');
    expect((await result).ok).toBe(true);
    expect(await again).toBe(await result);
    expect(down).toHaveBeenCalledOnce();
    expect(made.undo).toHaveBeenCalledOnce();
  });

  it('says it could not check, not that the action is another one, when no answer comes', async () => {
    const { journal, answer } = held();
    const { id, made } = await dawEntry(journal);
    const result = journal.undo(id);
    answer('unknown');
    expect(await result).toEqual({
      ok: false,
      refusal: {
        code: 'daw-unchecked',
        reason: "The app could not check REAPER's last action, so nothing was undone. Try again, or use Edit > Undo in REAPER.",
      },
    });
    expect(made.undo).not.toHaveBeenCalled();
  });

  it('undoes nothing when the project was switched while the DAW was asked', async () => {
    const { journal, answer } = held();
    const { id, made } = await dawEntry(journal);
    const result = journal.undo(id);
    journal.clear();
    answer('this');
    expect(await result).toMatchObject({ ok: false, refusal: { code: 'gone' } });
    expect(made.undo).not.toHaveBeenCalled();
  });

  it('undoes nothing when a newer change was made while the DAW was asked', async () => {
    const { journal, answer } = held();
    const { id, made } = await dawEntry(journal);
    const result = journal.undo(id);
    await added(journal, cmd('Added a bookmark', ['bookmarks/1']).command);
    answer('this');
    expect(await result).toMatchObject({ ok: false, refusal: { code: 'daw-came-after' } });
    expect(made.undo).not.toHaveBeenCalled();
  });

  it('keeps the notice up while the change is taken back, after the DAW has answered the check', async () => {
    let finish: () => void = () => undefined;
    const down = vi.fn();
    const { journal, answer } = held(() => down);
    const made = cmd('Cut words', ['cuts/1'], {
      daw: true,
      dawAction: () => ({ kind: 'cut_range', steps: 1 }),
      undo: () => new Promise((resolve) => (finish = () => resolve(ok<unknown>(undefined)))),
    });
    const id = await added(journal, made.command);
    vi.useFakeTimers();
    const result = journal.undo(id);
    await vi.advanceTimersByTimeAsync(DAW_SLOW_MS);
    answer('this');
    await vi.advanceTimersByTimeAsync(DAW_SLOW_MS);
    expect(down).not.toHaveBeenCalled();
    finish();
    await result;
    expect(down).toHaveBeenCalledOnce();
  });

  it('names the newest change without asking the DAW', async () => {
    const { journal } = held();
    expect(journal.newest()).toBeNull();
    const { id } = await dawEntry(journal);
    expect(journal.newest()).toEqual({ id, label: 'Cut words' });
  });
});

describe('an undo the DAW did not confirm (#4417)', () => {
  it('is not sent again, and the change before it stays behind it', async () => {
    const journal = setup(async () => 'this');
    const older = cmd('Cut words', ['cuts/1'], { daw: true, dawAction: () => ({ kind: 'cut_range', steps: 1 }) });
    const olderId = await added(journal, older.command);
    const undo = vi.fn(async () => dawUndoRefusal({ message: 'Look first.', refused: 'Look first.', code: 'unconfirmed' }));
    const id = await added(journal, cmd('Cut more words', ['cuts/2'], { daw: true, dawAction: () => ({ kind: 'cut_range', steps: 1 }), undo }).command);

    expect(await journal.undo(id)).toMatchObject({ ok: false, refusal: { reason: 'Look first.' } });
    expect(await journal.undoLast()).toMatchObject({ ok: false, refusal: { code: 'daw-unchecked' } });
    expect(await journal.undo(olderId)).toMatchObject({ ok: false, refusal: { code: 'daw-came-after' } });
    expect(undo).toHaveBeenCalledOnce();
    expect(older.undo).not.toHaveBeenCalled();
  });

  it('a plain refusal can be tried again', async () => {
    const journal = setup(async () => 'this');
    const undo = vi.fn(async () => dawUndoRefusal({ message: 'REAPER is recording.' }));
    const id = await added(journal, cmd('Cut words', ['cuts/1'], { daw: true, undo }).command);
    await journal.undo(id);
    await journal.undo(id);
    expect(undo).toHaveBeenCalledTimes(2);
  });
});

describe('a change that waits for the DAW (#3752)', () => {
  afterEach(() => vi.useRealTimers());

  const held = () => {
    const down = vi.fn();
    const onActWait = vi.fn(() => down);
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this', onActWait });
    let finish: () => void = () => undefined;
    const run = vi.fn(() => new Promise<Result<null>>((resolve) => (finish = () => resolve(ok(null)))));
    const command: Command<null> = { label: 'Added a chain', touches: ['editing/1/wordfx'], waiting: 'Adding the effect', same: 'words 1-2', run };
    return { journal, command, run, onActWait, down, finish: () => finish() };
  };

  it('says what it is doing until the answer comes, and makes the change once however often it is asked', async () => {
    vi.useFakeTimers();
    const h = held();
    const first = h.journal.act(h.command);
    const second = h.journal.act(h.command);
    await vi.advanceTimersByTimeAsync(DAW_NOTICE_MS);
    expect(h.onActWait).toHaveBeenCalledExactlyOnceWith('Adding the effect');
    expect(h.down).not.toHaveBeenCalled();
    h.finish();
    expect(await second).toEqual(await first);
    expect(h.run).toHaveBeenCalledOnce();
    expect(h.down).toHaveBeenCalledOnce();
    expect(await h.journal.entries()).toHaveLength(1);
  });

  it('makes both of two changes with one label that send different things', async () => {
    const h = held();
    const other = vi.fn(async () => ok(null));
    void h.journal.act(h.command);
    await h.journal.act({ ...h.command, same: 'words 9-10', run: other });
    await h.journal.act({ ...h.command, same: undefined, run: other });
    expect(h.run).toHaveBeenCalledOnce();
    expect(other).toHaveBeenCalledTimes(2);
    h.finish();
  });

  it('does not join a change still running from the project left behind', async () => {
    const h = held();
    void h.journal.act(h.command);
    h.journal.clear();
    void h.journal.act(h.command);
    expect(h.run).toHaveBeenCalledTimes(2);
  });

  it('says nothing when the answer is quick, and can then be made again', async () => {
    vi.useFakeTimers();
    const h = held();
    const first = h.journal.act(h.command);
    h.finish();
    await first;
    await vi.advanceTimersByTimeAsync(DAW_NOTICE_MS);
    expect(h.onActWait).not.toHaveBeenCalled();
    const again = h.journal.act(h.command);
    h.finish();
    await again;
    expect(h.run).toHaveBeenCalledTimes(2);
  });
});

describe('the history of an undo that is running or was not confirmed (#4417)', () => {
  const cut = (label: string, undo?: Command<null>['undo']) =>
    cmd(label, [`cuts/${label}`], { daw: true, dawAction: () => ({ kind: 'cut_range', steps: 1 }), ...(undo ? { undo } : {}) }).command;

  it('says which row is running, to a list opened while it runs', async () => {
    let finish: () => void = () => undefined;
    const journal = setup(async () => 'this');
    const id = await added(
      journal,
      cut('One', () => new Promise((resolve) => (finish = () => resolve(ok<unknown>(undefined))))),
    );
    const running = journal.undo(id);
    expect(journal.shown()).toEqual([expect.objectContaining({ id, running: true })]);
    await vi.waitFor(() => expect(finish.toString()).toContain('resolve'));
    finish();
    await running;
    expect(journal.shown()).toEqual([]);
  });

  it('removes an unconfirmed row without undoing anything, and keeps older changes of its kind for the DAW', async () => {
    const journal = setup(async () => 'this');
    const cutId = await added(journal, cut('Older'));
    const fx = cmd('Effect', ['fx/1'], { daw: true, dawAction: () => ({ kind: 'add_range_fx', steps: 1 }) });
    const fxId = await added(journal, fx.command);
    const lost = await added(
      journal,
      cut('Newer', async () => dawUndoRefusal({ message: 'Look.', refused: 'Look.', code: 'unconfirmed' })),
    );
    journal.forget(fxId);
    expect(journal.has(fxId)).toBe(true);
    await journal.undo(lost);
    journal.forget(lost);
    expect(journal.has(lost)).toBe(false);
    expect((await journal.undo(fxId)).ok).toBe(true);
    expect(await journal.undo(cutId)).toMatchObject({ ok: false, refusal: { code: 'daw-unchecked' } });
  });
});

describe('an inverse whose DAW half is done (#4585)', () => {
  it('is retried without asking the DAW, whose last action is no longer this change', async () => {
    let settled = false;
    let refuse = true;
    let last: 'this' | 'other' = 'this';
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => last });
    const done = await journal.act({
      label: 'Trimmed and decided',
      touches: ['a'],
      daw: true,
      dawSettled: () => settled,
      run: async () => ({ ok: true, value: 1 }),
      undo: async () => {
        settled = true;
        last = 'other';
        return refuse ? { ok: false, refusal: { code: 'host_refused', reason: 'The file is locked.' } } : { ok: true, value: 1 };
      },
    });
    const id = (done as { value: { id: number } }).value.id;
    expect(await journal.undo(id)).toMatchObject({ ok: false, refusal: { reason: 'The file is locked.' } });
    refuse = false;
    expect(await journal.undo(id)).toMatchObject({ ok: true });
  });
});
