import { describe, expect, it } from 'vitest';
import { unchanged } from './unchanged';

describe('unchanged', () => {
  it('keeps what is held when the new read says the same, so nothing that hangs on it starts over', () => {
    const held = [{ id: 'c1', recordedSeconds: 10 }];
    expect(unchanged(held, [{ id: 'c1', recordedSeconds: 10 }])).toBe(held);
  });

  it('answers the new read when it says something else', () => {
    const next = [{ id: 'c1', recordedSeconds: 25 }];
    expect(unchanged([{ id: 'c1', recordedSeconds: 10 }], next)).toBe(next);
  });
});
