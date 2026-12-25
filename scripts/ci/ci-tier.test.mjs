import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { jobBlock } from './check-manifest.mjs';
import { fullTier } from './ci-tier.mjs';

const ci = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');

/** The pull request as the API answers now; `calls` records what was asked. */
const ask = async (eventDraft, answer) => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (answer instanceof Error) throw answer;
    return { ok: answer.status === undefined, status: answer.status, json: async () => answer };
  };
  const full = await fullTier({ eventDraft, number: '7', repo: 'o/r', token: 't', apiUrl: 'https://api.test', fetchImpl, log: () => {} });
  return { full, calls };
};

test('a run whose event is not a draft is full, and asks nothing', async () => {
  for (const eventDraft of ['false', '', undefined]) assert.deepEqual(await ask(eventDraft, { draft: true }), { full: true, calls: [] });
});

test('a draft event for a pull request that is ready now is full (#4568)', async () => {
  assert.deepEqual(await ask('true', { draft: false }), { full: true, calls: ['https://api.test/repos/o/r/pulls/7'] });
});

test('a draft event for a pull request that is still a draft is light', async () => {
  assert.equal((await ask('true', { draft: true })).full, false);
});

test('a pull request that cannot be read gets the full tier', async () => {
  assert.equal((await ask('true', { status: 403 })).full, true);
  assert.equal((await ask('true', new Error('network'))).full, true);
});

test('ci.yml asks ci-tier for the tier, and everything that depends on the tier reads its answer', () => {
  const tier = jobBlock(ci, 'tier') ?? '';
  assert.match(tier, /run: node scripts\/ci\/ci-tier\.mjs$/m);
  assert.match(tier, /full: \$\{\{ steps\.tier\.outputs\.full \}\}/);
  assert.match(tier, /- id: tier\n/);
  assert.match(tier, /EVENT_DRAFT: \$\{\{ github\.event\.pull_request\.draft \}\}/);
  assert.match(tier, /PR_NUMBER: \$\{\{ github\.event\.pull_request\.number \}\}/);
  assert.match(tier, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(jobBlock(ci, 'quality') ?? '', /needs: \[tier\][\s\S]*full: \$\{\{ needs\.tier\.outputs\.full != 'false' \}\}/);
  const code = ci
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');
  assert.equal((code.match(/github\.event\.pull_request\.draft/g) ?? []).length, 1, 'only the tier job may read the draft state of the event');
});

test('run as ci.yml runs it, the script writes the `full` output the job reads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-tier-'));
  try {
    const output = join(dir, 'output');
    writeFileSync(output, '');
    const script = join(dirname(fileURLToPath(import.meta.url)), 'ci-tier.mjs');
    execFileSync(process.execPath, [script], { env: { ...process.env, EVENT_DRAFT: 'false', GITHUB_OUTPUT: output } });
    assert.equal(readFileSync(output, 'utf8'), 'full=true\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
