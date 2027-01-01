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
  const act1 = (toast: { mock: { calls: unknown[][] } }, text: string) =>
    act(() => (errors(toast, text)[0]![1] as { action: { onAction: () => void } }).action.onAction());

  it('says the takes, and then their measurements, could not be read, with Retry', async () => {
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
    const unread = 'The takes could not be read: the file is locked';
    await waitFor(() => expect(errors(toast, unread)).toHaveLength(1));
    takesFail = false;
    act1(toast, unread);
    await waitFor(() => expect(result.current.byId.size).toBe(1));

    act(() => result.current.measure('p2'));
    const unmeasured = 'The takes could not be measured: the meter did not answer';
    await waitFor(() => expect(errors(toast, unmeasured)).toHaveLength(1));
    measureFail = false;
    act1(toast, unmeasured);
    await waitFor(() => expect(takes.evidence).toHaveBeenCalledTimes(2));
    toast.mockRestore();
  });
});

describe('useLines while a failed read is asked again (#4963)', () => {
  it('takes a hushed failure down until the read answers, then says it once more if it still fails', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    const dismiss = vi.spyOn(overlay, 'dismissTopic');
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
    const said = () => toast.mock.calls.filter((call) => call[0] === 'The takes could not be read: the file is locked');
    await waitFor(() => expect(said()).toHaveLength(1));
    const topic = (said()[0]![1] as { topic: string }).topic;
    hold = true;
    act(() => (said()[0]![1] as { action: { onAction: () => void } }).action.onAction());
    await waitFor(() => expect(held).toHaveLength(1));
    toast.mockClear();
    dismiss.mockClear();

    act(() => result.current.hushUnread());
    expect(dismiss).toHaveBeenCalledWith(topic);
    expect(said()).toHaveLength(0);

    await act(async () => held.splice(0).forEach((done) => done()));
    await waitFor(() => expect(said()).toHaveLength(1));
    held = [];
    toast.mockRestore();
    dismiss.mockRestore();
  });
});
