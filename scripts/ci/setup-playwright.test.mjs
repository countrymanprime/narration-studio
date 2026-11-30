import assert from 'node:assert/strict';
import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// .github/actions/setup-playwright installs Playwright's system libraries from cached .deb files when it has them. On 2026-11-30 that path
// broke three runs (#4207): `dpkg -i` over the whole cache met a `Breaks` between two cached files, and the recovery `apt-get -f install -y`
// then removed google-chrome-stable and libasound2t64, so every network attempt after it failed too. This runs the action's own script with
// fake `sudo`, `apt-get`, `dpkg`, `pnpm` and the rest, and reads what it called.
const action = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'actions', 'setup-playwright', 'action.yml'), 'utf8');

/** The `run: |` block that holds `from_cache()`, de-indented. */
function installScript() {
  const lines = action.split('\n');
  const marker = lines.findIndex((line) => line.includes('from_cache() {'));
  assert.ok(marker > 0, 'the action has no from_cache');
  let start = marker;
  while (!/^\s*run: \|\s*$/.test(lines[start])) start--;
  const indent = /^(\s*)/.exec(lines[start + 1])[1].length;
  const body = [];
  for (let i = start + 1; i < lines.length && (lines[i].trim() === '' || /^\s*/.exec(lines[i])[0].length >= indent); i++) body.push(lines[i].slice(indent));
  return body.join('\n');
}

function runScript({ aptInstallFails }) {
  const dir = mkdtempSync(join(tmpdir(), 'setup-playwright-'));
  try {
    const bin = join(dir, 'bin');
    const home = join(dir, 'home');
    const debs = join(home, '.cache', 'playwright-debs');
    mkdirSync(bin);
    mkdirSync(debs, { recursive: true });
    for (const name of ['libasound2-data_1.2_all.deb', 'libasound2t64_1.2_amd64.deb']) writeFileSync(join(debs, name), '');
    const log = join(dir, 'calls.log');
    const fake = (name, text) => {
      writeFileSync(join(bin, name), `#!/bin/bash\n${text}\n`);
      chmodSync(join(bin, name), 0o755);
    };
    fake('sudo', 'if [ "$1" = tee ]; then cat > /dev/null; exit 0; fi\nexec "$@"');
    fake('apt-get', `echo "apt-get $*" >> "${log}"\nif [ "$1" = install ] && [ "${aptInstallFails}" = false ]; then touch "${dir}/libraries"; fi\nif [ "$1" = install ] && [ "${aptInstallFails}" = true ]; then exit 100; fi\nexit 0`);
    fake('dpkg', `echo "dpkg $*" >> "${log}"\nexit 0`);
    fake('getent', 'exit 0');
    fake('sleep', 'exit 0');
    fake('timeout', 'shift\nexec "$@"');
    fake('pnpm', `
case "$*" in
  *install-deps*) if [ -e "${dir}/libraries" ]; then echo "All system dependencies are installed."; else echo "Missing system dependencies (1):"; fi ;;
  *) echo "playwright $*" >> "${log}" ;;
esac
exit 0`);
    // Files, not pipes: the script's `tee /dev/stderr` cannot reopen a pipe's end.
    const out = openSync(join(dir, 'stdout'), 'w');
    const err = openSync(join(dir, 'stderr'), 'w');
    const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', installScript()], {
      env: { PATH: `${bin}:${process.env.PATH}`, HOME: home },
      stdio: ['ignore', out, err],
      timeout: 60_000,
    });
    closeSync(out);
    closeSync(err);
    const calls = (() => {
      try {
        return readFileSync(log, 'utf8').split('\n').filter(Boolean);
      } catch {
        return [];
      }
    })();
    return { status: result.status, stdout: readFileSync(join(dir, 'stdout'), 'utf8'), stderr: readFileSync(join(dir, 'stderr'), 'utf8'), calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the cached libraries go in as one apt transaction, with no dpkg pass and no repair that removes packages', () => {
  const { status, stdout, calls } = runScript({ aptInstallFails: false });
  assert.equal(status, 0);
  assert.match(stdout, /installed from the cached \.deb files/);
  const installs = calls.filter((call) => call.startsWith('apt-get install'));
  assert.equal(installs.length, 1, 'one apt-get install for the whole cache');
  assert.match(installs[0], /libasound2-data_1\.2_all\.deb .*libasound2t64_1\.2_amd64\.deb/, 'every cached file in that one call');
  assert.ok(!installs[0].includes('--allow-downgrades'), 'a cache older than the image must not downgrade it');
  assert.ok(!calls.some((call) => /^dpkg .*(-i|--install)\b/.test(call)), 'no dpkg -i over the cache');
  assert.ok(!calls.some((call) => /apt-get .*(-f|--fix-broken)\b/.test(call)), 'no apt-get -f install, which removed google-chrome-stable and libasound2t64');
});

test('a cache apt cannot install leaves the image as it was and the network path runs', () => {
  const { status, stdout, calls } = runScript({ aptInstallFails: true });
  assert.equal(status, 0, 'the network attempt installs it');
  assert.match(stdout, /installing from the network/);
  assert.ok(!calls.some((call) => /apt-get .*(-f|--fix-broken)\b/.test(call)), 'no apt-get -f install after the failure');
  assert.ok(calls.some((call) => call.includes('playwright install --with-deps chromium')), 'the network install ran');
});
