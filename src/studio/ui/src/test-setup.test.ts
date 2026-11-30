// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

// src/test-setup.ts wraps `vi.useRealTimers()` so it ticks a fake clock once first. Without that, a test that leaves a focus fix-up pending under fake timers
// stalls every frame of the tests after it in the file on jsdom 31 (the interval that runs them was started on the fake `setInterval`). The two tests run in order.
const frameFires = (): Promise<boolean> =>
  new Promise((resolve) => {
    const gaveUp = setTimeout(() => resolve(false), 200);
    window.requestAnimationFrame(() => {
      clearTimeout(gaveUp);
      resolve(true);
    });
  });

describe('vi.useRealTimers after a test that left a focus fix-up pending under fake timers', () => {
  it('removes a focused element under fake timers, then goes back to real ones', () => {
    vi.useFakeTimers();
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    input.remove();
    vi.useRealTimers();
    expect(vi.isFakeTimers()).toBe(false);
  });

  it('leaves the next test its animation frames', async () => {
    expect(await frameFires()).toBe(true);
  });
});

describe('what the wrapper of vi.useRealTimers keeps and drops', () => {
  it('runs what is due within 50 ms of fake time, drops later timers, and leaves the frames running, all in one test', async () => {
    vi.useFakeTimers();
    const ran: string[] = [];
    setTimeout(() => ran.push('30'), 30);
    setTimeout(() => ran.push('60'), 60);
    vi.useRealTimers();
    expect(ran).toEqual(['30']);
    expect(vi.isFakeTimers()).toBe(false);
    expect(await frameFires()).toBe(true);
  });
});
