import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  aggregateFiles,
  aggregatePackages,
  blobName,
  blobProblems,
  entriesForPackages,
  evaluate,
  FLOORS_PATH,
  floorFor,
  formatFloors,
  groupPackages,
  normalizePytestReport,
  normalizeVitestSummary,
  parseShard,
  parseGroups,
  parseGoCover,
  raiseFloors,
  RAISE_MARGIN,
  report,
  packageFolder,
  raceScope,
  goCommands,
  goTestPlan,
  goTestRuns,
  racePackages,
  raceSkippedRuns,
  raceSkippedTests,
  splitRacePackages,
  touchedPackages,
  TARGET,
  validateFloors,
} from './coverage-gate.mjs';

const entry = (over = {}) => ({ tool: 'go', project: 'src/studio/desktop', path: 'internal/importer', floor: 85, ...over });

test('parses per-package statement coverage from `go test -cover` output', () => {
  const output = [
    'ok  \texample.com/app\t3.2s\tcoverage: 56.5% of statements',
    '\texample.com/app/cmd/tool\t\tcoverage: 0.0% of statements',
    'ok  \texample.com/app/internal/importer\t(cached)\tcoverage: 85.1% of statements',
    '?   \texample.com/app/internal/empty\t[no test files]',
    'ok  \texample.com/app/internal/types\t0.2s\tcoverage: [no statements]',
    'FAIL\texample.com/app/internal/broken\t0.1s',
  ].join('\n');
  assert.deepEqual(parseGoCover(output, 'example.com/app'), [
    { path: '.', pct: 56.5 },
    { path: 'cmd/tool', pct: 0 },
    { path: 'internal/importer', pct: 85.1 },
  ]);
});

// A `go list -json` package, with its files' text in `files` instead of on disk.
const goPackage = (name, { imports = [], testImports = [], source = 'package p\n', tests = null } = {}) => ({
  ImportPath: `example.com/app/${name}`,
  Dir: `/app/${name}`,
  GoFiles: ['p.go'],
  TestGoFiles: tests === null ? [] : ['p_test.go'],
  Imports: imports,
  TestImports: testImports,
  files: { [`/app/${name}/p.go`]: source, [`/app/${name}/p_test.go`]: tests ?? '' },
});
const split = (packages) => splitRacePackages(packages, (path) => packages.flatMap((pkg) => Object.entries(pkg.files)).find(([file]) => file === path.replaceAll('\\', '/'))[1]);

test('races a package whose source takes a lock, uses an atomic, starts a goroutine or makes a channel', () => {
  const { race, plain } = split([
    goPackage('mutex', { imports: ['sync'] }),
    goPackage('atomic', { imports: ['sync/atomic'] }),
    goPackage('goroutine', { source: 'package p\nfunc f() { go s.run(ctx) }\n' }),
    goPackage('closure', { source: 'package p\nfunc f() {\n\tgo func() {}()\n}\n' }),
    goPackage('channel', { source: 'package p\nvar done = make(chan struct{})\n' }),
    goPackage('math', { imports: ['math'], source: 'package p\nfunc gain(x float64) float64 { return x * 2 }\n' }),
  ]);
  assert.deepEqual(race, ['example.com/app/mutex', 'example.com/app/atomic', 'example.com/app/goroutine', 'example.com/app/closure', 'example.com/app/channel']);
  assert.deepEqual(plain, ['example.com/app/math']);
});

test('races a package whose tests start goroutines or synchronise, but not one whose tests only call t.Parallel', () => {
  const { race, plain } = split([
    goPackage('stress', { tests: 'package p\nfunc TestX(t *testing.T) { go read() }\n' }),
    goPackage('waitgroup', { testImports: ['sync', 'testing'], tests: 'package p\n' }),
    goPackage('parallel', { testImports: ['testing'], tests: 'package p\nfunc TestX(t *testing.T) { t.Parallel() }\n' }),
  ]);
  assert.deepEqual(race, ['example.com/app/stress', 'example.com/app/waitgroup']);
  assert.deepEqual(plain, ['example.com/app/parallel']);
});

test('races a package that starts goroutines through errgroup or behind a string holding //', () => {
  const { race } = split([
    goPackage('errgroup', { imports: ['golang.org/x/sync/errgroup'], source: 'package p\nfunc f() { g.Go(work) }\n' }),
    goPackage('url', { source: 'package p\nfunc f() { client := "https://example.com"; go worker.run(client) }\n' }),
  ]);
  assert.deepEqual(race, ['example.com/app/errgroup', 'example.com/app/url']);
});

test('does not mistake the word go in a comment or a go test command line for a goroutine', () => {
  const { plain } = split([goPackage('docs', { source: 'package p\n// Run go test ./... to go over it; go\n' })]);
  assert.deepEqual(plain, ['example.com/app/docs']);
});

test('aggregates files under a directory or a single file, never a sibling with the same prefix', () => {
  const files = [
    { path: 'src/hooks/a.ts', covered: 9, total: 10 },
    { path: 'src/hooks/b.ts', covered: 1, total: 10 },
    { path: 'src/hooks-extra/c.ts', covered: 0, total: 100 },
    { path: 'src/state.ts', covered: 49, total: 49 },
  ];
  assert.equal(aggregateFiles(files, 'src/hooks'), 50);
  assert.equal(aggregateFiles(files, 'src/state.ts'), 100);
  assert.equal(aggregateFiles(files, 'src/missing'), null);
  assert.equal(aggregateFiles([{ path: 'src/types/t.ts', covered: 0, total: 0 }], 'src/types'), 100, 'a directory with nothing to cover is fully covered');
});

test('finds a Go package by its module-relative directory only', () => {
  const packages = [{ path: 'internal/importer', pct: 85.1 }];
  assert.equal(aggregatePackages(packages, 'internal/importer'), 85.1);
  assert.equal(aggregatePackages(packages, 'internal'), null);
});

test('passes a value at its floor and fails one below it, naming the entry and both numbers', () => {
  const atFloor = evaluate([entry()], () => 85);
  assert.deepEqual(atFloor.failures, []);
  const below = evaluate([entry()], () => 84.9);
  assert.equal(below.failures.length, 1);
  assert.match(below.failures[0], /go src\/studio\/desktop internal\/importer/);
  assert.match(below.failures[0], /84\.9%/);
  assert.match(below.failures[0], /floor 85%/);
});

test('fails an entry with no coverage data instead of skipping it', () => {
  const result = evaluate([entry()], () => null);
  assert.equal(result.failures.length, 1);
  assert.match(result.failures[0], /no coverage data/);
});

test('reports a ratchet note when coverage has risen well past the floor', () => {
  assert.equal(evaluate([entry({ floor: 85 })], () => 85 + RAISE_MARGIN - 0.5).notes.length, 0);
  const risen = evaluate([entry({ floor: 85 })], () => 90.4);
  assert.equal(risen.failures.length, 0);
  assert.equal(risen.notes.length, 1);
  assert.match(risen.notes[0], /raise .* to 90/);
});

test('raises floors to the rounded-down measurement and never lowers one', () => {
  const doc = { entries: [entry({ floor: 85 }), entry({ path: 'internal/recents', floor: 85 })] };
  const measure = (e) => ({ 'internal/importer': 91.9, 'internal/recents': 80 })[e.path];
  const next = raiseFloors(doc, measure);
  assert.deepEqual(
    next.entries.map((e) => e.floor),
    [91, 85],
  );
  assert.notEqual(next, doc, 'the input is not mutated');
  assert.equal(doc.entries[0].floor, 85);
});

test('the floor for a new logic directory is the target; a lower floor needs a written reason', () => {
  assert.equal(TARGET, 80);
  assert.deepEqual(validateFloors({ entries: [entry({ floor: 80 })] }), []);
  assert.match(validateFloors({ entries: [entry({ floor: 79 })] }).join('\n'), /below the 80% target and has no reason/);
  assert.deepEqual(validateFloors({ entries: [entry({ floor: 79, reason: 'baseline of 2026-09-20; properties raise it' })] }), []);
});

test('rejects malformed, duplicate and out-of-range entries', () => {
  const problems = (entries) => validateFloors({ entries }).join('\n');
  assert.match(problems([entry({ tool: 'jest' })]), /unknown tool/);
  assert.match(problems([entry({ floor: 101 })]), /between 0 and 100/);
  assert.match(problems([entry({ floor: 84.5 })]), /whole number/);
  assert.match(problems([entry(), entry()]), /duplicate/);
  assert.match(problems([entry({ path: '' })]), /project and path/);
});

test('normalizes Vitest json-summary paths to project-relative forward slashes', () => {
  const summary = {
    total: { lines: { total: 1, covered: 1 } },
    'C:\\repo\\src\\studio\\ui\\src\\state.ts': { lines: { total: 49, covered: 49 } },
    '/repo/src/studio/ui/src/hooks/useThing.ts': { lines: { total: 4, covered: 2 } },
  };
  assert.deepEqual(normalizeVitestSummary(summary, 'c:\\repo\\src\\studio\\ui'), [
    { path: 'src/state.ts', covered: 49, total: 49 },
    { path: '/repo/src/studio/ui/src/hooks/useThing.ts', covered: 2, total: 4 },
  ]);
  assert.deepEqual(normalizeVitestSummary({ '/repo/src/studio/ui/src/hooks/useThing.ts': { lines: { total: 4, covered: 2 } } }, '/repo/src/studio/ui'), [
    { path: 'src/hooks/useThing.ts', covered: 2, total: 4 },
  ]);
});

test('normalizes a coverage.py json report', () => {
  const report = {
    files: {
      'src\\studio\\libs\\python\\narration_common\\manuscript.py': { summary: { covered_lines: 13, num_statements: 35 } },
      'src/studio/sidecars/manuscript-teleprompter/core/script_tracker.py': { summary: { covered_lines: 146, num_statements: 147 } },
    },
  };
  assert.deepEqual(normalizePytestReport(report), [
    { path: 'src/studio/libs/python/narration_common/manuscript.py', covered: 13, total: 35 },
    { path: 'src/studio/sidecars/manuscript-teleprompter/core/script_tracker.py', covered: 146, total: 147 },
  ]);
});

test('the checked-in floors file is valid and is exactly what --update would write', () => {
  const text = readFileSync(FLOORS_PATH, 'utf8');
  const doc = JSON.parse(text);
  assert.deepEqual(validateFloors(doc), []);
  assert.ok(doc.entries.length > 0);
  assert.equal(formatFloors(doc), text.replaceAll('\r\n', '\n'), 'run the gate with --update, or format the file the same way, so raising a floor stays a one-line diff');
});

const quiet = { log: () => {}, error: () => {}, mode: 'strict' }; // strict whatever event the suite runs under

test('the report exits 1 when any entry fails and 0 when all pass', () => {
  const doc = { entries: [entry()] };
  assert.equal(report(doc, doc.entries, () => 85, quiet), 0);
  assert.equal(report(doc, doc.entries, () => 84, quiet), 1);
  assert.equal(report(doc, doc.entries, () => null, quiet), 1);
});

test('--update writes raised floors to the file, and a failing run still reports 1 after writing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'coverage-gate-'));
  const floorsPath = join(dir, 'floors.json');
  const doc = { entries: [entry({ floor: 80 }), entry({ path: 'internal/recents', floor: 90 })] };
  const measure = (e) => (e.path === 'internal/importer' ? 88.6 : 85);
  assert.equal(report(doc, doc.entries, measure, { ...quiet, update: true, floorsPath }), 1, 'recents is below its floor');
  const written = JSON.parse(readFileSync(floorsPath, 'utf8'));
  assert.deepEqual(
    written.entries.map((e) => e.floor),
    [88, 90],
    'importer raised, recents never lowered',
  );
});

test('the command line rejects an unknown tool and a project with no floors without running anything', () => {
  const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('./coverage-gate.mjs', import.meta.url)), ...args], { encoding: 'utf8' });
  const unknownTool = cli('jest', 'src/studio/ui');
  assert.equal(unknownTool.status, 2);
  assert.match(unknownTool.stderr, /Usage/);
  const unlisted = cli('go', 'apps/not-a-project');
  assert.equal(unlisted.status, 2);
  assert.match(unlisted.stderr, /No coverage floors are listed/);
});

// --- Floors that differ by operating system (a `nonWindowsFloor` beside the Windows `floor`) ---

const osEntry = (over = {}) => entry({ floor: 96, nonWindowsFloor: 95, nonWindowsReason: 'a file where a folder belongs fails earlier off Windows', ...over });

test('an entry has one floor on Windows and its nonWindowsFloor everywhere else', () => {
  assert.equal(floorFor(osEntry(), 'win32'), 96);
  assert.equal(floorFor(osEntry(), 'linux'), 95);
  assert.equal(floorFor(osEntry(), 'darwin'), 95);
  assert.equal(floorFor(entry({ floor: 90 }), 'linux'), 90, 'an entry with no nonWindowsFloor has the same floor everywhere');
});

test('the same measurement passes off Windows and fails on Windows, and the failure names the floor that applied', () => {
  const measure = () => 95.5;
  assert.deepEqual(evaluate([osEntry()], measure, 'linux').failures, []);
  const windows = evaluate([osEntry()], measure, 'win32').failures;
  assert.equal(windows.length, 1);
  assert.match(windows[0], /95\.5% is below the floor 96%/);
  const offWindows = evaluate([osEntry()], () => 94.9, 'linux').failures;
  assert.match(offWindows[0], /94\.9% is below the non-Windows floor 95%/);
});

test('a ratchet note off Windows names the non-Windows floor', () => {
  const { notes } = evaluate([osEntry({ floor: 99, nonWindowsFloor: 90 })], () => 95, 'linux');
  assert.match(notes[0], /clears the 90% non-Windows floor; raise it to 95/);
});

test('--update raises the floor that applies on the host and leaves the other one alone', () => {
  const doc = { entries: [osEntry()] };
  const linux = raiseFloors(doc, () => 95.9, 'linux').entries[0];
  assert.deepEqual([linux.floor, linux.nonWindowsFloor], [96, 95], 'a 95.9 measurement raises nothing off Windows');
  assert.equal(raiseFloors({ entries: [osEntry({ nonWindowsFloor: 90 })] }, () => 95.9, 'linux').entries[0].nonWindowsFloor, 95);
  assert.equal(raiseFloors(doc, () => 99, 'linux').entries[0].nonWindowsFloor, 95, 'kept below the Windows floor, which is the one that matters on CI');
  const windows = raiseFloors(doc, () => 97.2, 'win32').entries[0];
  assert.deepEqual([windows.floor, windows.nonWindowsFloor], [97, 95]);
  assert.equal(raiseFloors(doc, () => 80, 'linux').entries[0].nonWindowsFloor, 95, 'never lowered');
});

test('--update from another host leaves an entry that was not part of the run exactly as it was', () => {
  const dir = mkdtempSync(join(tmpdir(), 'coverage-gate-'));
  const floorsPath = join(dir, 'floors.json');
  const inRun = entry({ path: 'internal/importer', floor: 80 });
  const other = osEntry({ project: 'apps/other' });
  const doc = { entries: [inRun, other] };
  assert.equal(report(doc, [inRun], () => 88.6, { ...quiet, update: true, floorsPath, platform: 'linux' }), 0);
  const written = JSON.parse(readFileSync(floorsPath, 'utf8')).entries;
  assert.equal(written[0].floor, 88);
  assert.deepEqual([written[1].floor, written[1].nonWindowsFloor], [96, 95]);
});

test('a nonWindowsFloor must be a whole number below the floor and say why', () => {
  assert.deepEqual(validateFloors({ entries: [osEntry()] }), []);
  const bad = (over) => validateFloors({ entries: [osEntry(over)] }).join('\n');
  assert.match(bad({ nonWindowsFloor: 96 }), /must be below the floor 96%/);
  assert.match(bad({ nonWindowsFloor: 97 }), /must be below the floor 96%/);
  assert.match(bad({ nonWindowsFloor: 94.5 }), /whole number/);
  assert.match(bad({ nonWindowsFloor: -1 }), /whole number/);
  assert.match(bad({ nonWindowsReason: undefined }), /needs a nonWindowsReason/);
  assert.match(validateFloors({ entries: [entry({ nonWindowsReason: 'orphan' })] }).join('\n'), /nonWindowsReason without a nonWindowsFloor/);
});

test('--shard=i/n names a shard of a split and nothing else does', () => {
  assert.deepEqual(parseShard('--shard=2/3'), { index: 2, count: 3 });
  assert.deepEqual(parseShard('--shard=1/1'), { index: 1, count: 1 });
  for (const bad of ['--shard=0/3', '--shard=4/3', '--shard=2', '--shard=a/3', '--shard=2/3 ', 'shard=2/3', undefined]) assert.equal(parseShard(bad), null, String(bad));
});

test('a merge needs the blob of every shard of its split and none of another', () => {
  const all = [1, 2, 3].map((i) => blobName(i, 3));
  assert.deepEqual(blobProblems(all, 3), []);
  assert.match(blobProblems(all.slice(0, 2), 3).join('\n'), /blob-3-3\.json is missing/);
  assert.equal(blobProblems([], 3).length, 3);
  assert.match(blobProblems([...all, blobName(1, 2)], 3).join('\n'), /blob-1-2\.json is not part of a 3-way split/);
});

test('the command line refuses a vitest option it does not know before running anything', () => {
  for (const option of ['--shard=4/3', '--merge=0', '--shard=1/3x', '--coverage']) {
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('./coverage-gate.mjs', import.meta.url)), 'vitest', 'src/studio/ui', option], { encoding: 'utf8' });
    assert.equal(result.status, 2, option);
    assert.match(result.stderr, /Usage: coverage-gate\.mjs vitest/);
  }
});

const MODULE = 'example.com/shell';
const layout = { race: [MODULE, `${MODULE}/internal/a`, `${MODULE}/internal/b`], plain: [`${MODULE}/internal/c`, `${MODULE}/cmd/d`] };

const FOLDERS = { 'src/app': MODULE, 'src/app/internal/a': `${MODULE}/internal/a`, 'src/app/internal/ab': `${MODULE}/internal/ab` };

test('a pull request touches the package whose folder is the nearest above each changed file', () => {
  const touched = (files) => [...touchedPackages(FOLDERS, files)].sort();
  assert.deepEqual(touched(['src/app/internal/a/a.go']), [`${MODULE}/internal/a`]);
  assert.deepEqual(touched(['src/app/internal/a/testdata/case.json']), [`${MODULE}/internal/a`], 'a fixture counts for its package');
  assert.deepEqual(touched(['src/app/internal/ab/x_test.go']), [`${MODULE}/internal/ab`], 'a folder that only starts with another package name is its own');
  assert.deepEqual(touched(['src/app/main.go', 'src/app/internal/a/a.go']), [MODULE, `${MODULE}/internal/a`]);
  assert.deepEqual(touched(['src/app/internal/gone/old.go']), [MODULE], 'a file of a package that no longer exists counts for the nearest one above');
  assert.deepEqual(touched(['src\\app\\internal\\a\\a.go']), [`${MODULE}/internal/a`], 'a path with backslashes');
  assert.deepEqual(touched(['src/studio/ui/src/App.tsx', 'docs/guides/a.md', 'docs/README.md', 'README.md', 'tools/docs-site/x.py', 'docs/images/ui/a.png']), [], 'a change in a place no Go test reads touches no Go package');
  assert.deepEqual(touched([]), []);
});

test('a change the rule cannot place, or a run that is not a pull request, touches every package', () => {
  assert.equal(touchedPackages(FOLDERS, null), null, 'not a pull request, or its base could not be read');
  for (const file of ['src/app/go.mod', 'src/app/go.sum', 'go.work', '.github/workflows/_quality.yml', '.github/actions/nx-run/action.yml', 'scripts/ci/coverage-gate.mjs', 'scripts/ci/pr-scope.mjs', 'scripts/toolchain.json', 'scripts/quality.mjs', 'src/studio/desktop/project.json', 'config/defaults.json', 'tests/fixtures/a.json', 'src/studio/integrations/reaper/x.lua', 'src/studio/sidecars/manuscript-guide/x.py', 'src/studio/sidecars/manuscript-teleprompter/x.py', 'src/studio/sidecars/transcript-compare/x.py', 'src/studio/libs/python/narration_common/x.py', 'scripts/research/bridge-fake-driver.py', 'src/studio/tests/audacity3/real/foundation/golden/a.json', 'docs/reference/storybible-import-format.md', 'docs/architecture/provider-ports.md', 'nx.json', 'package.json', 'pnpm-lock.yaml', 'scripts/release/reaper-files.mjs', 'something-new/file.txt']) {
    assert.equal(touchedPackages(FOLDERS, ['src/app/internal/a/a.go', file]), null, file);
  }
});

test('a package folder is spelled from the project root and the import path, however the root is written', () => {
  for (const root of ['src/app', './src/app', 'src/app/', 'src\\app']) {
    assert.equal(packageFolder(root, MODULE, MODULE), 'src/app', root);
    assert.equal(packageFolder(root, MODULE, `${MODULE}/internal/a`), 'src/app/internal/a', root);
  }
  assert.equal(packageFolder('.', MODULE, MODULE), '');
  assert.equal(packageFolder('.', MODULE, `${MODULE}/internal/a`), 'internal/a');
  assert.deepEqual([...touchedPackages({ '': MODULE, 'internal/a': `${MODULE}/internal/a` }, ['main.go', 'internal/a/a.go'])].sort(), [MODULE, `${MODULE}/internal/a`], 'a module at the repository root');
});

test('on a pull request only the touched concurrent packages are raced; the others run without the detector, none is dropped', () => {
  const groups = groupPackages(layout, MODULE);
  const everything = [...layout.race, ...layout.plain].sort();
  const ran = (scope) => [...scope.raced, ...scope.later, ...scope.plain].sort();
  const all = raceScope(groups, ['root', 'race', 'plain'], null);
  assert.deepEqual(all, { raced: layout.race, later: [], plain: layout.plain }, 'not a pull request: every concurrent package is raced');
  const one = raceScope(groups, ['root', 'race', 'plain'], new Set([`${MODULE}/internal/a`, `${MODULE}/internal/c`]));
  assert.deepEqual(one.raced, [`${MODULE}/internal/a`]);
  assert.deepEqual(one.later, [MODULE, `${MODULE}/internal/b`]);
  assert.deepEqual(one.plain, layout.plain, 'a touched package with no concurrency stays unraced: the detector finds nothing in it');
  assert.deepEqual(ran(one), everything);
  const none = raceScope(groups, ['root', 'race', 'plain'], new Set());
  assert.deepEqual(none.raced, []);
  assert.deepEqual(ran(none), everything, 'a pull request that touches no Go package still runs every test');
  assert.deepEqual(raceScope(groups, ['root'], new Set()), { raced: [], later: [MODULE], plain: [] }, 'the root job with the root untouched');
  assert.deepEqual(raceScope(groups, ['root'], new Set([MODULE])), { raced: [MODULE], later: [], plain: [] });
  assert.deepEqual(raceScope(groups, ['race', 'plain'], new Set([MODULE])).raced, [], 'the root is the other job\'s');
});

test('--group names the root, the other raced and the plain packages, once each', () => {
  assert.deepEqual(parseGroups('root'), ['root']);
  assert.deepEqual(parseGroups('race,plain'), ['race', 'plain']);
  for (const bad of ['', 'all', 'root,root', 'root,', 'Root']) assert.equal(parseGroups(bad), null, bad);
});

test('the groups divide the packages: the root is alone, the rest of the raced follow, the plain are kept', () => {
  const groups = groupPackages(layout, MODULE);
  assert.deepEqual(groups.root, [MODULE]);
  assert.deepEqual(groups.race, [`${MODULE}/internal/a`, `${MODULE}/internal/b`]);
  assert.deepEqual(groups.plain, layout.plain);
  assert.deepEqual([...groups.root, ...groups.race, ...groups.plain].sort(), [...layout.race, ...layout.plain].sort());
  assert.deepEqual(groupPackages({ race: [`${MODULE}/internal/a`], plain: [MODULE] }, MODULE).root, [], 'a root run without -race is in plain');
});

test('each job checks the floors of the packages it ran, every floor is checked by some job, and a floor for no package by all', () => {
  const entries = [
    entry({ path: 'internal/a' }),
    entry({ path: 'internal/b' }),
    entry({ path: 'internal/c' }),
    entry({ path: 'internal/gone' }),
  ];
  const all = [...layout.race, ...layout.plain];
  const groups = groupPackages(layout, MODULE);
  const checked = (names) => entriesForPackages(entries, MODULE, names.flatMap((name) => groups[name]), all).map((e) => e.path);
  assert.deepEqual(checked(['root']), ['internal/gone']);
  assert.deepEqual(checked(['race', 'plain']), ['internal/a', 'internal/b', 'internal/c', 'internal/gone']);
  assert.deepEqual(checked(['race']), ['internal/a', 'internal/b', 'internal/gone']);
  const jobs = [['root'], ['race'], ['plain']];
  for (const e of entries.slice(0, 3)) assert.equal(jobs.filter((names) => checked(names).includes(e.path)).length, 1, e.path);
  assert.equal(entriesForPackages([entry({ path: '.' })], MODULE, groups.root, all).length, 1, 'the root floor belongs to the root job');
});

test('the command line refuses --group without -race and a group it does not know', () => {
  const gate = fileURLToPath(new URL('./coverage-gate.mjs', import.meta.url));
  const refuse = (...args) => spawnSync(process.execPath, [gate, 'go', 'src/studio/desktop', ...args], { encoding: 'utf8' });
  assert.equal(refuse('-race', '--group=everything').status, 2);
  assert.equal(refuse('--group=root').status, 2, 'no -race, nothing to divide');
  assert.equal(refuse('-race', '--group=root', '--group=race').status, 2);
  assert.match(refuse('-race', '--group=everything').stderr, /Usage: coverage-gate\.mjs go/);
});

test('on a pull request a floor missed in a directory the change does not touch is a warning (#3149)', async () => {
  const { touches } = await import('./coverage-gate.mjs');
  const mine = { tool: 'go', project: 'src/studio/desktop', path: 'internal/a', floor: 85 };
  const other = { tool: 'go', project: 'src/studio/desktop', path: 'internal/b', floor: 85 };
  const files = ['src/studio/desktop/internal/a/a.go'];
  const scoped = evaluate([mine, other], () => 80, 'linux', { mode: 'scoped', files });
  assert.equal(scoped.failures.length, 1);
  assert.match(scoped.failures[0], /internal\/a/);
  assert.match(scoped.warnings[0], /internal\/b.*does not touch/);
  assert.ok(touches(other, ['src/studio/desktop/internal/b/b_test.go', 'x']), 'a deleted test lowers coverage of lines it never edited');
  assert.ok(touches(other, ['src/studio/desktop/internal/c/c_test.go']), 'a test file in the project counts');
  assert.ok(!touches(other, ['src/studio/desktop/internal/c/c.go']));
  assert.equal(evaluate([mine], () => 80, 'linux', { mode: 'strict' }).failures.length, 1);
  assert.equal(evaluate([mine], () => null, 'linux', { mode: 'scoped', files: [] }).failures.length, 1, 'no data always fails');
});

test('narrowing the docs folders: only files no Go test reads are Go-free', () => {
  const goFree = (file) => touchedPackages(FOLDERS, ['src/app/internal/a/a.go', file]) !== null;
  for (const free of ['docs/architecture/threat-model.md', 'docs/architecture/diagrams/a.mmd', 'docs/reference/data-files.md', 'docs/reference/schemas/a.md']) {
    assert.equal(goFree(free), true, `${free} is read by no Go test`);
  }
  for (const read of ['docs/architecture/provider-ports.md', 'docs/reference/storybible-import-format.md', 'docs/reference/daw/matrix.md', 'docs/reference/daw', 'docs/reference/daw/x/y.md']) {
    assert.equal(goFree(read), false, `${read} is read by a Go test and races everything`);
  }
});

// The list above is only as good as its upkeep: this finds the repository files the Go tests read through `docs/` and fails when one is
// in a place the rule treats as Go-free, which is how a test that starts reading another doc gets noticed. It reads each line of the
// tests as text, so it cannot see a path held in a variable or constant, a path on a line apart from its read, a raw string, or a read
// through a command.
test('no Go test reads a file under docs/ that the race scope treats as Go-free', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const goTests = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      if (entry.isDirectory()) walk(join(dir, entry.name));
      else if (entry.name.endsWith('_test.go')) goTests.push(join(dir, entry.name));
    }
  };
  walk(join(root, 'src/studio/desktop'));
  assert.ok(goTests.length > 100, 'found the Go tests');
  const reads = [];
  for (const file of goTests) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (/^\s*\/\//.test(line)) continue;
      for (const joined of line.matchAll(/"docs"((?:\s*,\s*"[^"]*")+)/g)) {
        const parts = [...joined[1].matchAll(/"([^"]*)"/g)].map((part) => part[1]).filter((part) => part !== '..');
        reads.push(['docs', ...parts].join('/'));
      }
      if (/ReadFile|ReadDir|Open|Glob|RepoFile|WalkDir|Stat/.test(line)) for (const literal of line.matchAll(/"(?:\.\.\/)*(docs\/[^"]+)"/g)) reads.push(literal[1]);
    }
  }
  assert.ok(reads.length > 0, 'found the reads that exist today (dawportdoc, importer, extractionport)');
  for (const read of reads) {
    const isFolder = !/\.[a-z]+$/.test(read);
    for (const probe of isFolder ? [read, `${read}/x.md`] : [read]) {
      assert.equal(touchedPackages(FOLDERS, ['src/app/internal/a/a.go', probe]), null, `a Go test reads ${read}, which the race scope treats as Go-free: take it out of GO_FREE in coverage-gate.mjs`);
    }
  }
});

test('raceSkippedTests names the tests of the files that start with the !race build line, and no other', () => {
  const files = {
    'a_test.go': 'package p\n\nfunc TestRaced(t *testing.T) {}\n',
    'slow_test.go': '//go:build !race\n\npackage p\n\nfunc TestSlowOne(t *testing.T) {}\nfunc TestSlowTwo(t *testing.T) {}\nfunc helper() {}\n',
    'race_off_test.go': '//go:build !race\n\npackage p\n\nconst raceSlowdown = 1\n',
    'race_on_test.go': '//go:build race\n\npackage p\n\nfunc TestOnlyRaced(t *testing.T) {}\n',
    'helper.go': '//go:build !race\n\npackage p\n\nfunc TestNotInATestFile(t *testing.T) {}\n',
    'main_test.go': '//go:build !race\n\npackage p\n\nfunc TestMain(m *testing.M) {}\n',
  };
  const names = raceSkippedTests('dir', () => Object.keys(files), (path) => files[path.replace(/^dir[\\/]/, '')]);
  assert.deepEqual(names, ['TestSlowOne', 'TestSlowTwo']);
});

test('the tests this repository keeps out of a raced run are the ones named in the Go tree today', () => {
  const folder = fileURLToPath(new URL('../../src/studio/desktop/internal/guide', import.meta.url));
  assert.deepEqual(raceSkippedTests(folder), ['TestBuildMatchesTheSidecar', 'TestCaseFoldingMatchesTheSidecarForEveryCasedCharacter']);
});

test('the extra plain run of the !race tests happens once for each raced package and for no other', () => {
  const groups = groupPackages(layout, MODULE);
  const folders = { 'src/app/internal/a': ['a_slow_test.go'], 'src/app/internal/b': ['b_test.go'], 'src/app': ['root_test.go'] };
  const files = { 'a_slow_test.go': '//go:build !race\n\npackage a\n\nfunc TestSlow(tt *testing.T) {}\n', 'b_test.go': 'package b\n\nfunc TestB(t *testing.T) {}\n', 'root_test.go': 'package app\n' };
  const list = (dir) => folders[dir];
  const read = (path) => files[path.split(/[\\/]/).pop()];
  const runs = (raced, extra = ['-race']) => raceSkippedRuns(raced, 'src/app', MODULE, extra, list, read);
  const slow = `${MODULE}/internal/a`;
  assert.deepEqual(runs(raceScope(groups, ['race', 'plain'], null).raced).map((r) => r.pkg), [slow], 'main-health: a raced package with a !race file runs it once');
  assert.deepEqual(runs(raceScope(groups, ['race', 'plain'], new Set()).raced), [], 'a pull request that leaves it untouched ran the whole package plain already');
  assert.deepEqual(runs(raceScope(groups, ['race', 'plain'], new Set([slow])).raced).map((r) => r.pkg), [slow], 'a pull request that touches it');
  assert.deepEqual(runs(raceScope(groups, ['root'], null).raced), [], 'the root job holds only the root package');
  for (const profile of [['-race', '-coverprofile=c.out'], ['-race', '-coverprofile', 'c.out'], ['-race', '--coverprofile=c.out'], ['-race', '-test.coverprofile=c.out'], ['-race', '--coverprofile', 'c.out'], ['-race', '-test.coverprofile', 'c.out']]) {
    assert.deepEqual(runs([slow], profile).map((r) => r.args), [['-run', '^(TestSlow)$', slow]], `${profile.join(' ')}: the caller's profile is the raced run's, so the extra pass drops the flag and keeps the tests`);
  }
  const [run] = runs([slow], ['-race', '-timeout=20m']);
  assert.deepEqual(run.args, ['-timeout=20m', '-run', '^(TestSlow)$', slow], 'no -race and no -cover, one anchored -run');
  assert.deepEqual(run.names, ['TestSlow'], 'a test whose parameter is not named t is found');
  for (const narrowed of [['-race', '-run', 'TestX'], ['-race', '-run=TestX'], ['-race', '-skip', 'TestX'], ['-race', '-list', '.'], ['-race', '--run', 'TestX'], ['-race', '--skip=TestX'], ['-race', '-test.run=TestX'], ['-race', '-test.skip', 'TestX'], ['-race', '-test.list=.']]) {
    assert.deepEqual(runs([slow], narrowed), [], `${narrowed.join(' ')}: the extra pass would override the caller's own narrowing`);
  }
});

test('every Go test file that mentions race in its build line is one the gate understands', () => {
  const root = fileURLToPath(new URL('../../src/studio/desktop', import.meta.url));
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      if (entry.isDirectory()) walk(join(dir, entry.name));
      else if (entry.name.endsWith('_test.go')) files.push(join(dir, entry.name));
    }
  };
  walk(root);
  assert.ok(files.length > 100, 'found the Go tests');
  const found = [];
  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n');
    const packageLine = lines.findIndex((line) => line.startsWith('package '));
    assert.ok(packageLine >= 0, `${file}: has a package clause`);
    const header = lines.slice(0, packageLine);
    const build = header.map((line, index) => ({ line, index })).filter((entry) => /^\/\/go:build\b/.test(entry.line) && /\brace\b/.test(entry.line));
    if (build.length === 0) continue;
    found.push(file);
    // A constraint the gate does not parse (a compound one, one after a comment, a second one) would leave a Test out of the raced run
    // and out of the extra pass, with nothing reporting it.
    assert.equal(build.length, 1, `${file}: one //go:build line`);
    assert.ok(build[0].index === 0 && /^\/\/go:build (!race|race)\s*$/.test(build[0].line), `${file}: a race constraint is the first line and exactly //go:build race or //go:build !race (coverage-gate.mjs raceSkippedTests)`);
    if (!build[0].line.includes('!race')) {
      assert.equal([...lines.join('\n').matchAll(/^func Test\w*\(/gm)].length, 0, `${file}: a //go:build race file holds no Test (it would run nowhere in a package that runs plain)`);
    }
    if (build[0].line.includes('!race')) {
      const tests = [...lines.join('\n').matchAll(/^func (Test\w+)\(/gm)].map((match) => match[1]);
      assert.deepEqual(raceSkippedTests(dirname(file), () => [file.split(/[\\/]/).pop()]).sort(), tests.sort(), `${file}: every Test is found (a TestMain or a signature other than func TestX(t *testing.T) is not supported in a !race file)`);
    }
  }
  assert.ok(found.length >= 2, 'found the race files that exist today');
});

// projectRoot is the real module folder: the gate checks its go.mod exists, and `node --test` runs from the repository root.
test('goTestRuns hands the raced packages to the extra pass: the same ones the race scope picks, none without -race', () => {
  const files = {
    '/m/a/a.go': 'package a\nimport "sync"\nvar _ sync.Mutex\n',
    '/m/a/a_test.go': 'package a\n',
    '/m/b/b.go': 'package b\n',
  };
  const listed = [
    { ImportPath: `${MODULE}/a`, Dir: '/m/a', GoFiles: ['a.go'], TestGoFiles: ['a_test.go'], Imports: ['sync'] },
    { ImportPath: `${MODULE}/b`, Dir: '/m/b', GoFiles: ['b.go'] },
  ];
  const io = { list: () => listed, read: (path) => files[path.replaceAll('\\', '/')] ?? '' };
  assert.deepEqual(goTestRuns('src/studio/desktop', MODULE, ['-race'], undefined, null, io).raced, [`${MODULE}/a`], 'main-health: the package with a mutex is raced and handed on');
  assert.deepEqual(goTestRuns('src/studio/desktop', MODULE, ['-race'], undefined, ['docs/guides/x.md'], io).raced, [], 'a pull request that touches no Go package runs every package plain, so nothing is handed on');
  assert.deepEqual(goTestRuns('src/studio/desktop', MODULE, ['-race'], undefined, ['src/studio/desktop/a/a.go'], io).raced, [`${MODULE}/a`], 'a pull request that touches it');
  assert.deepEqual(goTestRuns('src/studio/desktop', MODULE, [], undefined, null, io).raced, [], 'no -race: ./... runs plain');
});

test('racePackages lists the packages whose test files carry a race build line, by module-relative path', () => {
  const tree = {
    m: [{ name: 'internal', dir: true }, { name: 'root_test.go' }],
    'm/internal': [{ name: 'guide', dir: true }, { name: 'plain', dir: true }, { name: 'raceonly', dir: true }, { name: 'node_modules', dir: true }],
    'm/internal/raceonly': [{ name: 'r_test.go' }],
    'm/internal/guide': [{ name: 'slow_test.go' }, { name: 'a_test.go' }],
    'm/internal/plain': [{ name: 'p_test.go' }],
    'm/internal/node_modules': [{ name: 'x_test.go' }],
  };
  const text = { 'm/root_test.go': 'package m\n', 'm/internal/guide/slow_test.go': '//go:build !race\n', 'm/internal/guide/a_test.go': 'package guide\n', 'm/internal/plain/p_test.go': '//go:build windows\n', 'm/internal/raceonly/r_test.go': '//go:build race\n', 'm/internal/node_modules/x_test.go': '//go:build race\n' };
  const entries = (dir) => tree[dir.replaceAll('\\', '/')].map((e) => ({ name: e.name, isDirectory: () => Boolean(e.dir) }));
  assert.deepEqual(racePackages('m', entries, (path) => text[path.replaceAll('\\', '/')]), ['./internal/guide', './internal/raceonly'], 'a file that is only `//go:build race` counts too');
  const real = fileURLToPath(new URL('../../src/studio/desktop', import.meta.url));
  assert.deepEqual(racePackages(real), ['./internal/guide', './internal/scripttrack'], 'the packages that exist today');
});

test('goTestPlan runs the extra pass only for the packages that were raced, without -race and without a caller profile', () => {
  const slow = { 'a/a.go': 'package a\nimport "sync"\nvar _ sync.Mutex\n', 'a/slow_test.go': '//go:build !race\n\npackage a\n\nfunc TestSlow(t *testing.T) {}\n', 'b/b.go': 'package b\n', 'b/b_test.go': '//go:build !race\n\npackage b\n\nfunc TestPlain(t *testing.T) {}\n' };
  const listed = [
    { ImportPath: `${MODULE}/a`, Dir: '/m/a', GoFiles: ['a.go'], TestGoFiles: ['slow_test.go'], Imports: ['sync'] },
    { ImportPath: `${MODULE}/b`, Dir: '/m/b', GoFiles: ['b.go'], TestGoFiles: ['b_test.go'] },
  ];
  const io = {
    list: () => listed,
    read: (path) => slow[path.replaceAll('\\', '/').split('/').slice(-2).join('/')] ?? '',
    listDir: (dir) => (dir.endsWith('/a') ? ['slow_test.go'] : ['b_test.go']),
  };
  const root = 'src/studio/desktop';
  const plan = (extra, changed) => goTestPlan(root, MODULE, extra, undefined, changed, io);
  const a = `${MODULE}/a`;
  assert.deepEqual(plan(['-race'], null).extraRuns.map(({ pkg, args }) => [pkg, args]), [[a, ['-run', '^(TestSlow)$', a]]], 'main-health: the raced package only, the plain one ran whole');
  assert.deepEqual(plan(['-race'], ['docs/guides/x.md']).extraRuns, [], 'a pull request touching no Go package: everything ran plain, nothing is run twice');
  assert.deepEqual(plan([], null).extraRuns, [], 'no -race');
  assert.deepEqual(plan(['-race', '-coverprofile=c.out'], null).extraRuns.map((run) => run.args), [['-run', '^(TestSlow)$', a]], "the caller's profile stays out of the extra pass");
  const commands = goCommands(root, plan(['-race'], null));
  assert.deepEqual(commands.extra.map((entry) => entry.argv), [['-C', root, 'test', '-run', '^(TestSlow)$', a]], 'what runGo spawns after the main runs: no -race, no -cover');
  assert.ok(commands.main.every((argv) => argv.includes('-cover')), 'the main runs measure coverage');
  assert.ok(commands.main.some((argv) => argv.includes('-race')), 'one main run races the raced packages');
});
