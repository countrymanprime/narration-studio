// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { ApiProvider } from '../../../../api/ApiContext';
import type { Finding } from '../../../../api/contracts/findings';
import { createMockApi } from '../../../../api/mockApi';
import type { NarrationApi } from '../../../../types';
import { useTrims } from './useTrims';

const breath = {
  id: 'b',
  source: { item_guid: 'g' },
  time_range: { start: 1, end: 2 },
  evidence: { class: 'breath' },
  review: { status: 'unreviewed' },
} as unknown as Finding;

const noClock = () => undefined;

describe('useTrims', () => {
  it('drops a late answer for the chapter just left', async () => {
    let answerFirst: (found: Finding[]) => void = () => {};
    const api = {
      ...createMockApi(),
      editingCandidates: (chapterId: string) => (chapterId === 'a' ? new Promise<Finding[]>((r) => (answerFirst = r)) : Promise.resolve([])),
    } as NarrationApi;
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const { result, rerender } = renderHook(({ id }) => useTrims(id, { tokens: [], items: [] } as never, undefined, noClock), {
      wrapper,
      initialProps: { id: 'a' },
    });
    rerender({ id: 'b' });
    await act(async () => {});
    await act(async () => answerFirst([breath]));
    expect(result.current.hold('trim-breaths')).toMatch(/^No breaths are listed for this chapter\./);
  });
});
