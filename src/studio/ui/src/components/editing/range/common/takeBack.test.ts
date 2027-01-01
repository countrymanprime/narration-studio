import { describe, expect, it, vi } from 'vitest';
import type { DawResult } from '../../../../api/contracts/daw';
import { summarize } from '../../model';
import { marksDoc } from '../../script/scriptFixtures';
import { bypassCommand } from '../../effects/EffectSettings';
import { cutCommand } from '../cut/cutCommand';
import { applyFxCommand, removeFxCommand } from '../fx/fxCommand';

// #4573 and #5053: the DAW made a change and the app could not record it. The app takes it back itself, and sends the narrator to the DAW
// only when it cannot.
const done: DawResult = { ok: true, changed: true, message: 'Done in REAPER.', undoSteps: 1 };
const refused: DawResult = { ok: false, changed: false, message: 'No.', undoSteps: 0, refused: 'No.' };
const full = vi.fn((): Promise<never> => Promise.reject(new Error('the disk is full')));
const locator = { token: (key: string) => Number(key.split(':')[1]) } as never;
const plan = { kind: 'daw', dawName: 'REAPER' } as never;

const saved = (what: string) => `${what} could not be saved: the disk is full.`;
const TOOK_BACK = 'It was taken back, so nothing changed.';
const STILL_THERE = 'It is still in REAPER: undo it there (Edit > Undo).';
const UNCONFIRMED = 'REAPER did not confirm the undo. Look in REAPER, and use Edit > Undo there if it is still needed.';

const summary = () => summarize(marksDoc(), ['p-1:0', 'p-1:1'], [], (t) => t);

const commands = {
  cut: (undoLast: () => Promise<DawResult>) =>
    cutCommand(
      {
        daw: { deleteRange: async () => done, undoLast },
        log: { editingCutCheck: async () => ({}), editingCutRecord: full, editingCutRemove: full },
        onCuts: () => undefined,
      } as never,
      plan,
      { chapterId: 'chapter-1', summary: summary(), options: { mode: 'close', fadeMs: 12 }, mute: false, locator } as never,
    ),
  'add effect': (undoLast: () => Promise<DawResult>) =>
    applyFxCommand({ daw: { applyFxToRange: async () => done, undoLast }, log: { editingWordFxRecord: full }, onEffects: () => undefined } as never, plan, {
      chapterId: 'chapter-1',
      range: summary().ranges[0],
      chain: { id: 'warm', name: 'Warm' },
      locator,
    } as never),
  'take effect off': (undoLast: () => Promise<DawResult>) =>
    removeFxCommand({ daw: { removeFxFromRange: async () => done, undoLast }, log: { editingWordFxRemove: full }, onEffects: () => undefined } as never, plan, {
      chapterId: 'chapter-1',
      fx: { id: 'fx1', keys: ['p-1:0'], chainId: 'warm', chainName: 'Warm', text: 'Alice' },
      locator,
    } as never),
  bypass: (undoLast: () => Promise<DawResult>) =>
    bypassCommand(
      { bypassFxRange: async () => done, undoLast } as never,
      { editingWordFxBypass: full },
      () => undefined,
      {} as never,
      { id: 'fx1', chapterId: 'chapter-1', chainName: 'Warm', daw: 'REAPER' } as never,
      true,
    ),
};

describe.each([
  ['cut', 'cut_range', 'The cut'],
  ['add effect', 'add_range_fx', 'The effect'],
  ['take effect off', 'remove_range_fx', 'Removing the effect'],
  ['bypass', 'bypass_fx', 'The bypass'],
] as const)('%s, when the record cannot be saved', (name, kind, what) => {
  it('takes the change back itself and says so', async () => {
    const undoLast = vi.fn(async () => done);
    expect(await commands[name](undoLast).run()).toMatchObject({ ok: false, refusal: { reason: `${saved(what)} ${TOOK_BACK}` } });
    expect(undoLast.mock.calls).toEqual([[kind, 1]]);
  });

  it.each([
    ['refuses the undo', async () => refused, STILL_THERE],
    ['takes the undo without confirming it', async () => ({ ...refused, code: 'unconfirmed' as const }), UNCONFIRMED],
    ['does not answer the undo', () => Promise.reject(new Error('timed out')), UNCONFIRMED],
  ])('says where it stands when the DAW %s', async (_name, undoLast, end) => {
    expect(await commands[name](undoLast).run()).toMatchObject({ ok: false, refusal: { reason: `${saved(what)} ${end}` } });
  });

  it('asks for no undo once another project is open', async () => {
    const undoLast = vi.fn(async () => done);
    // Open until the DAW has made the change, another project by the time its record has failed.
    let saving = false;
    const stillOpen = () => !saving;
    full.mockImplementationOnce(() => {
      saving = true;
      return Promise.reject(new Error('the disk is full'));
    });
    expect(await commands[name](undoLast).run(stillOpen)).toMatchObject({ ok: false, refusal: { code: 'project-changed' } });
    expect(undoLast).not.toHaveBeenCalled();
  });
});

it('asks for no undo when the change left no undo point', async () => {
  const undoLast = vi.fn(async () => done);
  const command = applyFxCommand(
    { daw: { applyFxToRange: async () => ({ ...done, undoSteps: 0 }), undoLast }, log: { editingWordFxRecord: full }, onEffects: () => undefined } as never,
    plan,
    { chapterId: 'chapter-1', range: summary().ranges[0], chain: { id: 'warm', name: 'Warm' }, locator } as never,
  );
  expect(await command.run()).toMatchObject({ ok: false, refusal: { reason: `${saved('The effect')} ${STILL_THERE}` } });
  expect(undoLast).not.toHaveBeenCalled();
});

it('keeps the earlier paragraph of a cut, counts the words left and asks an undo of the kept one only', async () => {
  const doc = marksDoc();
  const both = summarize(
    doc,
    doc.items.map((i) => i.key),
    [],
    (t) => t,
  );
  expect(both.ranges.length).toBeGreaterThan(1);
  const summary = { ...both, ranges: both.ranges.slice(0, 2), audible: both.ranges.slice(0, 2).flatMap((r) => r.items) };
  const undoLast = vi.fn(async () => done);
  const editingCutRecord = vi.fn<() => Promise<unknown>>(full).mockResolvedValueOnce({ changed: ['cut1'], cuts: [] });
  const command = cutCommand(
    {
      daw: { deleteRange: async () => done, undoLast },
      log: { editingCutCheck: async () => ({}), editingCutRecord, editingCutRemove: full },
      onCuts: () => undefined,
    } as never,
    plan,
    { chapterId: 'chapter-1', summary, options: { mode: 'close', fadeMs: 12 }, mute: false, locator } as never,
  );
  const result = await command.run();
  const total = summary.audible.length;
  const left = total - summary.ranges[0].keys.length;
  expect(result).toMatchObject({ ok: true, value: { refused: `${left} of the ${total} words were not deleted: the disk is full.`, undoSteps: 1 } });
});
