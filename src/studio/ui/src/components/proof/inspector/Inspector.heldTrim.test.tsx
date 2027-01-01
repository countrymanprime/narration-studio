// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { Inspector } from './Inspector';
import { inspectorFinding } from './testFinding';
import type { PressedTrim } from './TrimGap';

const trim = { said: 'Shortened 1 gap.' } as PressedTrim;
vi.mock('./TrimGap', () => ({
  trimmableGap: () => true,
  TrimGap: ({ onTrimmed }: { onTrimmed: (t: PressedTrim) => void }) => (
    <button type="button" onClick={() => void onTrimmed(trim)}>
      trim
    </button>
  ),
}));

afterEach(cleanup);

// #4585: a trim held for its decision is let go with the press, so no later decision can claim it.
describe('the trim an Inspector holds for its decision', () => {
  it('is let go when the press is over, also when the decision was not made', async () => {
    const onHoldTrim = vi.fn();
    const finding = inspectorFinding();
    const review = vi.fn();
    render(
      <ApiProvider api={createMockApi()}>
        <Inspector
          finding={finding}
          api={{ ...createMockApi(), findingsReview: review }}
          order={[finding.id]}
          onSelect={vi.fn()}
          onChanged={vi.fn()}
          onOpenScript={vi.fn()}
          onOpenBooth={vi.fn()}
          onHoldTrim={onHoldTrim}
          // Another note was decided a moment ago, so this press decides nothing (#3114).
          decisionGuard={{ lastId: { current: 'another' }, window: { quiet: () => true, start: vi.fn() } as never }}
        />
      </ApiProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'trim' }));
    await waitFor(() => expect(onHoldTrim).toHaveBeenCalledTimes(2));
    expect(onHoldTrim.mock.calls).toEqual([
      [finding.id, trim],
      [finding.id, null],
    ]);
    expect(review).not.toHaveBeenCalled();
  });
});
