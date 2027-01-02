// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { useResumeLocate } from './useResumeLocate';

// #5046: the app looks again by itself, so the failure has to stay said until it answers: the line's Retry keeps its place.
describe('a lookup of where you stopped, made again', () => {
  it('keeps its failure until it answers', async () => {
    let refuse = () => {};
    const api = createMockApi({
      teleprompterLocate: () => new Promise<never>((_, reject) => (refuse = () => reject(new Error('locked')))),
    });
    const { result } = renderHook(() => useResumeLocate('c1', 'tiny'), {
      wrapper: ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>,
    });
    await act(async () => refuse());
    expect(result.current.state.kind).toBe('failed');
    act(() => void result.current.retry());
    expect(result.current.state.kind).toBe('failed');
  });
});
