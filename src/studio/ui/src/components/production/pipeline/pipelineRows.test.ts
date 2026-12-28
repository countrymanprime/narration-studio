import { describe, expect, it } from 'vitest';
import { WPH } from '../../schedule/estimates';
import { buildPipelineRows, cellName, currentColumn, NOT_MEASURED, UNDER_WAY } from './pipelineRows';
import { chapter, creditsChapter, MID_BOOK, MID_BOOK_SOURCES, MID_BOOK_WITH_CREDITS } from './pipelineFixtures';

const rowsOf = (...args: Parameters<typeof buildPipelineRows>) => buildPipelineRows(...args);

describe('a stage the narrator has not marked is not shown done', () => {
  it('a Not started chapter with every proof note cleared does not show Proof done', () => {
    const [row] = rowsOf([chapter('c1', { status: 'not_started' })], { proof: { c1: { cleared: 4, total: 4 } } });
    expect(row!.cells.proof.kind).toBe('progress');
    expect(row!.cells.proof.text).toBe('100%');
    expect(row!.cells.proof.tip).toContain('not Finalized yet');
    // The accessible name carries the reason too, not only the tip.
    expect(row!.cells.proof.state).toContain('not Finalized yet');
    const [finalized] = rowsOf([chapter('c1', { status: 'finalized' })], { proof: { c1: { cleared: 4, total: 4 } } });
    expect(finalized!.cells.proof).toMatchObject({ kind: 'done', text: '✓' });
  });
});

describe('one-row-per-chapter-with-stage-cells', () => {
  it('makes a row for every chapter, in order', () => {
    expect(rowsOf(MID_BOOK).map((r) => r.id)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5']);
  });

  it('draws a tick for a stage that is done, a dash for one not started', () => {
    const [done, , , , fresh] = rowsOf(MID_BOOK, MID_BOOK_SOURCES);
    expect(done!.cells.record).toMatchObject({ kind: 'done', text: '✓' });
    expect(done!.cells.edit).toMatchObject({ kind: 'done', text: '✓' });
    expect(done!.cells.proof).toMatchObject({ kind: 'done', text: '✓' });
    expect(fresh!.cells.record).toMatchObject({ kind: 'none', text: '—' });
  });

  it('draws a record percent only from a measured length against the finished length', () => {
    const [recorded] = rowsOf([chapter('c1', { status: 'recording', wordCount: WPH, recordedSeconds: 1800 })]);
    expect(recorded!.cells.record).toMatchObject({ kind: 'progress', text: '50%' });
    const [unmeasured] = rowsOf([chapter('c1', { status: 'recording', recordedSeconds: null })]);
    expect(unmeasured!.cells.record.text).not.toMatch(/%/);
    expect(unmeasured!.cells.record.state).toBe('in progress');
  });

  it('never fills Edit with a percent: it has no measured fraction', () => {
    const [editing] = rowsOf([chapter('c1', { status: 'editing' })]);
    expect(editing!.cells.edit).toMatchObject({ kind: 'progress', state: 'in progress' });
    expect(editing!.cells.edit.text).not.toMatch(/%/);
  });

  it('reads a cell with no chapter-level source as not measured yet', () => {
    const [row] = rowsOf([chapter('c1', { status: 'finalized' })]);
    for (const column of ['prep', 'master', 'qc'] as const) {
      expect(row!.cells[column]).toMatchObject({ text: '—', tip: NOT_MEASURED });
    }
  });
});

it('says "Not read", not "Not measured yet", for a cell whose read failed (#4906)', () => {
  const [fresh, done] = rowsOf([chapter('c1'), chapter('c2', { status: 'finalized' })], { unread: { proof: true, prep: true, master: true } });
  for (const column of ['prep', 'proof', 'master', 'qc'] as const)
    expect(fresh!.cells[column]).toMatchObject({ kind: 'none', state: 'not read', tip: 'Not read' });
  // The stage is known, so its tick stays; the notes behind it are what was not read.
  expect(done!.cells.proof).toMatchObject({ kind: 'done', state: 'done, notes not read', tip: 'Proofed · Notes: Not read' });
});

it('says "Not read" for the pickups of a recorded chapter when their list could not be read, and still waits for the others (#4906)', () => {
  const [waiting, recorded] = rowsOf([chapter('c1', { status: 'recording' }), chapter('c2', { status: 'editing' })], { unread: { pickups: true } });
  expect(recorded!.cells.pickups).toMatchObject({ kind: 'none', state: 'not read', tip: 'Not read' });
  expect(waiting!.cells.pickups.tip).toBe('Waits for the full recording');
});

describe('prep-cell-reads-the-prep-record', () => {
  it('draws prepped as a tick, in progress as a half disc and not started as a dash, as before the empty circle (#1748) that read as a checkbox', () => {
    const rows = rowsOf([chapter('a'), chapter('b'), chapter('c')], { prep: { a: 'prepped', b: 'progress', c: 'none' } });
    expect(rows[0]!.cells.prep).toMatchObject({ kind: 'done', text: '✓', tip: 'Prepped' });
    expect(rows[1]!.cells.prep).toMatchObject({ kind: 'progress', text: UNDER_WAY, tip: 'Prep in progress' });
    expect(rows[2]!.cells.prep).toMatchObject({ kind: 'none', text: '—', state: 'not started', tip: 'Prep not started' });
  });
});

describe('cells-go-to-their-stage-and-chapter', () => {
  it('names the page each cell goes to', () => {
    const [row] = rowsOf(MID_BOOK);
    expect(Object.fromEntries(Object.entries(row!.cells).map(([column, c]) => [column, c.target]))).toEqual({
      prep: 'script',
      record: 'booth',
      edit: 'editing',
      proof: 'proof',
      pickups: 'pickups',
      master: 'master',
      qc: 'master',
    });
  });

  it('names a cell "<chapter>: <stage> <state>"', () => {
    const [row] = rowsOf([chapter('c1', { status: 'editing' })]);
    expect(cellName(row!.name, row!.cells.edit)).toBe('Chapter 1: Edit in progress');
  });
});

describe('proof-cell-counts-cleared-notes', () => {
  it('reads "N of M notes cleared" as the tip and the name', () => {
    const [row] = rowsOf([chapter('c2', { status: 'proofing' })], { proof: { c2: { cleared: 6, total: 9 } } });
    expect(row!.cells.proof.tip).toBe('6 of 9 notes cleared');
    expect(cellName(row!.name, row!.cells.proof)).toBe('Chapter 2: Proof 66%, 6 of 9 notes cleared');
  });

  it('reads Proofed for a finalized chapter with no notes, Not started for another', () => {
    const [proofed] = rowsOf([chapter('c1', { status: 'finalized' })]);
    expect(proofed!.cells.proof.tip).toBe('Proofed');
    const [fresh] = rowsOf([chapter('c1', { status: 'proofing' })]);
    expect(fresh!.cells.proof.tip).toBe('Not started');
  });
});

describe('proof-master-and-qc-cells-read-the-chapters-data', () => {
  it("derives the proof, master and QC cells from the chapter's data", () => {
    const chapters = [
      chapter('c1', { status: 'proofing' }),
      chapter('c2', { status: 'finalized' }),
      chapter('c3', { status: 'finalized' }),
      chapter('c4', { status: 'finalized' }),
    ];
    const rows = rowsOf(chapters, {
      proof: { c1: { cleared: 5, total: 10 } },
      master: { c2: { mastered: true, qc: 'PASS' }, c3: { mastered: true, qc: 'FAIL' }, c4: { mastered: false, qc: null } },
    });
    const [c1, c2, c3, c4] = rows;
    expect(c1!.cells.proof).toMatchObject({ kind: 'progress', text: '50%', tip: '5 of 10 notes cleared' });
    expect(c1!.cells.master.state).toBe('not measured yet');
    expect(c1!.cells.qc.tip).toBe(NOT_MEASURED);
    expect(c2!.cells.master).toMatchObject({ kind: 'done', tip: 'Mastered' });
    expect(c2!.cells.qc).toMatchObject({ kind: 'done', text: 'PASS' });
    expect(c3!.cells.qc).toMatchObject({ kind: 'open', text: 'FAIL', state: 'fails: FAIL' });
    expect(c4!.cells.master).toMatchObject({ kind: 'none', tip: 'Not mastered' });
    expect(c4!.cells.qc).toMatchObject({ kind: 'none', tip: 'Not checked' });
  });
});

describe('pickups-cell-waits-for-a-full-recording', () => {
  it('is a dash that goes nowhere until the chapter is recorded to the end', () => {
    const [row] = rowsOf([chapter('c1', { status: 'recording' })], { pickups: { c1: 3 } });
    expect(row!.cells.pickups).toMatchObject({ text: '—', go: false });
  });

  it('then shows the open count, and a done 0 for none (the mock)', () => {
    const rows = rowsOf([chapter('c1', { status: 'editing' }), chapter('c2', { status: 'editing' })], { pickups: { c1: 3, c2: 0 } });
    expect(rows[0]!.cells.pickups).toMatchObject({ kind: 'open', text: '3', tip: '3 open pickups' });
    expect(rows[1]!.cells.pickups).toMatchObject({ kind: 'done', text: '0', tip: 'No open pickups' });
  });

  it('says the count is project-wide when no per-chapter source answers', () => {
    const [row] = rowsOf([chapter('c1', { status: 'editing' })]);
    expect(row!.cells.pickups).toMatchObject({ text: '—', tip: 'Pickups are counted for the whole project' });
  });
});

describe('record-cell-shows-status-without-a-click', () => {
  it('carries the check freshness in the tip', () => {
    const [row] = rowsOf([chapter('c4', { status: 'recording' })], { checks: { c4: { kind: 'stale', reason: 'item_added', changedAt: null } } });
    expect(row!.cells.record.tip).toContain('Recording check: Out of date');
  });

  it.each([
    [{ kind: 'checking', percent: 40 } as const, 'Checking 40%'],
    [{ kind: 'never', changedAt: null } as const, 'Never checked'],
    [{ kind: 'needs_track', count: 2 } as const, 'Needs a track'],
    [{ kind: 'reading' } as const, 'Recording check: Reading tracks…'],
  ])('says %j', (check, text) => {
    const [row] = rowsOf([chapter('c4', { status: 'recording' })], { checks: { c4: check } });
    expect(row!.cells.record.tip).toContain(text);
  });
});

describe('currentColumn', () => {
  it('puts the chip on the stage the chapter is in', () => {
    expect(['not_started', 'recording', 'editing', 'proofing', 'finalized'].map((s) => currentColumn(s as never))).toEqual([
      'prep',
      'record',
      'edit',
      'proof',
      'qc',
    ]);
  });

  it('moves to Pickups while a proofing chapter has open pickups', () => {
    expect(currentColumn('proofing', 2)).toBe('pickups');
  });
});

describe('each-row-shows-what-is-recorded-next-to-the-estimate', () => {
  // The owner's book: 16 chapters linked to their tracks, audio on every one (17 h in the headline), every status still "not started".
  // The rows showed only the estimate, and the Record cell a dash, so nothing on the row said anything was recorded.
  const linked = Array.from({ length: 16 }, (_, i) => chapter(`c${i + 1}`, { recordedSeconds: 3825 }));

  it('shows the recorded length of every linked chapter, never a blank, whatever its status', () => {
    const rows = rowsOf(linked);
    expect(rows).toHaveLength(16);
    for (const row of rows) {
      expect(row.recorded).toMatchObject({ kind: 'measured', text: '1h 03m' });
      expect(row.recorded.label).toBe(`${row.name}: 1 hour 3 minutes recorded of about 1 hour estimated`);
      expect(row.estimate).toBe('1h 00m');
      // The audio is there, so Record is under way even though the chapter's stage still says not started.
      expect(row.cells.record).toMatchObject({ kind: 'progress', text: '99%' });
      expect(row.cells.record.tip).toContain('stage is still Not started');
    }
  });

  it('tells linked with nothing recorded from not linked, no readable project, two tracks, a missing track and not read', () => {
    const rows = rowsOf([
      chapter('a', { recordedSeconds: 0 }),
      chapter('b', { recordedUnavailable: 'unlinked' }),
      chapter('c', { recordedUnavailable: 'no_project' }),
      chapter('d', { recordedUnavailable: 'multiple_tracks' }),
      chapter('e', { recordedUnavailable: 'track_missing' }),
      chapter('f'),
    ]);
    expect(rows.map((r) => [r.recorded.kind, r.recorded.text])).toEqual([
      ['none', 'None yet'],
      ['none', 'Not linked'],
      ['none', 'No project'],
      ['none', 'Several tracks'],
      ['none', 'Track missing'],
      ['none', 'Not read'],
    ]);
    for (const row of rows) expect(row.recorded.text).not.toMatch(/^0h 00m$/);
    expect(rows[0]!.cells.record).toMatchObject({ kind: 'none', state: 'not started' });
  });

  it('says a ticked Record with no linked track is the chapter’s stage, not a measurement (#2634)', () => {
    // A stage set by hand, or left behind when the link was removed, stands with no track to measure.
    const [byHand, measured] = rowsOf([
      chapter('a', { status: 'editing', recordedUnavailable: 'unlinked' }),
      chapter('b', { status: 'editing', recordedSeconds: 600 }),
    ]);
    expect(byHand!.recorded.text).toBe('Not linked');
    expect(byHand!.cells.record).toMatchObject({ kind: 'done', text: '✓' });
    expect(byHand!.cells.record.tip).toBe('Recorded · the chapter’s stage; no track is linked, so no length is measured');
    expect(measured!.cells.record.tip).toBe('Recorded · 0h 10m recorded');
  });

  // #3735: a done stage beside a recording that stops short reads as both, only when the reach was measured.
  it('says both when the stage is done and the recording stops short, never from the track’s length estimate', () => {
    const through = { paragraphId: 'p-14', paragraph: 14, word: 3, percent: 58, complete: false, source: 'booth', confident: true } as const;
    const [short, whole, about, none] = rowsOf([
      chapter('a', { status: 'finalized', recordedSeconds: 600, recordedThrough: through }),
      chapter('b', { status: 'editing', recordedSeconds: 600, recordedThrough: { ...through, percent: 100, complete: true, source: 'proof' } }),
      chapter('c', { status: 'editing', recordedSeconds: 600, recordedThrough: { ...through, source: 'daw', confident: false } }),
      chapter('d', { status: 'editing', recordedSeconds: 600 }),
    ]);
    expect(short!.cells.record).toMatchObject({ kind: 'done', text: '✓', state: 'stage done, recorded through paragraph 14 (58%)' });
    expect(short!.cells.record.tip).toBe('The chapter’s stage is Recorded · Recorded through ¶ 14 (58%) · 0h 10m recorded');
    for (const row of [whole!, about!, none!]) expect(row.cells.record).toMatchObject({ state: 'done', tip: 'Recorded · 0h 10m recorded' });
  });

  it('says in its tip and name how far the chapter is recorded (#2251): through which paragraph, to the end, or about for the track’s length', () => {
    const through = { paragraphId: 'p-12', paragraph: 12, word: 3, percent: 38, complete: false, source: 'booth', confident: true } as const;
    const [part, whole, about, unnumbered, unlinked] = rowsOf([
      chapter('c1', { recordedSeconds: 1500, recordedThrough: through }),
      chapter('c2', { recordedSeconds: 3600, recordedThrough: { ...through, paragraph: 40, percent: 100, complete: true, source: 'proof' } }),
      chapter('c3', { recordedSeconds: 1080, recordedThrough: { ...through, percent: 30, source: 'daw', confident: false } }),
      chapter('c4', { recordedSeconds: 1500, recordedThrough: { ...through, paragraph: undefined } }),
      chapter('c5', { recordedUnavailable: 'unlinked', recordedThrough: through }),
    ]);
    expect(part!.recorded.label).toBe('Chapter 1: 25 minutes recorded of about 1 hour estimated, recorded through paragraph 12 (38%)');
    expect(part!.recorded.tip).toBe(
      '0h 25m recorded of about 1h 00m estimated · on the linked track in the saved project, before editing · Recorded through ¶ 12 (38%)',
    );
    expect(whole!.recorded.tip).toContain(' · Recorded to the end');
    expect(whole!.recorded.label).toBe('Chapter 2: 1 hour recorded of about 1 hour estimated, recorded to the end');
    expect(about!.recorded.label).toContain('recorded through about paragraph 12 (~30%)');
    expect(about!.recorded.tip).toContain('Recorded through about ¶ 12 (~30%, from the track’s length)');
    // A host without the paragraph number says the share alone, never a made-up ¶.
    expect(unnumbered!.recorded.label).toMatch(/, recorded through 38%$/);
    // Proof and the Booth's takes say how far a chapter is recorded even when no track is linked to measure.
    expect(unlinked!.recorded).toMatchObject({ kind: 'none', text: 'Not linked' });
    expect(unlinked!.recorded.label).toBe('Chapter 5: recorded not linked, recorded through paragraph 12 (38%)');
  });

  it('draws the Record percent from how far the chapter is recorded, so the board and the Booth agree', () => {
    const through = { paragraphId: 'p-12', paragraph: 12, word: 3, percent: 38, complete: false, source: 'booth', confident: true } as const;
    const [part, whole, none] = rowsOf([
      chapter('c1', { status: 'recording', recordedSeconds: 2700, recordedThrough: through }),
      chapter('c2', { status: 'recording', recordedSeconds: 3600, recordedThrough: { ...through, percent: 100, complete: true } }),
      chapter('c3', { status: 'recording', recordedSeconds: 1800 }),
    ]);
    expect(part!.cells.record).toMatchObject({ kind: 'progress', text: '38%', state: '38% recorded' });
    expect(part!.cells.record.tip).toContain('Recorded through ¶ 12 (38%)');
    expect(whole!.cells.record).toMatchObject({ kind: 'progress', text: '100%', state: '100% recorded' });
    expect(whole!.cells.record.tip).toContain('Recorded to the end');
    expect(none!.cells.record).toMatchObject({ kind: 'progress', text: '50%' });
  });

  it('never shows under a minute of audio as 0h 00m, and shows a dash for a chapter with no words to estimate from', () => {
    const [short] = rowsOf([chapter('c1', { recordedSeconds: 20, wordCount: 0 })]);
    expect(short!.recorded.text).toBe('<0h 01m');
    expect(short!.estimate).toBe('—');
    expect(short!.recorded.label).toBe('Chapter 1: less than a minute recorded, no estimate');
  });

  it('lists the credits as chapters: the opening first, the closing last, drawn through the one format', () => {
    const rows = rowsOf(MID_BOOK_WITH_CREDITS, { ...MID_BOOK_SOURCES, prep: { 'credits-opening': 'prepped' } });
    expect(rows.map((r) => r.id)).toEqual(['credits-opening', 'c1', 'c2', 'c3', 'c4', 'c5', 'credits-closing']);
    expect(rows[0]!.name).toBe('Opening credits');
    expect(rows[0]!.cells.prep.kind).toBe('done');
    expect(rows[0]!.cells.record.kind).toBe('done');
    expect(rows[0]!.cells.master.state).toBe('not measured yet');
  });

  it('draws a credits chapter with no logged time and no readiness as a chapter without them', () => {
    const [credits, plain] = rowsOf([
      creditsChapter('opening', { status: 'editing', recordedSeconds: 31 }),
      chapter('c1', { status: 'editing', recordedSeconds: 31 }),
    ]);
    expect(credits!.cells.edit).toMatchObject({ kind: plain!.cells.edit.kind, text: plain!.cells.edit.text, state: plain!.cells.edit.state });
  });
});

// R3 (qa round 3): "about" never stands before "<0h 01m", in the Rec. figure's name or the Record cell's tip.
describe('about-before-an-under-a-minute-estimate', () => {
  it('says "of <0h 01m estimated" in the tip and "of less than a minute estimated" in the name, and keeps "about" before any other figure', () => {
    const [tiny] = rowsOf([chapter('c1', { status: 'recording', wordCount: 3, recordedSeconds: 1 })]);
    expect(tiny!.cells.record.tip).toContain('of <0h 01m');
    expect(tiny!.cells.record.tip).not.toMatch(/about <0h/);
    expect(tiny!.recorded.label).toContain('of less than a minute estimated');
    expect(tiny!.recorded.label).not.toMatch(/about less than/);
    const [normal] = rowsOf([chapter('c1', { status: 'recording', wordCount: WPH, recordedSeconds: 1800 })]);
    expect(normal!.cells.record.tip).toContain('of about 1h 00m');
    expect(normal!.recorded.label).toContain('of about 1 hour estimated');
  });
});

// S1 (qa delta): the Record cell never says 0% beside audio. A host 0 with audio on the track reads 1%; a host 0 with none reads 0%.
describe('record-percent-with-a-host-zero', () => {
  const zero = { paragraphId: 'p1', word: 0, percent: 0, complete: false, source: 'booth' as const, confident: true };
  it('reads 1% when the track holds audio and 0% when it holds none', () => {
    const [withAudio] = rowsOf([chapter('c1', { status: 'recording', wordCount: WPH, recordedSeconds: 12, recordedThrough: zero })]);
    expect(withAudio!.cells.record.text).toBe('1%');
    const [none] = rowsOf([chapter('c1', { status: 'recording', wordCount: WPH, recordedSeconds: 0, recordedThrough: zero })]);
    expect(none!.cells.record.text).toBe('0%');
  });
  it('reads 1% for a few seconds of audio against an hour, never 0%', () => {
    const [few] = rowsOf([chapter('c1', { status: 'recording', wordCount: WPH, recordedSeconds: 5 })]);
    expect(few!.cells.record.text).toBe('1%');
  });
});

// T1 (qa delta): a host 0 with audio on the track says one percent everywhere on the row: the cell, its tip and the Rec. figure's tip and name (the cell said 1%, the tips 0%).
describe('a-host-zero-with-audio-says-one-percent', () => {
  const zero = { paragraphId: 'p1', paragraph: 1, word: 0, percent: 0, complete: false, source: 'booth' as const, confident: true };
  it('prints 1% in the cell, its tip, the Rec. tip and the Rec. name when audio is on the track, and 0% in all four when it is not', () => {
    const [withAudio] = rowsOf([chapter('c1', { status: 'recording', wordCount: WPH, recordedSeconds: 12, recordedThrough: zero })]);
    expect(withAudio!.cells.record.text).toBe('1%');
    expect(withAudio!.cells.record.state).toBe('1% recorded');
    expect(withAudio!.cells.record.tip).toContain('(1%)');
    expect(withAudio!.recorded.tip).toContain('(1%)');
    expect(withAudio!.recorded.label).toContain('(1%)');
    expect(`${withAudio!.cells.record.tip} ${withAudio!.recorded.tip} ${withAudio!.recorded.label}`).not.toMatch(/\(0%/);
    const [none] = rowsOf([chapter('c1', { status: 'recording', wordCount: WPH, recordedSeconds: 0, recordedThrough: zero })]);
    expect(none!.cells.record.text).toBe('0%');
    expect(none!.cells.record.tip).toContain('(0%)');
  });
});

// #3869 (intent review): under one second is no audio on Production too. The row says exactly what it says for 0 s (Rec. "None yet", the Record cell, their tips and names), never
// "0%" beside "<0h 01m"; one second is audio and says 1% beside "<0h 01m".
describe('audio under one second reads as no audio on the row', () => {
  const zero = { paragraphId: 'p1', paragraph: 1, word: 0, percent: 0, complete: false, source: 'booth' as const, confident: true };
  for (const status of ['not_started', 'recording', 'editing'] as const) {
    for (const host of [undefined, zero]) {
      for (const seconds of [0.5, 0.99]) {
        it(`${status}, ${host ? 'host 0' : 'no host percent'}, ${seconds} s equals 0 s`, () => {
          const make = (recordedSeconds: number) => rowsOf([chapter('c1', { status, wordCount: WPH, recordedSeconds, recordedThrough: host })])[0]!;
          const none = make(0);
          const under = make(seconds);
          expect(under.cells.record).toEqual(none.cells.record);
          expect(under.recorded).toEqual(none.recorded);
          expect(`${under.cells.record.tip} ${under.recorded.tip} ${under.recorded.label}`).not.toContain('<0h 01m');
        });
      }
    }
  }
  it('says 1% beside <0h 01m at one second', () => {
    const [row] = rowsOf([chapter('c1', { status: 'recording', wordCount: WPH, recordedSeconds: 1, recordedThrough: zero })]);
    expect(row!.cells.record.text).toBe('1%');
    expect(row!.recorded.text).toBe('<0h 01m');
    expect(row!.recorded.tip).toContain('(1%)');
  });
});

// #3869 (qa delta B1 and B2): the Record cell says 0% exactly when the Rec. figure says no audio, and under a second on a not-started chapter is not "recording under way".
describe('the Rec. figure and the Record cell agree about audio', () => {
  const zero = { paragraphId: 'p1', paragraph: 1, word: 0, percent: 0, complete: false, source: 'booth' as const, confident: true };
  it('a row never shows a measured Rec. figure beside 0% recorded', () => {
    for (const host of [undefined, zero]) {
      for (const seconds of [0, 0.001, 0.5, 0.999999, 1, 12]) {
        const [row] = rowsOf([chapter('c1', { status: 'recording', wordCount: WPH, recordedSeconds: seconds, recordedThrough: host })]);
        expect(row!.cells.record.text === '0%', `${host ? 'host 0' : 'no host'}, ${seconds} s`).toBe(row!.recorded.kind === 'none');
      }
    }
  });
  it('under a second of audio on a not-started chapter is not recording under way', () => {
    const cellOf = (recordedSeconds: number) => rowsOf([chapter('c1', { status: 'not_started', wordCount: WPH, recordedSeconds })])[0]!.cells.record;
    for (const seconds of [0.001, 0.5, 0.999999]) expect(cellOf(seconds), `${seconds} s`).toEqual(cellOf(0));
    expect(cellOf(1).text).toBe('1%');
  });
});

describe('a chapter linked to a track not saved yet (#3416)', () => {
  it('says Not saved yet where the saved file would call the track missing', () => {
    const missing = chapter('c1', { recordedSeconds: null, recordedUnavailable: 'track_missing' });
    expect(rowsOf([missing])[0]!.recorded).toMatchObject({ kind: 'none', text: 'Track missing' });
    expect(rowsOf([missing], { notSaved: new Set(['c1']) })[0]!.recorded).toMatchObject({ kind: 'none', text: 'Not saved yet' });
  });
});

describe('a missing track while REAPER did not answer (#3416)', () => {
  it('says Can’t tell in the Rec. column', () => {
    const missing = chapter('c1', { recordedSeconds: null, recordedUnavailable: 'track_missing' });
    expect(rowsOf([missing], { unchecked: new Map([['c1', { label: 'Can’t tell', why: 'REAPER did not answer' }]]) })[0]!.recorded).toMatchObject({
      kind: 'none',
      text: 'Can’t tell',
      label: expect.stringMatching(/: can’t tell, REAPER did not answer$/),
    });
  });
});

describe('a chapter longer than one delivery file may be (#3788)', () => {
  const lengthLimit = { minutes: 120, owner: 'ACX’s' };
  const long = chapter('c1', { status: 'not_started', wordCount: WPH * 3 });

  it('says so for its Est. cell, with the minutes shown and the profile’s limit', () => {
    const [row] = rowsOf([long], { lengthLimit });
    expect(row!.tooLong).toBe('About 180 min, over ACX’s 120 min limit for one file. Plan where to split it.');
  });

  it('says nothing without a limit, for a shorter chapter, for credits or once it is recorded', () => {
    expect(rowsOf([long])[0]!.tooLong).toBeUndefined();
    expect(rowsOf([chapter('c1', { status: 'not_started', wordCount: WPH })], { lengthLimit })[0]!.tooLong).toBeUndefined();
    expect(rowsOf([creditsChapter('opening', { status: 'not_started', wordCount: WPH * 3 })], { lengthLimit })[0]!.tooLong).toBeUndefined();
    expect(rowsOf([{ ...long, status: 'editing' }], { lengthLimit })[0]!.tooLong).toBeUndefined();
  });
});
