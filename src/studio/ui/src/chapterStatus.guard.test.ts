// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Class guard (#3962, reuse): "is this stage done" is one rule, `stageDone` in `chapterStatus.ts` (recording from Editing, editing from Proofing, proofing from Finalized: the narrator's mark).
// Production's figures and pipeline cells, the Schedule's estimates and `recordedThrough.ts` ask it there; they do not compare a chapter's status with a stage name themselves.
// An in-progress check (`status === 'editing'` to say "Editing in progress") is not a done decision and is allowed.
const SRC = __dirname;
function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (/\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name)) yield path;
  }
}
const files = [...sources(SRC)]
  .map((path) => relative(SRC, path).split(sep).join('/'))
  .filter((file) => /^(components\/(production|schedule)\/|recordedThrough\.ts$)/.test(file));
// A call or an import of `reached` (aliased or not), a position in the status order (`STATUS_ORDER.indexOf`), a comparison of a status with 'finalized' (the only stage name that
// is only ever a done mark), and a `case 'finalized'` in a switch. 'editing' and 'proofing' are also the in-progress words ("Editing in progress"), so comparing with them is allowed.
const DONE_DECISION =
  /\breached\(|import\s*\{[^}]*\breached\b|\bSTATUS_ORDER\.(?:indexOf|findIndex|slice)|[=!]==?\s*'finalized'|'finalized'\s*[=!]==?|\bcase\s+'finalized'/;

describe('no stage-done decision outside chapterStatus.ts', () => {
  it('sees its own pattern', () => {
    expect(DONE_DECISION.test("reached(c.status, 'editing')")).toBe(true);
    expect(DONE_DECISION.test("c.status === 'finalized'")).toBe(true);
    expect(DONE_DECISION.test("c.status === 'editing'")).toBe(false);
    expect(DONE_DECISION.test("import { reached as past } from '../../chapterStatus';")).toBe(true);
    expect(DONE_DECISION.test('STATUS_ORDER.indexOf(c.status) >= 2')).toBe(true);
    expect(DONE_DECISION.test("switch (c.status) { case 'finalized': return 1; }")).toBe(true);
    expect(DONE_DECISION.test("c.status === 'proofing'")).toBe(false);
    expect(DONE_DECISION.test('STATUS_ORDER.map((status) => status)')).toBe(false);
  });
  it('asks stageDone in Production, the Schedule and recordedThrough', () => {
    expect(files.length).toBeGreaterThan(20);
    const offenders = files.filter((file) => DONE_DECISION.test(readFileSync(join(SRC, file), 'utf8')));
    expect(offenders, 'use stageDone(status, stage) from chapterStatus.ts').toEqual([]);
  });
});
