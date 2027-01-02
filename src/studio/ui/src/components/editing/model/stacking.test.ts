import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseTake, canUnstack, isStacked, unstackGeometry, unstackPlanOf, type StackPassage } from './stacking';

const take = (id: string, start: number, len: number) => ({ id, start, len });
/** A stacked passage: `b` was recorded `offset` seconds after `a` and now sits on it. */
const stacked = (id: string, at: number, offset: number, over: Partial<StackPassage> = {}): StackPassage => ({
  id,
  chapterId: '5',
  kept: false,
  takes: [take(`${id}-a`, at, 5), take(`${id}-b`, at, 5)],
  stack: { base: `${id}-a`, offsets: { [`${id}-b`]: offset } },
  ...over,
});

describe('the un-stack model', () => {
  it('puts each take back at its recorded offset from the first read', () => {
    const g = unstackGeometry(stacked('p', 10, 10));
    expect(g.moves).toEqual([{ takeId: 'p-b', from: 10, to: 20, len: 5 }]);
    expect(g.before).toEqual({ start: 10, end: 15 });
    expect(g.after).toEqual({ start: 10, end: 25 });
    expect(g.shift).toBe(10);
    expect(baseTake(g.passage).id).toBe('p-a');
  });

  it('plans passages in time order, each from where the one before it left it', () => {
    const plan = unstackPlanOf([stacked('q', 20, 8), stacked('p', 10, 10)]);
    expect(plan.groups.map((g) => [g.passage.id, g.before.start, g.shift])).toEqual([
      ['p', 10, 10],
      ['q', 30, 8],
    ]);
    expect([plan.takes, plan.shift]).toEqual([2, 18]);
  });

  it('leaves out a kept line and a line with nothing stacked', () => {
    const kept = stacked('k', 10, 10, { kept: true });
    const plain: StackPassage = { id: 'x', chapterId: '5', kept: false, takes: [take('c', 1, 1)] };
    expect([isStacked(kept), canUnstack(kept), isStacked(plain), canUnstack(plain)]).toEqual([true, false, false, false]);
    expect(unstackPlanOf([kept, plain]).groups).toEqual([]);
  });

  it('pure: no React, api or ports', () => {
    const src = readFileSync(join(__dirname, 'stacking.ts'), 'utf8');
    expect([...src.matchAll(/^import .*/gm)]).toEqual([]);
  });
});
