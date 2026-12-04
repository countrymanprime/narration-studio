// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Class guard (#3962, reuse): "is this stage done" is one rule, `stageDone` in `chapterStatus.ts` (recording from Editing, editing from Proofing, proofing from Finalized: the narrator's mark).
// Production's figures and pipeline cells, the Schedule's estimates and `recordedThrough.ts` ask it there. They do not compare a chapter's status with any of the five status words,
// match one in an array or a switch, or walk the status order themselves: each of those can restate the rule (a `!== 'not_started' && !== 'recording'` is "recording done" again).
// What is allowed is a place that says which stage a chapter is IN (a column to draw, a note, the chapter to offer), listed in ALLOWED below with its reason: the line must match exactly.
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

const WORD = `(?:not_started|recording|editing|proofing|finalized)`;
// A status word compared (either side), in a searched array or a switch case, on a line that names a status; a call or an import of `reached`; the status order walked by position.
// (A page target or a tile key that happens to be called 'editing' is not a chapter's status and is not matched.)
const ON_STATUS = new RegExp(
  [
    String.raw`[=!]==?\s*'${WORD}'`,
    String.raw`'${WORD}'\s*[=!]==?`,
    String.raw`\[[^\]]*'${WORD}'[^\]]*\]\s*\.(?:includes|some|indexOf)`,
    String.raw`\bcase\s+'${WORD}'`,
  ].join('|'),
);
const ANYWHERE = new RegExp(
  [String.raw`\breached\(`, String.raw`import\s*\{[^}]*\breached\b`, String.raw`\bSTATUS_ORDER\.(?:indexOf|findIndex|slice)`].join('|'),
);
const DONE_DECISION = { test: (line: string): boolean => ANYWHERE.test(line) || (ON_STATUS.test(line) && /[sS]tatus/.test(line)) };

/** The lines that say which stage a chapter is IN, not whether a stage is done: file, the trimmed line, and why it stays. */
const ALLOWED: ReadonlyArray<{ file: string; line: string; reason: string }> = [
  {
    file: 'components/production/ProductionPage.tsx',
    line: "const recordingChapter = narrated.find((c) => c.status === 'recording');",
    reason: 'the chapter Next up offers to record: the first one at Recording, an offer and not a done decision',
  },
  {
    file: 'components/production/pipeline/pipelineRows.ts',
    line: "const stageNote = chapter.status === 'recording' ? '' : ' · The chapter’s stage is still Not started';",
    reason: 'a note for a chapter with audio whose stage is Not started',
  },
  {
    file: 'components/production/pipeline/pipelineRows.ts',
    line: "if (chapter.status === 'recording' || audio) {",
    reason: 'recording under way: the stage says Recording or audio is on the track',
  },
  {
    file: 'components/production/pipeline/pipelineRows.ts',
    line: "if (chapter.status === 'editing') return underWay('edit', 'editing', 'Editing in progress');",
    reason: 'the Edit cell says editing is in progress, not done',
  },
  {
    file: 'components/production/pipeline/pipelineRows.ts',
    line: "if (status === 'not_started') return 'prep';",
    reason: 'the column the chapter is in (the readiness chip sits on it)',
  },
  { file: 'components/production/pipeline/pipelineRows.ts', line: "if (status === 'recording') return 'record';", reason: 'the column the chapter is in' },
  { file: 'components/production/pipeline/pipelineRows.ts', line: "if (status === 'editing') return 'edit';", reason: 'the column the chapter is in' },
  {
    file: 'components/production/pipeline/pipelineRows.ts',
    line: "if (status === 'proofing') return openPickups > 0 ? 'pickups' : 'proof';",
    reason: 'the column the chapter is in',
  },
];

const offenders = (file: string, text: string): string[] =>
  text
    .split('\n')
    .map((line, index) => ({ line: line.trim(), number: index + 1 }))
    .filter(({ line }) => DONE_DECISION.test(line) && !ALLOWED.some((a) => a.file === file && a.line === line))
    .map(({ line, number }) => `${file}:${number}: ${line}`);

describe('no stage-done decision outside chapterStatus.ts', () => {
  it('sees each way of restating the rule', () => {
    for (const sample of [
      "reached(c.status, 'editing')",
      "c.status === 'finalized'",
      "c.status === 'editing'",
      "chapter.status !== 'not_started' && chapter.status !== 'recording'",
      "status === 'not_started' || status === 'recording'",
      "['proofing', 'finalized'].includes(chapter.status)",
      "import { reached as past } from '../../chapterStatus';",
      'STATUS_ORDER.indexOf(c.status) >= 2',
      "switch (c.status) { case 'finalized': return 1; }",
    ]) {
      expect(DONE_DECISION.test(sample), sample).toBe(true);
    }
    expect(DONE_DECISION.test('STATUS_ORDER.map((status) => status)')).toBe(false);
    expect(DONE_DECISION.test("const label = STATUS_LABELS['finalized'];")).toBe(false);
    expect(DONE_DECISION.test("if (target === 'editing') return go('/editing');")).toBe(false);
  });
  it('keeps every allowed line real', () => {
    for (const a of ALLOWED)
      expect(
        readFileSync(join(SRC, a.file), 'utf8')
          .split('\n')
          .map((l) => l.trim()),
        `${a.file}: ${a.line}`,
      ).toContain(a.line);
  });
  it('asks stageDone in Production, the Schedule and recordedThrough', () => {
    expect(files.length).toBeGreaterThan(20);
    const found = files.flatMap((file) => offenders(file, readFileSync(join(SRC, file), 'utf8')));
    expect(found, 'use stageDone(status, stage) from chapterStatus.ts, or list a "which stage is it in" line in ALLOWED with its reason').toEqual([]);
  });
});
