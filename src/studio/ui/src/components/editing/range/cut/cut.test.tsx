// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo, useState } from 'react';
import { COMMAND_CATALOG } from '../../../../input/commands.catalog';
import { gesture } from '../../../../input/gestures';
import type { GestureEvent, InputSource } from '../../../../input/InputSource';
import { defaultKeymap } from '../../../../input/keymap';
import { CommandRouter, CommandScope } from '../../../../input/router';
import { useEditingKeys } from '../../keys/useEditingKeys';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../../api/ApiContext';
import type { DawCapabilities } from '../../../../api/contracts/daw';
import type { EditCut } from '../../../../api/contracts/editCuts';
import { createMockApi } from '../../../../api/mockApi';
import { DAW_SETUPS, type DawSetupId } from '../../../../fixtures/daw';
import { OverlayHost } from '../../../../overlay/OverlayHost';
import { overlay } from '../../../../overlay/overlayService';
import type { AlignmentPort } from '../../../../ports/alignment';
import { createMockDawClient, type DawClient } from '../../../../ports/daw';
import { PortOverrides } from '../../../../ports/usePort';
import { createJournal, type Journal } from '../../../../studio/journal/createJournal';
import { SelectionBar } from '../../bar/SelectionBar';
import type { ScriptPlayback } from '../../bar/useScriptPlayback';
import { useFlagActions } from '../../flags/flagActions';
import { buildWordMenu } from '../../menu/wordMenuRegistry';
import { summarize, type ChapterDoc } from '../../model';
import { EditingPageProvider, useEditingPage } from '../../script/EditingPageState';
import { docFromHeard } from '../../script/docFromHeard';
import { marksDoc } from '../../script/scriptFixtures';
import { docCutsOf } from '../common/locate';
import { subWordNote } from '../common/spanRequest';
import { cutPlanText } from '../common/rangePlan';
import { DeleteButton } from './CutButtons';
import { CutDialog } from './CutDialog';
import { fakeCutLog, locator } from './cutFixtures';
import { beforeCut, CUT_ALREADY, cutCommand, NO_AUDIO, NO_BACKUP, NO_PLACE, type BeforeCutStep } from './cutCommand';
import { useCutWords, type CutWords } from './useCutWords';

const idle: ScriptPlayback = {
  playing: false,
  follow: true,
  setFollow: () => {},
  toggle: () => {},
  playFrom: () => {},
  playSelection: () => {},
  skip: () => {},
  stop: () => {},
};

let journal: Journal;
let last: 'this' | 'other' | 'unknown';
let log: ReturnType<typeof fakeCutLog>;
let calls: Parameters<DawClient['deleteRange']>[0][];
let undoCalls: Array<[string, number]>;
let undoRefusal: string | null;
let snapMoved: number | 'refused';
let toneRefusal: string | null;
let page: ReturnType<typeof useEditingPage>;
let cut: CutWords;
let doc: ChapterDoc;
let flagDelete: ((keys: string[]) => void) | undefined;
let toast: ReturnType<typeof vi.spyOn>;
let toastUndo: ReturnType<typeof vi.spyOn>;

const alignment: AlignmentPort = {
  heard: () => Promise.reject(new Error('not used')),
  snap: (_c, _g, t) =>
    Promise.resolve(
      snapMoved === 'refused'
        ? { snapped: false, time: t, moved: 0, reason: 'silent', message: 'The audio there is silent.' }
        : { snapped: true, time: t + snapMoved, moved: snapMoved },
    ),
};

function Inner({ list, setList }: { list: EditCut[]; setList: (c: EditCut[]) => void }) {
  page = useEditingPage();
  doc = page.doc;
  cut = useCutWords({ journal, chapterId: 'chapter-1', chapterName: 'Chapter 1', cuts: list, locator, onCuts: setList });
  flagDelete = useFlagActions().deleteWords;
  useEditingKeys({ handlers: { remove: cut.remove, mute: cut.mute }, keymap });
  return <SelectionBar playback={idle} end={60} />;
}
function Harness() {
  const [list, setList] = useState<EditCut[]>([]);
  const d = useMemo(() => marksDoc({ cuts: docCutsOf(list) }), [list]);
  return (
    <EditingPageProvider doc={d}>
      <Inner list={list} setList={setList} />
    </EditingPageProvider>
  );
}

const keymap = defaultKeymap(COMMAND_CATALOG, false);
let press: (code: string) => void;

function mount(setup: DawCapabilities | DawSetupId = 'reaper') {
  const caps = typeof setup === 'string' ? DAW_SETUPS[setup] : setup;
  const base = createMockDawClient(caps);
  const daw: DawClient = {
    ...base,
    undoLast: (action, steps) => (
      undoCalls.push([action, steps]),
      undoRefusal ? Promise.resolve({ ok: false, changed: false, message: undoRefusal, undoSteps: 0, refused: undoRefusal }) : base.undoLast(action, steps)
    ),
    deleteRange: (r) => (
      calls.push(r),
      toneRefusal && r.roomTone ? Promise.resolve({ ok: false, changed: false, message: toneRefusal, undoSteps: 0, refused: toneRefusal }) : base.deleteRange(r)
    ),
  };
  const api = Object.assign(createMockApi(), log);
  let listener: ((e: GestureEvent) => void) | undefined;
  const source: InputSource = {
    subscribe(on) {
      listener = on;
      return () => void (listener = undefined);
    },
  };
  press = (code) => act(() => listener?.({ gesture: gesture('keyboard', code, []), target: null, preventDefault: () => {} }));
  return render(
    <ApiProvider api={api}>
      <PortOverrides clients={{ daw, alignment }}>
        <CommandRouter source={source} keymap={keymap}>
          <CommandScope kind="page">
            <Harness />
          </CommandScope>
        </CommandRouter>
        <OverlayHost />
      </PortOverrides>
    </ApiProvider>,
  );
}
const flush = () => act(async () => {});
const select = async (anchor: string, head: string) => {
  await act(async () => page.dispatch({ type: 'select', anchor, head }));
};
const button = (name: string) => screen.getByRole('button', { name });
const dialog = () => screen.getByRole('dialog');
const enabled = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true';
const confirm = async (name: RegExp) => {
  await waitFor(() => expect(enabled(within(dialog()).getByRole('button', { name }))).toBe(true));
  fireEvent.click(within(dialog()).getByRole('button', { name }));
  await flush();
};
const item = (key: string) => doc.items[doc.index.get(key) ?? -1];
const dialogText = (attr: string) => dialog().querySelector(`[${attr}]`)?.textContent ?? '';

beforeEach(() => {
  last = 'unknown';
  journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => last });
  log = fakeCutLog();
  calls = [];
  undoCalls = [];
  undoRefusal = null;
  snapMoved = 0;
  toneRefusal = null;
  toast = vi.spyOn(overlay, 'toast');
  toastUndo = vi.spyOn(overlay, 'toastUndo');
});
afterEach(() => {
  overlay.getSnapshot().dialogs.forEach((d) => (d.kind === 'confirm' ? d.answer(false) : d.close()));
  overlay.getSnapshot().toasts.forEach((t) => overlay.dismissToast(t.id));
  cleanup();
  vi.restoreAllMocks();
});

describe('Delete words and audio', () => {
  // XED-17, XED-19: one label column for every fact, the words included; the shared action row: Cancel left, Delete right.
  it('lays the question out as one facts grid with the dialogs’ shared action row', async () => {
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    fireEvent.click(button('Delete words and audio'));
    const words = dialog().querySelector('[data-cut-words]')!;
    const range = dialog().querySelector('[data-cut-range]')!;
    expect(words.closest('dd')).not.toBeNull();
    expect(words.closest('dl')!.className).toBe(range.closest('dl')!.className);
    expect(dialog().querySelectorAll('dt.pt-0\\.5')).toHaveLength(0);
    const footer = dialog().querySelector('[data-dialog-actions]')!;
    expect(footer.className).toContain('[&>:first-child:not(:only-child)]:mr-auto');
    expect([...footer.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Cancel', 'Delete 2 words and audio']);
    const selects = within(dialog()).getAllByRole('combobox');
    // The whole class token: `\bw-\d+\b` also matches inside `min-w-0`, which Select adds.
    expect(new Set(selects.map((s) => s.className.match(/(?:^|\s)(w-\d+)(?=\s|$)/)?.[1]))).toEqual(new Set(['w-28']));
  });

  it('asks-first-and-never-cuts-at-once: the bar, the key, the menu and the card open the question; Cancel and Escape change nothing', async () => {
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    fireEvent.click(button('Delete words and audio'));
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Cancel' }));
    expect(calls).toEqual([]);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => cut.remove());
    expect(screen.getByRole('dialog', { name: 'Delete 2 words and their audio?' })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const menu = buildWordMenu({ doc, keys: ['p-1:0'], summary: summarize(doc, ['p-1:0'], [], (t) => t), play: vi.fn(), notify: vi.fn() });
    const items = menu.groups.flat();
    act(() => items.find((i) => i.key === 'cut-delete')!.onSelect());
    expect(screen.getByRole('dialog', { name: 'Delete 1 word and its audio?' })).toBeTruthy();
    act(() => overlay.getSnapshot().dialogs.forEach((d) => d.kind !== 'confirm' && d.close()));
    act(() => flagDelete!(['p-2:0']));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(calls).toEqual([]);
    expect(log.cuts).toEqual([]);
  });

  it('is an icon-only danger button named "Delete words and audio", in the bar and the toolbar alike (owner rule, #2251)', () => {
    const onClick = vi.fn();
    const { rerender } = render(<DeleteButton onClick={onClick} />);
    const del = button('Delete words and audio');
    // No visible text: the trash icon alone, with the name and the shortcut on the button.
    expect(del.textContent).toBe('');
    expect(del.querySelector('svg')).toBeTruthy();
    expect(del.hasAttribute('data-danger')).toBe(true);
    expect(del.className).toContain('text-[var(--danger-text)]');
    expect(del.getAttribute('aria-keyshortcuts')).toBe('Delete');
    fireEvent.click(del);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(<DeleteButton separated onClick={onClick} />);
    expect(button('Delete words and audio').textContent).toBe('');
    rerender(<DeleteButton reason={NO_AUDIO} onClick={onClick} />);
    fireEvent.click(button('Delete words and audio'));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(button('Delete words and audio').getAttribute('aria-disabled')).toBe('true');
  });

  it('Delete opens the confirmation and never cuts at once; M opens the same question for muting', async () => {
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    press('Delete');
    expect(screen.getByRole('dialog', { name: 'Delete 2 words and their audio?' })).toBeTruthy();
    expect(calls).toEqual([]);
    act(() => overlay.getSnapshot().dialogs.forEach((d) => d.kind !== 'confirm' && d.close()));
    press('KeyM');
    expect(screen.getByRole('dialog', { name: 'Mute 2 words and keep their audio?' })).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('dialog-shows-what-will-change: the words, the strips, the range, where they sit, the later audio, the choices and the DAW sentence', async () => {
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await waitFor(() => expect(dialogText('data-cut-range')).toBe('00:00:00.650 to\u00a000:00:01.250 · 0.6 s'));
    expect(dialogText('data-cut-words')).toBe('Alice was');
    expect(dialog().querySelectorAll('[data-cut-strips] svg')).toHaveLength(2);
    expect(dialogText('data-cut-in')).toBe('Chapter 1 · track “Chapter 1”');
    expect(dialogText('data-cut-later')).toBe('moves 0.6 s earlier in this chapter (00:00:01.250 becomes 00:00:00.650)');
    expect(dialogText('data-cut-plan')).toBe(cutPlanText({ kind: 'daw', dawName: 'REAPER' }, false));
    fireEvent.click(within(dialog()).getByRole('radio', { name: /Leave .* of room tone/ }));
    expect(dialogText('data-cut-later')).toMatch(/^does not move; room tone fills 0\.\d s$/);
    expect((within(dialog()).getByRole('combobox', { name: 'Crossfade at the join' }) as HTMLSelectElement).value).toBe('12');
    expect(enabled(within(dialog()).getByRole('checkbox'))).toBe(false);
  });

  it('snapped-ends-are-shown: a moved end is stated, an end on a crossing is not, a refused snap keeps the time and says why', async () => {
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await waitFor(() => expect(enabled(within(dialog()).getByRole('button', { name: /Delete 2 words/ }))).toBe(true));
    expect(dialog().querySelector('[data-cut-snap]')).toBeNull();
    act(() => overlay.getSnapshot().dialogs.forEach((d) => d.kind !== 'confirm' && d.close()));

    snapMoved = 0.0012;
    act(() => cut.remove());
    await waitFor(() => expect(dialogText('data-cut-snap')).toBe('The start moved 1.2 ms to a zero crossing. The end moved 1.2 ms to a zero crossing.'));
    act(() => overlay.getSnapshot().dialogs.forEach((d) => d.kind !== 'confirm' && d.close()));

    snapMoved = 'refused';
    act(() => cut.remove());
    await waitFor(() => expect(dialogText('data-cut-snap')).toMatch(/^The start was not moved to a zero crossing: The audio there is silent\./));
  });

  it('closing-the-gap-records-and-strikes: one cut in original time, the words struck and kept, later words move up by its length', async () => {
    mount();
    await flush();
    const before = item('p-1:4').t0 as number;
    const [a, b] = [item('p-1:0').t0 as number, item('p-1:1').t1 as number];
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await confirm(/Delete 2 words and audio/);
    expect(calls).toEqual([{ chapterId: 'chapter-1', firstToken: 0, lastToken: 1, mode: 'close', fadeMs: 12 }]);
    expect(log.cuts).toHaveLength(1);
    expect(log.cuts[0]).toMatchObject({ pid: 'p-1', keys: ['p-1:0', 'p-1:1'], a, b, mode: 'close', fadeMs: 12, daw: 'REAPER', undoSteps: 1 });
    expect(item('p-1:0').cut).toBe('cut1');
    expect(item('p-1:0').text).toBe('Alice');
    expect(item('p-1:4').t0).toBeCloseTo(before - (b - a), 3);
    expect(toastUndo).toHaveBeenCalledWith('Deleted 2 words and their audio in REAPER.', expect.any(Function), { entry: expect.any(Number) });
  });

  it('a cut whose DAW answer arrives after another project opened records nothing and offers no Undo (#4069)', async () => {
    let open = true;
    journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => last, projectMark: () => () => open });
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    const push = calls.push.bind(calls);
    calls.push = (r) => ((open = false), push(r));
    await confirm(/Delete 2 words and audio/);
    expect(calls).toHaveLength(1);
    expect(log.cuts).toEqual([]);
    expect(toastUndo).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Another project opened before REAPER finished your edit/), { tone: 'error' });
    expect(journal.newest()).toBeNull();
  });

  it('Restore over two cuts stops at another project and offers to forget neither (#4069)', async () => {
    let open = true;
    last = 'this';
    journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => last, projectMark: () => () => open });
    mount();
    await flush();
    for (const key of ['p-1:0', 'p-1:4']) {
      await select(key, key);
      act(() => cut.remove());
      await confirm(/Delete 1 word and audio/);
    }
    expect(log.cuts).toHaveLength(2);
    const push = undoCalls.push.bind(undoCalls);
    undoCalls.push = (c) => ((open = false), push(c));
    toast.mockClear();
    // Newest first: the journal takes back only the DAW's last change.
    await act(() => cut.restore(['p-1:4', 'p-1:0']));
    expect(log.cuts).toHaveLength(2);
    expect(undoCalls).toHaveLength(1);
    expect(toast).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('finished the undo'), { tone: 'error' });
  });

  it('leaving-a-gap-moves-nothing', async () => {
    mount();
    await flush();
    const before = item('p-1:4').t0;
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await waitFor(() => expect(enabled(within(dialog()).getByRole('button', { name: /Delete 2 words/ }))).toBe(true));
    fireEvent.click(within(dialog()).getByRole('radio', { name: /Leave .* of room tone/ }));
    await confirm(/Delete 2 words and audio/);
    expect(calls[0].mode).toBe('gap');
    expect(log.cuts[0].mode).toBe('gap');
    expect(item('p-1:1').cut).toBe('cut1');
    expect(item('p-1:4').t0).toBe(before);
  });

  it('mute-keeps-the-audio-in-place: M asks the same question for muting and records a gap', async () => {
    mount();
    await flush();
    const before = item('p-1:4').t0;
    await select('p-1:0', 'p-1:1');
    act(() => cut.mute());
    expect(screen.getByRole('dialog', { name: 'Mute 2 words and keep their audio?' })).toBeTruthy();
    expect(within(dialog()).queryByRole('radio')).toBeNull();
    await confirm(/^Mute 2 words$/);
    await waitFor(() => expect(toastUndo).toHaveBeenCalledWith('Muted 2 words in REAPER. Their audio is kept.', expect.any(Function), expect.anything()));
    expect(calls[0].mode).toBe('gap');
    expect(log.cuts[0].mode).toBe('gap');
    expect(item('p-1:4').t0).toBe(before);
    expect((await journal.entries())[0].label).toBe('Muted 2 words at 00:00:00.650');
  });

  it('crossfade-and-pad-reach-the-daw: the chosen fade is in the call', async () => {
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Crossfade at the join' }), { target: { value: '25' } });
    await confirm(/Delete 2 words and audio/);
    expect(calls[0].fadeMs).toBe(25);
    expect(log.cuts[0].fadeMs).toBe(25);
  });

  it('the pad reaches the DAW and cuts less; room tone fills the gap', async () => {
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await waitFor(() => expect(enabled(within(dialog()).getByRole('button', { name: /Delete 2 words/ }))).toBe(true));
    const whole = dialogText('data-cut-range');
    const full = summarize(doc, ['p-1:0', 'p-1:1'], [], (t) => t).len;
    const pad = within(dialog()).getByRole('combobox', { name: 'Keep audio at each edge of the cut' });
    expect(enabled(pad)).toBe(true);
    fireEvent.change(pad, { target: { value: '100' } });
    await waitFor(() => expect(dialogText('data-cut-range')).not.toBe(whole));
    fireEvent.click(within(dialog()).getByRole('radio', { name: /Leave .* of room tone/ }));
    await confirm(/Delete 2 words and audio/);
    expect(calls).toEqual([{ chapterId: 'chapter-1', firstToken: 0, lastToken: 1, mode: 'gap', fadeMs: 12, padMs: 100, roomTone: true }]);
    const [rec] = log.cuts;
    expect(rec.b - rec.a).toBeCloseTo(full - 0.2, 2);
    expect(rec.mode).toBe('gap');
  });

  it('a DAW that refuses room tone says why and the cut leaves silence', async () => {
    const why = 'This chapter has no room tone marked in REAPER. Mark a stretch of room tone on its track with a region named Room tone.';
    toneRefusal = why;
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await waitFor(() => expect(enabled(within(dialog()).getByRole('button', { name: /Delete 2 words/ }))).toBe(true));
    fireEvent.click(within(dialog()).getByRole('radio', { name: /Leave .* of room tone/ }));
    await confirm(/Delete 2 words and audio/);
    expect(calls.map((c) => c.roomTone ?? false)).toEqual([true, false]);
    expect(log.cuts).toHaveLength(1);
    expect(log.cuts[0].mode).toBe('gap');
    const [said] = toastUndo.mock.calls[0];
    expect(said).toContain(why);
    expect(said).toContain('The gap is silent');
  });

  it('one-undo-step-named-and-a-daw-change: two paragraphs are two DAW calls and one entry; Undo puts them back; a later change refuses', async () => {
    mount();
    await flush();
    const before = doc.items.map((i) => i.t0);
    await select('p-1:7', 'p-2:1');
    act(() => cut.remove());
    await confirm(/Delete \d words and audio/);
    expect(calls.map((c) => [c.firstToken, c.lastToken])).toEqual([
      [7, 8],
      [100, 101],
    ]);
    const rows = await journal.entries();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: expect.stringMatching(/^Deleted \d words and their audio at 00:00:02\.450$/), daw: true });
    expect(log.cuts).toHaveLength(2);

    last = 'this';
    await act(async () => void (await journal.undo(1)));
    expect(log.cuts).toEqual([]);
    expect(doc.items.map((i) => i.t0)).toEqual(before);
    expect(item('p-2:0').cut).toBeUndefined();

    await select('p-1:0', 'p-1:0');
    act(() => cut.remove());
    await confirm(/Delete 1 word and audio/);
    await journal.act({
      label: 'Added a bookmark',
      touches: ['bookmarks/1'],
      run: async () => ({ ok: true, value: 1 }),
      undo: async () => ({ ok: true, value: 1 }),
    });
    const undone = await journal.undo(2);
    expect(undone).toMatchObject({ ok: false, refusal: { reason: "Undo 'Added a bookmark' first. It came after this." } });
  });

  it('undo-takes-the-cut-back-in-the-daw-first: one undo point for each range, and a DAW that refuses keeps the entry and the records', async () => {
    mount();
    await flush();
    await select('p-1:7', 'p-2:1');
    act(() => cut.remove());
    await confirm(/Delete \d words and audio/);
    expect(log.cuts).toHaveLength(2);

    last = 'this';
    undoRefusal = "REAPER's last action is not this one, so it was left alone. Use Edit > Undo in REAPER.";
    expect(await journal.undo(1)).toMatchObject({ ok: false, refusal: { reason: undoRefusal } });
    expect(undoCalls).toEqual([['cut_range', 2]]);
    expect(log.cuts).toHaveLength(2);
    expect(await journal.entries()).toHaveLength(1);

    undoRefusal = null;
    await act(async () => void (await journal.undo(1)));
    expect(undoCalls).toEqual([
      ['cut_range', 2],
      ['cut_range', 2],
    ]);
    expect(log.cuts).toEqual([]);
  });

  it('a cut the built-in recorder made is not a DAW change: undo asks the DAW nothing', async () => {
    mount('builtin');
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await confirm(/Delete 2 words and audio/);
    await act(async () => void (await journal.undo(1)));
    expect(undoCalls).toEqual([]);
    expect(log.cuts).toEqual([]);
  });

  it('reads the cuts again when the history changes, so an undo landed by a page that is gone shows (#3752)', async () => {
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await confirm(/Delete 2 words and audio/);
    for (const record of [...log.cuts]) await log.editingCutRemove('chapter-1', record.id);
    expect(item('p-1:0').cut).toBeTruthy();

    await act(async () => void (await journal.act({ label: 'Other', touches: ['x'], run: async () => ({ ok: true, value: 1 }) })));
    await flush();
    expect(item('p-1:0').cut).toBeUndefined();
  });

  it('restore-brings-struck-words-back-or-says-why-not', async () => {
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await confirm(/Delete 2 words and audio/);
    expect(button('Restore these words')).toBeTruthy();

    // REAPER cannot say its last action is this cut: undo it there, then forget the record.
    await act(async () => cut.restore(['p-1:0']));
    expect(toast).toHaveBeenLastCalledWith(
      "The app could not check REAPER's last action, so nothing was undone. Try again, or use Edit > Undo in REAPER.",
      expect.anything(),
    );
    expect(log.cuts).toHaveLength(1);
    const forget = toast.mock.lastCall![1] as { action: { label: string; onAction: () => void } };
    expect(forget.action.label).toBe('Forget the cut');
    await act(async () => forget.action.onAction());
    expect(log.cuts).toEqual([]);
    expect(item('p-1:0').cut).toBeUndefined();

    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await confirm(/Delete 2 words and audio/);
    last = 'this';
    fireEvent.click(button('Restore these words'));
    await flush();
    expect(toast).toHaveBeenLastCalledWith('Restored the words and their audio.');
    expect(item('p-1:0').cut).toBeUndefined();

    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await confirm(/Delete 2 words and audio/);
    await journal.act({ label: 'Kept T-2', touches: ['takes/x'], daw: true, run: async () => ({ ok: true, value: 1 }) });
    await act(async () => cut.restore(['p-1:0']));
    expect(toast).toHaveBeenLastCalledWith("Undo 'Kept T-2' first. It came after this.", { tone: 'error' });
    expect(log.cuts).toHaveLength(1);
  });

  it('a-daw-refusal-changes-nothing: the DAW not answering and a stale range say the DAW sentence and record nothing', async () => {
    mount('reaper-off');
    await flush();
    await select('p-1:0', 'p-1:1');
    const sentence = DAW_SETUPS['reaper-off'].capabilities.cut_range!.message!;
    expect(button('Delete words and audio').getAttribute('aria-description')).toBe(`Delete words and audio (Delete) — ${sentence}`);
    act(() => cut.remove());
    expect(toast).toHaveBeenLastCalledWith(sentence, { tone: 'error', code: 'daw_off' });
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();

    mount('reaper');
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await waitFor(() => expect(enabled(within(dialog()).getByRole('button', { name: /Delete 2 words/ }))).toBe(true));
    // The DAW no longer has this chapter: refused with code stale.
    vi.spyOn(locator, 'token').mockReturnValue(-1);
    await confirm(/Delete 2 words and audio/);
    expect(toast).toHaveBeenLastCalledWith(expect.stringMatching(/not in this chapter's alignment any more/), { tone: 'error' });
    expect(log.cuts).toEqual([]);
    expect(await journal.entries()).toEqual([]);
  });

  it('words-with-no-audio-or-already-cut-are-not-offered, and low-confidence words are named', async () => {
    mount();
    await flush();
    await select('p-1:2', 'p-1:2');
    expect(button('Delete words and audio').getAttribute('aria-description')).toBe(`Delete words and audio (Delete) — ${NO_AUDIO}`);
    await select('p-1:3', 'p-1:4');
    act(() => cut.remove());
    await waitFor(() => expect(dialogText('data-cut-low')).toBe('Includes 1 low-confidence word: “tired”.'));
    await confirm(/Delete 2 words and audio/);
    act(() => cut.ask(['p-1:3'], false));
    expect(toast).toHaveBeenLastCalledWith(CUT_ALREADY, { tone: 'error' });
    await select('p-1:3', 'p-1:4');
    expect(screen.queryByRole('button', { name: 'Delete words and audio' })).toBeNull();
  });

  it('built-in-recorder-variant: the app makes the change itself, through the recorder, and Undo here takes it back', async () => {
    const recorder: DawCapabilities = {
      ...DAW_SETUPS.builtin,
      capabilities: { ...DAW_SETUPS.builtin.capabilities, cut_range: { level: 'experimental', available: true, mode: 'app' } },
    };
    mount(recorder);
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    expect(dialogText('data-cut-plan')).toBe(cutPlanText({ kind: 'recorder', dawName: 'the built-in recorder' }, false));
    expect(dialogText('data-cut-plan')).toMatch(/^The app makes this change itself/);
    await confirm(/Delete 2 words and audio/);
    expect(calls).toHaveLength(1);
    expect(log.cuts[0]).toMatchObject({ daw: 'the built-in recorder', undoSteps: 0 });
    const [row] = await journal.entries();
    expect(row).toMatchObject({ daw: false, refusal: null });
    await act(async () => void (await journal.undo(row.id)));
    expect(log.cuts).toEqual([]);
  });

  it('a DAW that changes the audio runs the steps before the cut first, and without one the cut is refused with nothing changed', async () => {
    const sum = summarize(marksDoc(), ['p-1:0', 'p-1:1'], [], (t) => t);
    const order: string[] = [];
    const deps = {
      daw: {
        deleteRange: async () => (order.push('cut'), { ok: true, changed: true, message: 'Cut.', undoSteps: 2 }),
        undoLast: async () => ({ ok: true, changed: true, message: 'Undid.', undoSteps: 0 }),
      },
      log,
      onCuts: () => {},
    };
    const plan = { kind: 'backup-then-daw', dawName: 'Audacity', steps: 2 } as const;
    const ask = { chapterId: 'chapter-1', summary: sum, options: { mode: 'close', fadeMs: 12 }, mute: false, locator } as const;
    expect(await cutCommand(deps, plan, ask).run()).toMatchObject({ ok: false, refusal: { reason: NO_BACKUP } });
    expect(order).toEqual([]);
    const step: BeforeCutStep = { name: 'backup', run: async () => (order.push('backup'), { ok: true, value: 'bk1' }) };
    beforeCut.push(step);
    try {
      expect((await cutCommand(deps, plan, ask).run()).ok).toBe(true);
    } finally {
      beforeCut.splice(beforeCut.indexOf(step), 1);
    }
    expect(order).toEqual(['backup', 'cut']);
  });

  // #4055: the misspoken attempt is a word said and not in the script, and it is the one the narrator needs to cut.
  it('a said-only word alone is cut by its place among the added words, struck, and put back by Undo', async () => {
    mount();
    await flush();
    const um = doc.items.find((i) => i.kind === 'x')!.key;
    await select(um, um);
    act(() => cut.remove());
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Delete 1 word and its audio?' })).toBeTruthy());
    await confirm(/Delete 1 word and audio/);
    expect(calls[0]).toMatchObject({ firstToken: -1, lastToken: -1, said: [0], mode: 'close' });
    expect(log.cuts.map((c) => c.keys)).toEqual([[um]]);
    expect((log.cuts[0] as { said?: unknown }).said).toEqual([{ key: um, text: 'um', index: 0 }]);
    expect(item(um).cut).toBeTruthy();
    last = 'this';
    await act(async () => void (await toastUndo.mock.calls[0][1]()));
    expect(undoCalls).toEqual([['cut_range', 1]]);
    await flush();
    expect(log.cuts).toEqual([]);
    expect(item(um).cut).toBeUndefined();
  });

  it('a said-only word at the edge of the selection is cut with the script words', async () => {
    mount();
    await flush();
    const um = doc.items.find((i) => i.kind === 'x')!.key;
    await select('p-1:5', um);
    act(() => cut.remove());
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Delete 2 words and their audio?' })).toBeTruthy());
    expect(dialog().querySelector('[data-cut-stays]')).toBeNull();
    await confirm(/Delete 2 words and audio/);
    expect(calls[0]).toMatchObject({ firstToken: 5, lastToken: 5, said: [0] });
    expect(item(um).cut).toBeTruthy();
    expect(item('p-1:5').cut).toBeTruthy();
  });

  it('a said-only word with no place in the audio is not offered alone, and stays at the edge of a selection', async () => {
    const none = vi.spyOn(locator, 'said').mockReturnValue(undefined);
    try {
      mount();
      await flush();
      const um = doc.items.find((i) => i.kind === 'x')!.key;
      await select(um, um);
      expect(button('Delete words and audio').getAttribute('aria-description')).toBe(`Delete words and audio (Delete) — ${NO_PLACE}`);
      await select('p-1:5', um);
      act(() => cut.remove());
      await waitFor(() => expect(screen.getByRole('dialog', { name: 'Delete 1 word and its audio?' })).toBeTruthy());
      expect(dialogText('data-cut-stays')).toBe('“um” cannot be cut (no known place in the audio), so its audio is kept.');
    } finally {
      none.mockRestore();
    }
  });

  it('a said-only word between script words is cut with them and recorded', async () => {
    mount();
    await flush();
    await select('p-1:5', 'p-1:6');
    act(() => cut.remove());
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Delete 3 words and their audio?' })).toBeTruthy());
    expect(dialog().querySelector('[data-cut-stays]')).toBeNull();
    await confirm(/Delete 3 words and audio/);
    expect(calls[0].said).toEqual([0]);
    expect(log.cuts[0].keys).toHaveLength(3);
  });

  it('records the token of an added word the check heard as a script word', async () => {
    const none = vi.spyOn(locator, 'said').mockReturnValue(undefined);
    locator.spoken = () => 7;
    try {
      mount();
      await flush();
      const um = doc.items.find((i) => i.kind === 'x')!.key;
      await select(um, um);
      act(() => cut.remove());
      await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());
      await confirm(/Delete 1 word and audio/);
      expect(calls[0]).toMatchObject({ firstToken: 7, lastToken: 7 });
      expect((log.cuts[0] as { said?: unknown }).said).toEqual([{ key: um, text: 'um', token: 7 }]);
    } finally {
      delete locator.spoken;
      none.mockRestore();
    }
  });

  // `xN` is positional: after another check the key may name another added word, which the old cut must not strike.
  it('a recorded said word is struck only where the cut covers its audio', () => {
    const um = marksDoc().items.find((i) => i.kind === 'x')!;
    const at = (off0: number, off1: number) => marksDoc({ cuts: [{ id: 'c1', a: 0, b: 1, mode: 'gap', keys: [um.key], off0, off1 }] });
    const struck = (d: ChapterDoc) => d.items[d.index.get(um.key)!].cut;
    expect(struck(at(um.off0!, um.off1!))).toBe('c1');
    expect(struck(at(um.off1! + 1, um.off1! + 2))).toBeUndefined();
  });

  it('says the ends are an estimate when only part of a run of added words is cut', async () => {
    const at = (text: string, i: number, extra: object) => ({ text, item: 0, off0: i, off1: i + 0.5, conf: 0.9, ...extra });
    const run = docFromHeard([{ id: 'p-1', text: 'the cat sat' }], {
      heard: {
        engine: { id: 'e', name: 'E' },
        words: [
          at('the', 0, { added: true, said: 0 }),
          at('cat', 1, { added: true, said: 1 }),
          at('the', 2, { paragraphId: 'p-1', ordinal: 0 }),
          at('cat', 3, { paragraphId: 'p-1', ordinal: 1 }),
          at('sat', 4, { paragraphId: 'p-1', ordinal: 2 }),
        ],
      },
    });
    const [first, second] = run.items.filter((i) => i.kind === 'x').map((i) => i.key);
    const shown = (keys: string[]) =>
      render(
        <CutDialog
          doc={run}
          keys={keys}
          cuts={[]}
          mute={false}
          plan={{ kind: 'daw', dawName: 'REAPER' }}
          chapterName="Chapter 1"
          locator={locator}
          snap={(t) => Promise.resolve({ time: t, moved: 0 })}
          onCancel={() => {}}
          onConfirm={() => {}}
        />,
      );
    const part = shown([first]);
    await flush();
    expect(part.container.querySelector('[data-cut-estimate]')).toBeTruthy();
    part.unmount();
    const whole = shown([first, second]);
    await flush();
    expect(whole.container.querySelector('[data-cut-estimate]')).toBeNull();
  });

  // #4563: one click on a word left the buttons off, "There is no audio", while the Delete key cut it.
  it('the bar buttons act on the word under the cursor, as their keys do, and say when there is no word', async () => {
    mount();
    await flush();
    expect(button('Delete words and audio').getAttribute('aria-description')).toContain('Select words first.');
    await act(async () => page.dispatch({ type: 'place', key: 'p-1:1' }));
    act(() => fireEvent.click(button('Delete words and audio')));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Delete 1 word and its audio?' })).toBeTruthy());
    expect(dialogText('data-cut-words')).toBe('was');
  });

  it('with the cursor on a cut word the bar offers Restore for it, and not Delete or Mute', async () => {
    mount();
    await flush();
    await select('p-1:0', 'p-1:0');
    act(() => cut.remove());
    await confirm(/Delete 1 word and audio/);
    await act(async () => page.dispatch({ type: 'place', key: 'p-1:0' }));
    expect(screen.queryByRole('button', { name: 'Delete words and audio' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Mute/ })).toBeNull();
    last = 'this';
    await act(async () => void fireEvent.click(button('Restore these words')));
    await flush();
    expect(undoCalls).toEqual([['cut_range', 1]]);
  });

  it('a word with no audio is refused with one sentence by the button and the key', async () => {
    mount();
    await flush();
    await act(async () => page.dispatch({ type: 'place', key: 'p-1:2' }));
    expect(button('Delete words and audio').getAttribute('aria-description')).toContain(NO_AUDIO);
    act(() => cut.remove());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toast).toHaveBeenCalledWith(NO_AUDIO, { tone: 'error' });
  });

  // #4561: the buttons refused a title-and-body selection while the Delete key dropped the title's untokened words and asked.
  it('refuses the Delete key over the title and body, as the buttons do', async () => {
    const { inTitle } = await import('../common/locate');
    mount();
    await flush();
    const spy = vi.spyOn(locator, 'token');
    // p-1:0 stands in for a title word here: its paragraph is the heading's and it has no token.
    doc.items[0].pid = 'heading';
    spy.mockImplementation((key) => (key === 'p-1:0' ? undefined : Number(key.split(':')[1])));
    try {
      expect(inTitle({ items: [doc.items[0]] })).toBe(true);
      await select('p-1:0', 'p-1:1');
      act(() => cut.remove());
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(toast).toHaveBeenCalledWith(expect.stringContaining('chapter title'), { tone: 'error' });
    } finally {
      doc.items[0].pid = 'p-1';
      spy.mockRestore();
    }
  });

  // #4564: what the records would refuse is refused before the DAW is asked, never after it has cut.
  it('asks the records before the DAW, and a refused record changes nothing', async () => {
    log.editingCutCheck = () => Promise.reject(new Error('the audio overlaps a cut made earlier. Undo that one first'));
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());
    await confirm(/Delete 2 words and audio/);
    expect(calls).toEqual([]);
    expect(toast).toHaveBeenCalledWith('These words were not deleted: the audio overlaps a cut made earlier. Undo that one first.', { tone: 'error' });
  });

  it('atlas-and-axe: the dialog is named by its question and Cancel comes first in focus order', async () => {
    mount();
    await flush();
    await select('p-1:0', 'p-1:1');
    act(() => cut.remove());
    const d = screen.getByRole('dialog', { name: 'Delete 2 words and their audio?' });
    const buttons = within(d).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(expect.arrayContaining(['Cancel', 'Delete 2 words and audio']));
    expect(document.activeElement).toBe(within(d).getByRole('button', { name: 'Cancel' }));
  });

  describe('a range drawn on the waveform', () => {
    const drawn = async (span: { start: number; end: number }) => {
      await act(async () => page.dispatch({ type: 'selectSpan', span, anchor: 'p-1:0', head: 'p-1:1' }));
    };

    it('an edge inside a word is a labelled preview in the question, and the DAW is asked for the whole words by token', async () => {
      mount();
      await flush();
      await drawn({ start: 0.7, end: 1.2 });
      act(() => cut.remove());
      await waitFor(() => expect(screen.getByRole('dialog', { name: 'Delete 2 words and their audio?' })).toBeTruthy());
      expect(dialogText('data-cut-subword')).toBe(subWordNote({ start: 0.7, end: 1.2 }, { start: 0.65, end: 1.25 }));
      await confirm(/Delete 2 words and audio/);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ firstToken: 0, lastToken: 1 });
      expect(Object.keys(calls[0])).not.toContain('start');
      expect(toastUndo.mock.calls[0][0]).toContain('Sub-word edge, shown as a preview');
    });

    it("a range on the words' own edges adds no preview", async () => {
      mount();
      await flush();
      await drawn({ start: 0.65, end: 1.25 });
      act(() => cut.remove());
      await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());
      expect(dialog().querySelector('[data-cut-subword]')).toBeNull();
    });
  });
});

describe('a cut or mute that waits for the DAW (#4486)', () => {
  const locator = () => ({ file: 'f', offset: 0 });
  const command = (mute: boolean, keys: string[], kind: 'daw' | 'recorder' = 'daw') => {
    const summary = summarize(marksDoc(), keys, [], (t) => t);
    const ask = { chapterId: 'chapter-1', summary, options: { mode: 'close', fadeMs: 12 }, mute, locator } as never;
    return cutCommand({} as never, { kind } as never, ask);
  };

  it('says what it is doing, and tells two different stretches apart', () => {
    expect(command(false, ['p-1:0']).waiting).toBe('Deleting the words');
    expect(command(true, ['p-1:0']).waiting).toBe('Muting the words');
    expect(command(false, ['p-1:0'], 'recorder').waiting).toBeUndefined();
    expect(command(false, ['p-1:0']).same).toBe(command(false, ['p-1:0']).same);
    expect(command(false, ['p-1:0']).same).not.toBe(command(false, ['p-1:1']).same);
    expect(command(false, ['p-1:0']).same).not.toBe(command(true, ['p-1:0']).same);
  });
});

describe('a mute over a delete still waiting (#4509)', () => {
  function setup() {
    const answers: ((result: unknown) => void)[] = [];
    const deleteRange = vi.fn(() => new Promise((resolve) => answers.push(resolve)));
    const deps = {
      daw: { deleteRange, undoLast: vi.fn() },
      log: {
        editingCutCheck: vi.fn(async () => ({ chapterId: 'chapter-1', cuts: [] })),
        editingCutRecord: vi.fn(async () => ({ chapterId: 'chapter-1', cuts: [], changed: ['cut1'] })),
        editingCutRemove: vi.fn(),
      },
      onCuts: () => undefined,
    } as never;
    const cut = (keys: string[], mute: boolean) =>
      cutCommand(
        deps,
        { kind: 'daw', dawName: 'REAPER' } as never,
        {
          chapterId: 'chapter-1',
          summary: summarize(marksDoc(), keys, [], (t) => t),
          options: { mode: 'close', fadeMs: 12 },
          mute,
          locator: { token: (key: string) => Number(key.split(':')[1]) },
        } as never,
      ).run();
    const done = { ok: true, changed: true, message: 'Deleted 2 words and their audio in REAPER.', undoSteps: 1 };
    return { cut, deleteRange, answers, done };
  }

  it.each([
    ['the same words', ['p-1:0', 'p-1:1'], CUT_ALREADY],
    ['some of them', ['p-1:1', 'p-1:3'], 'Some of these words are cut already, so nothing was muted. Select the others and try again.'],
  ])('sends nothing for %s, and says so', async (_name, keys, reason) => {
    const { cut, deleteRange, answers, done } = setup();
    const first = cut(['p-1:0', 'p-1:1'], false);
    const second = cut(keys, true);
    await vi.waitFor(() => expect(deleteRange).toHaveBeenCalled());
    answers[0](done);
    expect((await first).ok).toBe(true);
    expect(await second).toMatchObject({ ok: false, refusal: { reason } });
    expect(deleteRange).toHaveBeenCalledOnce();
  });

  it('cuts them when the delete it waited for was refused', async () => {
    const { cut, deleteRange, answers, done } = setup();
    const first = cut(['p-1:0', 'p-1:1'], false);
    const second = cut(['p-1:0', 'p-1:1'], true);
    await vi.waitFor(() => expect(deleteRange).toHaveBeenCalled());
    answers[0]({ ok: false, changed: false, message: 'No.', undoSteps: 0, refused: 'No.' });
    expect((await first).ok).toBe(false);
    await vi.waitFor(() => expect(deleteRange).toHaveBeenCalledTimes(2));
    answers[1](done);
    expect(await second).toMatchObject({ ok: true, value: { message: 'Muted 2 words in REAPER. Their audio is kept.' } });
  });

  it('says one muted word kept its audio', async () => {
    const { cut, deleteRange, answers, done } = setup();
    const only = cut(['p-1:0'], true);
    await vi.waitFor(() => expect(deleteRange).toHaveBeenCalled());
    answers[0](done);
    expect(await only).toMatchObject({ ok: true, value: { message: 'Muted 1 word in REAPER. Its audio is kept.' } });
  });
});
