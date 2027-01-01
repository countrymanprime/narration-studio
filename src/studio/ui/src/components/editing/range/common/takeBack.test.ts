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
const full = () => Promise.reject(new Error('the disk is full'));
const locator = { token: (key: string) => Number(key.split(':')[1]) } as never;
const plan = { kind: 'daw', dawName: 'REAPER' } as never;

const TOOK_BACK = 'It could not be saved: the disk is full. REAPER took that change back.';
const sendsThere = (did: string) => `It could not be saved: the disk is full. REAPER ${did}: undo it there (Edit > Undo).`;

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
  ['cut', 'cut_range', 'made the cut'],
  ['add effect', 'add_range_fx', 'added the effect'],
  ['take effect off', 'remove_range_fx', 'took the effect off'],
  ['bypass', 'bypass_fx', 'bypassed the effect'],
] as const)('%s, when the record cannot be saved', (name, kind, did) => {
  it('takes the change back itself and says so', async () => {
    const undoLast = vi.fn(async () => done);
    expect(await commands[name](undoLast).run()).toMatchObject({ ok: false, refusal: { reason: TOOK_BACK } });
    expect(undoLast.mock.calls).toEqual([[kind, 1]]);
  });

  it.each([
    ['refuses', async () => refused],
    ['does not answer', () => Promise.reject(new Error('timed out'))],
  ])('sends the narrator to the DAW only when the DAW %s the undo', async (_name, undoLast) => {
    expect(await commands[name](undoLast).run()).toMatchObject({ ok: false, refusal: { reason: sendsThere(did) } });
  });
});
