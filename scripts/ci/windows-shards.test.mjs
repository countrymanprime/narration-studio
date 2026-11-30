import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { jobBlock } from './check-manifest.mjs';

const workflows = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows');
const quality = readFileSync(join(workflows, '_quality.yml'), 'utf8');
const windows = jobBlock(quality, 'test-windows') ?? '';
const linuxQuick = jobBlock(quality, 'test-linux-quick') ?? '';

test('the Windows matrix and the job name name the same number of shards', () => {
  const matrix = /shard: \[([\d, ]+)\]/.exec(windows);
  assert.ok(matrix, 'test-windows has no shard list');
  const shards = matrix[1].split(',').map((entry) => Number(entry.trim()));
  assert.deepEqual(shards, Array.from({ length: shards.length }, (_, i) => i + 1), 'the list is 1..n');
  assert.match(windows, new RegExp(`name: Test \\(Windows \\$\\{\\{ matrix\\.shard \\}\\}/${shards.length}\\)`), 'the job name says /n');
});

// Owner decision (#4157): the harness's mutation checks run on Linux only. Windows runs the characterization tests (the `pr`
// configuration) on every run, so a run on `main` costs it the same minute a pull request does.
test('Windows runs the harness without its mutation checks, on every run', () => {
  const steps = windows.split(/\n {6}- /).filter((step) => /projects: reaper|--mutations|run_lua_tests/.test(step));
  assert.ok(steps.length > 0, 'test-windows has no reaper (Lua) step');
  for (const step of steps) {
    assert.match(step, /configuration: pr$/m, `a Windows step that runs the harness must use the \`pr\` configuration on every run: ${step.split('\n')[0]}`);
    assert.doesNotMatch(step, /--mutations/, 'a Windows step must not pass --mutations');
  }
  assert.doesNotMatch(windows, /MUTATION_SHARD/, 'nothing splits the mutation checks any more');
});

test('Linux runs every mutation check on a run that is not a pull request, unsplit', () => {
  const step = /- name: reaper \(Lua\)\n[\s\S]*?(?=\n {6}- name: |\n {6}- uses: |$)/.exec(linuxQuick)?.[0] ?? '';
  assert.match(step, /projects: reaper/, 'test-linux-quick has no reaper (Lua) step');
  assert.match(step, /configuration: \$\{\{ github\.event_name == 'pull_request' && 'pr' \|\| '' \}\}/, 'the full harness runs on a run that is not a pull request');
  assert.doesNotMatch(step, /MUTATION_SHARD/, 'Linux checks every mutation in one run');
  assert.doesNotMatch(readFileSync(join(workflows, 'post-merge.yml'), 'utf8'), /runs-on: windows/, 'post-merge.yml has no Windows job');
});
