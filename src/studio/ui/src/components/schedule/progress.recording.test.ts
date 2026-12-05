// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ChapterStatus, RecordedThrough } from '../../api/contracts/manuscript';
import { bookFigures } from '../production/overview/overviewFigures';
import type { ProductionChapter } from '../production/composeOverview';
import { recordedPercent } from '../../recordedThrough';
import { PACE, RATIO, WPH } from './estimates';
import { parseIso } from './dates';
import { calc, milestoneStatus, recordedHoursOf, remainFor, scheduleChapters, type ScheduleChapter } from './progress';

const TODAY = parseIso('2026-10-01');
const DUE = parseIso('2026-12-31');
const through = (percent: number, complete = false): RecordedThrough => ({
  paragraphId: 'p',
  paragraph: 1,
  word: 1,
  percent,
  complete,
  source: 'booth',
  confident: true,
});
const chapter = (status: ChapterStatus, words = WPH, percent?: number, complete = false): ScheduleChapter => ({
  words,
  status,
  kind: 'narration',
  recordedSeconds: percent ? 100 : 0,
  ...(percent === undefined ? {} : { recordedThrough: through(percent, complete) }),
});
const recLeft = (chapters: ScheduleChapter[]) => calc(chapters, TODAY, DUE).recLeft;

describe('Recording left follows what is recorded', () => {
  it('is the whole book at its ratio with nothing recorded, and none with everything recorded', () => {
    expect(recLeft([chapter('not_started'), chapter('not_started')])).toBeCloseTo(2 * RATIO.rec);
    expect(recLeft([chapter('editing'), chapter('proofing'), chapter('finalized')])).toBe(0);
  });

  it('takes a part-recorded chapter at what is left of it, and a chapter at 100% at none, even while its stage still says recording', () => {
    expect(recLeft([chapter('recording', WPH, 50)])).toBeCloseTo(0.5 * RATIO.rec);
    expect(recLeft([chapter('recording', WPH, 100, true)])).toBe(0);
    expect(recLeft([chapter('recording', WPH, 0)])).toBeCloseTo(RATIO.rec);
  });

  it('is the total less the recorded, at the recording ratio, across a mix', () => {
    const book = [chapter('recording', WPH, 50), chapter('recording', WPH * 2, 100, true), chapter('not_started'), chapter('editing')];
    const total = WPH * 5;
    const recorded = WPH * (0.5 + 2 + 0 + 1);
    expect(recLeft(book)).toBeCloseTo(((total - recorded) / WPH) * RATIO.rec);
  });

  it('comes from the measured length when the host sent no percent', () => {
    expect(recLeft([{ words: WPH, status: 'recording', kind: 'narration', recordedSeconds: 900 }])).toBeCloseTo(0.75 * RATIO.rec);
  });

  it('leaves editing and proofing whole for a chapter recorded to 100% whose stage has not moved on', () => {
    const k = calc([chapter('recording', WPH, 100, true)], TODAY, DUE);
    expect(k.editLeft).toBeCloseTo(RATIO.edit);
    expect(k.proofLeft).toBeCloseTo(RATIO.proof);
  });

  it('is the same figure Production counts as not recorded yet, for the same chapters', () => {
    const book = [chapter('recording', WPH, 50), chapter('recording', WPH * 2, 100, true), chapter('not_started'), chapter('editing')];
    const rows = book.map((c, i) => ({
      id: `c${i}`,
      contentKind: 'narration',
      status: c.status,
      wordCount: c.words,
      recordedSeconds: c.recordedSeconds ?? null,
      recordedThrough: c.recordedThrough,
    }));
    const { words } = bookFigures(rows as unknown as ProductionChapter[], WPH);
    expect(recLeft(book)).toBeCloseTo(((words.total - words.recorded) / WPH) * RATIO.rec);
  });

  it('keeps recording left for a chapter the Booth prints below 100%', () => {
    // A host 0% with a long track prints 1%.
    const longTrack: ScheduleChapter = { words: WPH, status: 'recording', kind: 'narration', recordedSeconds: 7200, recordedThrough: through(0) };
    expect(recordedPercent({ recordedThrough: longTrack.recordedThrough, recordedSeconds: 7200, wordCount: WPH }, WPH)).toBe(1);
    expect(recLeft([longTrack])).toBeCloseTo(0.99 * RATIO.rec);
    // No host value and a track that reached the estimate prints 99%: only the host says done.
    const reached: ScheduleChapter = { words: WPH, status: 'recording', kind: 'narration', recordedSeconds: 3600 };
    expect(recordedPercent({ recordedSeconds: 3600, wordCount: WPH }, WPH)).toBe(99);
    expect(recLeft([reached])).toBeCloseTo(0.01 * RATIO.rec);
  });

  it('draws the chart and the Recording left row from one recorded figure, on both pages', () => {
    const rows = [
      { id: 'a', contentKind: 'narration', status: 'recording', wordCount: WPH, recordedSeconds: 1800, recordedThrough: through(50) },
      { id: 'b', contentKind: 'narration', status: 'recording', wordCount: WPH * 2, recordedSeconds: null },
      { id: 'c', contentKind: 'narration', status: 'editing', wordCount: WPH, recordedSeconds: 3600 },
      { id: 'd', contentKind: 'narration', status: 'recording', wordCount: WPH, recordedSeconds: 600, recordedThrough: through(65) },
    ] as unknown as ProductionChapter[];
    const chapters = scheduleChapters(rows);
    const hours = recordedHoursOf(chapters, WPH);
    // Hours recorded and Recording left are the same split of the book's words.
    expect(hours).toBeCloseTo(calc(chapters, TODAY, DUE).words / WPH - recLeft(chapters) / RATIO.rec);
    // Production's "Recorded audio" (the figure its chart plots) is that same number.
    // The two pages sum the same words x share, so they are equal to the bit, not just close.
    expect(bookFigures(rows, WPH).recordedHours).toBeCloseTo(hours, 12);
  });

  it('counts a chapter done for a phase only when the narrator marked it: a passing master changes nothing', () => {
    const rows = [
      { id: 'a', contentKind: 'narration', status: 'not_started', wordCount: WPH, recordedSeconds: null },
      { id: 'b', contentKind: 'narration', status: 'recording', wordCount: WPH * 2, recordedSeconds: null },
      { id: 'c', contentKind: 'narration', status: 'editing', wordCount: WPH, recordedSeconds: null },
      { id: 'd', contentKind: 'narration', status: 'proofing', wordCount: WPH, recordedSeconds: null },
      { id: 'e', contentKind: 'narration', status: 'finalized', wordCount: WPH, recordedSeconds: null },
    ] as unknown as ProductionChapter[];
    const master = Object.fromEntries(rows.map((r) => [r.id, { mastered: true, qc: 'PASS' }]));
    const k = calc(scheduleChapters(rows), TODAY, DUE, 0, WPH);
    // Recording is done from Editing, editing from Proofing, proofing from Finalized: the marks, nothing else.
    expect(k.recLeft).toBeCloseTo(3 * RATIO.rec);
    expect(k.editLeft).toBeCloseTo(4 * RATIO.edit);
    expect(k.proofLeft).toBeCloseTo(5 * RATIO.proof);
    // Production reads the same marks, with or without the delivery review.
    for (const review of [undefined, master]) {
      const { words } = bookFigures(rows, WPH, review);
      expect(k.recLeft).toBeCloseTo(((words.total - words.recorded) / WPH) * RATIO.rec);
      expect(k.editLeft).toBeCloseTo(((words.total - words.edited) / WPH) * RATIO.edit);
      expect(k.proofLeft).toBeCloseTo(((words.total - words.proofed) / WPH) * RATIO.proof);
    }
  });

  it('counts a host-complete chapter whole whatever audio is on its track, without marking anything done', () => {
    const complete: ScheduleChapter = { words: WPH, status: 'recording', kind: 'narration', recordedSeconds: 0, recordedThrough: through(100, true) };
    const k = calc([complete], TODAY, DUE);
    expect(k.recLeft).toBe(0);
    // The stage still says Recording: editing and proofing are all left, and the book is not finished.
    expect(k.editLeft).toBeCloseTo(RATIO.edit);
    expect(k.proofLeft).toBeCloseTo(RATIO.proof);
    expect(k.finished).toBe(false);
  });

  describe('on the narrator’s own rate, both pages read the per-chapter share at that rate', () => {
    // Seven chapters: part recorded by the measured length (no host value) and by the host, and one of each later stage.
    const sevenRows = (): ProductionChapter[] =>
      [
        ['recording', 4000, undefined],
        ['recording', 1500, 40],
        ['not_started', null, undefined],
        ['editing', 3000, undefined],
        ['proofing', 100, undefined],
        ['finalized', 9000, undefined],
        ['recording', 2500, undefined],
      ].map(([status, seconds, percent], i) => ({
        id: `c${i}`,
        contentKind: 'narration',
        status,
        wordCount: 9000 + i * 311,
        recordedSeconds: seconds,
        ...(percent === undefined ? {} : { recordedThrough: through(percent as number) }),
      })) as unknown as ProductionChapter[];

    it.each([9300, 8123, 9877])('at %i words an hour Not recorded yet, Recording left and the chart point are one figure', (wph) => {
      const rows = sevenRows();
      const chapters = scheduleChapters(rows);
      const { words, recordedHours } = bookFigures(rows, wph);
      expect(calc(chapters, TODAY, DUE, 0, wph).recLeft).toBeCloseTo(((words.total - words.recorded) / wph) * RATIO.rec);
      expect(recordedHoursOf(chapters, wph)).toBeCloseTo(recordedHours);
      // The share depends on the rate: reading it at the standard rate gives a different figure (so a page that dropped the rate fails here).
      if (wph !== WPH) expect(recordedHoursOf(chapters, WPH)).not.toBeCloseTo(recordedHoursOf(chapters, wph), 3);
    });

    it.each([9300, 8123, 9877])('a book with every chapter at Editing or later has exactly nothing unrecorded at %i words an hour', (wph) => {
      const rows = sevenRows().map((row, i) => ({ ...row, status: (['editing', 'proofing', 'finalized'] as const)[i % 3] }));
      const { words } = bookFigures(rows, wph);
      expect(words.total - words.recorded).toBe(0);
      expect(calc(scheduleChapters(rows), TODAY, DUE, 0, wph).recLeft).toBe(0);
    });
  });

  it('reaches the chapter list through scheduleChapters', () => {
    const [c] = scheduleChapters([{ status: 'recording', wordCount: WPH, contentKind: 'narration', recordedSeconds: 5, recordedThrough: through(40) }]);
    expect(c.recordedSeconds).toBe(5);
    expect(c.recordedThrough?.percent).toBe(40);
  });
});

describe('milestone estimates follow the pipeline order', () => {
  const ORDER = ['rec', 'edit', 'proof', 'editproof', 'all'] as const;
  const stages: ChapterStatus[] = ['not_started', 'recording', 'editing', 'proofing', 'finalized'];
  const books: ScheduleChapter[][] = [
    [chapter('not_started')],
    // Little left to edit, much to record: before the fix "All edited" was estimated before "All recorded".
    [chapter('not_started', WPH * 3), chapter('proofing', WPH * 0.1)],
    [chapter('recording', WPH * 3, 40), chapter('not_started', WPH * 0.2)],
    [chapter('finalized'), chapter('editing', WPH * 2), chapter('recording', WPH * 0.1, 100, true)],
    ...stages.map((s) => [chapter(s), chapter(s, WPH * 7, 30)]),
  ];

  it('keeps First N milestones within the whole book and ch(N) within ch(N+1)', () => {
    const numbered = (status: ChapterStatus, words = WPH, percent?: number) => chapter(status, words, percent);
    for (const book of [
      [numbered('not_started'), numbered('recording', WPH, 60), numbered('editing')],
      [numbered('proofing'), numbered('not_started', WPH * 3)],
    ]) {
      const all = remainFor(book, 'all');
      for (const m of ['ch1', 'ch2', 'ch3', 'min15', 'min60', 'checkpoint']) expect(remainFor(book, m)).toBeLessThanOrEqual(all + 1e-9);
      expect(remainFor(book, 'ch1')).toBeLessThanOrEqual(remainFor(book, 'ch2') + 1e-9);
      expect(remainFor(book, 'ch2')).toBeLessThanOrEqual(remainFor(book, 'ch3') + 1e-9);
      expect(remainFor(book, 'min15')).toBeLessThanOrEqual(remainFor(book, 'min60') + 1e-9);
      // The work of the first chapter is no less than recording alone: a chapter is edited after it is recorded.
      expect(remainFor(book, 'ch1')).toBeGreaterThanOrEqual(remainFor(book.slice(0, 1), 'rec') - 1e-9);
    }
  });

  it('never lets an earlier milestone come later than a later one, in hours or in days', () => {
    for (const book of books) {
      const hours = ORDER.map((m) => remainFor(book, m));
      for (let i = 1; i < hours.length; i += 1) expect(hours[i] + 1e-9).toBeGreaterThanOrEqual(hours[i - 1]);
      const days = hours.map((h) => Math.ceil(h / PACE));
      for (let i = 1; i < days.length; i += 1) expect(days[i]).toBeGreaterThanOrEqual(days[i - 1]);
    }
  });

  it('puts "All edited" no earlier than "All recorded" in the date the Schedule prints', () => {
    const book = [chapter('not_started', WPH * 3), chapter('proofing', WPH * 0.1)];
    const date = (measure: string) => /est\. (.*?)\)?$/.exec(milestoneStatus({ dueDate: '2027-12-31', measure, done: false }, book, TODAY).short)?.[1];
    const rec = date('rec');
    const edit = date('edit');
    expect(rec).toBeTruthy();
    expect(remainFor(book, 'edit')).toBeGreaterThan(remainFor(book, 'rec'));
    expect(Date.parse(`${edit} 2026`)).toBeGreaterThanOrEqual(Date.parse(`${rec} 2026`));
  });
});
