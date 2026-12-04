// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ChapterStatus, ManuscriptContentKind } from '../../api/contracts/manuscript';
import { PACE, RATIO, WPH } from './estimates';
import { addDays, diffDays, fmtDY, hoursPerDay, parseIso } from './dates';
import { calc, deadlineTone, milestoneStatus, remainFor, scheduleChapters, type ScheduleChapter } from './progress';

const ch = (status: ChapterStatus, words = WPH, kind: ManuscriptContentKind | '' = 'narration'): ScheduleChapter => ({ status, words, kind });
const TODAY = parseIso('2026-10-01');
const day = (n: number) => parseIso(`2026-10-${String(1 + n).padStart(2, '0')}`);

describe('a measure with no work left is reached, not late or estimated', () => {
  const ms = (measure: string, dueDate = '2026-09-20') => ({ dueDate, measure, done: false });
  it('reads Done for a measure with nothing left, even with a past date, and keeps estimating one that has work', () => {
    const recorded = [ch('editing')];
    const status = milestoneStatus(ms('rec'), recorded, TODAY);
    expect(status).toMatchObject({ kind: 'done', sentence: expect.stringMatching(/^Done/), short: '✓' });
    expect(milestoneStatus(ms('edit'), recorded, TODAY).kind).not.toBe('done');
    // An unknown measure is not "reached" by having no work.
    expect(milestoneStatus(ms('bogus'), recorded, TODAY).kind).not.toBe('done');
  });
});

describe('a rate of nothing', () => {
  it('stands in the standard rate instead of dividing by 0, NaN or a negative', () => {
    for (const rate of [0, Number.NaN, -5, Number.POSITIVE_INFINITY]) {
      const k = calc([ch('not_started')], TODAY, day(30), 0, rate);
      expect(Number.isFinite(k.remain)).toBe(true);
      expect(k.remain).toBeCloseTo(calc([ch('not_started')], TODAY, day(30)).remain);
      expect(Number.isNaN(k.finish.getTime())).toBe(false);
    }
    expect(hoursPerDay(Number.NaN)).toBe('—');
    expect(hoursPerDay(1.5)).toBe('1.5 h/day');
  });
});

describe('Done is only what the narrator marked', () => {
  const ms = (measure: string, dueDate = '2026-09-20') => ({ dueDate, measure, done: false });
  const finalized = [ch('finalized'), ch('finalized')];

  it('the Whole book is Done when every chapter is Finalized, even past its due date, and is never late', () => {
    const status = milestoneStatus(ms('all'), finalized, TODAY);
    expect(status.kind).toBe('done');
    expect(status.sentence).not.toMatch(/late|past due/i);
    expect(calc(finalized, TODAY, parseIso('2026-09-20')).finished).toBe(true);
    expect(milestoneStatus(ms('proof'), finalized, TODAY).kind).toBe('done');
  });

  it('a chapter the host reports recorded but whose stage still says Recording is on track before the date and Past due after it, never Done', () => {
    const complete: ScheduleChapter = {
      ...ch('recording'),
      recordedSeconds: 0,
      recordedThrough: { paragraphId: 'p', word: 1, percent: 100, complete: true, source: 'booth', confident: true },
    };
    expect(remainFor([complete], 'rec')).toBe(0);
    const before = milestoneStatus(ms('rec', '2026-10-20'), [complete], TODAY);
    expect(before.kind).toBe('ok');
    expect(before.sentence).toContain('not marked done yet');
    const after = milestoneStatus(ms('rec', '2026-09-01'), [complete], TODAY);
    expect(after.kind).toBe('late');
    expect(after.short).toBe('Past due');
  });

  it('an unknown stored measure reads Not estimated', () => {
    expect(milestoneStatus(ms('nonsense'), finalized, TODAY).kind).toBe('none');
  });

  it('chapters with no words are ignored in every scope, and a scope with none left reads Not estimated', () => {
    const empty = [ch('not_started', 0)];
    for (const measure of ['ch1', 'min15', 'all', 'rec']) expect(milestoneStatus(ms(measure), empty, TODAY).kind, measure).toBe('none');
    expect(milestoneStatus(ms('ch1'), [ch('not_started', 0), ch('finalized')], TODAY).kind).toBe('done');
  });

  it('a rate of 0 or NaN and pickups of NaN or negative are read like the standard rate and no pickups', () => {
    const book = [ch('not_started'), ch('recording')];
    for (const rate of [0, NaN, -5]) {
      expect(remainFor(book, 'all', rate)).toBe(remainFor(book, 'all', WPH));
      expect(milestoneStatus(ms('all', '2026-12-01'), book, TODAY, rate)).toEqual(milestoneStatus(ms('all', '2026-12-01'), book, TODAY, WPH));
    }
    for (const open of [NaN, -3]) {
      expect(remainFor(book, 'all', WPH, open)).toBe(remainFor(book, 'all', WPH, 0));
      expect(calc(book, TODAY, day(30), open).remain).toBe(calc(book, TODAY, day(30), 0).remain);
    }
  });

  it('a window of the book with no chapters in it reads Not estimated, not Done', () => {
    for (const measure of ['ch0', 'min0']) expect(milestoneStatus(ms(measure), finalized, TODAY).kind).toBe('none');
    // Chapters with no words fill no minutes.
    expect(milestoneStatus(ms('min15'), [ch('not_started', 0)], TODAY).kind).toBe('none');
  });

  it('a window is Done when every chapter in it is marked proofed', () => {
    expect(milestoneStatus(ms('ch1'), [ch('finalized'), ch('not_started')], TODAY).kind).toBe('done');
    expect(milestoneStatus(ms('ch2'), [ch('finalized'), ch('not_started')], TODAY).kind).not.toBe('done');
  });
});

describe('open pickups', () => {
  it('keep a book from reading Finished and are waited on only by the whole book', () => {
    const finalized = [ch('finalized')];
    expect(calc(finalized, TODAY, day(30), 0).finished).toBe(true);
    expect(calc(finalized, TODAY, day(30), 3).finished).toBe(false);
    expect(calc(finalized, TODAY, day(30), 3).remain).toBeGreaterThan(0);
    const book = [ch('not_started')];
    for (const measure of ['rec', 'edit', 'proof', 'editproof', 'ch1', 'min30'])
      expect(remainFor(book, measure, WPH, 400)).toBeCloseTo(remainFor(book, measure, WPH, 0));
  });
});

describe('the whole book is one figure', () => {
  it('the Whole book milestone and the Final delivery row estimate the date calc and the verdict give, with open pickups', () => {
    const chapters = [ch('not_started', WPH * 3)];
    for (const pickups of [0, 10, 400]) {
      const k = calc(chapters, TODAY, day(30), pickups);
      expect(remainFor(chapters, 'all', WPH, pickups)).toBeCloseTo(k.remain);
      const status = milestoneStatus({ dueDate: '2026-12-31', measure: 'all', done: false }, chapters, TODAY, WPH, pickups);
      expect(status.sentence).toContain(`est. ${fmtDY(k.finish, TODAY)}`);
    }
    // Without the pickups the estimate would be earlier: they are counted.
    expect(remainFor(chapters, 'all', WPH, 400)).toBeGreaterThan(remainFor(chapters, 'all', WPH, 0));
  });

  it('rounds a part of a day up: the work done at 1.51 days lands on day 2, and at exactly 1.5 hours on day 1', () => {
    const half = (hours: number) => calc([ch('not_started', WPH * (hours / (RATIO.rec + RATIO.edit + RATIO.proof)))], TODAY, null).finish;
    expect(diffDays(half(PACE * 1.0001), TODAY)).toBe(2);
    expect(diffDays(half(PACE * 0.9999), TODAY)).toBe(1);
  });
});

describe('the stage rule is the narrator’s mark', () => {
  it('reads Editing as recording done, Proofing as editing done and Finalized as proofing done, nowhere else', () => {
    expect(calc([ch('editing')], TODAY, null).recLeft).toBe(0);
    expect(calc([ch('recording')], TODAY, null).recLeft).toBeGreaterThan(0);
    expect(calc([ch('proofing')], TODAY, null).editLeft).toBe(0);
    expect(calc([ch('editing')], TODAY, null).editLeft).toBeGreaterThan(0);
    expect(calc([ch('finalized')], TODAY, null).proofLeft).toBe(0);
    expect(calc([ch('proofing')], TODAY, null).finished).toBe(false);
    expect(calc([ch('finalized')], TODAY, null).finished).toBe(true);
  });
});

describe('the work left', () => {
  it('is each stage at its ratio over the unfinished words, and nothing for finished chapters', () => {
    const k = calc([ch('not_started')], TODAY, day(30));
    expect(k.remain).toBeCloseTo(RATIO.rec + RATIO.edit + RATIO.proof);
    expect(calc([ch('editing')], TODAY, day(30)).remain).toBeCloseTo(RATIO.edit + RATIO.proof);
    expect(calc([ch('finalized')], TODAY, day(30)).remain).toBe(0);
  });

  it('counts an open pickup at its own hours', () => {
    expect(calc([ch('finalized')], TODAY, day(30), 10).remain).toBeCloseTo(0.6);
  });

  it('leaves reference chapters out', () => {
    const chapters = scheduleChapters([
      { status: 'not_started', wordCount: WPH, contentKind: 'reference' },
      { status: 'finalized', wordCount: WPH, contentKind: 'narration' },
    ]);
    expect(chapters).toHaveLength(1);
    expect(calc(chapters, TODAY, day(5)).finished).toBe(true);
  });
});

describe('the verdict for a deadline', () => {
  const unfinished = [ch('not_started', WPH * 0.1)];
  it('is neutral beyond a week, a warning at a week or less, danger once past, success when finished', () => {
    const tone = (due: number, chapters = unfinished) => deadlineTone(calc(chapters, TODAY, day(due)));
    expect(tone(30)).toBe('neutral');
    expect(tone(8)).toBe('neutral');
    expect(tone(7)).toBe('warn');
    expect(tone(1)).toBe('warn');
    // Due today with work left is behind, so the projection makes it danger.
    expect(tone(0)).toBe('danger');
    expect(tone(-1)).toBe('danger');
    expect(tone(-1, [ch('finalized')])).toBe('success');
    expect(tone(30, [ch('finalized')])).toBe('success');
  });

  it('can only be made worse by the projection, and only while work is left', () => {
    // 1 finished hour of work is 6.04 work-hours: about 5 days at the daily pace.
    const book = [ch('not_started')];
    const days = Math.ceil((RATIO.rec + RATIO.edit + RATIO.proof) / PACE);
    expect(calc(book, TODAY, day(days + 20)).verdict).toBe('ok');
    expect(deadlineTone(calc(book, TODAY, day(days + 20)))).toBe('neutral');
    // Tight: slack under 3 days turns a neutral tone into a warning.
    expect(calc(book, TODAY, day(days + 1)).verdict).toBe('tight');
    expect(deadlineTone(calc(book, TODAY, day(days + 1)))).toBe('warn');
    // Behind makes it danger, with days left to warn or a week or more.
    expect(calc(book, TODAY, day(3)).verdict).toBe('behind');
    expect(deadlineTone(calc(book, TODAY, day(3)))).toBe('danger');
    expect(deadlineTone(calc([ch('not_started', WPH * 40)], TODAY, day(20)))).toBe('danger');
    // A finished book is never made worse.
    expect(deadlineTone(calc([ch('finalized')], TODAY, day(1)))).toBe('success');
  });

  it('has no verdict without a due date', () => {
    const k = calc([ch('editing')], TODAY, null);
    expect(k.verdict).toBeNull();
    expect(deadlineTone(k)).toBe('neutral');
    expect(k.daysLeft).toBeNull();
  });
});

const ALL = RATIO.rec + RATIO.edit + RATIO.proof;

describe('the work left for a measure', () => {
  const book = [ch('not_started'), ch('editing'), ch('proofing'), ch('finalized')];
  it('reaches whole stages', () => {
    expect(remainFor(book, 'rec')).toBeCloseTo(RATIO.rec);
    // Each measure counts the stages before it: a chapter cannot be edited before it is recorded.
    expect(remainFor(book, 'edit')).toBeCloseTo(RATIO.rec + RATIO.edit * 2);
    expect(remainFor(book, 'proof')).toBeCloseTo(RATIO.rec + RATIO.edit * 2 + RATIO.proof * 3);
    expect(remainFor(book, 'editproof')).toBeCloseTo(RATIO.rec + RATIO.edit * 2 + RATIO.proof * 3);
    expect(remainFor(book, 'all')).toBeCloseTo(calc(book, TODAY, day(30)).remain);
  });

  it('reaches the first N chapters recorded, edited and proofed, the opening credits included and Front Matter not', () => {
    const credits: ScheduleChapter = { ...ch('not_started'), credits: 'opening' };
    const withOpening = [credits, ...book];
    expect(remainFor(withOpening, 'ch1')).toBeCloseTo(ALL * 2);
    // Front Matter (a chapter removed from recording) is not "the opening": it adds no work and does not use up a chapter.
    const frontMatter = ch('not_started', WPH, 'opening');
    expect(remainFor([frontMatter, ...withOpening], 'ch1')).toBeCloseTo(remainFor(withOpening, 'ch1'));
    // The closing credits come after the numbered chapters and are not in the first N.
    expect(remainFor([...book, { ...ch('not_started'), credits: 'closing' }], 'ch2')).toBeCloseTo(remainFor(book, 'ch2'));
    // From the host's overview: the credits chapter is told by its id.
    const fromOverview = scheduleChapters([
      { id: 'credits-opening', status: 'not_started', wordCount: WPH, contentKind: 'narration' },
      { id: 'front', status: 'not_started', wordCount: WPH, contentKind: 'opening' },
      { id: 'c1', status: 'not_started', wordCount: WPH, contentKind: 'narration' },
    ]);
    expect(fromOverview.map((c) => c.credits)).toEqual(['opening', undefined]);
    expect(remainFor(fromOverview, 'ch1')).toBeCloseTo(ALL * 2);
    expect(remainFor(book, 'ch2')).toBeCloseTo(ALL + RATIO.edit + RATIO.proof);
  });

  it('reaches the first N finished minutes by the share of each chapter inside them', () => {
    // 15 minutes of a book whose first chapter is one finished hour is a quarter of it.
    expect(remainFor([ch('not_started')], 'checkpoint')).toBeCloseTo(0.25 * (RATIO.rec + RATIO.edit + RATIO.proof));
    expect(remainFor([ch('not_started')], 'min30')).toBeCloseTo(0.5 * (RATIO.rec + RATIO.edit + RATIO.proof));
    expect(remainFor([ch('finalized'), ch('not_started')], 'min90')).toBeCloseTo(0.5 * (RATIO.rec + RATIO.edit + RATIO.proof));
  });
});

describe('a milestone status', () => {
  const book = [ch('not_started')];
  const need = Math.ceil(RATIO.rec / PACE);
  const ms = (measure: string | undefined, dueDays: number, done = false) => ({
    name: 'M',
    dueDate: `2026-10-${String(1 + dueDays).padStart(2, '0')}`,
    measure,
    done,
  });

  it('is done when it is done, whatever it measures', () => {
    expect(milestoneStatus(ms('custom', 5, true), book, TODAY)).toMatchObject({ kind: 'done', sentence: 'Done' });
  });

  it('says "Not estimated" for a custom milestone', () => {
    expect(milestoneStatus(ms(undefined, 5), book, TODAY)).toMatchObject({ kind: 'none', sentence: 'Not estimated' });
    expect(milestoneStatus(ms('custom', 5), book, TODAY)).toMatchObject({ kind: 'none' });
  });

  it('estimates a measured milestone from the fixed inputs: late, at risk or on track', () => {
    const late = milestoneStatus(ms('rec', need - 2), book, TODAY);
    expect(late.kind).toBe('late');
    expect(late.sentence).toMatch(/^Estimated [A-Z][a-z]{2} \d+, 2 d after the due date$/);
    expect(late.short).toBe('est. 2 d after due');
    expect(milestoneStatus(ms('rec', need - 1), book, TODAY).kind).toBe('late');
    expect(milestoneStatus(ms('rec', need), book, TODAY).kind).toBe('risk');
    expect(milestoneStatus(ms('rec', need + 1), book, TODAY).kind).toBe('risk');
    const ok = milestoneStatus(ms('rec', need + 3), book, TODAY);
    expect(ok.kind).toBe('ok');
    expect(ok.sentence).toMatch(/^On track \(est\./);
  });
});

describe('a milestone status: what the cell says (issue 1943)', () => {
  const book = [ch('not_started')];
  const need = Math.ceil(RATIO.rec / PACE);
  const date = (n: number) => {
    const d = addDays(TODAY, n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  it('says "Past due" for an undone custom milestone whose date has passed, and a dash before it', () => {
    const past = milestoneStatus({ dueDate: date(-1) }, book, TODAY);
    expect(past).toMatchObject({ kind: 'late', short: 'Past due', sentence: 'Past due by 1 d: not marked done' });
    expect(milestoneStatus({ dueDate: date(0) }, book, TODAY)).toMatchObject({ kind: 'none', short: '—' });
    expect(milestoneStatus({ dueDate: date(5) }, book, TODAY)).toMatchObject({ kind: 'none' });
    expect(milestoneStatus({ dueDate: date(-9), done: true }, book, TODAY).kind).toBe('done');
  });

  it('writes a long past-due count with a thousands separator, as the header does', () => {
    expect(milestoneStatus({ dueDate: '1000-01-01' }, book, TODAY).sentence).toMatch(/^Past due by \d{3},\d{3} d/);
  });

  it('says "late" and "est." in the cell, not a bare "+8 d" or a bare date', () => {
    expect(milestoneStatus({ dueDate: date(need - 8), measure: 'rec' }, book, TODAY).short).toBe('est. 8 d after due');
    expect(milestoneStatus({ dueDate: date(need), measure: 'rec' }, book, TODAY).short).toMatch(/^est\. [A-Z][a-z]{2} \d+$/);
    expect(milestoneStatus({ dueDate: date(need + 4), measure: 'rec' }, book, TODAY).short).toMatch(/^est\. /);
  });

  it('is at risk when the estimate lands on the date or the day before it, and late from a day after', () => {
    expect(milestoneStatus({ dueDate: date(need), measure: 'rec' }, book, TODAY).kind).toBe('risk');
    expect(milestoneStatus({ dueDate: date(need + 1), measure: 'rec' }, book, TODAY).kind).toBe('risk');
    expect(milestoneStatus({ dueDate: date(need + 2), measure: 'rec' }, book, TODAY).kind).toBe('ok');
    expect(milestoneStatus({ dueDate: date(need - 1), measure: 'rec' }, book, TODAY)).toMatchObject({ kind: 'late', short: 'est. 1 d after due' });
  });
});

describe('calc-follows-the-basis', () => {
  it('a faster own rate shrinks the work left and a slower one grows it; no argument is the standard', () => {
    const chapters = [ch('not_started', WPH * 2)];
    const base = calc(chapters, TODAY, day(10));
    expect(calc(chapters, TODAY, day(10), 0, WPH)).toEqual(base);
    const fast = calc(chapters, TODAY, day(10), 0, WPH * 2);
    expect(fast.remain).toBeCloseTo(base.remain / 2);
    expect(fast.days).toBeLessThan(base.days);
    expect(calc(chapters, TODAY, day(10), 0, WPH / 2).remain).toBeCloseTo(base.remain * 2);
  });

  it('changes the verdict', () => {
    const chapters = [ch('not_started', WPH * 3)];
    expect(calc(chapters, TODAY, day(10)).verdict).toBe('behind');
    expect(calc(chapters, TODAY, day(10), 0, WPH * 4).verdict).toBe('ok');
  });
});

describe('hours a day', () => {
  it('writes a positive pace under a twentieth of an hour as under a tenth, never 0.0', () => {
    expect(hoursPerDay(0.04)).toBe('<0.1 h/day');
    expect(hoursPerDay(0.05)).toBe('0.1 h/day');
    expect(hoursPerDay(0)).toBe('0.0 h/day');
  });
});

describe('a chapter with no words', () => {
  it('leaves the whole-book milestone and the Finished verdict agreeing: neither counts it', () => {
    const book = [ch('finalized'), ch('not_started', 0)];
    expect(calc(book, TODAY, day(30)).finished).toBe(true);
    expect(milestoneStatus({ dueDate: '2026-12-01', measure: 'all', done: false }, book, TODAY).kind).toBe('done');
    // A book of only empty chapters has nothing to finish.
    expect(calc([ch('not_started', 0)], TODAY, day(30)).finished).toBe(false);
  });
});

describe('a milestone the narrator ticks', () => {
  it('reads Done whatever the stages say: the tick is their own mark', () => {
    const status = milestoneStatus({ dueDate: '2026-12-01', measure: 'rec', done: true }, [ch('not_started')], TODAY);
    expect(status).toMatchObject({ kind: 'done', sentence: 'Done', short: '✓' });
  });
  it('is told apart from a tick the app worked out from the chapter marks', () => {
    const worked = milestoneStatus({ dueDate: '2026-12-01', measure: 'rec', done: false }, [ch('finalized')], TODAY);
    expect(worked.sentence).toMatch(/worked out from the chapter marks/);
  });
});

describe('a window of the first minutes that cuts a chapter', () => {
  it('counts the chapter for the share of its whole work left, the pessimistic approximation noted on milestoneStatus', () => {
    // A 30-minute chapter recorded to its half, a window of its first 15 minutes: the window's part is recorded, yet half the chapter's work left counts.
    const half: ScheduleChapter = {
      status: 'recording',
      words: WPH / 2,
      kind: 'narration',
      recordedSeconds: 0,
      recordedThrough: { paragraphId: 'p', word: 1, percent: 50, complete: false, source: 'booth', confident: true },
    };
    expect(remainFor([half], 'min15')).toBeCloseTo(0.5 * remainFor([half], 'proof'));
    expect(remainFor([half], 'min15')).toBeGreaterThan(0);
  });
});

describe('an absurd book', () => {
  it('names a real finish date and prints no Invalid Date, whatever the word count', () => {
    const book = [ch('not_started', 1e12)];
    const k = calc(book, TODAY, day(30));
    expect(Number.isNaN(k.finish.getTime())).toBe(false);
    const status = milestoneStatus({ dueDate: '2026-12-01', measure: 'all', done: false }, book, TODAY);
    expect(status.sentence).not.toMatch(/Invalid|NaN/);
    expect(fmtDY(k.finish, TODAY)).not.toMatch(/Invalid/);
    // The cap is a hundred years of days: raising it would fail here.
    expect(k.finish.getTime()).toBe(addDays(TODAY, 36_500).getTime());
  });
});
