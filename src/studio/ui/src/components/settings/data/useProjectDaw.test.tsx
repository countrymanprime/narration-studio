// @vitest-environment jsdom
// The one reader of "which tool does this project record with" behind the header chip and Settings' sentences: each signal that can change the answer
// re-reads on its own, the newest answer wins, the host's answer to an accepted choice is kept when the read after it fails, and the report's tool
// stands in only until a read has succeeded and when no project is open.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { DawChoice } from '../../../api/contracts/daw';
import type { ProjectAttachState } from '../../../api/contracts/system';
import { createMockApi } from '../../../api/mockApi';
import { engineChanged, engineChangeStarted } from './engineSignal';
import { useProjectDaw } from './useProjectDaw';

afterEach(cleanup);

type Reading = { daw: string; hasProject?: boolean } | Error | Promise<{ daw: string; hasProject?: boolean }>;

function setup(first: Reading) {
  const base = createMockApi();
  const attach = new Set<(state: ProjectAttachState) => void>();
  let next: Reading = first;
  let reads = 0;
  const api = createMockApi({
    dawChoice: async (): Promise<DawChoice> => {
      reads += 1;
      const now = await next;
      if (now instanceof Error) throw now;
      return { ...(await base.dawChoice()), daw: now.daw as DawChoice['daw'], hasProject: now.hasProject ?? true };
    },
    subscribeProjectAttach: (listener) => (attach.add(listener), () => void attach.delete(listener)),
  });
  const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
  const hook = renderHook(() => useProjectDaw('Fallback'), { wrapper });
  return {
    hook,
    api,
    reads: () => reads,
    answer: (reading: Reading) => (next = reading),
    attach: () => act(async () => void [...attach].forEach((listener) => listener({ attached: true }))),
    accepted: (daw: string): DawChoice => ({ ...({} as DawChoice), daw: daw as DawChoice['daw'], hasProject: true }),
    base,
  };
}

describe('useProjectDaw', () => {
  it("stands in with the fallback until a read has succeeded, then names the project's tool", async () => {
    const t = setup({ daw: 'Audacity' });
    expect(t.hook.result.current).toBe('Fallback');
    await waitFor(() => expect(t.hook.result.current).toBe('Audacity'));
  });

  it('uses the fallback with no project open and when the very first read fails', async () => {
    const none = setup({ daw: 'Audacity', hasProject: false });
    await waitFor(() => expect(none.reads()).toBeGreaterThan(0));
    expect(none.hook.result.current).toBe('Fallback');
    cleanup();
    const failing = setup(new Error('no answer'));
    await waitFor(() => expect(failing.reads()).toBeGreaterThan(0));
    expect(failing.hook.result.current).toBe('Fallback');
  });

  it('reads again on a project attach alone', async () => {
    const t = setup({ daw: 'REAPER' });
    await waitFor(() => expect(t.hook.result.current).toBe('REAPER'));
    t.answer({ daw: 'Audacity' });
    await t.attach();
    await waitFor(() => expect(t.hook.result.current).toBe('Audacity'));
  });

  it('reads again on a Record-with change alone', async () => {
    const t = setup({ daw: 'REAPER' });
    await waitFor(() => expect(t.hook.result.current).toBe('REAPER'));
    t.answer({ daw: 'Built-in' });
    await act(async () => engineChanged());
    await waitFor(() => expect(t.hook.result.current).toBe('Built-in'));
  });

  it("keeps the last answer when a later read fails, and the host's answer to an accepted choice when the read after it fails", async () => {
    const t = setup({ daw: 'REAPER' });
    await waitFor(() => expect(t.hook.result.current).toBe('REAPER'));
    t.answer(new Error('no answer'));
    await act(async () => engineChanged());
    expect(t.hook.result.current).toBe('REAPER');
    // The narrator chose Audacity and the host accepted it; the read that follows fails: the chip does not go back to REAPER.
    await act(async () => engineChanged(t.accepted('Audacity')));
    expect(t.hook.result.current).toBe('Audacity');
    await waitFor(() => expect(t.reads()).toBeGreaterThan(3));
    expect(t.hook.result.current).toBe('Audacity');
  });

  it("ignores a read still on its way when the host's answer to an accepted choice arrives", async () => {
    const t = setup({ daw: 'REAPER' });
    await waitFor(() => expect(t.hook.result.current).toBe('REAPER'));
    let releaseOld: (value: { daw: string }) => void = () => {};
    t.answer(new Promise((resolve) => (releaseOld = resolve)));
    await act(async () => engineChanged());
    // The narrator chose Audacity before that read answered: its late answer (REAPER) must not undo the accepted choice.
    t.answer(new Error('no answer'));
    await act(async () => engineChanged(t.accepted('Audacity')));
    expect(t.hook.result.current).toBe('Audacity');
    await act(async () => releaseOld({ daw: 'REAPER' }));
    expect(t.hook.result.current).toBe('Audacity');
  });

  it("a project attach forgets the previous project's choice until a read has succeeded", async () => {
    const t = setup({ daw: 'REAPER' });
    await waitFor(() => expect(t.hook.result.current).toBe('REAPER'));
    // The next project's read fails: the previous project's tool is not kept for it, the fallback (the capability report) stands in.
    t.answer(new Error('no answer'));
    await t.attach();
    await waitFor(() => expect(t.hook.result.current).toBe('Fallback'));
    // A later read that succeeds names the new project's tool.
    t.answer({ daw: 'Audacity' });
    await act(async () => engineChanged());
    await waitFor(() => expect(t.hook.result.current).toBe('Audacity'));
  });

  it('an accepted choice that answers after a project attach is not adopted for the new project', async () => {
    const t = setup({ daw: 'REAPER' });
    await waitFor(() => expect(t.hook.result.current).toBe('REAPER'));
    // A slow "Record with" save is on its way for the project that was open; another project is attached before the host answers.
    const announce = engineChangeStarted();
    t.answer({ daw: 'REAPER' });
    await t.attach();
    await waitFor(() => expect(t.hook.result.current).toBe('REAPER'));
    // The read the announcement causes fails, so only what was adopted could show.
    t.answer(new Error('no answer'));
    await act(async () => announce(t.accepted('Audacity')));
    // The old project's answer is only a reason to read again: the new project records with REAPER.
    await waitFor(() => expect(t.reads()).toBeGreaterThan(2));
    expect(t.hook.result.current).toBe('REAPER');
  });

  it('a reader mounted after the last one left starts from nothing, not from what that one held', async () => {
    const t = setup({ daw: 'REAPER' });
    await waitFor(() => expect(t.hook.result.current).toBe('REAPER'));
    t.hook.unmount();
    t.answer(new Promise(() => {}));
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={t.api}>{children}</ApiProvider>;
    const again = renderHook(() => useProjectDaw('Fallback'), { wrapper });
    expect(again.result.current).toBe('Fallback');
  });

  it('forgets everything when the last reader leaves, and drops a read still on its way after that', async () => {
    const t = setup({ daw: 'REAPER' });
    await waitFor(() => expect(t.hook.result.current).toBe('REAPER'));
    // A read is on its way when the last reader unmounts.
    let releaseOld: (value: { daw: string }) => void = () => {};
    t.answer(new Promise((resolve) => (releaseOld = resolve)));
    await t.attach();
    t.hook.unmount();
    // The project changes while nothing listens, and the old read answers after the reader has gone.
    await act(async () => releaseOld({ daw: 'REAPER' }));
    // A reader mounted later starts from nothing: the fallback, not what the last reader held, and the dropped read does not reach it.
    t.answer(new Promise(() => {}));
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={t.api}>{children}</ApiProvider>;
    const again = renderHook(() => useProjectDaw('Fallback'), { wrapper });
    expect(again.result.current).toBe('Fallback');
    await act(async () => engineChanged());
    expect(again.result.current).toBe('Fallback');
  });

  it('holds the answer once: a second reader mounted later sees the first reader’s answer, not a read of its own that failed', async () => {
    const t = setup({ daw: 'Audacity' });
    await waitFor(() => expect(t.hook.result.current).toBe('Audacity'));
    t.answer(new Error('no answer'));
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={t.api}>{children}</ApiProvider>;
    const second = renderHook(() => useProjectDaw('Fallback'), { wrapper });
    await waitFor(() => expect(second.result.current).toBe('Audacity'));
    expect(t.hook.result.current).toBe('Audacity');
  });

  it('ignores an older read that answers after a newer one, however late', async () => {
    const t = setup({ daw: 'REAPER' });
    await waitFor(() => expect(t.hook.result.current).toBe('REAPER'));
    let releaseOld: (value: { daw: string }) => void = () => {};
    t.answer(new Promise((resolve) => (releaseOld = resolve)));
    await t.attach();
    // A newer read answers first with the new project's tool; the older one then answers with the previous project's.
    t.answer({ daw: 'Audacity' });
    await t.attach();
    await waitFor(() => expect(t.hook.result.current).toBe('Audacity'));
    await act(async () => releaseOld({ daw: 'REAPER' }));
    expect(t.hook.result.current).toBe('Audacity');
  });
});
