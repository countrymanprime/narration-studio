import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { jobBlock } from './check-manifest.mjs';

// The number of Test (Windows) shards is written in the matrix, in the job's name and in the `MUTATION_SHARD` expression that splits the
// harness's mutation checks (tests/mutations.py shard_entries). A shard added to the matrix alone would leave its share of the mutations
// unchecked: the others would still check `k mod 2`.
const quality = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows', '_quality.yml'), 'utf8');
const job = jobBlock(quality, 'test-windows') ?? '';

test('the Windows matrix, the job name and the mutation split name the same number of shards', () => {
  const matrix = /shard: \[([\d, ]+)\]/.exec(job);
  assert.ok(matrix, 'test-windows has no shard list');
  const shards = matrix[1].split(',').map((entry) => Number(entry.trim()));
  assert.deepEqual(shards, Array.from({ length: shards.length }, (_, i) => i + 1), 'the list is 1..n');
  assert.match(job, new RegExp(`name: Test \\(Windows \\$\\{\\{ matrix\\.shard \\}\\}/${shards.length}\\)`), 'the job name says /n');
  const split = /MUTATION_SHARD: \$\{\{[^}]*format\('\{0\}\/(\d+)', matrix\.shard\)/.exec(job);
  assert.ok(split, 'the reaper step does not set MUTATION_SHARD from matrix.shard');
  assert.equal(Number(split[1]), shards.length, 'MUTATION_SHARD divides the mutations by the number of shards');
});
