import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { jobBlock } from './check-manifest.mjs';

// The shard count of Test (Linux) is written in several places that must agree: the lint job's `test-shards` list (the matrix), the job's
// `/N` label, the `/N` of its Vitest, visual and atlas steps, and the `vitest-shards` and `visual-shards` ci.yml's gate job gives
// .github/actions/ci-gate (which merges that many blobs and checks that many manifests). A mismatch would leave a shard unrun, a blob
// missing or the whole-run check failing, so this reads them all.
const WORKFLOWS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows');
const quality = readFileSync(join(WORKFLOWS, '_quality.yml'), 'utf8');
const ci = readFileSync(join(WORKFLOWS, 'ci.yml'), 'utf8');

const testJob = jobBlock(quality, 'test-linux') ?? '';
const lintJob = jobBlock(quality, 'lint') ?? '';

test('the test-linux job exists and takes its matrix from lint', () => {
  assert.ok(testJob.length > 100);
  assert.match(testJob, /shard: \$\{\{ fromJSON\(needs\.lint\.outputs\.test-shards\) \}\}/);
});

test('test-shards, the job name, the Vitest, visual and atlas splits and ci.yml agree on the number of shards', () => {
  const list = /test-shards: .*'\[([\d,]+)\]' \|\| '\[1\]'/.exec(lintJob);
  assert.ok(list, 'lint has no test-shards list');
  const shards = list[1].split(',').map(Number);
  const n = shards.length;
  assert.deepEqual(shards, Array.from({ length: n }, (_, i) => i + 1), 'the list must be 1..n');
  assert.match(testJob, new RegExp(`name: Test \\(Linux \\$\\{\\{ matrix\\.shard \\}\\}/${n}\\)`));
  assert.match(testJob, new RegExp(`coverage-gate\\.mjs vitest src/studio/ui --shard="\\$SHARD/${n}"`));
  assert.match(testJob, new RegExp(`visual-shards\\.mjs split --shard "\\$SHARD/${n}"`));
  assert.match(testJob, new RegExp(`atlas-scope\\.mjs --shard="\\$SHARD/${n}"`));
  assert.ok(
    ci.includes(`visual-shards: ${'$'}{{ github.event.pull_request.draft != true && needs.quality.outputs.ui-affected == 'true' && '${n}' || '0' }}`),
    `ci.yml must pass visual-shards '${n}' to ci-gate in the full tier`,
  );
  const vitest = ci.match(/vitest-shards: \$\{\{ needs\.quality\.outputs\.vitest-affected == 'true' && '(\d+)' \|\| '0' \}\}/g) ?? [];
  assert.equal(vitest.length, 1, 'the gate job passes vitest-shards once');
  assert.ok(vitest[0].includes(`'${n}'`), `${vitest[0]} must merge ${n} blobs`);
});

test('the suite is split into at least four shards', () => {
  const n = /test-shards: .*'\[([\d,]+)\]' \|\| '\[1\]'/.exec(lintJob)[1].split(',').length;
  // Three shards ran 22.8 min of visual tests each (run 42182391318) against a 30 minute limit that a slow setup-playwright (9 min) broke.
  assert.ok(n >= 4, `Test (Linux) has ${n} shards; fewer than 4 leaves each over 22 minutes of a shard's 30 minute budget in tests (#3054)`);
});

// "Re-run failed jobs" keeps the first attempt's uploads. download-artifact takes, of two with one name, the higher artifact ID, and IDs do not
// follow upload time (run 46094519954: attempt 1 got 15243495746, attempt 2 got 15243299615), so the gate judged the failed attempt again (#4191).
test('every upload the gate reads by pattern replaces the artifact of an earlier attempt', () => {
  const gate = readFileSync(join(WORKFLOWS, '..', 'actions', 'ci-gate', 'action.yml'), 'utf8');
  const patterns = [...gate.matchAll(/^\s+pattern: (\S+)-\*$/gm)].map((match) => match[1]);
  assert.ok(patterns.length >= 2, 'the gate downloads the Vitest blobs and the visual records');
  for (const prefix of patterns) {
    const uploads = quality.split(/\n(?= {6}- )/).filter((step) => step.includes('actions/upload-artifact@') && step.includes(`name: ${prefix}-`));
    assert.ok(uploads.length > 0, `nothing uploads ${prefix}-*`);
    for (const step of uploads) assert.match(step, /\n {10}overwrite: true\b/, `${prefix}-* is uploaded without overwrite: true`);
  }
});
