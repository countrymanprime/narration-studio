// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const fires = (kind: 'raf' | 'timeout') =>
  new Promise<boolean>((resolve) => {
    const t = setTimeout(() => resolve(false), 500);
    const done = () => {
      clearTimeout(t);
      resolve(true);
    };
    if (kind === 'raf') window.requestAnimationFrame(done);
    else setTimeout(done, 20);
  });

describe('dbg', () => {
  it('real before', async () => {
    process.stderr.write(`DBG before raf=${await fires('raf')} timeout=${await fires('timeout')}\n`);
  });
  it('fake then real', async () => {
    vi.useFakeTimers();
    vi.useRealTimers();
    process.stderr.write(
      `DBG after fake->real raf=${await fires('raf')} timeout=${await fires('timeout')} nativeRaf=${String(window.requestAnimationFrame).slice(0, 60)}\n`,
    );
  });
  it('fake with shouldAdvanceTime then real', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.useRealTimers();
    process.stderr.write(`DBG after fake2->real raf=${await fires('raf')} timeout=${await fires('timeout')}\n`);
    expect(true).toBe(true);
  });
});
