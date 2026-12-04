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
// A status word compared (either side, also after destructuring: `st === 'finalized'`), in a searched array or a switch case, in an array or a Set made of status words (a constant that
// lists the done statuses), an object keyed by two or more status words (a record looked up by `c.status`); a call or an import of `reached`; the status order walked by position. A comparison split over lines is found too (see `splitOverLines`).
const ON_STATUS = new RegExp(
  [
    String.raw`[=!]==?\s*'${WORD}'`,
    String.raw`'${WORD}'\s*[=!]==?`,
    String.raw`\[[^\]]*'${WORD}'[^\]]*\]\s*\.(?:includes|some|indexOf)`,
    String.raw`\bcase\s+'${WORD}'`,
    String.raw`(?<![\w\])])\[(?:\s*'${WORD}'\s*,?)+\s*\]`,
    String.raw`\{[^{}]*['"]?\b${WORD}['"]?\s*:[^{}]*['"]?\b${WORD}['"]?\s*:`,
  ].join('|'),
);
const ON_STATUS_ALL = new RegExp(ON_STATUS.source, 'g');
const ANYWHERE = new RegExp(
  [String.raw`\breached\(`, String.raw`import\s*\{[^}]*\breached\b`, String.raw`\bSTATUS_ORDER\.(?:indexOf|findIndex|slice)`].join('|'),
);
const DONE_DECISION = { test: (line: string): boolean => ANYWHERE.test(line) || ON_STATUS.test(line) };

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
  {
    file: 'components/production/ProductionPage.tsx',
    line: "if (target === 'editing') return chapterId ? tools.openEditingCheck(chapterId) : go('/editing');",
    reason: 'a page target, tile key or tool kind named like a stage, not a chapter status',
  },
  {
    file: 'components/production/overview/KpiRow.tsx',
    line: "{key === 'recording' && targetInfo}",
    reason: 'a page target, tile key or tool kind named like a stage, not a chapter status',
  },
  {
    file: 'components/production/readiness/ReadinessPanel.tsx',
    line: "model.verdict === 'notchecked' && recommendation.from === 'recording' && checkRecording && (",
    reason: 'a page target, tile key or tool kind named like a stage, not a chapter status',
  },
  {
    file: 'components/production/useChapterTools.tsx',
    line: "{open?.kind === 'editing' && (",
    reason: 'a page target, tile key or tool kind named like a stage, not a chapter status',
  },
  {
    file: 'components/production/useChapterTools.tsx',
    line: "(open?.kind === 'track' ? open.chapterId : open?.kind === 'editing' ? open.chapter.id : open?.kind === 'credits' ? `credits-${open.credits}` : undefined);",
    reason: 'a page target, tile key or tool kind named like a stage, not a chapter status',
  },
  {
    file: 'components/production/productionFormat.ts',
    line: "const STAGE_WORD: Record<ChapterStatus, string> = { not_started: 'prep', recording: 'record', editing: 'edit', proofing: 'proof', finalized: 'final' };",
    reason: 'a word to draw for each stage, not a done decision',
  },
];

const offenders = (file: string, text: string): string[] =>
  text
    .split('\n')
    .map((line, index) => ({ line: line.trim(), number: index + 1 }))
    .filter(({ line }) => DONE_DECISION.test(line) && !ALLOWED.some((a) => a.file === file && a.line === line))
    .map(({ line, number }) => `${file}:${number}: ${line}`);

/** The comparisons written over more than one line (`status ===\n 'finalized'`): a match that holds a line break. */
const splitOverLines = (text: string): string[] => [...text.matchAll(ON_STATUS_ALL)].map((m) => m[0]).filter((m) => m.includes('\n'));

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
      "const { status: st } = c; return st === 'finalized';",
      "const DONE = new Set(['proofing', 'finalized']);",
      "new Set(['proofing', 'finalized']).has(chapter.status)",
      '({ not_started: 0, recording: 0, editing: 0, proofing: 1, finalized: 1 })[c.status]',
      "({ 'not_started': 0, 'finalized': 1 })[c.status]",
      "const DONE = ['editing', 'proofing', 'finalized'];",
    ]) {
      expect(DONE_DECISION.test(sample), sample).toBe(true);
    }
    expect(DONE_DECISION.test('STATUS_ORDER.map((status) => status)')).toBe(false);
    expect(DONE_DECISION.test("const label = STATUS_LABELS['finalized'];")).toBe(false);
    expect(splitOverLines("const done = c.status !==\n  'recording';")).toHaveLength(1);
    expect(splitOverLines("c.status ===\n  'finalized'")).toHaveLength(1);
    expect(splitOverLines("const a = 1;\nconst b = 'editing';")).toHaveLength(0);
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
    const found = files.flatMap((file) => {
      const text = readFileSync(join(SRC, file), 'utf8');
      return [...offenders(file, text), ...splitOverLines(text).map((m) => `${file}: ${m.replace(/\s+/g, ' ')}`)];
    });
    expect(found, 'use stageDone(status, stage) from chapterStatus.ts, or list a "which stage is it in" line in ALLOWED with its reason').toEqual([]);
  });
});
