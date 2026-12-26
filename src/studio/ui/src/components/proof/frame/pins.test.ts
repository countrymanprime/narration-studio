import { describe, expect, it } from 'vitest';
import { clusterName, clusterPins, earliestInView, nextInCluster, type Pin } from './pins';

const pin = (id: string, sec: number): Pin => ({ id, sec, colour: 'red', done: false, label: id, time: `${sec}` });

describe('clusterPins', () => {
  // 100 s over 1000 px: 10 px per second, so pins 1 s apart touch.
  const pins = [pin('a', 10), pin('b', 11), pin('c', 50)];
  it('merges pins closer than a pin’s target, 24 px', () => {
    const clusters = clusterPins(pins, 0, 100, 1000);
    expect(clusters.map((c) => c.pins.map((p) => p.id))).toEqual([['a', 'b'], ['c']]);
  });
  // #4799: the first note's pin is drawn 12 px in from the edge, so one a little further along would lie over it though their times are further apart.
  it('merges by where the pins are drawn, so one at the start never lies over its neighbour', () => {
    expect(clusterPins([pin('a', 0), pin('b', 3)], 0, 100, 1000).map((c) => c.pins.length)).toEqual([2]);
    expect(clusterPins([pin('a', 97), pin('b', 100)], 0, 100, 1000).map((c) => c.pins.length)).toEqual([2]);
    expect(clusterPins([pin('a', 0), pin('b', 4)], 0, 100, 1000).map((c) => c.pins.length)).toEqual([1, 1]);
  });
  // Notes a few px apart must not chain into one group: it would stand in the middle of the waveform and say nothing of where they are.
  it('keeps each group within a target of its first pin, and groups a target apart', () => {
    const many = Array.from({ length: 200 }, (_, at) => pin(`n${at}`, at * 3));
    const clusters = clusterPins(many, 0, 600, 800);
    expect(clusters.length).toBeGreaterThan(20);
    for (const [at, cluster] of clusters.entries()) {
      expect(cluster.x1 - cluster.x0).toBeLessThan(24);
      if (at > 0) expect(cluster.x0 - clusters[at - 1]!.x0).toBeGreaterThanOrEqual(24);
    }
  });
  it('names a group with its times and the selected one, and steps through it on each press', () => {
    const [group] = clusterPins(pins, 0, 100, 1000);
    expect(clusterName(group!, null)).toBe('2 notes: 10, 11');
    expect(clusterName(group!, 'b')).toBe('2 notes: 10, 11 (selected)');
    expect([null, 'a', 'b', 'c'].map((selected) => nextInCluster(group!, selected))).toEqual(['a', 'b', 'a', 'a']);
  });
  // A chapter zoomed right out chains every note into one group: its name stays short, and the selected note is always in it.
  it('names only the first few of a large group, and the selected one', () => {
    const many = Array.from({ length: 200 }, (_, at) => pin(`n${at}`, at));
    const [group] = clusterPins(many, 0, 20000, 1000);
    expect(group!.pins).toHaveLength(200);
    expect(clusterName(group!, null)).toBe('200 notes: 0, 1, 2, 3, 4, and 195 more');
    expect(clusterName(group!, 'n2')).toBe('200 notes: 0, 1, 2 (selected), 3, 4, and 195 more');
    expect(clusterName(group!, 'n150')).toBe('200 notes: 0, 1, 2, 3, 150 (selected), and 195 more');
  });
  it('drops pins outside the window and finds the earliest in view', () => {
    expect(clusterPins(pins, 40, 30, 1000)).toHaveLength(1);
    expect(earliestInView(pins, 0, 100)?.id).toBe('a');
    expect(earliestInView(pins, 60, 30)).toBeNull();
  });
});
