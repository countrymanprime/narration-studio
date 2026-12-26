import { describe, expect, it } from 'vitest';
import { clusterName, clusterPins, earliestInView, nextInCluster, type Pin } from './pins';

const pin = (id: string, sec: number): Pin => ({ id, sec, colour: 'red', done: false, label: id, time: `${sec}` });

describe('clusterPins', () => {
  // 100 s over 1000 px: 10 px per second, so pins 1 s apart touch.
  const pins = [pin('a', 10), pin('b', 11), pin('c', 50)];
  it('merges pins closer than 16 px', () => {
    const clusters = clusterPins(pins, 0, 100, 1000);
    expect(clusters.map((c) => c.pins.map((p) => p.id))).toEqual([['a', 'b'], ['c']]);
  });
  // #4799: the first note's pin is drawn 12 px in from the edge, so one 20 px along would lie under it though their times are further apart.
  it('merges by where the pins are drawn, so one at the start never lies over its neighbour', () => {
    expect(clusterPins([pin('a', 0), pin('b', 2)], 0, 100, 1000).map((c) => c.pins.length)).toEqual([2]);
    expect(clusterPins([pin('a', 98), pin('b', 100)], 0, 100, 1000).map((c) => c.pins.length)).toEqual([2]);
    expect(clusterPins([pin('a', 0), pin('b', 3)], 0, 100, 1000).map((c) => c.pins.length)).toEqual([1, 1]);
  });
  it('names a group with its times and the selected one, and steps through it on each press', () => {
    const [group] = clusterPins(pins, 0, 100, 1000);
    expect(clusterName(group!, null)).toBe('2 notes: 10, 11');
    expect(clusterName(group!, 'b')).toBe('2 notes: 10, 11 (selected)');
    expect([null, 'a', 'b', 'c'].map((selected) => nextInCluster(group!, selected))).toEqual(['a', 'b', 'a', 'a']);
  });
  it('drops pins outside the window and finds the earliest in view', () => {
    expect(clusterPins(pins, 40, 30, 1000)).toHaveLength(1);
    expect(earliestInView(pins, 0, 100)?.id).toBe('a');
    expect(earliestInView(pins, 60, 30)).toBeNull();
  });
});
