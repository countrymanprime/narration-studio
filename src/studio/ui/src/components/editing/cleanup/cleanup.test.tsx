// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { act, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { Finding } from '../../../api/contracts/findings';
import type { DawResult } from '../../../api/contracts/daw';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS, type DawSetupId } from '../../../fixtures/daw';
import type { ClickRepairRequest, RangeGainRequest } from '../../../ports/daw';
import { overlay } from '../../../overlay/overlayService';
import { createMockDawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { createJournal } from '../../../studio/journal/createJournal';
import { drawSections } from '../drawer/drawerSections';
import { applyCleanupCommand, type CleanupDeps, type RangeTrim } from './cleanupApply';
import { actionText, appliedLabel, levelOf, measureText, opSpec } from './cleanupOps';
import { cleanupRows, countsOf, noiseFloorOf, proposals, selectedRows, trimRange } from './cleanupRows';
import { FINDINGS, finding } from './cleanupFixtures';
import { CleanupTab } from './CleanupTab';
import { fakeCutLog } from '../range/cut/cutFixtures';
import { useCleanupDeps } from './useCleanupDeps';
import { registerCleanupSection } from './registerCleanupSection';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ok = (changed = true): DawResult => ({ ok: true, changed, message: 'Done.', undoSteps: 1 });
const standard = {
  gaps: { limit: 1.2 },
  breaths: { above: -26, reduce: 9 },
  clicks: { above: -28 },
  plosives: { above: -14, reduce: 6 },
  noise: { above: -36, reduce: 12 },
};

describe('the operations and their levels', () => {
  it('levels-set-the-thresholds: each level matches its table row and edits make it custom', () => {
    expect(levelOf('breaths', { above: -26, reduce: 9 })).toBe('standard');
    expect(levelOf('breaths', { above: -20, reduce: 6 })).toBe('light');
    expect(levelOf('breaths', { above: -25, reduce: 9 })).toBeNull();
    expect(opSpec('gaps').levels.heavy).toEqual({ limit: 0.8 });
  });
  it('words a measure and a fix', () => {
    expect(measureText('gaps', { dur: 2.4 })).toBe('2.4 s');
    expect(measureText('clicks', { dur: 0.03, db: -20 })).toBe('−20 dB · 30 ms');
    expect(measureText('breaths', { dur: 0.4, db: -22 })).toBe('−22 dB · 0.4 s');
    expect(actionText('gaps', { limit: 1.2 })).toBe('Shorten to 1.2 s');
    expect(actionText('clicks', {})).toBe('Repair the click');
    expect(actionText('noise', { reduce: 12 })).toBe('Reduce by 12 dB');
    expect(appliedLabel('gaps', 3, {})).toBe('Shortened 3 gaps');
    expect(appliedLabel('plosives', 1, { reduce: 6 })).toBe('Softened 1 plosive by 6 dB');
  });
});

describe('rows come from findings and candidates', () => {
  it('shows a finding and a candidate of one sound once, and a done one as done', () => {
    const twin = [finding({ id: 'a', start: 10, end: 12.4, cls: 'silence' }), finding({ id: 'b', start: 10.01, end: 12.4, cls: 'silence' })];
    const rows = cleanupRows(twin, 'gaps', (row) => row.sec === 10.01);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.ids).toEqual(['a', 'b']);
    expect(rows[0]?.done).toBe(true);
  });
  // Accepted used to count as done; the findings contract says accepted is "real and needs fixing", still open (research note A3).
  it('an accepted finding is still open: the list proposes it and Apply takes it', () => {
    const rows = proposals([finding({ id: 'a', start: 10, end: 12.4, cls: 'silence', status: 'accepted' })], 'gaps', { limit: 1.2 });
    expect(rows.map((r) => r.done)).toEqual([false]);
    expect(selectedRows(rows, [])).toHaveLength(1);
    expect(countsOf([finding({ id: 'a', start: 10, end: 12.4, cls: 'silence', status: 'accepted' })], standard).gaps).toBe(1);
  });
  it('a gap the chapter’s cuts already trimmed is done, so it is never trimmed twice', () => {
    const gap = finding({ id: 'a', start: 10, end: 12.4, cls: 'silence', status: 'accepted' });
    const trimmed = (row: { itemGuid?: string; sec: number; end: number }) => row.itemGuid === 'item-1' && row.sec === 10;
    expect(cleanupRows([gap], 'gaps', trimmed)[0]?.done).toBe(true);
    expect(countsOf([gap], standard, trimmed).gaps).toBe(0);
    expect(cleanupRows([finding({ id: 'b', start: 20, end: 23, cls: 'silence' })], 'gaps', trimmed)[0]?.done).toBe(false);
  });
  it('invents nothing: no finding means no row, and a dismissed one is not a row', () => {
    expect(cleanupRows([], 'gaps')).toEqual([]);
    expect(cleanupRows([finding({ id: 'x', start: 1, end: 5, cls: 'silence', status: 'dismissed' })], 'gaps')).toEqual([]);
  });
  it('counts the findings that pass and are not done, and lists them in time order', () => {
    expect(countsOf(FINDINGS, standard)).toEqual({ gaps: 2, breaths: 1, clicks: 1, plosives: 1, noise: 1 });
    expect(proposals(FINDINGS, 'gaps', { limit: 1.2 }).map((r) => r.sec)).toEqual([10, 50]);
    expect(proposals(FINDINGS, 'gaps', { limit: 0.5 }).map((r) => r.sec)).toEqual([10, 30, 50]);
  });
  it('the noise floor is the measurement the findings carry, or the reason', () => {
    expect(noiseFloorOf(FINDINGS)).toEqual({ ok: true, value: -58 });
    expect(noiseFloorOf([])).toMatchObject({ ok: false });
  });
  it('trims the part of a gap above what the level leaves', () => {
    const row = cleanupRows(FINDINGS, 'gaps')[0];
    expect(row && trimRange(row, { limit: 1.2 })).toEqual({ start: 11.2, end: 12.4 });
  });
});

let trim: ReturnType<typeof vi.fn<(t: RangeTrim) => Promise<DawResult>>>;
let record: ReturnType<typeof vi.fn<(t: RangeTrim, r: DawResult) => Promise<void>>>;
let reduce: ReturnType<typeof vi.fn<(r: RangeGainRequest) => Promise<DawResult>>>;
let repair: ReturnType<typeof vi.fn<(r: ClickRepairRequest) => Promise<DawResult>>>;
let toast: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  trim = vi.fn(async () => ok());
  record = vi.fn(async () => undefined);
  reduce = vi.fn(async () => ok());
  repair = vi.fn(async () => ok());
  toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
});

/** The page's playback, reduced to what Preview calls: it plays one range at a time and says whether it is playing. */
function fakePlayback() {
  const listeners = new Set<() => void>();
  const played: Array<[number, number | undefined]> = [];
  const stop = vi.fn();
  let playing = false;
  const set = (on: boolean) => {
    playing = on;
    listeners.forEach((l) => l());
  };
  return {
    played,
    stop,
    subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
    get playing() {
      return playing;
    },
    playFrom: (from: number, to?: number) => {
      played.push([from, to]);
      set(true);
    },
    halt: () => {
      stop();
      set(false);
    },
    /** The range that was playing reaches its end. */
    finish: () => act(() => set(false)),
  };
}
type FakePlayback = ReturnType<typeof fakePlayback>;

function Host({ journal, deps, fake }: { journal: ReturnType<typeof createJournal>; deps: CleanupDeps | undefined; fake: FakePlayback | undefined }) {
  const playing = useSyncExternalStore(fake?.subscribe ?? (() => () => undefined), () => fake?.playing ?? false);
  const playback = fake ? { playing, playFrom: fake.playFrom, stop: fake.halt } : undefined;
  return <CleanupTab chapterId="5" journal={journal} {...(deps ? { deps } : {})} {...(playback ? { playback } : {})} />;
}

function mount(opts: { setup?: DawSetupId; findings?: Finding[]; deps?: CleanupDeps | null; playback?: FakePlayback } = {}) {
  const setup = DAW_SETUPS[opts.setup ?? 'reaper'];
  const daw = createMockDawClient(setup, { chapterIds: ['5'], candidateIds: [], findingIds: [] });
  const base = createMockApi();
  const findings = opts.findings ?? FINDINGS;
  const api = {
    ...base,
    findingsList: vi.fn(async () => ({ findings, total: findings.length })),
    editingCandidates: vi.fn(async () => findings.filter((f) => f.analyzer === 'editing')),
    dawCapabilities: async () => setup,
  };
  const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' });
  const deps = opts.deps === null ? undefined : (opts.deps ?? { trim, record, reduce, repair });
  render(
    <ApiProvider api={api as typeof base}>
      <PortOverrides clients={{ daw }}>
        <main>
          <Host journal={journal} deps={deps} fake={opts.playback} />
        </main>
      </PortOverrides>
    </ApiProvider>,
  );
  return { journal, api };
}

const chip = (name: RegExp) => screen.getByRole('button', { name });
const chipClicks = /^Clicks/;

describe('the Clean up tab', () => {
  it('operation-filter-with-counts: five chips with counts; the chosen one lists in time order with measure and fix', async () => {
    mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    for (const n of [/^Breaths 1/, /^Clicks 1/, /^Plosives 1/, /^Noise 1/]) expect(chip(n)).toBeTruthy();
    const times = within(screen.getByRole('table', { name: 'Gaps found' })).getAllByText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/);
    expect(times.map((t) => t.textContent)).toEqual(['00:00:10.000', '00:00:50.000']);
    expect(screen.getAllByText('Shorten to 1.2 s')).toHaveLength(2);
    fireEvent.click(chip(/^Breaths/));
    expect(await screen.findByText('−22 dB · 0.4 s')).toBeTruthy();
    expect(screen.getByText('Reduce by 9 dB')).toBeTruthy();
  });

  // #2821: the REAPER repair launchers sit beside Apply for the kinds a launcher repairs, and nowhere else.
  it('offers Repair in REAPER beside Apply for clicks, breaths and plosives, not for gaps or noise', async () => {
    mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    expect(screen.queryByRole('button', { name: 'Repair in REAPER' })).toBeNull();
    for (const kind of [/^Clicks/, /^Breaths/, /^Plosives/]) {
      fireEvent.click(chip(kind));
      expect(await screen.findByRole('button', { name: 'Repair in REAPER' })).toBeTruthy();
    }
    fireEvent.click(chip(/^Noise/));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Repair in REAPER' })).toBeNull());
  });

  it('levels-set-the-thresholds-and-advanced-edits-them', async () => {
    mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(screen.getByRole('button', { name: 'Heavy' }));
    expect(chip(/^Gaps 3/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }));
    const field = screen.getByRole('textbox', { name: 'Longest gap left (s)' });
    expect((field as HTMLInputElement).value).toBe('0.8');
    expect(screen.getByText(/0.2 to 5/)).toBeTruthy();
    fireEvent.change(field, { target: { value: '2.5' } });
    expect(chip(/^Gaps 1/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Custom' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('says so when no finding passes the thresholds', async () => {
    mount({ findings: [] });
    const empty = await screen.findByText('No finding passes these thresholds.');
    // Alignment audit XED-12: the sentence sits under its kind's heading, not between the chips and the heading.
    const heading = screen.getByRole('heading', { name: 'Gaps', level: 3 });
    expect(heading.compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // Alignment audit XED-12: the five chips wrapped 3 + 2 at their own widths.
  it('lays the five kinds out in a grid of three equal columns', async () => {
    mount();
    const group = await screen.findByRole('group', { name: 'Kind of finding' });
    expect(group.parentElement!.className).toContain('[&>[role=group]]:grid-cols-3');
  });

  // Alignment audit XED-10: the tab padded itself again inside the drawer section's own padding.
  it('pads nothing again inside the drawer section', async () => {
    mount();
    const group = await screen.findByRole('group', { name: 'Kind of finding' });
    expect(group.parentElement!.parentElement!.className).toContain('-mx-3');
  });

  // Alignment audit XED-11, R3ED-8: Preview and Apply were the last items in the scroller, cut by the drawer's foot.
  it('keeps Preview and Apply in a footer that sticks to the bottom of the drawer', async () => {
    mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    const footer = screen.getByRole('button', { name: 'Preview' }).parentElement!;
    expect(footer.className).toMatch(/(^|\s)sticky(\s|$)/);
    expect(footer.className).toContain('bottom-0');
    expect(within(footer).getByRole('button', { name: /^Apply to/ })).toBeTruthy();
  });

  it('preview-before-apply: Preview lists the pieces, the length, the Cuts track and the undo sentence, and calls nothing', async () => {
    mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const preview = screen.getByRole('region', { name: 'Preview' });
    expect(within(preview).getByText(/2 gaps · 3 s/)).toBeTruthy();
    expect(within(preview).getByText(/the muted Cuts track/)).toBeTruthy();
    expect(within(preview).getByText('Undo takes it back.')).toBeTruthy();
    expect(trim).not.toHaveBeenCalled();
  });

  it('apply-is-one-daw-change-and-one-undo: trims each selected finding to the Cuts track and records it', async () => {
    const { journal } = mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(screen.getByRole('checkbox', { name: '00:00:50.000' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 1 selected' }));
    await waitFor(() => expect(trim).toHaveBeenCalledTimes(1));
    expect(trim).toHaveBeenCalledWith({ chapterId: '5', itemGuid: 'item-1', start: 11.2, end: 12.4, mode: 'mute' });
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    const entries = await journal.entries();
    expect(entries.map((e) => e.label)).toEqual(['Shortened 1 gap']);
  });

  it('Apply on Gaps removes the gap through the DAW and adds it to the Cuts track', async () => {
    // The live page's deps (useCleanupDeps, as EditingBody lends them) over the mock DAW and an in-memory cuts log.
    const setup = DAW_SETUPS.reaper;
    const daw = createMockDawClient(setup, { chapterIds: ['5'], candidateIds: [], findingIds: [], trimItems: { 'item-1': { start: 0, length: 60 } } });
    const trimSpy = vi.spyOn(daw, 'trimRange');
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const undoSpy = vi.spyOn(daw, 'undoLast').mockResolvedValue({ ok: true, changed: true, message: 'Undid 2.', undoSteps: 0 });
    const log = fakeCutLog();
    const onCuts = vi.fn();
    const base = createMockApi();
    const api = {
      ...base,
      ...log,
      findingsList: vi.fn(async () => ({ findings: FINDINGS, total: FINDINGS.length })),
      editingCandidates: vi.fn(async () => FINDINGS),
      dawCapabilities: async () => setup,
    };
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' });
    function LivePage() {
      const deps = useCleanupDeps({ cuts: log.cuts, onCuts });
      return <CleanupTab chapterId="5" journal={journal} {...(deps ? { deps } : {})} />;
    }
    render(
      <ApiProvider api={api as typeof base}>
        <PortOverrides clients={{ daw }}>
          <main>
            <LivePage />
          </main>
        </PortOverrides>
      </ApiProvider>,
    );
    await screen.findByRole('button', { name: /^Gaps 2/ });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Apply to 2 selected' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 selected' }));
    await waitFor(() => expect(log.cuts).toHaveLength(2));
    // Latest first, so the earlier gap is still in the item its finding named, at the time it recorded.
    expect(trimSpy.mock.calls.map(([r]) => [r.itemId, r.start, r.end])).toEqual([
      ['item-1', 51.2, 53],
      ['item-1', 11.2, 12.4],
    ]);
    expect(log.cuts.map((c) => [c.pid, c.keys, c.mode, c.a, c.b])).toEqual([
      ['', [], 'close', 11.2, 12.4],
      ['', [], 'close', 51.2, 53],
    ]);
    expect(onCuts).toHaveBeenLastCalledWith(log.cuts);
    await waitFor(() => expect(toastUndo).toHaveBeenCalled());
    expect(toastUndo.mock.calls[0]?.[0]).toMatch(/^Shortened 2 gaps\./);
    const [entry] = await journal.entries();
    expect(entry?.label).toBe('Shortened 2 gaps');

    // #4585: the trims are taken back from inside the app, by their Undo, and the records of the cuts go with them.
    expect(await journal.undo(entry!.id)).toMatchObject({ ok: true });
    expect(undoSpy.mock.calls).toEqual([['cut_range', 2]]);
    expect(log.cuts).toEqual([]);
    expect(onCuts).toHaveBeenLastCalledWith([]);
  });

  it('applies each operation as one DAW change with an undo', async () => {
    const { journal } = mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    const cases: Array<[RegExp, string, () => unknown, string]> = [
      [/^Breaths/, 'Reduced 1 breath by 9 dB', () => reduce.mock.calls.at(-1)?.[0], 'reduce'],
      [/^Plosives/, 'Softened 1 plosive by 6 dB', () => reduce.mock.calls.at(-1)?.[0], 'reduce'],
      [/^Noise/, 'Reduced 1 noise by 12 dB', () => reduce.mock.calls.at(-1)?.[0], 'reduce'],
      [/^Clicks/, 'Repaired 1 click', () => repair.mock.calls.at(-1)?.[0], 'repair'],
    ];
    const asked = [
      { chapterId: '5', takeId: 'take-1', stretches: [{ start: 20, end: 20.4 }], reduceDb: 9 },
      { chapterId: '5', takeId: 'take-1', stretches: [{ start: 41, end: 41.1 }], reduceDb: 6 },
      { chapterId: '5', takeId: 'take-1', stretches: [{ start: 60, end: 61 }], reduceDb: 12 },
      { chapterId: '5', takeId: 'take-1', clicks: [{ start: 40, end: 40.03 }] },
    ];
    for (const [i, [name, label, request]] of cases.entries()) {
      fireEvent.click(chip(name));
      const button = await waitFor(() => {
        const b = screen.getByRole('button', { name: 'Apply to 1 selected' }) as HTMLButtonElement;
        expect(b.disabled).toBe(false);
        return b;
      });
      fireEvent.click(button);
      await waitFor(() => expect(request()).toEqual(asked[i]));
      await waitFor(async () => expect((await journal.entries()).map((e) => e.label)).toContain(label));
    }
    expect(reduce).toHaveBeenCalledTimes(3);
    expect(repair).toHaveBeenCalledTimes(1);
    expect(trim).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
    expect((await journal.entries()).every((e) => e.daw)).toBe(true);
  });

  it('sends the selected findings of one take in one DAW call, and each other take in its own', async () => {
    const more = [
      finding({ id: 'b3', start: 70, end: 70.3, cls: 'breath', db: -21 }),
      finding({ id: 'b4', start: 80, end: 80.3, cls: 'breath', db: -21, take: 'take-2' }),
    ];
    const { journal } = mount({ findings: [...FINDINGS, ...more] });
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(chip(/^Breaths/));
    fireEvent.click(await screen.findByRole('button', { name: 'Apply to 3 selected' }));
    await waitFor(() => expect(reduce).toHaveBeenCalledTimes(2));
    expect(reduce.mock.calls.map(([r]) => [r.takeId, r.stretches.length])).toEqual([
      ['take-1', 2],
      ['take-2', 1],
    ]);
    expect((await journal.entries()).map((e) => e.label)).toEqual(['Reduced 3 breaths by 9 dB']);
    expect(toast.mock.calls[0]?.[0]).toBe('Reduced 3 breaths by 9 dB.');
  });

  it('a reduction that stops half way offers Undo for what it did, and the history counts only that', async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const no = 'REAPER is recording.';
    reduce.mockResolvedValueOnce(ok()).mockResolvedValueOnce({ ok: false, changed: false, message: no, undoSteps: 0, refused: no });
    const more = [
      finding({ id: 'b3', start: 70, end: 70.3, cls: 'breath', db: -21 }),
      finding({ id: 'b4', start: 80, end: 80.3, cls: 'breath', db: -21, take: 'take-2' }),
    ];
    const deps = { trim, record, reduce, takeBack: { undoLast: vi.fn(), forget: vi.fn(), canUndo: true } };
    const { journal } = mount({ findings: [...FINDINGS, ...more], deps });
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(chip(/^Breaths/));
    fireEvent.click(await screen.findByRole('button', { name: 'Apply to 3 selected' }));
    await waitFor(() => expect(toastUndo).toHaveBeenCalled());
    const [entry] = await journal.entries();
    expect(entry?.label).toBe('Reduced 2 breaths by 9 dB');
    expect(toastUndo.mock.calls[0]?.[0]).toBe(`Reduced 2 breaths by 9 dB. ${no}`);
    // What it did change is Fixed; the rest is still to do.
    expect(await screen.findByRole('button', { name: 'Apply to 1 selected' })).toBeTruthy();
    expect(toastUndo.mock.calls[0]?.[2]).toEqual({ entry: entry?.id, tone: 'error' });
  });

  // #5163: a second press must not lower the same breath again.
  it('an applied breath is done and unticked until its Undo, whichever way the Undo is asked', async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const undoLast = vi.fn(async () => ok());
    const { journal } = mount({ deps: { trim, record, reduce, takeBack: { undoLast, forget: vi.fn(), canUndo: true } } });
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(chip(/^Breaths/));
    fireEvent.click(await screen.findByRole('button', { name: 'Apply to 1 selected' }));
    await waitFor(() => expect(toastUndo).toHaveBeenCalled());
    const again = screen.getByRole('button', { name: 'Apply to 0 selected' }) as HTMLButtonElement;
    expect(again.disabled).toBe(true);
    fireEvent.click(again);
    expect(reduce).toHaveBeenCalledTimes(1);
    expect(chip(/^Breaths/).textContent).toMatch(/0$/);
    // Select every finding leaves it alone; its own box opens it again, as after an undo in the DAW itself.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select every finding' }));
    expect(screen.getByRole('button', { name: 'Apply to 0 selected' })).toBeTruthy();
    const box = () => screen.getAllByRole('checkbox').at(-1)!;
    fireEvent.click(box());
    expect(screen.getByRole('button', { name: 'Apply to 1 selected' })).toBeTruthy();
    // Unticked again it is still Fixed, so Select every finding goes on leaving it alone.
    fireEvent.click(box());
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select every finding' }));
    expect(screen.getByRole('button', { name: 'Apply to 0 selected' })).toBeTruthy();
    // Treated a second time and that undone, the first treatment still stands.
    fireEvent.click(box());
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 1 selected' }));
    await waitFor(() => expect(reduce).toHaveBeenCalledTimes(2));
    await screen.findByRole('button', { name: 'Apply to 0 selected' });
    const [second] = await journal.entries();
    await act(async () => void (await journal.undo(second!.id)));
    expect(screen.getByRole('button', { name: 'Apply to 0 selected' })).toBeTruthy();
    const [entry] = await journal.entries();
    await act(async () => void (await journal.undo(entry!.id)));
    expect(screen.getByRole('button', { name: 'Apply to 1 selected' })).toBeTruthy();
  });

  // #5163: a trim earlier in the chapter moves the same breath to another second, and a split to another item.
  it('knows an applied breath by its place in the recording, wherever the project has moved it', async () => {
    const breath = (start: number, item: string): Finding => {
      const f = finding({ id: item, start, end: start + 0.4, cls: 'breath', db: -22 });
      return { ...f, source: { file: 'take.wav', item_guid: item, take_guid: item }, time_range: { ...f.time_range!, source_start: 20, source_end: 20.4 } };
    };
    const { api } = mount({ findings: [breath(20, 'item-1')] });
    await screen.findByRole('button', { name: /^Gaps 0/ });
    fireEvent.click(chip(/^Breaths/));
    const apply = await screen.findByRole('button', { name: 'Apply to 1 selected' });
    api.findingsList.mockImplementation(async () => ({ findings: [breath(18.5, 'item-9')], total: 1 }));
    api.editingCandidates.mockImplementation(async () => []);
    fireEvent.click(apply);
    await waitFor(() => expect(reduce).toHaveBeenCalledTimes(1));
    // The old row is still drawn until the list has been read again.
    await waitFor(() => expect(screen.getByRole('table').textContent).toContain('00:00:18.500'));
    expect(screen.getByRole('button', { name: 'Apply to 0 selected' })).toBeTruthy();
    expect(screen.getByRole('table').textContent).toContain('Fixed');
  });

  it('a finding with no take or source time is left alone as stale, and nothing is sent for it', async () => {
    mount({ findings: [finding({ id: 'b1', start: 20, end: 20.4, cls: 'breath', db: -22, take: null })] });
    await screen.findByRole('button', { name: /^Gaps 0/ });
    fireEvent.click(chip(/^Breaths/));
    fireEvent.click(await screen.findByRole('button', { name: 'Apply to 1 selected' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('This finding no longer matches an item in the project, so it was left alone.', { tone: 'error' }));
    expect(reduce).not.toHaveBeenCalled();
  });

  it("a DAW's stale or refusing answer to a reduction changes nothing and shows its sentence", async () => {
    reduce.mockResolvedValueOnce({ ok: false, changed: false, message: 'That take is gone.', undoSteps: 0, refused: 'That take is gone.', code: 'stale' });
    const { journal } = mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(chip(/^Breaths/));
    fireEvent.click(await screen.findByRole('button', { name: 'Apply to 1 selected' }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(await journal.entries()).toEqual([]);
  });

  // Apply switches off once the read after it has emptied the selection, well after the answer (#4513).
  it('once everything chosen is applied, focus goes to the drawer’s tab, not to the page', async () => {
    const drawer = document.createElement('div');
    drawer.id = 'drawer';
    drawer.innerHTML = '<button role="tab" aria-selected="true">Clean up</button>';
    document.body.append(drawer);
    const { api } = mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(chip(/^Breaths/));
    const apply = await screen.findByRole('button', { name: 'Apply to 1 selected' });
    api.findingsList.mockImplementation(async () => {
      await new Promise((done) => setTimeout(done, 30));
      return { findings: [], total: 0 };
    });
    api.editingCandidates.mockImplementation(async () => []);
    apply.focus();
    fireEvent.click(apply);
    await waitFor(() => expect(document.activeElement).toBe(drawer.querySelector('[role="tab"]')));
    drawer.remove();
  });

  it('ignores the repeats of a held Enter on Apply, which keeps focus while it applies (#4513)', async () => {
    mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    const apply = screen.getByRole('button', { name: 'Apply to 2 selected' });
    expect(fireEvent.keyDown(apply, { key: 'Enter', repeat: true })).toBe(false);
  });

  it('none selected applies nothing', async () => {
    mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select every finding' }));
    const apply = screen.getByRole('button', { name: 'Apply to 0 selected' }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    expect(trim).not.toHaveBeenCalled();
  });

  it('stale-and-refused-rows-are-reported-not-guessed', async () => {
    trim.mockResolvedValueOnce({ ok: false, changed: false, message: 'gone', undoSteps: 0, refused: 'gone', code: 'stale' });
    const { journal } = mount({ findings: [...FINDINGS, finding({ id: 'noitem', start: 70, end: 75, cls: 'silence', item: null })] });
    await screen.findByRole('button', { name: /^Gaps 3/ });
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 3 selected' }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(trim).toHaveBeenCalledTimes(2);
    expect(toast.mock.calls[0]?.[0]).toMatch(/Shortened 1 .* 2 no longer matched an item and were left alone/);
    expect((await journal.entries()).length).toBe(1);
  });

  it('a trim the cuts refuse to record stops the apply and names the DAW undo, and the DAW change stays in the history', async () => {
    record.mockRejectedValueOnce(new Error('that chapter is not in the manuscript'));
    const { journal } = mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 selected' }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(trim).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0]?.[0]).toBe(
      'Shortened 1 gap. The trim could not be saved: undo it in REAPER (Edit > Undo). that chapter is not in the manuscript.',
    );
    expect(toast.mock.calls[0]?.[1]).toEqual({ tone: 'error' });
    expect((await journal.entries()).length).toBe(1);
  });

  it.each([
    ['the first', 0, 'The trim was taken back: it could not be saved. the disk is full.'],
    ['a later', 1, 'Shortened 1 gap. 1 more gap was not trimmed: the disk is full.'],
  ])('takes %s trim back when its record cannot be saved (#4573)', async (_name, saved, said) => {
    for (let i = 0; i < saved; i++) record.mockResolvedValueOnce(undefined);
    record.mockRejectedValueOnce(new Error('the disk is full'));
    const undoLast = vi.fn(async () => ({ ok: true, changed: true, message: 'Undid 1.', undoSteps: 0 }));
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    mount({ deps: { trim, record, takeBack: { undoLast, forget: vi.fn() } } });
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 selected' }));
    // A gap that stayed trimmed keeps its Undo; with none left there is nothing to take back.
    await waitFor(() => expect(saved ? toastUndo : toast).toHaveBeenCalled());
    expect((saved ? toastUndo : toast).mock.calls[0]?.[0]).toBe(said);
    expect(undoLast.mock.calls).toEqual([['cut_range', 1]]);
  });

  it('a DAW refusal changes nothing and shows its sentence', async () => {
    trim.mockResolvedValue({ ok: false, changed: false, message: 'The take is being recorded.', undoSteps: 0, refused: 'The take is being recorded.' });
    const { journal } = mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 selected' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('The take is being recorded.', { tone: 'error' }));
    expect(record).not.toHaveBeenCalled();
    expect(await journal.entries()).toEqual([]);
  });

  /** Apply is off with its reason in its hint, never a line of its own over the foot. */
  const applyWhy = () => screen.getByRole('button', { name: /^Apply to/ }).getAttribute('aria-description');

  it('no-apply-with-the-daw-off: Apply is disabled with the reason; Preview still lists', async () => {
    mount({ setup: 'reaper-off' });
    await screen.findByRole('button', { name: /^Gaps 2/ });
    await waitFor(() => expect(applyWhy()).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Apply to 2 selected' }).getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById('cleanup-note')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByRole('region', { name: 'Preview' })).toBeTruthy();
  });

  it('a DAW without the operation keeps Apply off and says why', async () => {
    // The built-in recorder has no range_gain or click_repair; its capability sentence is the reason, not a constant.
    mount({ setup: 'builtin' });
    await screen.findByRole('button', { name: /^Gaps 2/ });
    for (const name of [/^Breaths/, /^Clicks/, /^Plosives/, /^Noise/]) {
      fireEvent.click(chip(name));
      const message = DAW_SETUPS.builtin.capabilities[name === chipClicks ? 'click_repair' : 'range_gain']?.message;
      await waitFor(() => expect(applyWhy()).toBe(message));
      expect(screen.getByRole('button', { name: /^Apply to/ }).getAttribute('aria-disabled')).toBe('true');
      expect((screen.getByRole('button', { name: 'Preview' }) as HTMLButtonElement).disabled).toBe(false);
    }
    expect(reduce).not.toHaveBeenCalled();
    expect(repair).not.toHaveBeenCalled();
  });

  it('follows the capability, not the operation: a DAW with range_gain but not click_repair applies Breaths only', async () => {
    const setup = { ...DAW_SETUPS.reaper, capabilities: { ...DAW_SETUPS.reaper.capabilities, click_repair: DAW_SETUPS.builtin.capabilities['click_repair']! } };
    const daw = createMockDawClient(setup, { chapterIds: ['5'], candidateIds: [], findingIds: [] });
    const base = createMockApi();
    const api = {
      ...base,
      findingsList: vi.fn(async () => ({ findings: FINDINGS, total: FINDINGS.length })),
      editingCandidates: vi.fn(async () => FINDINGS),
      dawCapabilities: async () => setup,
    };
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' });
    render(
      <ApiProvider api={api as typeof base}>
        <PortOverrides clients={{ daw }}>
          <Host journal={journal} deps={{ trim, record, reduce, repair }} fake={undefined} />
        </PortOverrides>
      </ApiProvider>,
    );
    await screen.findByRole('button', { name: /^Gaps 2/ });
    const off = () => screen.getByRole('button', { name: /^Apply to/ }).getAttribute('aria-disabled');
    fireEvent.click(chip(/^Breaths/));
    await waitFor(() => expect(off()).toBeNull());
    fireEvent.click(chip(/^Clicks/));
    await waitFor(() => expect(off()).toBe('true'));
  });

  it('noise-floor-is-shown-beside-the-noise-operation, or Not measured with the reason', async () => {
    mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    expect(screen.queryByText('Chapter noise floor')).toBeNull();
    fireEvent.click(chip(/^Noise/));
    expect(screen.getByText('-58 dBFS')).toBeTruthy();
    cleanup();
    mount({ findings: FINDINGS.filter((f) => f.id !== 'n1') });
    await screen.findByRole('button', { name: /^Gaps 2/ });
    fireEvent.click(chip(/^Noise/));
    expect(screen.getByText(/^Not measured: /)).toBeTruthy();
  });

  it('Apply stays off with the reason when the page lends no trim', async () => {
    mount({ deps: null });
    await screen.findByRole('button', { name: /^Gaps 2/ });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Apply to/ }).getAttribute('aria-description')).toBe('The DAW cannot trim ranges here yet.'),
    );
  });

  it('has no axe violations', async () => {
    mount();
    await screen.findByRole('button', { name: /^Gaps 2/ });
    const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });
});

describe('Preview plays the findings', () => {
  const FOUR = [...FINDINGS, finding({ id: 'g4', start: 70, end: 74, cls: 'silence' })];

  it('each row names its kind and plays itself with two seconds around it; without playback Play says why', async () => {
    const fake = fakePlayback();
    mount({ findings: FOUR, playback: fake });
    await screen.findByRole('button', { name: /^Gaps 3/ });
    const play = screen.getByRole('button', { name: 'Play 00:00:10.000 with 2 s before and after' });
    expect(play.closest('tr')!.textContent).toContain('gap');
    fireEvent.click(play);
    expect(fake.played).toEqual([[8, 14.4]]);
    cleanup();
    mount({ findings: FOUR });
    await screen.findByRole('button', { name: /^Gaps 3/ });
    expect(screen.getByRole('button', { name: 'Play 00:00:10.000 with 2 s before and after' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('Preview plays the first three selected with two seconds around each', async () => {
    const fake = fakePlayback();
    mount({ findings: FOUR, playback: fake });
    await screen.findByRole('button', { name: /^Gaps 3/ });
    fireEvent.click(screen.getByRole('button', { name: 'Heavy' }));
    await screen.findByRole('button', { name: 'Apply to 4 selected' });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(fake.played).toEqual([[8, 14.4]]);
    expect(screen.getByText('Playing the first 3 of 4 selected, with 2 s before and after.')).toBeTruthy();
    fake.finish();
    expect(fake.played).toEqual([
      [8, 14.4],
      [28, 32.8],
    ]);
    fake.finish();
    expect(fake.played).toEqual([
      [8, 14.4],
      [28, 32.8],
      [48, 55],
    ]);
    fake.finish();
    expect(fake.played).toHaveLength(3);
    expect(screen.queryByText(/^Playing the first/)).toBeNull();
    expect(screen.getByRole('region', { name: 'Preview' })).toBeTruthy();
    expect(trim).not.toHaveBeenCalled();
  });

  it('leaves out what is skipped, and starts no earlier than zero', async () => {
    const fake = fakePlayback();
    mount({ findings: [finding({ id: 'a', start: 1, end: 4, cls: 'silence' }), ...FINDINGS], playback: fake });
    await screen.findByRole('button', { name: /^Gaps 3/ });
    fireEvent.click(screen.getByRole('checkbox', { name: '00:00:10.000' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(fake.played).toEqual([[0, 6]]);
    fake.finish();
    expect(fake.played[1]).toEqual([48, 55]);
  });

  it('Stop and Escape stop the preview, and no playback says why', async () => {
    const fake = fakePlayback();
    mount({ findings: FOUR, playback: fake });
    await screen.findByRole('button', { name: /^Gaps 3/ });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop preview' }));
    expect(fake.stop).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/^Playing the first/)).toBeNull();
    fake.finish();
    expect(fake.played).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Stop preview' }), { key: 'Escape' });
    expect(fake.stop).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Preview' })).toBeTruthy();
    cleanup();

    mount({ findings: FOUR });
    await screen.findByRole('button', { name: /^Gaps 3/ });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByRole('region', { name: 'Preview' })).toBeTruthy();
    expect(screen.getByText('Nothing can play here: this page has no playback.')).toBeTruthy();
  });
});

describe('the drawer section', () => {
  it('registers in the Clean up tab and removes itself', () => {
    const off = registerCleanupSection({ journal: createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' }) });
    const doc = { paras: [], counts: { extra: 0, miss: 0, mis: 0, low: 0 } } as never;
    expect(drawSections('cleanup', { doc, chapterId: '5' }).map((d) => d.section.label)).toContain('Clean up findings');
    expect(drawSections('effects', { doc, chapterId: '5' })).toEqual([]);
    off();
    expect(drawSections('cleanup', { doc, chapterId: '5' })).toEqual([]);
  });
});

// #4564: a gap the records would refuse is not sent to the DAW, and the sentence says which gap, after any already trimmed.
describe('a gap the cut records refuse', () => {
  const rows = [
    { key: 'a', itemGuid: 'i', sec: 1, end: 3, dur: 2 },
    { key: 'b', itemGuid: 'i', sec: 5, end: 7, dur: 2 },
  ] as never;
  const refused = 'This gap was not trimmed: the audio overlaps a cut made earlier. Undo that one first.';
  const no: DawResult = { ok: false, changed: false, message: refused, undoSteps: 0, refused };
  const done: DawResult = { ok: true, changed: true, message: '', undoSteps: 1 };

  it.each([
    ['the first', 0],
    ['a later one', 1],
  ])('%s: no DAW call for it', async (_name, at) => {
    let asked = 0;
    const sent = vi.fn(async () => done);
    const deps: CleanupDeps = { checkTrim: async () => (asked++ === at ? no : null), trim: sent, record: async () => undefined };
    const result = await applyCleanupCommand('gaps', rows, { gaps: { above: 1, leave: 0.5 } } as never, 'c', deps, 'REAPER').run();
    expect(sent).toHaveBeenCalledTimes(at);
    expect(result).toMatchObject(at ? { ok: true, value: { applied: ['b'], refused } } : { ok: false, refusal: { reason: refused } });
  });
});
