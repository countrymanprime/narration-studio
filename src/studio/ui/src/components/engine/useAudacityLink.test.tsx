// @vitest-environment jsdom
// The Audacity link's reader: the newest answer wins, whichever way an older one ends, so a slow read can never put the previous tool's state over a newer one (#3382 d).
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import type { AudacityLink } from '../../api/contracts/daw';
import { createMockApi } from '../../api/mockApi';
import { engineChanged } from '../settings/data/engineSignal';
import { useAudacityLink } from './useAudacityLink';

afterEach(cleanup);

function setup() {
  const base = createMockApi();
  let next: Promise<AudacityLink> = base.audacityLink();
  const api = createMockApi({ audacityLink: () => next });
  const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
  const hook = renderHook(() => useAudacityLink(), { wrapper });
  const link = async (over: Partial<AudacityLink>): Promise<AudacityLink> => ({ ...(await base.audacityLink()), ...over });
  return { hook, link, answer: (value: Promise<AudacityLink>) => (next = value) };
}

describe('useAudacityLink', () => {
  it('a read that answers after a newer read is ignored', async () => {
    const t = setup();
    await waitFor(() => expect(t.hook.result.current.link).toBeDefined());
    let releaseOld: (value: AudacityLink) => void = () => {};
    t.answer(new Promise((resolve) => (releaseOld = resolve)));
    await act(async () => engineChanged());
    // A newer read answers first (Audacity linked and answering); the older one then answers with the state of the tool before.
    t.answer(t.link({ chosen: true, linked: true, state: 'answering', openProject: 'linked' }));
    await act(async () => engineChanged());
    await waitFor(() => expect(t.hook.result.current.link?.state).toBe('answering'));
    await act(async () => releaseOld(await t.link({ chosen: false, linked: false, state: 'not_running' })));
    expect(t.hook.result.current.link?.state).toBe('answering');
    expect(t.hook.result.current.link?.chosen).toBe(true);
  });

  it('an older read that fails after a newer one answered does not put an error over the answer', async () => {
    const t = setup();
    await waitFor(() => expect(t.hook.result.current.link).toBeDefined());
    let failOld: (reason: Error) => void = () => {};
    t.answer(new Promise((_resolve, reject) => (failOld = reject)));
    await act(async () => engineChanged());
    t.answer(t.link({ chosen: true, state: 'answering' }));
    await act(async () => engineChanged());
    await waitFor(() => expect(t.hook.result.current.link?.state).toBe('answering'));
    await act(async () => failOld(new Error('late failure')));
    expect(t.hook.result.current.error).toBeUndefined();
  });

  it("a project attach forgets the previous project's link, so a re-read that fails leaves no old `chosen` behind", async () => {
    const base = createMockApi();
    const attach = new Set<(state: { attached: boolean }) => void>();
    let failing = false;
    const api = createMockApi({
      audacityLink: async () => {
        if (failing) throw new Error('no answer');
        return { ...(await base.audacityLink()), chosen: true, state: 'answering' as const };
      },
      subscribeProjectAttach: (listener) => (attach.add(listener), () => void attach.delete(listener)),
    });
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const hook = renderHook(() => useAudacityLink(), { wrapper });
    await waitFor(() => expect(hook.result.current.link?.chosen).toBe(true));
    failing = true;
    await act(async () => void [...attach].forEach((listener) => listener({ attached: true })));
    await waitFor(() => expect(hook.result.current.error).toBeDefined());
    expect(hook.result.current.link).toBeUndefined();
  });

  it('an answer adopted from outside (the host’s push, a link) is newer than a read still on its way', async () => {
    const t = setup();
    await waitFor(() => expect(t.hook.result.current.link).toBeDefined());
    let releaseOld: (value: AudacityLink) => void = () => {};
    t.answer(new Promise((resolve) => (releaseOld = resolve)));
    await act(async () => engineChanged());
    await act(async () => t.hook.result.current.adopt(await t.link({ chosen: true, state: 'answering' })));
    await act(async () => releaseOld(await t.link({ chosen: true, state: 'not_running' })));
    expect(t.hook.result.current.link?.state).toBe('answering');
  });
});
