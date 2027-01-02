// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { PassageMark } from '../../../api/contracts/passageMap';
import type { PassageTake, WorkspaceAlignmentResult, WorkspaceTakesResult } from '../../../api/contracts/workspace';
import { createMockApi } from '../../../api/mockApi';
import { mapPassages } from '../../../api/passageMapSpans';
import { overlay } from '../../../overlay/overlayService';
import { PortOverrides } from '../../../ports/usePort';
import { useLines } from './useLines';

// Three lines the alignment heard none of: the chapter was recorded in the Booth, so its passage map is all Editing has.
const PARAS = [
  { id: 'p1', text: 'one two three four' },
  { id: 'p2', text: 'five six seven eight' },
  { id: 'p3', text: 'nine ten eleven twelve' },
];

function unheard(): WorkspaceAlignmentResult {
  let i = 0;
  const tokens = PARAS.flatMap((p) => p.text.split(' ').map((text, w) => ({ i: i++, p: p.id, w, text, status: 'skip' as const })));
  return { chapterId: 'c1', state: 'current', reasons: [], needsAlignAgain: false, extras: [], items: [], paragraphs: PARAS, tokens };
}

const mark = (
  id: string,
  kind: PassageMark['kind'],
  pid: string,
  word: number,
  sec: number,
  take: string,
  prev?: { pid: string; word: number },
): PassageMark => ({
  id,
  run: 'c1.1',
  chapterId: 'c1',
  pid,
  word,
  sec,
  kind,
  ...(prev ? { prev } : {}),
  itemGuid: '{ITEM}',
  takeGuid: take,
  stale: false,
});

// Take 1 reads p1 whole and the first word of p2, then the narrator rolls back to the start of p2 and take 2 reads it to the end.
const ROLLED_BACK = [
  mark('c1.1.0', 'start', 'p1', 0, 0, '{T1}'),
  mark('c1.1.1', 'roll', 'p2', 0, 12, '{T2}', { pid: 'p2', word: 1 }),
  mark('c1.1.2', 'stop', 'p2', 4, 20, '{T2}', { pid: 'p2', word: 4 }),
];

const candidate = (take: string): PassageTake => ({
  id: `take:{ITEM}:${take}`,
  source: 'item_take',
  action: 'make_active',
  label: take,
  detail: '',
  active: take === '{T2}',
  itemGuid: '{ITEM}',
  takeGuid: take,
  sourceFile: 'c1.wav',
  sourceStart: 0,
  sourceLength: 8,
  usable: true,
});

function setup(marks: PassageMark[] | Error, candidates: PassageTake[] = [candidate('{T1}'), candidate('{T2}')]) {
  const asked: number[][] = [];
  const workspaceTakes = vi.fn(async (chapterId: string, firstToken: number, lastToken: number): Promise<WorkspaceTakesResult> => {
    asked.push([firstToken, lastToken]);
    return {
      chapterId,
      firstToken,
      lastToken,
      firstParagraph: 1,
      lastParagraph: 1,
      words: lastToken - firstToken + 1,
      passageId: 'passage-p2',
      itemGuid: '{ITEM}',
      candidates,
    };
  });
  const passageMapList = vi.fn(async () => {
    if (marks instanceof Error) throw marks;
    return marks;
  });
  const api = createMockApi({ workspaceTakes, passageMapList });
  const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
  const ws = unheard();
  return { asked, workspaceTakes, passageMapList, ...renderHook(() => useLines('c1', ws), { wrapper }) };
}

describe('useLines reads the Booth’s passage map', () => {
  it('a paragraph covered by two takes and a roll back come from the marks', async () => {
    expect([...mapPassages(ROLLED_BACK, PARAS)]).toEqual(['p2']);
    const { result, asked, passageMapList } = setup(ROLLED_BACK);
    await waitFor(() => expect(result.current.byId.size).toBe(1));
    expect(passageMapList).toHaveBeenCalledWith('c1');
    // Only p2 is asked: p1 was read by one take and p3 by none, and the alignment heard nothing.
    expect(asked).toEqual([[4, 7]]);
    const line = result.current.byId.get('p2')!;
    expect(line.takes.map((t) => t.id)).toEqual(['take:{ITEM}:{T1}', 'take:{ITEM}:{T2}']);
    expect(result.current.passageIds.get('passage-p2')).toBe('p2');
  });

  it('a stale mark, or a map that cannot be read, works out no passage', async () => {
    expect(mapPassages([ROLLED_BACK[0], { ...ROLLED_BACK[1], stale: true, staleReason: 'word_out_of_range' }, ROLLED_BACK[2]], PARAS).size).toBe(0);
    for (const marks of [[], new Error('your passage map file could not be read')]) {
      const { result, workspaceTakes, passageMapList } = setup(marks);
      await waitFor(() => expect(passageMapList).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(workspaceTakes).not.toHaveBeenCalled();
      expect(result.current.byId.size).toBe(0);
    }
  });
});

describe('useLines while the chapter is read again (#4110)', () => {
  it('places a retake after the last audio where it starts, not where its item does', async () => {
    const retake: PassageTake = { ...candidate('{T2}'), source: 'after_audio', action: 'none', useReason: 'Not yet.', at: 842 };
    const { result } = setup(ROLLED_BACK, [candidate('{T1}'), retake]);
    await waitFor(() => expect(result.current.byId.size).toBe(1));
    expect(result.current.byId.get('p2')!.takes[1]).toMatchObject({ start: 842, useReason: 'Not yet.' });
  });

  it('keeps the lines it has until the new read answers, so open takes and a running comparison stay', async () => {
    const { workspaceTakes } = setup(ROLLED_BACK);
    const api = createMockApi({ workspaceTakes, passageMapList: async () => ROLLED_BACK });
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const hook = renderHook(({ chapter, ws }) => useLines(chapter, ws), { wrapper, initialProps: { chapter: 'c1', ws: unheard() } });
    await waitFor(() => expect(hook.result.current.byId.size).toBe(1));
    workspaceTakes.mockImplementation(() => new Promise(() => undefined));
    hook.rerender({ chapter: 'c1', ws: unheard() });
    expect(hook.result.current.byId.size).toBe(1);
    // Another chapter shows none of this one's lines.
    hook.rerender({ chapter: 'c2', ws: unheard() });
    expect(hook.result.current.byId.size).toBe(0);
  });
});

// Issue #4045: takes, or measurements, that could not be read are not the same as none, so each says so and can be read again.
describe('useLines and a read that fails', () => {
  const errors = (toast: { mock: { calls: unknown[][] } }, text: string) => toast.mock.calls.filter((call) => call[0] === text);
  /** The app's own two reads again (2 s, then 10 s), after which a failure is said. */
  const readTwiceMore = async () => {
    for (const wait of [2000, 10_000]) await act(() => vi.advanceTimersByTimeAsync(wait));
  };

  it('says the takes, and then their measurements, could not be read with no button, after reading each again itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const toast = vi.spyOn(overlay, 'toast');
    let takesFail = true;
    let measureFail = true;
    const api = createMockApi({
      workspaceTakes: async (chapterId: string, firstToken: number, lastToken: number) => {
        if (takesFail) throw new Error('the file is locked');
        return {
          chapterId,
          firstToken,
          lastToken,
          firstParagraph: 1,
          lastParagraph: 1,
          words: 4,
          passageId: '',
          itemGuid: '{ITEM}',
          candidates: [candidate('{T1}')],
        };
      },
      passageMapList: async () => ROLLED_BACK,
    });
    const takes = {
      evidence: vi.fn(async () => {
        if (measureFail) throw new Error('the meter did not answer');
        return { takes: [] };
      }),
    };
    const ws = unheard();
    const { result } = renderHook(() => useLines('c1', ws), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ApiProvider api={api}>
          <PortOverrides clients={{ takes: takes as never }}>{children}</PortOverrides>
        </ApiProvider>
      ),
    });
    const unread = 'The takes could not be read. The app keeps trying. Reason: the file is locked';
    await act(() => vi.advanceTimersByTimeAsync(100));
    await readTwiceMore();
    expect(errors(toast, unread)[0]![1]).not.toHaveProperty('action');
    takesFail = false;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    await waitFor(() => expect(result.current.byId.size).toBe(1));

    act(() => void result.current.measure('p2'));
    const unmeasured = 'The measurements of the takes could not be read. The app keeps trying. Reason: the meter did not answer';
    await act(async () => {});
    await readTwiceMore();
    expect(errors(toast, unmeasured)[0]![1]).not.toHaveProperty('action');
    measureFail = false;
    const measured = takes.evidence.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(takes.evidence.mock.calls.length).toBe(measured + 1);
    vi.useRealTimers();
    toast.mockRestore();
  });
});

describe('useLines and a measurement whose line has gone', () => {
  it('drops the failure, so nothing is said about it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const toast = vi.spyOn(overlay, 'toast');
    let gone = false;
    const api = createMockApi({
      workspaceTakes: async (chapterId: string, firstToken: number, lastToken: number) => ({
        chapterId,
        firstToken,
        lastToken,
        firstParagraph: 1,
        lastParagraph: 1,
        words: 4,
        passageId: '',
        itemGuid: '{ITEM}',
        candidates: gone ? [] : [candidate('{T1}')],
      }),
      passageMapList: async () => ROLLED_BACK,
    });
    const evidence = vi.fn(async () => {
      throw new Error('the meter did not answer');
    });
    const ws = unheard();
    const { result } = renderHook(() => useLines('c1', ws), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ApiProvider api={api}>
          <PortOverrides clients={{ takes: { evidence } as never }}>{children}</PortOverrides>
        </ApiProvider>
      ),
    });
    await waitFor(() => expect(result.current.byId.size).toBe(1));
    await act(() => result.current.measure('p2'));
    gone = true;
    await act(async () => result.current.reread());
    await waitFor(() => expect(result.current.byId.size).toBe(0));
    for (const wait of [2000, 10_000, 60_000]) await act(() => vi.advanceTimersByTimeAsync(wait));
    expect(toast.mock.calls.filter(([text]) => String(text).startsWith('The measurements'))).toHaveLength(0);
    expect(evidence).toHaveBeenCalledTimes(1);
    toast.mockRestore();
    vi.useRealTimers();
  });
});

describe('useLines while a failed read is asked again (#4963)', () => {
  it('takes a hushed failure down until the read answers, then says it once more if it still fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const toast = vi.spyOn(overlay, 'toast');
    let held: (() => void)[] = [];
    let hold = false;
    const api = createMockApi({
      workspaceTakes: async () => {
        if (hold) await new Promise<void>((done) => held.push(done));
        throw new Error('the file is locked');
      },
      passageMapList: async () => ROLLED_BACK,
    });
    const ws = unheard();
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const { result } = renderHook(() => useLines('c1', ws), { wrapper });
    const said = () => overlay.getSnapshot().toasts.filter((one) => one.text.startsWith('The takes could not be read.'));
    await act(() => vi.advanceTimersByTimeAsync(100));
    for (const wait of [2000, 10_000]) await act(() => vi.advanceTimersByTimeAsync(wait));
    expect(said()).toHaveLength(1);
    hold = true;
    act(() => result.current.sayUnread());
    await waitFor(() => expect(held).toHaveLength(1));

    act(() => result.current.hushUnread());
    expect(said()).toHaveLength(0);

    await act(async () => held.splice(0).forEach((done) => done()));
    await waitFor(() => expect(said()).toHaveLength(1));
    held = [];
    toast.mockRestore();
    vi.useRealTimers();
  });
});
