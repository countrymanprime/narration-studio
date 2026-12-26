// A change that finishes after another project opened writes no record and asks the DAW nothing more (#4069): every command that writes or
// asks again after awaiting the DAW, run with a mark that goes false once the DAW has been asked.
import { describe, expect, it } from 'vitest';
import { applyCleanupCommand } from './cleanup/cleanupApply';
import { bypassCommand, compareCommand } from './effects/EffectSettings';
import { beforeCut, cutCommand, DEFAULT_CUT } from './range/cut/cutCommand';
import { applyFxCommand, beforeFx, removeFxCommand } from './range/fx/fxCommand';
import { replaceCommand } from './range/replace/replaceCommand';
import { beforeStack, stackCommand, unstackCommand } from './stack/stackCommand';
import { trimCommand } from './takes/prep/prepSteps';
import { createJournal, PROJECT_CHANGED, type Command } from '../../studio/journal/createJournal';

/** Every call made to the DAW or the records, in order. */
let calls: string[] = [];
/** A port that answers any call as done, and writes it down. */
const port = (name: 'daw' | 'log') =>
  new Proxy(
    {},
    {
      get: (_t, key) => async () => {
        calls.push(`${name}.${String(key)}`);
        const done = { ok: true, changed: true, message: 'Done.', undoSteps: 1 };
        if (name === 'log') return { changed: ['x1'], cuts: [], effects: [], replacements: [] };
        return String(key) === 'compareFxRange' ? { result: done, pass: 0 } : String(key) === 'backupAround' ? {} : done;
      },
    },
  ) as never;
const daw = port('daw');
const log = port('log');
const onChange = () => undefined;

const range = { pid: 'p', keys: ['p:0'], text: 'a', a: 1, b: 2, off0: 1, off1: 2, items: [], start: 1 };
const summary = { ranges: [range, { ...range, pid: 'q' }], audible: [{}], start: 1 } as never;
const locator = { token: () => 0, source: () => null, place: () => '' };
const plan = { kind: 'daw', dawName: 'REAPER' } as never;
const fx = { id: 'fx1', chapterId: 'c', chainId: 'x', chainName: 'X', keys: ['p:0'], text: 'a', bypassed: false } as never;
const fxDeps = { daw, log, onEffects: onChange };
const target = { chapterId: 'c' } as never;
const stackAsk = {
  chapterId: 'c',
  plan: { takes: 2, shift: false, groups: [{ passage: { id: 'p', takes: [] }, base: { id: 'b', start: 0 }, moves: [] }] },
} as never;
const stackSteps = { chapterId: 'c', plan: { takes: 2, shift: false, region: { start: 0, end: 1 }, groups: [] } } as never;
const cut = () => cutCommand({ daw, log, onCuts: onChange }, plan, { chapterId: 'c', summary, options: DEFAULT_CUT, mute: false, locator });
const addFxAsk = { chapterId: 'c', range, chain: { id: 'x', name: 'X' }, locator } as never;
const addFx = () => applyFxCommand(fxDeps, plan, addFxAsk);
const removeFx = () => removeFxCommand(fxDeps, plan, { chapterId: 'c', fx, locator });
const bypass = () => bypassCommand(daw, log, onChange, target, fx, true);
// The host does the DAW edit and its record in one call, so only the undo has a record of its own.
const replaceApi = {
  dawReplaceRange: async () => ({ result: { ok: true, message: '', undoSteps: 1 }, replacementId: 'r1', replacements: { replacements: [] } }),
  editingReplacementRemove: async () => (calls.push('log.editingReplacementRemove'), { replacements: [] }),
};
const replace = () =>
  replaceCommand({ api: replaceApi as never, daw, onReplacements: onChange }, { chapterId: 'c', words: 1, narrator: 'N', start: 0 } as never);

/** Open until the DAW has been asked `after` more times. */
const openFor = (after: number) => {
  const from = calls.filter((c) => c.startsWith('daw.')).length;
  return () => calls.filter((c) => c.startsWith('daw.')).length < from + after;
};

describe('a command that outlives its project', () => {
  it.each<[string, () => Command<unknown>]>([
    ['cut', cut],
    ['add effect', addFx],
    ['remove effect', removeFx],
    ['bypass', bypass],
    ['stack', () => stackCommand({ daw, log, onChange } as never, { kind: 'native', dawName: 'REAPER' } as never, stackAsk)],
    ['unstack', () => unstackCommand({ daw, log, onChange } as never, { kind: 'native', dawName: 'REAPER' } as never, stackAsk)],
    [
      'cleanup',
      () =>
        applyCleanupCommand(
          'gaps',
          [
            { key: 'a', itemGuid: 'i', sec: 1, end: 3, dur: 2 },
            { key: 'b', itemGuid: 'i', sec: 5, end: 7, dur: 2 },
          ] as never,
          {} as never,
          'c',
          { trim: daw['trimRange'], record: log['record'] } as never,
          'REAPER',
        ),
    ],
    [
      'trim a take',
      () =>
        trimCommand(
          daw,
          { id: 'p', chapterId: 'c' } as never,
          'trim-breaths',
          [
            { firstToken: 0, lastToken: 1 },
            { firstToken: 2, lastToken: 3 },
          ] as never,
          'REAPER',
        ),
    ],
  ])('%s: asks the DAW once and writes nothing', async (_name, command) => {
    calls = [];
    const result = await command().run(openFor(1));
    expect(result).toMatchObject({ ok: false, refusal: { code: 'project-changed' } });
    // The cut's record check reads only, and comes before the DAW is asked (#4564).
    const acted = calls.filter((c) => c !== 'log.editingCutCheck');
    expect(acted).toHaveLength(1);
    expect(acted[0]).toMatch(/^daw\./);
  });

  it.each<[string, () => Command<unknown>]>([
    ['cut', cut],
    ['add effect', addFx],
    ['remove effect', removeFx],
    ['bypass', bypass],
    ['compare', () => compareCommand(daw, log, onChange, target, fx, true)],
    ['replace', replace],
  ])('undo of %s writes no record', async (_name, make) => {
    calls = [];
    const command = make();
    const ran = await command.run();
    if (!ran.ok) throw new Error(ran.refusal.reason);
    calls = [];
    const undone = await command.undo!(ran.value, openFor(1));
    expect(undone).toMatchObject({ ok: false, refusal: { code: 'project-changed' } });
    expect(calls.filter((c) => c.startsWith('log.'))).toEqual([]);
  });

  it.each<[string, () => Command<unknown>]>([
    [
      'cut',
      () =>
        cutCommand({ daw, log, onCuts: onChange }, { kind: 'backup-then-daw', dawName: 'Audacity' } as never, {
          chapterId: 'c',
          summary,
          options: DEFAULT_CUT,
          mute: false,
          locator,
        }),
    ],
    ['add effect', () => applyFxCommand(fxDeps, { kind: 'backup-then-daw', dawName: 'Audacity' } as never, addFxAsk)],
    ['stack', () => stackCommand({ daw, log, onChange } as never, { kind: 'steps', dawName: 'Audacity' } as never, stackSteps)],
  ])('%s: a project that changes during the backup gets no DAW edit', async (_name, command) => {
    calls = [];
    const step = { name: 'backup', run: async () => (calls.push('daw.backup'), { ok: true as const, value: {} }) };
    const lists = [beforeCut, beforeFx, beforeStack] as { push(s: unknown): void; pop(): void }[];
    lists.forEach((list) => list.push(step));
    try {
      // Only this step goes first, so the count below is the backup alone.
      const result = await command().run(openFor(1));
      expect(result).toMatchObject({ ok: false, refusal: { code: 'project-changed' } });
      expect(calls.filter((c) => c !== 'log.editingCutCheck')).toEqual(['daw.backup']);
    } finally {
      lists.forEach((list) => list.pop());
    }
  });

  it('a project switched while a gap’s record is checked gets no trim', async () => {
    calls = [];
    let open = true;
    const deps = { checkTrim: async () => ((open = false), null), trim: daw['trimRange'], record: log['record'] } as never;
    const rows = [{ key: 'a', itemGuid: 'i', sec: 1, end: 3, dur: 2 }] as never;
    const result = await applyCleanupCommand('gaps', rows, {} as never, 'c', deps, 'REAPER').run(() => open);
    expect(result).toMatchObject({ ok: false, refusal: { code: 'project-changed' } });
    expect(calls).toEqual([]);
  });

  it('a room-tone refusal that lands in another project is not asked again', async () => {
    let asked = 0;
    let open = true;
    const refusing = {
      deleteRange: async () => {
        asked++;
        open = false;
        return { ok: false, changed: false, message: 'No room tone.', undoSteps: 0 };
      },
    } as never;
    const gap = cutCommand({ daw: refusing, log, onCuts: onChange }, plan, {
      chapterId: 'c',
      summary,
      options: { ...DEFAULT_CUT, mode: 'gap' },
      mute: false,
      locator,
    });
    expect(await gap.run(() => open)).toMatchObject({ ok: false, refusal: { code: 'project-changed' } });
    expect(asked).toBe(1);
  });

  it('the journal words a change and an undo that outlived their project, and adds no entry for the change', async () => {
    let open = false;
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this', projectMark: () => () => open });
    const command: Command<string> = {
      label: 'x',
      touches: [],
      daw: true,
      run: async () => ({ ok: true, value: 'v' }),
      undo: async (_v, stillOpen) => (stillOpen!() ? { ok: true, value: '' } : PROJECT_CHANGED),
    };
    expect(await journal.act(command)).toMatchObject({ ok: false, refusal: { reason: expect.stringContaining('finished your edit') } });
    expect(journal.newest()).toBeNull();
    open = true;
    const ran = await journal.act(command);
    open = false;
    expect(await journal.undo(ran.ok ? ran.value.id : 0)).toMatchObject({ ok: false, refusal: { reason: expect.stringContaining('finished the undo') } });
  });
});
