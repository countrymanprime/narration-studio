import { describe, expect, it } from 'vitest';
import type { WorkspacePeaks } from '../../../api/contracts/workspace';
import { peakScale, peaksWindowAll } from './peaksWindow';
import { FULL_SCALE } from './ribbonBars';
import { sameClock, shiftPeaks } from './docClock';
import { pickEntries, type RibbonPeaks } from './useRibbonPeaks';

const clocks = sameClock([0, 1, 2, 3]);

/** One bucket per second from `start`, one [min, max] pair per value. */
function entry(start: number, values: number[]): WorkspacePeaks {
  const bytes = new Int8Array(values.flatMap((v) => [-v, v]));
  return {
    startSeconds: start,
    bucketsPerSecond: 1,
    buckets: values.length,
    minMax: btoa(String.fromCharCode(...new Uint8Array(bytes.buffer))),
    sampleRate: 48000,
    channels: 1,
  };
}

// A line can run across more than one audio item (a take, a cut): its waveform is all of them, not the first one's part of it.
describe('peaksWindowAll', () => {
  const first = entry(0, [10, 20, 30]); // 0 to 3 s
  const second = entry(3, [40, 50, 60]); // 3 to 6 s

  it('draws a window that crosses two items from both', () => {
    const w = peaksWindowAll([shiftPeaks(first, 0), shiftPeaks(second, 0)], 1, 5, 4)!;
    expect(w.map((c) => c[1])).toEqual([20, 30, 40, 50]);
  });

  it('leaves silence where no item has audio between two that do', () => {
    const later = entry(5, [70, 80]); // 5 to 7 s, with 3 to 5 s empty
    const w = peaksWindowAll([shiftPeaks(first, 0), shiftPeaks(later, 0)], 2, 6, 4)!;
    expect(w.map((c) => c[1])).toEqual([30, 0, 0, 70]);
  });

  it('covers the whole window when one item covers it, as peaksWindow does', () => {
    const w = peaksWindowAll([shiftPeaks(first, 0), shiftPeaks(second, 0)], 0, 3, 3)!;
    expect(w.map((c) => c[1])).toEqual([10, 20, 30]);
  });

  it('is null when nothing overlaps or the window is empty', () => {
    expect(peaksWindowAll([shiftPeaks(first, 0)], 4, 5, 4)).toBeNull();
    expect(peaksWindowAll([], 0, 5, 4)).toBeNull();
    expect(peaksWindowAll([shiftPeaks(first, 0)], 1, 1, 4)).toBeNull();
  });
});

describe('pickEntries', () => {
  const ready = (...peaks: WorkspacePeaks[]): RibbonPeaks => ({
    status: 'ready',
    result: { chapterId: 'c-1', items: peaks.map((p, index) => ({ index, peaks: p })) },
  });

  it('returns every item the window touches, earliest first', () => {
    const state = ready(entry(3, [1, 2, 3]), entry(0, [1, 2, 3]), entry(10, [1, 2, 3]));
    const got = pickEntries(state, clocks, 1, 5);
    expect('peaks' in got && got.peaks.map((p) => p.peaks.startSeconds)).toEqual([0, 3]);
  });

  it('says why there is none, as before', () => {
    expect(pickEntries({ status: 'loading' }, clocks, 0, 1)).toEqual({ reason: 'Reading the waveform.' });
    expect(pickEntries(ready(entry(0, [1])), clocks, 5, 6)).toEqual({ reason: 'This line has no audio in the chapter’s recording.' });
  });
});

// Two items can have the same stretch of their own recording, so time alone cannot say which item's audio a line is: the line's item does.
describe("pickEntries by the line's items", () => {
  // A paragraph is often several REAPER items cut from one recording: each covers its own stretch of the same clock.
  const state: RibbonPeaks = {
    status: 'ready',
    result: {
      chapterId: 'c-1',
      items: [
        { index: 0, peaks: entry(0, [10, 10, 10, 10]) },
        { index: 1, peaks: entry(4, [20, 20, 20, 20]) },
        { index: 2, peaks: entry(0, [90, 90, 90, 90]) },
        { index: 3, reason: "this item's source audio was not found" },
      ],
    },
  };
  const starts = (got: ReturnType<typeof pickEntries>) => ('peaks' in got ? got.peaks.map((p) => p.peaks.startSeconds) : got);

  it("draws every one of the line's items the window touches, and no other item that covers the same time", () => {
    expect(starts(pickEntries(state, clocks, 2, 7, [0, 1]))).toEqual([0, 4]);
  });
  it('leaves out an item of the line that the window does not reach', () => {
    expect(starts(pickEntries(state, clocks, 1, 3, [0, 1]))).toEqual([0]);
  });
  it("says why when none of the line's items has a waveform, rather than drawing another item's", () => {
    expect(pickEntries(state, clocks, 1, 3, [3])).toEqual({ reason: "this item's source audio was not found" });
  });
  it('says it is reading, for the grey reading row, when an item of the line is still being read by the host (#4042)', () => {
    const pending: RibbonPeaks = {
      status: 'ready',
      result: { chapterId: 'c1', items: [{ index: 3, reason: 'this recording is still being read, so its waveform is not drawn yet.', pending: true }] },
    };
    expect(pickEntries(pending, clocks, 1, 3, [3])).toEqual({ reason: 'Reading the waveform.', reading: true });
    expect(pickEntries(pending, clocks, 1, 3)).toEqual({ reason: 'Reading the waveform.', reading: true });
  });
  it("draws the items that have a waveform when another of the line's items has none", () => {
    expect(starts(pickEntries(state, clocks, 1, 3, [0, 3]))).toEqual([0]);
  });
  it('says the line is outside the audio when the window misses all of its items', () => {
    expect(pickEntries(state, clocks, 10, 12, [0, 1])).toEqual({ reason: 'This line has no audio in the chapter’s recording.' });
  });
  it('keeps the time match when the line has no known item', () => {
    expect(pickEntries(state, clocks, 1, 3)).toEqual(pickEntries(state, clocks, 1, 3, []));
    const got = pickEntries(state, clocks, 1, 3);
    expect('peaks' in got && got.peaks).toHaveLength(2);
  });
});

// REAPER draws a quiet recording larger than its raw level (item gain, track height), and speech peaking near a quarter of full scale is a
// row of dots at the raw scale. The waveform draws the chapter against one reference level, the bucket its loud syllables reach, so the lines
// keep their loudness in step and one click does not shrink the rest.
describe('peakScale', () => {
  const state = (...items: WorkspacePeaks[]): RibbonPeaks => ({
    status: 'ready',
    result: { chapterId: 'c-1', items: items.map((peaks, index) => ({ index, peaks })) },
  });

  it("takes the bucket 99% of the chapter's sounding buckets stay at or under", () => {
    const speech = Array.from({ length: 100 }, (_, i) => 2 + (i % 29));
    expect(peakScale(state(entry(0, speech))).ref).toBe(30);
  });
  it('is not moved by a click: one loud bucket in a hundred is not the reference', () => {
    const speech = [...Array.from({ length: 199 }, () => 20), 127];
    expect(peakScale(state(entry(0, speech))).ref).toBe(20);
  });
  it('counts every item, so a quiet line stays quieter than a loud one', () => {
    expect(
      peakScale(
        state(
          entry(
            0,
            Array.from({ length: 50 }, () => 10),
          ),
          entry(
            4,
            Array.from({ length: 50 }, () => 60),
          ),
        ),
      ).ref,
    ).toBe(60);
  });
  it('leaves out the buckets at the host floor (0 and 1), which are silence, not speech', () => {
    expect(peakScale(state(entry(0, [...Array.from({ length: 300 }, () => 1), ...Array.from({ length: 10 }, () => 25)]))).ref).toBe(25);
  });
  it('is full scale with nothing sounding, while loading, or after a failure', () => {
    expect(peakScale(state(entry(0, [0, 1, 1])))).toEqual(FULL_SCALE);
    expect(peakScale({ status: 'loading' })).toEqual(FULL_SCALE);
    expect(peakScale({ status: 'failed', reason: 'x' })).toEqual(FULL_SCALE);
    expect(peakScale({ status: 'ready', result: { chapterId: 'c-1', items: [{ index: 0, reason: 'none' }] } })).toEqual(FULL_SCALE);
  });
});
