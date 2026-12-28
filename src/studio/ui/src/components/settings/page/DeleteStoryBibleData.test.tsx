// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { OVERDUE_MS } from '../../primitives/overdue';
import { DeleteStoryBibleData } from './DeleteStoryBibleData';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// #4913: the question can be left once its answer is overdue, and the answer that then comes is still said, without closing a question asked since.
describe('DeleteStoryBibleData with an answer that comes late', () => {
  it('says the late success and leaves the question asked since where it is', async () => {
    vi.useFakeTimers();
    const api = createMockApi({}, {});
    const answers: (() => void)[] = [];
    vi.spyOn(api, 'guideDeleteAll').mockImplementation(() => new Promise((resolve) => answers.push(() => resolve({ entries: 2, suggestions: 0 }))));
    const notify = vi.fn();
    render(
      <ApiProvider api={api}>
        <DeleteStoryBibleData notify={notify} />
      </ApiProvider>,
    );
    const step = (ms = 100) => act(() => vi.advanceTimersByTimeAsync(ms));
    const ask = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete Story Bible data…' }));
      await step(1000);
    };
    await ask();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Story Bible data' }));
    await step(OVERDUE_MS);
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[1]!);
    await step();
    expect(screen.queryByRole('alertdialog')).toBeNull();

    await ask();
    answers[0]!();
    await step();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).not.toBeNull();
  });

  // #4972: leaving Settings and coming back must not offer a second deletion while the first is out.
  it('does not send a second deletion from a button drawn anew', async () => {
    const api = createMockApi({}, {});
    const remove = vi.spyOn(api, 'guideDeleteAll').mockReturnValue(new Promise(() => {}));
    const page = (
      <ApiProvider api={api}>
        <DeleteStoryBibleData notify={vi.fn()} />
      </ApiProvider>
    );
    const ask = async () => {
      render(page);
      fireEvent.click(screen.getByRole('button', { name: 'Delete Story Bible data…' }));
      return screen.findByRole('button', { name: 'Delete Story Bible data' });
    };
    fireEvent.click(await ask());
    cleanup();
    const again = await ask();
    expect(again.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(again);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
