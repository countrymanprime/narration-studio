import { describe, expect, it, vi } from 'vitest';
import { onPlayStart, startingPlay } from './onePlay';

describe('onePlay (#4139)', () => {
  it('stops every player but the one about to play, past one that throws, and nothing that has left', () => {
    const own = vi.fn();
    const broken = vi.fn(() => {
      throw new Error('gone');
    });
    const other = vi.fn();
    const left = vi.fn();
    const off = [onPlayStart(own), onPlayStart(broken), onPlayStart(other), onPlayStart(left)];
    off[3]!();
    expect(startingPlay(own)).toBeUndefined();
    expect(own).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledTimes(1);
    expect(left).not.toHaveBeenCalled();
    off.forEach((leave) => leave());
  });

  it('answers a promise only when a stop has to be waited for, settled even when that stop fails', async () => {
    const off = onPlayStart(() => Promise.reject(new Error('no answer')));
    await expect(startingPlay()).resolves.toBeDefined();
    off();
    expect(startingPlay()).toBeUndefined();
  });
});
