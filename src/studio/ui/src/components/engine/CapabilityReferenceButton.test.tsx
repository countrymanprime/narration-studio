// @vitest-environment jsdom
// The capability reference's read (#3927): busy while it is out, also after the dialog is closed and opened again; a held Enter starts one.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { failTwiceMore, fakeClock, findToast, toastTexts } from '../../fixtures/toasts';
import { CapabilityReferenceButton } from './CapabilityReferenceButton';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const draw = (read: () => Promise<never>) => {
  const api = createMockApi();
  const spy = vi.spyOn(api, 'dawCapabilities').mockImplementation(read);
  // No report by event either: only the reads say anything.
  vi.spyOn(api, 'subscribeDawCapabilities').mockImplementation(() => () => {});
  render(
    <ApiProvider api={api}>
      <CapabilityReferenceButton>See what each tool can do</CapabilityReferenceButton>
    </ApiProvider>,
  );
  return spy;
};
const open = () => fireEvent.click(screen.getByRole('button', { name: 'See what each tool can do' }));
const retry = () => screen.findByRole('button', { name: 'Retry' });

describe('Retry on the capability reference', () => {
  it('is busy while the read is out, after closing and opening the dialog too, and starts no second read', async () => {
    let failFirst = true;
    const read = draw(() => {
      if (failFirst) {
        failFirst = false;
        return Promise.reject(new Error('bridge unreadable'));
      }
      return new Promise<never>(() => {});
    });
    open();
    fireEvent.click(await retry());
    // The mount's read failed; the press starts the one that is never answered.
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    const reads = read.mock.calls.length;
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]!);
    open();
    const again = await retry();
    expect(again.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(again);
    expect(read.mock.calls.length).toBe(reads);
  });

  it('reads that keep failing are said in a message, which goes once one works (#3927)', async () => {
    fakeClock();
    let fail = true;
    const report = await createMockApi().dawCapabilities();
    draw(() => (fail ? Promise.reject(new Error('bridge unreadable')) : (Promise.resolve(report) as Promise<never>)));
    await failTwiceMore();
    const said = await findToast('The recording tool’s capabilities could not be read.');
    expect(said.text).not.toContain('Error:');
    fail = false;
    await vi.advanceTimersByTimeAsync(61_000);
    await vi.waitFor(() => expect(toastTexts().filter((text) => text.includes('capabilities'))).toEqual([]));
  });

  it('a held Enter starts no read per repeat when the reads fail at once', async () => {
    const read = draw(() => Promise.reject(new Error('bridge unreadable')));
    open();
    const button = await retry();
    await vi.waitFor(() => expect(button.getAttribute('aria-disabled')).toBeNull());
    const reads = read.mock.calls.length;
    for (let repeat = 0; repeat < 3; repeat++) {
      fireEvent.keyDown(button, { key: 'Enter', repeat: true });
      fireEvent.click(button);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(read.mock.calls.length).toBe(reads);
  });
});
