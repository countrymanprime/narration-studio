// @vitest-environment jsdom
// The one output picker (#4054): it reads the list by itself, and says nothing of its own (#4044).
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '../../../overlay/overlayService';
import { fakeOutputs } from './fakeOutputs';
import { OutputSelect } from './OutputSelect';
import { RECHECK_MS } from './useOutputDevices';

let computer: ReturnType<typeof fakeOutputs>;
beforeEach(() => {
  vi.useFakeTimers();
  computer = fakeOutputs(['Speakers']);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const draw = (value: string) => render(<OutputSelect label="Output device" value={value} onChange={() => {}} />);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const options = () => [...(screen.getByRole('combobox', { name: 'Output device' }) as HTMLSelectElement).options].map((option) => option.textContent);

describe('OutputSelect', () => {
  it('reads again every 5 s while the saved output is missing, and stops once it is back', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    draw('Headphones');
    await pass(0);
    expect(options()).toEqual(['System default', 'Speakers', 'Headphones (not connected)']);
    computer.state.answer = ['Speakers', 'Headphones'];
    await pass(RECHECK_MS);
    expect(options()).toEqual(['System default', 'Speakers', 'Headphones']);
    const reads = computer.media.enumerateDevices.mock.calls.length;
    await pass(RECHECK_MS * 3);
    expect(computer.media.enumerateDevices.mock.calls.length).toBe(reads);
    expect(toast).not.toHaveBeenCalled();
  });

  it('does not poll for the system default, and reads again when the computer reports a change or the window comes back', async () => {
    draw('');
    await pass(RECHECK_MS * 3);
    expect(computer.media.enumerateDevices).toHaveBeenCalledTimes(1);
    computer.state.answer = ['Speakers', 'USB DAC'];
    await act(async () => void computer.media.dispatchEvent(new Event('devicechange')));
    await pass(0);
    expect(options()).toContain('USB DAC');
    await act(async () => void window.dispatchEvent(new Event('focus')));
    expect(computer.media.enumerateDevices).toHaveBeenCalledTimes(3);
  });

  it('draws a right-to-left name of a missing output isolated', async () => {
    draw('مكبر');
    await pass(0);
    expect(options()).toContain('\u2068مكبر\u2069 (not connected)');
  });
});
