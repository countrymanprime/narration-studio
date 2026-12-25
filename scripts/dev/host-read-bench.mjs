#!/usr/bin/env node
/* global console, process */
// Host read benchmark (#3803): seeds a book the size of a real one, with a recording check on its chapters, findings, a Story Bible,
// marks and a pickup list, and times the read bindings the pages call when they open, on the real host with no window and no DAW.
//
//   node scripts/dev/host-read-bench.mjs seed  <new-folder> [--size 1h|17h|40h|300] [--chapters N] [--paragraphs N] [--items N]
//                                                           [--tracks N] [--checked N] [--checks N] [--audio MINUTES]
//                                                           [--take-files 1]
//   node scripts/dev/host-read-bench.mjs reads <seeded-folder> [--runs N] [--only TracksLive,TracksStamp]
//   node scripts/dev/host-read-bench.mjs lane <seeded-folder>
//   node scripts/dev/host-read-bench.mjs link <seeded-folder> [--profiles '0ms;300ms;1s;3s;10s']
//   node scripts/dev/host-read-bench.mjs retention <seeded-folder> [--cache-entries N] [--files N]
//   node scripts/dev/host-read-bench.mjs editing <seeded-folder> [--scan N]
//
// `seed` writes the book through the host's own code (TestSeedAPerfBook, src/studio/desktop/perfbook_test.go). --size picks a measured
// size: 1h is 3 chapters, 17h is 44, 40h is 103 (40 paragraphs of about 88 words each), 300 is 300 chapters of 6 paragraphs; the other
// options override it. --items is the takes on each chapter's track (100), --tracks the extra empty tracks, --checked how many chapters
// have a recording check (all) and --checks how many times each was checked (1). --audio M gives each chapter its own M-minute 48 kHz
// 24-bit recording (a sparse file) for the WorkspacePeaks read; without it every take shares one 2 s file (#4042).
// `retention` runs the ledger retention pass (#3816) twice over a copy of the book and prints what each pass cost and removed, and the first call
// of three ledger-walking reads before and after (TestPrintTheRetentionPass, retention_perf_test.go); seed with --checks 3 for superseded records.
// --files N adds N TTS previews and N Transcript Compare runs (three files each) and runs their two steps twice.
// --cache-entries N also fills the copy's analysis cache with N entries of each kind and runs the cache pass twice over them.
// `editing` moves the first N chapters (all) of a copy to the editing stage and times their Editing checks, a repeat check and
// StageRecommendations (TestPrintTheEditingCost, perfediting_test.go, #3273). Seed with --audio M (each chapter's takes share a
// recording) or --take-files 1 (each take is a file of its own), so the checks have audio to read.
// `lane` makes the book's first chapter a folder of two voices in a copy and times a Booth voice switch on it (TestPrintTheBoothLaneSwitchCost, perflane_test.go, #4235): the time, the saved project's file reads, the REAPER track-list and arm requests.
// `link` times the host calls of a Booth voice choice, an Unlink and a Link, with the bridge commands each sends, against a stand-in REAPER on the
// real bridge, once for each slow link profile (TestPrintTheDAWPressCost, perflink_test.go; the profiles are NARRATION_DAW_LATENCY's grammar, #3752,
// separated by semicolons). It needs a book of at least two chapters.
// `reads` prints one Markdown table a run (TestPrintTheHostReadTable, perfreads_test.go; its rows are the `perfReads` list, `TracksStamp` the cheap stamp of the saved
// project's files and the heartbeat that a launch paints from its copy of the tracks beside `TracksLive`, #4303); --only keeps the rows of those reads (and the heading and header); each run is a new process, so its first calls
// meet nothing in memory. Needs Go and, on Linux, the Wails GTK libraries (.github/actions/setup-toolchain/action.yml).
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SIZES = { '1h': 'chapters=3', '17h': 'chapters=44', '40h': 'chapters=103', 300: 'chapters=300 paragraphs=6' };
const OPTIONS = ['chapters', 'paragraphs', 'items', 'tracks', 'checked', 'checks', 'audio', 'take-files'];
const [verb, folder, ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.flatMap((arg, i) => (arg.startsWith('--') ? [[arg.slice(2), rest[i + 1]]] : [])));

function usage(message) {
  console.error(`${message}\nusage: host-read-bench.mjs seed <new-folder> [--size 1h|17h|40h|300] [--chapters N ...] | reads <seeded-folder> [--runs N] [--only Name,Name] | lane <seeded-folder> | link <seeded-folder> [--profiles P;P] | retention <seeded-folder> [--cache-entries N] [--files N] | editing <seeded-folder> [--scan N]`);
  process.exit(2);
}

function goTest(test, env) {
  const run = spawnSync('go', ['test', '-run', `^${test}$`, '-count=1', '-timeout', '6h', '-v', '.'], {
    cwd: join(import.meta.dirname, '../../src/studio/desktop'),
    env: { ...process.env, NARRATION_PERF_BOOK: resolve(folder), ...env },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.status !== 0) {
    console.error(run.stdout, run.stderr);
    process.exit(run.status ?? 1);
  }
  return run.stdout;
}

if (!folder || !['seed', 'reads', 'retention', 'lane', 'link', 'editing'].includes(verb)) usage('name a verb and a folder');
// A mistyped option would otherwise run the default in silence.
const KNOWN = [...OPTIONS, 'size', 'runs', 'only', 'profiles', 'cache-entries', 'files', 'scan'];
for (let i = 0; i < rest.length; i += 2) {
  if (!KNOWN.includes(rest[i].slice(2)) || !rest[i].startsWith('--') || rest[i + 1] === undefined) usage(`not an option with its value: ${rest[i]}`);
}
if (verb === 'seed') {
  if (args.size && !SIZES[args.size]) usage(`--size is one of ${Object.keys(SIZES).join(', ')}`);
  const spec = [SIZES[args.size] ?? '', ...OPTIONS.filter((name) => args[name] !== undefined).map((name) => `${name}=${args[name]}`)].join(' ').trim();
  if (!spec.includes('chapters=')) usage('give --size or --chapters');
  mkdirSync(folder, { recursive: true });
  const started = Date.now();
  goTest('TestSeedAPerfBook', { NARRATION_PERF_SEED: spec });
  console.log(`seeded ${resolve(folder)} (${spec}) in ${((Date.now() - started) / 1000).toFixed(1)} s`);
} else if (verb === 'lane') {
  const out = goTest('TestPrintTheBoothLaneSwitchCost', { NARRATION_PERF_LANE: '1' });
  const at = out.indexOf('\nLane switch on ');
  if (at < 0) {
    console.error(out, '\nno lane table in the test output: is the folder a seeded book?');
    process.exit(1);
  }
  console.log(out.slice(at).split('\n--- ')[0].trimEnd());
} else if (verb === 'editing') {
  const out = goTest('TestPrintTheEditingCost', { NARRATION_PERF_EDITING: '1', ...(args.scan ? { NARRATION_PERF_EDITING_SCAN: args.scan } : {}) });
  const at = out.indexOf('\nEditing checks on ');
  if (at < 0) {
    console.error(out, '\nno editing table in the test output: is the folder a seeded book?');
    process.exit(1);
  }
  console.log(out.slice(at).split('\n--- ')[0].split('\nPASS')[0].trimEnd());
} else if (verb === 'link') {
  const out = goTest('TestPrintTheDAWPressCost', { NARRATION_PERF_LINK: '1', ...(args.profiles !== undefined ? { NARRATION_PERF_LINK_PROFILES: args.profiles } : {}) });
  const at = out.indexOf('\nPresses that cross the DAW link on ');
  if (at < 0) {
    console.error(out, '\nno press table in the test output: is the folder a seeded book?');
    process.exit(1);
  }
  console.log(out.slice(at).split('\n--- ')[0].trimEnd());
} else if (verb === 'retention') {
  const out = goTest('TestPrintTheRetentionPass', { NARRATION_PERF_RETENTION: '1', ...(args['cache-entries'] ? { NARRATION_PERF_CACHE_ENTRIES: args['cache-entries'] } : {}), ...(args.files ? { NARRATION_PERF_FILES: args.files } : {}) });
  const at = out.indexOf('\nRetention pass on ');
  if (at < 0) {
    console.error(out, '\nno retention table in the test output: is the folder a seeded book?');
    process.exit(1);
  }
  console.log(out.slice(at).split('\n--- ')[0].trimEnd());
} else {
  const runs = Number(args.runs ?? 1);
  if (!Number.isInteger(runs) || runs < 1) usage('--runs is a whole number of at least 1');
  for (let run = 0; run < runs; run++) {
    const out = goTest('TestPrintTheHostReadTable', { NARRATION_PERF_READS: '1' });
    // The table is everything from its heading line to the blank line after its last row.
    const at = out.indexOf('\nHost reads on ');
    if (at < 0) {
      console.error(out, '\nno read table in the test output: is the folder a seeded book?');
      process.exit(1);
    }
    const table = out.slice(at).split('\n--- ')[0].trimEnd();
    if (!args.only) console.log(table);
    else {
      const wanted = args.only.split(',');
      // A row is `| `Name` | ...`; the heading, the header and its rule are kept.
      const rows = table.split('\n').filter((line) => !line.startsWith('| `') || wanted.some((name) => line.startsWith(`| \`${name}\` |`)));
      console.log(rows.join('\n'));
    }
  }
}
