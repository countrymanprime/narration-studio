import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { jobBlock } from './check-manifest.mjs';

const workflows = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows');
const read = (name) => readFileSync(join(workflows, name), 'utf8');
const closed = read('pr-closed.yml');

/** A group as GitHub writes it out for these values. */
const written = (template, values) =>
  template.replace(/\$\{\{ ([a-z_.]+) \}\}/g, (_, key) => {
    assert.ok(key in values, `no value for ${key}`);
    return values[key];
  });
const nameOf = (workflow) => /^name: (.+)$/m.exec(workflow)[1];
const groupOfRun = (workflow, ref) => written(/\nconcurrency:\n {2}group: (.+)\n/.exec(workflow)[1], { 'github.workflow': nameOf(workflow), 'github.ref': ref });
const groupOfClose = (job) => written(/concurrency:\n {6}group: (.+)\n {6}cancel-in-progress: true\n/.exec(jobBlock(closed, job))[1], { 'github.event.pull_request.number': '7' });

test('it starts only when a pull request is closed, and may do nothing but take a place in a group', () => {
  assert.match(closed, /\non:\n {2}pull_request:\n {4}types: \[closed\]\npermissions: \{\}\n/);
});

for (const [job, file] of [
  ['ci', 'ci.yml'],
  ['docs', 'docs.yml'],
]) {
  test(`closing a pull request takes the group of its ${file} run and never one of main`, () => {
    const workflow = read(file);
    assert.equal(groupOfClose(job), groupOfRun(workflow, 'refs/pull/7/merge'));
    assert.notEqual(groupOfClose(job), groupOfRun(workflow, 'refs/heads/main'));
  });
}

// `github.ref` on a merged pull request is its base branch.
test('no group is made from github.ref', () => {
  assert.doesNotMatch(
    closed
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n'),
    /github\.ref/,
  );
});
