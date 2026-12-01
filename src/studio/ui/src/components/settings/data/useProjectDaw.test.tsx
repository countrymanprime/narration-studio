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
import { currentProjectEpoch, engineChanged, engineChangeStarted } from './engineSignal';
import { useLinkDawFile } from '../../connection/linkDawFile';
import { noteProjectLinked, useProjectDaw, useProjectDawChoiceState } from './useProjectDaw';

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

  it('an older read that fails after a newer one succeeded sets no error', async () => {
    const base = createMockApi();
    const calls: Array<{ resolve: (value: DawChoice) => void; reject: (reason: Error) => void }> = [];
    const api = createMockApi({ dawChoice: () => new Promise<DawChoice>((resolve, reject) => calls.push({ resolve, reject })) });
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const hook = renderHook(() => useProjectDawChoiceState(), { wrapper });
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    const first = calls.length;
    await act(async () => engineChanged());
    await waitFor(() => expect(calls.length).toBeGreaterThan(first));
    const choice = { ...(await base.dawChoice()), daw: 'REAPER' as const, hasProject: true };
    // The read made before the change fails after the one the change made has answered.
    await act(async () => calls[calls.length - 1]!.resolve(choice));
    await act(async () => calls[0]!.reject(new Error('late failure')));
    expect(hook.result.current.choice?.daw).toBe('REAPER');
    expect(hook.result.current.error).toBeUndefined();
  });

  describe('noteProjectLinked', () => {
    const notLinked = async (api: ReturnType<typeof createMockApi>): Promise<DawChoice> => ({
      ...(await api.dawChoice()),
      daw: 'REAPER',
      hasProject: true,
      state: 'not_linked',
      linkedFile: null,
      foundFiles: ['Alice.rpp'],
      reachable: false,
    });

    it('holds the file the host linked, not the first found file, while the read after it fails', async () => {
      const base = createMockApi();
      let failing = false;
      const api = createMockApi({
        dawChoice: async () => {
          if (failing) throw new Error('no answer');
          return notLinked(base);
        },
      });
      const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
      const hook = renderHook(() => useProjectDawChoiceState(), { wrapper });
      await waitFor(() => expect(hook.result.current.choice?.state).toBe('not_linked'));
      failing = true;
      await act(async () => noteProjectLinked(api, currentProjectEpoch(), 'C:/Elsewhere/Elsewhere.rpp'));
      await waitFor(() => expect(hook.result.current.choice?.state).toBe('linked'));
      expect(hook.result.current.choice?.linkedFile).toBe('Elsewhere.rpp');
      // No path from the host: the state moves on and no file is named.
      failing = false;
      await act(async () => engineChanged());
      await waitFor(() => expect(hook.result.current.choice?.state).toBe('not_linked'));
      failing = true;
      await act(async () => noteProjectLinked(api, currentProjectEpoch()));
      await waitFor(() => expect(hook.result.current.choice?.state).toBe('linked'));
      expect(hook.result.current.choice?.linkedFile).toBeNull();
    });

    it('asks the host again after the link, and a reachable project becomes connected, not "linked"', async () => {
      const base = createMockApi();
      let reads = 0;
      let failing = false;
      const api = createMockApi({
        dawChoice: async () => {
          reads += 1;
          if (failing) throw new Error('no answer');
          return { ...(await notLinked(base)), reachable: true };
        },
      });
      const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
      const hook = renderHook(() => useProjectDawChoiceState(), { wrapper });
      await waitFor(() => expect(hook.result.current.choice?.state).toBe('not_linked'));
      const before = reads;
      failing = true;
      await act(async () => noteProjectLinked(api, currentProjectEpoch(), 'Alice.rpp'));
      // The holder reads on its own after the link, not only when a dialog asks again; with that read failing, what the link told it stays, and for a reachable project that is `connected`.
      expect(reads).toBeGreaterThan(before);
      expect(hook.result.current.choice?.state).toBe('connected');
    });

    it('on a choice already linked to A.rpp holds the newly linked file while the read after it fails', async () => {
      const base = createMockApi();
      let failing = false;
      const api = createMockApi({
        dawChoice: async () => {
          if (failing) throw new Error('no answer');
          return { ...(await notLinked(base)), state: 'linked' as const, linkedFile: 'A.rpp' };
        },
      });
      const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
      const hook = renderHook(() => useProjectDawChoiceState(), { wrapper });
      await waitFor(() => expect(hook.result.current.choice?.linkedFile).toBe('A.rpp'));
      failing = true;
      await act(async () => noteProjectLinked(api, currentProjectEpoch(), 'C:/Elsewhere/B.rpp'));
      expect(hook.result.current.choice?.linkedFile).toBe('B.rpp');
      expect(hook.result.current.choice?.state).toBe('linked');
    });

    it('does nothing when no screen is listening, and the next reader starts from nothing', async () => {
      const base = createMockApi();
      let reads = 0;
      const api = createMockApi({
        dawChoice: async () => {
          reads += 1;
          return notLinked(base);
        },
      });
      const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
      const first = renderHook(() => useProjectDawChoiceState(), { wrapper });
      await waitFor(() => expect(first.result.current.choice).toBeDefined());
      first.unmount();
      const before = reads;
      await act(async () => noteProjectLinked(api, currentProjectEpoch(), 'Alice.rpp'));
      expect(reads).toBe(before);
      const second = renderHook(() => useProjectDawChoiceState(), { wrapper });
      expect(second.result.current.choice).toBeUndefined();
    });

    it('a link that answers after the attached project’s own read has answered does not overwrite it', async () => {
      const base = createMockApi();
      const reads: Array<(choice: DawChoice) => void> = [];
      const attach = new Set<(state: ProjectAttachState) => void>();
      const api = createMockApi({
        dawChoice: () => new Promise<DawChoice>((resolve) => reads.push(resolve)),
        subscribeProjectAttach: (listener) => (attach.add(listener), () => void attach.delete(listener)),
      });
      const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
      const hook = renderHook(() => useProjectDawChoiceState(), { wrapper });
      await waitFor(() => expect(reads.length).toBeGreaterThan(0));
      const began = currentProjectEpoch();
      await act(async () => void [...attach].forEach((listener) => listener({ attached: true })));
      // The attached project's own read answers: not linked.
      await act(async () => reads[reads.length - 1]!(await notLinked(base)));
      await waitFor(() => expect(hook.result.current.choice?.state).toBe('not_linked'));
      const before = reads.length;
      await act(async () => noteProjectLinked(api, began, 'Alice.rpp'));
      // The old project's link is not held for it: still not linked, no file named; the holder asked again.
      expect(hook.result.current.choice?.state).toBe('not_linked');
      expect(hook.result.current.choice?.linkedFile).toBeNull();
      expect(reads.length).toBeGreaterThan(before);
    });

    it('names the file by its base name for a Windows path as well', async () => {
      const base = createMockApi();
      let failing = false;
      const api = createMockApi({
        dawChoice: async () => {
          if (failing) throw new Error('no answer');
          return notLinked(base);
        },
      });
      const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
      const hook = renderHook(() => useProjectDawChoiceState(), { wrapper });
      await waitFor(() => expect(hook.result.current.choice?.state).toBe('not_linked'));
      failing = true;
      await act(async () => noteProjectLinked(api, currentProjectEpoch(), 'C:\\Projects\\Alice\\Elsewhere.rpp'));
      expect(hook.result.current.choice?.linkedFile).toBe('Elsewhere.rpp');
    });

    // The dialog's own link action (no shell around it), with what the host answers: the epoch is taken when the link begins and the host's file name is kept.
    describe('through the link action', () => {
      const setup = () => {
        const base = createMockApi();
        const read = { failing: false };
        const picker: { release: () => void } = { release: () => {} };
        const attach = new Set<(state: ProjectAttachState) => void>();
        const api = createMockApi({
          dawChoice: async () => {
            if (read.failing) throw new Error('no answer');
            return notLinked(base);
          },
          linkDawFile: () =>
            new Promise(
              (resolve) => (picker.release = () => resolve({ selected: true, linked: true, message: '', path: 'C:\\Projects\\Alice\\Elsewhere.rpp' })),
            ),
          subscribeProjectAttach: (listener) => (attach.add(listener), () => void attach.delete(listener)),
        });
        const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
        const hook = renderHook(() => ({ link: useLinkDawFile(), holder: useProjectDawChoiceState() }), { wrapper });
        return { read, picker, attach, hook };
      };

      it('keeps the base name of the file the host linked, with the reads after it failing', async () => {
        const t = setup();
        await waitFor(() => expect(t.hook.result.current.holder.choice?.state).toBe('not_linked'));
        let done: Promise<unknown> = Promise.resolve();
        act(() => {
          done = t.hook.result.current.link();
        });
        t.read.failing = true;
        await act(async () => {
          t.picker.release();
          await done;
        });
        expect(t.hook.result.current.holder.choice?.linkedFile).toBe('Elsewhere.rpp');
      });

      it('takes the epoch when the link begins, so a project attached while the picker is open is not marked', async () => {
        const t = setup();
        await waitFor(() => expect(t.hook.result.current.holder.choice?.state).toBe('not_linked'));
        let done: Promise<unknown> = Promise.resolve();
        act(() => {
          done = t.hook.result.current.link();
        });
        await act(async () => void [...t.attach].forEach((listener) => listener({ attached: true })));
        await waitFor(() => expect(t.hook.result.current.holder.choice?.state).toBe('not_linked'));
        t.read.failing = true;
        await act(async () => {
          t.picker.release();
          await done;
        });
        expect(t.hook.result.current.holder.choice?.state).toBe('not_linked');
        expect(t.hook.result.current.holder.choice?.linkedFile).toBeNull();
      });
    });

    it('a link that answers after a project attach makes the holder read again for the attached project, and guesses nothing for it', async () => {
      const base = createMockApi();
      const reads: Array<(choice: DawChoice) => void> = [];
      const attach = new Set<(state: ProjectAttachState) => void>();
      const api = createMockApi({
        dawChoice: () => new Promise<DawChoice>((resolve) => reads.push(resolve)),
        subscribeProjectAttach: (listener) => (attach.add(listener), () => void attach.delete(listener)),
      });
      const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
      const hook = renderHook(() => useProjectDawChoiceState(), { wrapper });
      await waitFor(() => expect(reads.length).toBeGreaterThan(0));
      await act(async () => reads[reads.length - 1]!(await notLinked(base)));
      await waitFor(() => expect(hook.result.current.choice?.state).toBe('not_linked'));
      // The link is asked for in the first project; another one is attached before the host answers.
      const began = currentProjectEpoch();
      await act(async () => void [...attach].forEach((listener) => listener({ attached: true })));
      const readsAfterAttach = reads.length;
      await act(async () => noteProjectLinked(api, began, 'Alice.rpp'));
      // The host links the project open when its picker closes, so the holder asks again; nothing is marked for the new project in the meantime.
      expect(hook.result.current.choice).toBeUndefined();
      expect(reads.length).toBeGreaterThan(readsAfterAttach);
      await act(async () => reads[reads.length - 1]!({ ...(await notLinked(base)), state: 'not_running', linkedFile: 'Other.rpp' }));
      expect(hook.result.current.choice?.linkedFile).toBe('Other.rpp');
    });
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
