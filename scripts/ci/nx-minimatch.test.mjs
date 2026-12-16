import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// `nx show projects --projects=<glob>` is what every pull request's `quality / scope` job runs, and nx matches the glob with the minimatch it resolves.
// nx 23 called `minimatch.makeRe`, which minimatch 11 removed: a pnpm override that raised minimatch to 11 (to clear an advisory, #1133) made every pull
// request fail with "minimatch_1.minimatch.makeRe is not a function". nx 24.1 pins minimatch 11 itself and no longer needs it, so which minimatch nx
// resolves says nothing either way (#4302): this asks nx to match a glob and fails before CI does when it cannot, whatever the reason.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const nxBin = createRequire(join(root, 'package.json')).resolve('nx/bin/nx.js');

test('nx still matches a project glob, so `nx show projects --projects=<glob>` keeps working', () => {
  const out = execFileSync(process.execPath, [nxBin, 'show', 'projects', '--projects=u*', '--json'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NX_DAEMON: 'false', NX_NO_CLOUD: 'true' },
  });
  const projects = JSON.parse(out);
  assert.ok(projects.includes('ui'), `nx matched ${out.trim()} for u*, want it to include ui`);
  assert.ok(projects.every((name) => name.startsWith('u')), `nx matched ${out.trim()} for u*, which holds a project that does not start with u`);
});
