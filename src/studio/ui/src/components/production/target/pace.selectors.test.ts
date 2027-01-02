// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MIN_OWN_RATE_CHAPTERS, WPH } from '../../schedule/estimates';
import { chapterLengthsOf } from '../../../recordedThrough';
import { clock } from '../../../clock';
import { hm } from '../../schedule/dates';
import { basisOf, ownRate, targetHours, wphOf, type PaceChapter } from './pace.selectors';

const CHAPTERS: PaceChapter[] = [
  { id: '1', tag: 'Ch 1', words: 2000 },
  { id: '2', tag: 'Ch 2', words: 2500 },
  { id: '3', tag: 'Ch 3', words: 4000 },
  { id: '4', tag: 'Ch 4', words: 2351 },
  { id: '5', tag: 'Ch 5', words: 0 },
];
const LENGTHS = { '1': 685, '2': 670, '4': 868, '5': 30 };
const measured = (lengths: Record<string, number>) => ({ ok: true as const, value: lengths });

describe('own-rate-needs-three-measured-chapters', () => {
  it('names the count when fewer than the minimum have a measured length', () => {
    expect(MIN_OWN_RATE_CHAPTERS).toBe(3);
    const r = ownRate(CHAPTERS, measured({ '1': 685, '2': 670 }), MIN_OWN_RATE_CHAPTERS);
    expect(r).toEqual({ ok: false, reason: 'Needs 3 chapters with a measured length; 2 so far.' });
  });

  it('is words per finished hour over the chapters with words and a length, in book order', () => {
    const r = ownRate(CHAPTERS, measured(LENGTHS), MIN_OWN_RATE_CHAPTERS);
    expect(r).toEqual({ ok: true, value: { wph: (6851 / 2223) * 3600, words: 6851, seconds: 2223, chapters: [CHAPTERS[0], CHAPTERS[1], CHAPTERS[3]] } });
  });

  it('passes the reason of an unmeasured source through', () => {
    expect(ownRate(CHAPTERS, { ok: false, reason: 'No chapter has a measured length yet.' }, MIN_OWN_RATE_CHAPTERS)).toEqual({
      ok: false,
      reason: 'No chapter has a measured length yet.',
    });
  });
});

describe('an own rate that rounds to nothing is no rate', () => {
  it('stays on the standard rate, never 0 or not finite', () => {
    // 3 chapters of 1 word each with an hour of audio: 1 word an hour is fine; 1 word over 100 hours rounds to 0 words an hour.
    const chapters = [1, 2, 3].map((n) => ({ id: String(n), tag: `Chapter ${n}`, words: 1 }));
    const lengths = chapterLengthsOf(chapters.map((c) => ({ id: c.id, recordedSeconds: 100 * 3600 })));
    const own = ownRate(chapters, lengths, MIN_OWN_RATE_CHAPTERS);
    expect(own.ok).toBe(false);
    expect(basisOf('own', own)).toBe('standard');
    expect(wphOf('own', own, WPH)).toBe(WPH);
    expect(Number.isFinite(wphOf('own', own, WPH))).toBe(true);
  });
});

describe('basis-is-own-only-when-chosen-and-measured', () => {
  const own = ownRate(CHAPTERS, measured(LENGTHS), MIN_OWN_RATE_CHAPTERS);
  const none = ownRate(CHAPTERS, { ok: false, reason: 'x' }, MIN_OWN_RATE_CHAPTERS);
  it('falls back to the standard while nothing is measured', () => {
    expect(basisOf('own', none)).toBe('standard');
    expect(wphOf('own', none, WPH)).toBe(WPH);
  });
  it('is own once measured and chosen, standard otherwise', () => {
    expect(basisOf('own', own)).toBe('own');
    expect(wphOf('own', own, WPH)).toBe((6851 / 2223) * 3600);
    expect(basisOf('standard', own)).toBe('standard');
    expect(basisOf(undefined, own)).toBe('standard');
    expect(wphOf(undefined, own, WPH)).toBe(WPH);
  });
});

describe('target-hours-both-ways', () => {
  it('is words over the standard, and words over the own rate or null', () => {
    const t = targetHours(CHAPTERS, ownRate(CHAPTERS, measured(LENGTHS), MIN_OWN_RATE_CHAPTERS), WPH);
    expect(t.standard).toBeCloseTo(10851 / WPH, 5);
    expect(t.own).toBeCloseTo((10851 * 2223) / (6851 * 3600), 5);
    expect(targetHours(CHAPTERS, ownRate(CHAPTERS, { ok: false, reason: 'x' }, MIN_OWN_RATE_CHAPTERS), WPH).own).toBeNull();
  });
});

// #3869 (delta qa N2): a chapter with under a second of audio has no measured length (the board says "None yet"), so it does not count toward the narrator's own rate. The lengths come
// from `chapterLengthsOf`, which reads audio under a second as 0 s.
describe('a chapter with under a second of audio has no measured length', () => {
  const chapters: PaceChapter[] = [
    { id: '1', tag: 'Ch 1', words: 2000 },
    { id: '2', tag: 'Ch 2', words: 2000 },
    { id: '3', tag: 'Ch 3', words: 2000 },
  ];
  const ownFor = (third: number) => {
    const rows = [800, 800, third].map((recordedSeconds, index) => ({ id: String(index + 1), recordedSeconds }));
    return ownRate(chapters, chapterLengthsOf(rows), MIN_OWN_RATE_CHAPTERS);
  };
  it('needs three chapters with audio, as at 0 s, for 0.001, 0.5 and 0.999999 s', () => {
    const atZero = ownFor(0);
    expect(atZero).toEqual({ ok: false, reason: 'Needs 3 chapters with a measured length; 2 so far.' });
    for (const seconds of [0.001, 0.5, 0.999999]) expect(ownFor(seconds), `${seconds} s`).toEqual(atZero);
  });
  it('counts a chapter from one second', () => {
    const own = ownFor(1);
    expect(own.ok && own.value.chapters.length).toBe(3);
  });
});

// #3946: with every chapter measured, "Yours" read a minute over the measured length beside it, because the rate was rounded before the words were divided by it.
describe('the own target of a fully measured book is its measured length', () => {
  const target = (words: number[], seconds: number[]) => {
    const chapters = words.map((w, i) => ({ id: String(i + 1), tag: `Ch ${i + 1}`, words: w }));
    const own = ownRate(chapters, measured(Object.fromEntries(seconds.map((s, i) => [String(i + 1), s]))), MIN_OWN_RATE_CHAPTERS);
    if (!own.ok) throw new Error(own.reason);
    return { shown: hm(targetHours(chapters, own, WPH).own!), measured: clock(own.value.seconds, { marked: true }) };
  };
  it('just under a minute boundary', () => {
    expect(target([3000, 3000, 3000], [1960, 1960, 1959.9])).toEqual({ shown: '1h 37m', measured: '1h 37m' });
  });
  it('on a whole minute, just under and just over, over many word counts and lengths', () => {
    for (let words = 1000; words < 20_000; words += 97) {
      for (const third of [1960, 1959.999, 1960.001]) {
        const t = target([words, words + 13, words + 29], [1960, 1960, third]);
        expect(t.shown, `${words} words, ${third} s`).toBe(t.measured);
      }
    }
  });
});
