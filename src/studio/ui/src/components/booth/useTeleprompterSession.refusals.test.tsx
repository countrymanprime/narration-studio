// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import type { NarrationApi } from '../../types';
import { useTeleprompterSession } from './useTeleprompterSession';

// #4045: a failure is said by a message raised when the session's `error` changes, and by a Record press's own message.

function setup(over: Partial<NarrationApi>) {
  const api = createMockApi(over);
  const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
  const seen: string[] = [];
  const hook = renderHook(
    () => {
      const session = useTeleprompterSession({ chapterId: 'c-0001', chapter: undefined, migrateLegacyDevice: false });
      if (seen.at(-1) !== session.error) seen.push(session.error);
      return session;
    },
    { wrapper },
  );
  return { hook, seen };
}

describe('a refused call', () => {
  // Refused a moment later, as a host call is.
  const refuse = () => new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('no session is running'))));

  it.each(['pause', 'seek'] as const)('a second refused %s with the same words is news again', async (call) => {
    const { hook, seen } = setup({ teleprompterPause: refuse, teleprompterSeek: refuse });
    const press = () => (call === 'pause' ? hook.result.current.pause(true) : hook.result.current.seek(3));
    await act(async () => press());
    await waitFor(() => expect(hook.result.current.error).toBe('no session is running'));
    seen.length = 0;
    await act(async () => press());
    await waitFor(() => expect(seen).toEqual(['', 'no session is running']));
  });

  it('a start a Record press asked for is marked as that press’s to say, until a start is taken', async () => {
    const teleprompterStart = vi.fn(refuse);
    const { hook } = setup({ teleprompterStart: teleprompterStart as never });
    await act(async () => void (await hook.result.current.start({ forRecord: true })));
    expect(hook.result.current.recordAsked).toBe(true);
    await act(async () => void (await hook.result.current.start()));
    expect(hook.result.current.recordAsked).toBe(false);
    teleprompterStart.mockImplementationOnce(async () => ({ status: 'started' }) as never);
    await act(async () => void (await hook.result.current.start({ forRecord: true })));
    expect(hook.result.current.recordAsked).toBe(false);
  });
});

// #5046: the app reads a failed text again by itself, so the failure has to stay said until a read answers: the page's Retry keeps its place.
describe('a chapter text read again', () => {
  it('keeps its failure until the new read answers', async () => {
    let answer: (fails: boolean) => void = () => {};
    const real = createMockApi();
    const { hook } = setup({
      manuscriptParagraphs: (id: string) =>
        new Promise((resolve, reject) => (answer = (fails) => (fails ? reject(new Error('locked')) : void real.manuscriptParagraphs(id).then(resolve)))),
    });
    await act(async () => answer(true));
    expect(hook.result.current.textError).toBe('locked');
    act(() => void hook.result.current.retryText());
    expect(hook.result.current.textError).toBe('locked');
    await act(async () => answer(false));
    await waitFor(() => expect(hook.result.current.textError).toBeUndefined());
    expect(hook.result.current.error).toBe('');
  });
});
