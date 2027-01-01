// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { DawCapabilities, DawResult } from '../../../api/contracts/daw';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS, type DawSetupId } from '../../../fixtures/daw';
import { OverlayHost } from '../../../overlay/OverlayHost';
import { overlay } from '../../../overlay/overlayService';
import { createMockDawClient, type DawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { createJournal, type Journal } from '../../../studio/journal/createJournal';
import { buildWordMenu } from '../menu/wordMenuRegistry';
import { summarize } from '../model';
import { TakeLines } from '../takes/TakeLines';
import type { LinePassage } from '../takes/types';
import { chapterLines, CHAPTER, fakeStackLog, stackLine } from './stackFixtures';
import { stackedView } from './stackedLine';
import { planStack } from './stackPlan';
import { KEPT_REASON, STACK_TEXT } from './stackText';
import type { StackLine } from './types';
import { useStackRetries, type StackRetries } from './useStackRetries';
import { marksDoc } from '../script/scriptFixtures';

let journal: Journal;
let log: ReturnType<typeof fakeStackLog>;
let dawCalls: string[];
let stack: StackRetries;
let toast: ReturnType<typeof vi.spyOn>;
let toastUndo: ReturnType<typeof vi.spyOn>;
let refuse: string | null;

const PROJECT = { chapterIds: [CHAPTER], candidateIds: [], findingIds: [], passageIds: ['p-1', 'p-2', 'p-3'] };

const linePassage = (l: StackLine): LinePassage => ({
  id: l.id,
  chapterId: l.chapterId,
  firstToken: 1,
  lastToken: 9,
  script: l.script,
  takes: l.takes.map((t) => ({
    id: t.id,
    label: t.id.toUpperCase(),
    active: false,
    usable: true,
    sourceFile: `${t.id}.wav`,
    sourceStart: 0,
    sourceLength: t.len,
  })),
});

function Harness({ lines }: { lines: StackLine[] }) {
  stack = useStackRetries({ journal, chapterId: CHAPTER, lines, passageOf: () => lines[0] ?? null });
  return (
    <main>
      {lines
        .filter((l) => l.takes.length > 1)
        .map((l) => (
          <TakeLines key={l.id} passage={linePassage(l)} onTake={null} keptId={null} playingId={null} gate={{ ok: true }} onKeep={vi.fn()} onPlay={vi.fn()} />
        ))}
    </main>
  );
}

/** The records the host keeps for the two stacked lines of `chapterLines`. */
function record(passageId: string, base: string, later: string) {
  log.stacks.push({
    id: `stk-${passageId}`,
    chapterId: CHAPTER,
    passageId,
    base,
    offsets: { [later]: 10 },
    mode: 'native',
    undoSteps: 1,
    at: '2026-10-12T10:00:00Z',
  });
}

function mount(lines: StackLine[] = chapterLines(), setup: DawSetupId | DawCapabilities = 'reaper') {
  record('p-1', 't-2-first', 't-2');
  record('p-2', 't-4-first', 't-4');
  const caps = typeof setup === 'string' ? DAW_SETUPS[setup] : setup;
  const base = createMockDawClient(caps, PROJECT);
  const daw: DawClient = {
    ...base,
    unstackTakes: (r) => (
      dawCalls.push(`unstack ${r.groups.map((g) => g.passageId).join(',')} shift=${r.shift}`),
      refuse ? Promise.resolve(refused(refuse)) : base.unstackTakes(r)
    ),
    undoLast: (action, steps) => (
      dawCalls.push(`undo ${action} ${steps}`),
      Promise.resolve({ ok: true, changed: true, message: 'Undone in REAPER.', undoSteps: 1 })
    ),
  };
  const api = Object.assign(createMockApi(), log);
  const view = (l: StackLine[]) => (
    <ApiProvider api={api}>
      <PortOverrides clients={{ daw }}>
        <Harness lines={l} />
        <OverlayHost />
      </PortOverrides>
    </ApiProvider>
  );
  const out = render(view(lines));
  return { ...out, again: (l: StackLine[]) => out.rerender(view(l)) };
}

const refused = (reason: string): DawResult => ({ ok: false, changed: false, message: reason, undoSteps: 0, refused: reason });
const flush = () => act(async () => {});
const dialog = () => screen.getByRole('dialog');
const text = (attr: string) => dialog().querySelector(`[${attr}]`)?.textContent ?? '';
const unstackButton = (id: string) => document.querySelector<HTMLButtonElement>(`[data-stack-controls="${id}"] [data-unstack]`);
const ask = async (id = 'p-1') => {
  fireEvent.click(unstackButton(id)!);
  await flush();
};
const go = async () => {
  fireEvent.click(within(dialog()).getByRole('button', { name: STACK_TEXT.unstackGo }));
  await flush();
};

beforeEach(() => {
  journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
  log = fakeStackLog();
  dawCalls = [];
  refuse = null;
  toast = vi.spyOn(overlay, 'toast');
  toastUndo = vi.spyOn(overlay, 'toastUndo');
});
afterEach(() => {
  overlay.getSnapshot().dialogs.forEach((d) => (d.kind === 'confirm' ? d.answer(false) : d.close()));
  overlay.getSnapshot().toasts.forEach((t) => overlay.dismissToast(t.id));
  cleanup();
  vi.restoreAllMocks();
});

describe('un-stack', () => {
  it('asks with the positions the takes return to, moves nothing until confirmed, then asks the DAW and forgets the record', async () => {
    mount();
    await flush();
    await ask();
    expect(text('data-stack-summary')).toBe('1 take in 1 passage go back to where they were recorded. The audio that follows moves 10.0 s later.');
    expect(dialog().querySelector('[data-stack-move="t-2"]')?.textContent).toBe(
      'T-2 · 00:00:10.000 to\u00a000:00:15.000 → 00:00:20.000 to\u00a000:00:25.000'.replace('T-2', 't-2'),
    );
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Cancel' }));
    expect(dawCalls).toEqual([]);
    await go();
    expect(dawCalls).toEqual(['unstack p-1 shift=10']);
    expect(log.calls.filter((c) => c.startsWith('remove'))).toEqual(['remove p-1 t-2']);
    expect(toastUndo).toHaveBeenCalledTimes(1);
  });

  // A second press of the confirm, before anything else has drawn, finds the question gone (#3318).
  it('asks the DAW once for a double press on the confirm', async () => {
    mount();
    await flush();
    await ask();
    const confirm = within(dialog()).getByRole('button', { name: STACK_TEXT.unstackGo });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await flush();
    expect(dawCalls).toEqual(['unstack p-1 shift=10']);
  });

  // The page's own Undo, pressed on the message: the DAW takes its step back and the record is written again.
  it('the Undo on the message stacks the takes again', async () => {
    journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' });
    mount();
    await flush();
    await ask();
    await go();
    const undo = toastUndo.mock.calls[0]![1] as () => Promise<unknown>;
    log.calls.length = 0;
    await act(async () => void (await undo()));
    expect(dawCalls).toEqual(['unstack p-1 shift=10', 'undo unstack_takes 1']);
    expect(log.calls.filter((c) => c.startsWith('record'))).toEqual(['record p-1 t-2@10 native undo=1']);
  });

  it('names each take as the takes list does, not by its id', async () => {
    mount(chapterLines().map((l) => ({ ...l, takes: l.takes.map((t, i) => ({ ...t, label: `Read ${i + 1}` })) })));
    await flush();
    await ask();
    expect(dialog().textContent).toContain('Read 2');
    expect(dialog().textContent).not.toContain('t-2');
  });

  it('a refusal keeps the record', async () => {
    refuse = 'REAPER cannot move these takes right now.';
    mount();
    await flush();
    await ask();
    await go();
    expect(toast).toHaveBeenCalledWith(refuse, { tone: 'error' });
    expect(log.calls.filter((c) => c.startsWith('remove'))).toEqual([]);
    expect(await journal.entries()).toEqual([]);
  });

  it('is off while a take is kept, and offered again when the keep is undone', async () => {
    const kept = chapterLines().map((l) => ({ ...l, kept: true }));
    const view = mount(kept);
    await flush();
    expect(unstackButton('p-1')!.closest('[aria-label]')?.getAttribute('aria-label')).toBe(KEPT_REASON);
    await act(async () => stack.requestUnstack('p-1'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toast).toHaveBeenCalledWith('Undo the kept take first.');
    view.again(chapterLines());
    await flush();
    expect(unstackButton('p-1')!.disabled).toBe(false);
  });

  it('a DAW that cannot do it keeps its reason, on the button and in the menu', async () => {
    mount(chapterLines(), 'reaper-off');
    await flush();
    const reason = DAW_SETUPS['reaper-off'].capabilities['stack_takes']!.message!;
    expect(unstackButton('p-1')!.disabled).toBe(true);
    expect(screen.getAllByLabelText(reason).length).toBeGreaterThan(0);
    expect(menuItems().map((i) => [i.key, i.unavailable])).toContainEqual(['unstack-takes', reason]);
  });

  it('planStack follows the capability: native, steps with backups, the app’s own, or the reason', () => {
    expect(planStack(DAW_SETUPS.reaper)).toEqual({ kind: 'daw', dawName: 'REAPER' });
    expect(planStack(DAW_SETUPS.audacity).kind).toBe('steps');
    expect(planStack(DAW_SETUPS.builtin).kind).toBe('recorder');
    expect(planStack(DAW_SETUPS['reaper-off'])).toMatchObject({ kind: 'refused', reason: DAW_SETUPS['reaper-off'].capabilities.stack_takes!.message });
  });
});

function menuItems() {
  return buildWordMenu({
    doc: marksDoc(),
    keys: ['p-1:0'],
    summary: summarize(marksDoc(), ['p-1:0'], [], (t) => t),
    play: vi.fn(),
    notify: vi.fn(),
  }).groups.flat();
}

describe('the menu and the stacked passage', () => {
  it('offers the un-stack on a stacked line, and no way to make a new stack', async () => {
    mount();
    await flush();
    const keys = menuItems().map((i) => i.key);
    expect(keys).toContain('unstack-takes');
    expect(keys).not.toContain('stack-retries');
    expect(document.querySelector('[data-stack-controls="p-3"]')).toBeNull();
  });

  it('a stacked line says Stacked and its takes sit on one spot, one lane each', () => {
    const plain = stackLine('p-3', [{ id: 't-6', start: 80, len: 3 }]);
    expect(stackedView(plain)).toEqual({ stacked: false, chip: null, lanes: {} });
    expect(stackedView(chapterLines()[0]!)).toEqual({ stacked: true, chip: 'Stacked', lanes: { 't-2': 0, 't-2-first': 1 } });
  });
});

describe('accessibility', () => {
  it('atlas-and-axe: the dialog is named and has no violations', async () => {
    mount();
    await flush();
    await ask();
    expect(screen.getByRole('dialog', { name: STACK_TEXT.unstack })).toBeTruthy();
    const result = await axe.run(dialog());
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });
});

// #5053: the question and the message promise and offer the app's Undo only where the DAW can take its one step back.
describe('the Undo of an un-stack the page offers', () => {
  const reaper = DAW_SETUPS.reaper.capabilities;
  const question = async (capabilities: DawCapabilities['capabilities']) => {
    mount(chapterLines(), { ...DAW_SETUPS.reaper, capabilities } as DawCapabilities);
    await flush();
    await ask();
    return dialog().querySelector('[data-stack-undo]')!.textContent;
  };

  it('promises it in the question where there is an undo_last', async () => {
    expect(await question(reaper)).toContain('and Undo stacks them again.');
  });

  it('sends to the DAW Undo where there is none, and offers none', async () => {
    const without = Object.fromEntries(Object.entries(reaper).filter(([key]) => key !== 'undo_last'));
    expect(await question(without)).toContain('Edit > Undo in REAPER puts the takes back.');
    await go();
    expect(toastUndo).not.toHaveBeenCalled();
  });

  it('offers none for a stack the app keeps itself, whatever the DAW can undo', async () => {
    await question({ ...reaper, stack_takes: { ...reaper.stack_takes!, mode: 'app' } });
    await go();
    expect(toastUndo).not.toHaveBeenCalled();
  });
});
