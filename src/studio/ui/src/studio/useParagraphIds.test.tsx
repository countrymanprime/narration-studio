// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/ApiContext';
import type { ParagraphIds } from '../api/contracts/manuscript';
import { createMockApi } from '../api/mockApi';
import { MANUSCRIPT_CHANGED } from './slots';
import { StudioProvider, useStoreHandle } from './StudioProvider';
import { useParagraphIds, useReadParagraphIds } from './useParagraphIds';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const idsOf = (id: string): ParagraphIds => ({ c1: [{ id, index: 0 }] });

function mount(manuscriptParagraphIds: () => Promise<ParagraphIds>) {
  const api = createMockApi({ manuscriptParagraphIds });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api}>
      <StudioProvider>{children}</StudioProvider>
    </ApiProvider>
  );
  return renderHook(() => ({ lines: useParagraphIds(), read: useReadParagraphIds(), store: useStoreHandle() }), { wrapper });
}

describe('useParagraphIds', () => {
  it('shows held ids but offers none to decide from until they are read again after the text changed', async () => {
    let answer: (ids: ParagraphIds) => void = () => {};
    const read = vi.fn(() => new Promise<ParagraphIds>((resolve) => (answer = resolve)));
    const view = mount(read);
    await act(async () => answer(idsOf('old')));
    expect(view.result.current.lines.upToDate).toEqual(idsOf('old'));
    await act(async () => view.result.current.store!.publish(MANUSCRIPT_CHANGED));
    expect(view.result.current.lines.ids).toEqual(idsOf('old'));
    expect(view.result.current.lines.upToDate).toBeUndefined();
    await act(async () => answer(idsOf('new')));
    expect(view.result.current.lines.upToDate).toEqual(idsOf('new'));
  });

  it('fails a read the host never answers, as the chapter list does', async () => {
    vi.useFakeTimers();
    const view = mount(() => new Promise<ParagraphIds>(() => {}));
    const rejected = expect(view.result.current.read()).rejects.toThrow('The host did not answer.');
    await act(async () => vi.advanceTimersByTimeAsync(16_000));
    await rejected;
    expect(view.result.current.lines.error?.message).toBe('The host did not answer.');
  });
});
