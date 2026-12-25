import assert from 'node:assert/strict';
import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// .github/actions/setup-playwright installs Playwright's system libraries from cached .deb files when it has them. On 2026-11-30 that path
// broke three runs (#4207): `dpkg -i` over the whole cache could not unpack libasound2-data .2 (it Breaks the image's libasound2t64 .1) before
// libasound2t64, and the recovery `apt-get -f install -y` planned to remove google-chrome-stable and libasound2t64, hung in a snap preinst,
// was killed by `timeout 120` and left its dpkg holding the lock, so every network attempt after it failed. This runs the action's own script
// with fake apt, dpkg and pnpm on a PATH that holds nothing else it was not given, and reads what it called.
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

// What the script may use besides its fakes: any other command fails with "command not found" instead of running on the machine.
const REAL = ['bash', 'cat', 'ls', 'grep', 'tee', 'touch', 'mkdir', 'cp', 'wc', 'sed', 'awk', 'printf'];
const which = (name) => spawnSync('bash', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim();

/** apt: how the fake `apt-get install` of the cache answers (`ok`, `downgrade`, `removal` or `fails`). */
function runScript({ apt }) {
  const dir = mkdtempSync(join(tmpdir(), 'setup-playwright-'));
  try {
    const bin = join(dir, 'bin');
    const home = join(dir, 'home');
    const debs = join(home, '.cache', 'playwright-debs');
    mkdirSync(bin);
    mkdirSync(debs, { recursive: true });
    for (const name of ['libasound2-data_1.2_all.deb', 'libasound2t64_1.2_amd64.deb']) writeFileSync(join(debs, name), '');
    for (const name of REAL) if (which(name)) symlinkSync(which(name), join(bin, name));
    const log = join(dir, 'calls.log');
    const fake = (name, text) => {
      writeFileSync(join(bin, name), `#!${which('bash')}\n${text}\n`);
      chmodSync(join(bin, name), 0o755);
    };
    // sudo runs only what the fakes stand for: a wrapper (`env`, `sh -c`) or a path (`/usr/bin/apt-get`) is logged as refused, so a command that
    // would run on the host cannot slip past the checks below, and a refusal fails the test.
    fake('sudo', `echo "sudo $*" >> "${log}"\nif [ "$1" = tee ]; then cat > /dev/null; exit 0; fi\nif [ "$1" = cp ]; then exit 0; fi\ncase "$1" in */*|env|sh|bash|command|nice|ionice|xargs|exec) echo "refused: sudo $*" >> "${log}"; exit 97 ;; esac\nexec "$@"`);
    // Every apt front end logs; `install` answers as the scenario says. `removal` plans a removal and only goes through without --no-remove.
    const aptFake = `echo "\${0##*/} $*" >> "${log}"
case "$*" in
  *install*)
    case "${apt}" in
      ok) touch "${dir}/libraries" ;;
      downgrade) echo "E: Packages were downgraded and -y was used without --allow-downgrades." >&2; exit 100 ;;
      removal) case "$*" in *--no-remove*) echo "E: Packages need to be removed but remove is disabled." >&2; exit 100 ;; *) touch "${dir}/libraries" ;; esac ;;
      fails) exit 100 ;;
    esac ;;
esac
exit 0`;
    for (const name of ['apt-get', 'apt', 'aptitude']) fake(name, aptFake);
    fake('dpkg', `echo "dpkg $*" >> "${log}"\nexit 0`);
    fake('getent', 'exit 0');
    fake('sleep', 'exit 0');
    fake('timeout', `echo "timeout $*" >> "${log}"\nshift\nexec "$@"`);
    fake('pnpm', `
case "$*" in
  *install-deps*) if [ -e "${dir}/libraries" ]; then echo "All system dependencies are installed."; else echo "Missing system dependencies (1):"; fi ;;
  *) echo "playwright $*" >> "${log}" ;;
esac
exit 0`);
    // Files, not pipes: the script's `tee /dev/stderr` cannot reopen a pipe's end.
    const out = openSync(join(dir, 'stdout'), 'w');
    const err = openSync(join(dir, 'stderr'), 'w');
    const result = spawnSync(which('bash'), ['-e', '-o', 'pipefail', '-c', installScript()], { env: { PATH: bin, HOME: home }, stdio: ['ignore', out, err], timeout: 60_000 });
    closeSync(out);
    closeSync(err);
    const read = (file) => {
      try {
        return readFileSync(file, 'utf8');
      } catch {
        return '';
      }
    };
    return { status: result.status, stdout: read(join(dir, 'stdout')), stderr: read(join(dir, 'stderr')), calls: read(log).split('\n').filter(Boolean) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What no run of the script may do, whatever the answer apt gave. */
function assertSafe(calls) {
  assert.ok(!calls.some((call) => /^dpkg( .*)? (-[a-zA-Z]*i[a-zA-Z]*|--install)( |$)/.test(call)), 'no dpkg -i over the cache');
  assert.ok(!calls.some((call) => /^(apt-get|apt|aptitude)( .*)? (-[a-zA-Z]*f[a-zA-Z]*|--fix-broken)( |$)/.test(call)), 'no apt -f / --fix-broken repair, which hung and left its dpkg holding the lock');
  assert.ok(!calls.some((call) => /allow-downgrades/i.test(call)), 'a cache older than the image must not downgrade it');
  assert.ok(!calls.some((call) => /^timeout .*(sudo|apt|apt-get|aptitude|dpkg)\b/.test(call)), 'no timeout around apt or dpkg: a killed apt orphans its dpkg, which keeps the lock');
  assert.ok(!calls.some((call) => call.startsWith('refused:')), 'sudo ran only the faked commands, by name');
}

test('the cached libraries go in as one apt transaction that cannot remove or downgrade a package', () => {
  const { status, stdout, calls } = runScript({ apt: 'ok' });
  assert.equal(status, 0);
  assert.match(stdout, /installed from the cached \.deb files/);
  const installs = calls.filter((call) => call.startsWith('apt-get install'));
  assert.equal(installs.length, 1, 'one apt-get install for the whole cache');
  assert.match(installs[0], /libasound2-data_1\.2_all\.deb .*libasound2t64_1\.2_amd64\.deb/, 'every cached file in that one call');
  assert.ok(installs[0].includes('--no-remove'), 'apt may not remove an installed package to solve the set');
  assert.ok(installs[0].includes('--no-install-recommends'), 'only the cached files and what they need');
  // #4476: apt fetched every package again although its path was given. It reads the file from its own cache, and may not reach the network.
  assert.ok(installs[0].includes('--no-download'), 'the cached install fetches nothing');
  const copied = calls.findIndex((call) => /^sudo cp .*libasound2-data_1\.2_all\.deb .*libasound2t64_1\.2_amd64\.deb \/var\/cache\/apt\/archives\/$/.test(call));
  assert.ok(copied >= 0 && copied < calls.indexOf(installs[0]), "every cached file is in apt's cache before the install");
  assertSafe(calls);
});

test('a cache apt refuses (a downgrade, a removal, a failure) leaves the image as it was, says so and takes the network path', () => {
  for (const apt of ['downgrade', 'removal', 'fails']) {
    const { status, stdout, calls } = runScript({ apt });
    assert.equal(status, 0, `${apt}: the network attempt installs it`);
    assert.match(stdout, /::warning::the cached playwright libraries could not be installed/, `${apt}: the refusal is named`);
    assert.match(stdout, /installing from the network/, apt);
    assert.ok(!stdout.includes('installed from the cached .deb files'), `${apt}: not taken for a cache install`);
    assert.ok(calls.some((call) => call.includes('playwright install --with-deps chromium')), `${apt}: the network install ran`);
    // Between the refused install and the network install the script does one thing: finish what dpkg could (`dpkg --configure -a`).
    const refused = calls.findIndex((call) => call.startsWith('apt-get install'));
    const network = calls.findIndex((call) => call.includes('playwright install --with-deps chromium'));
    assert.deepEqual(calls.slice(refused + 1, network).filter((call) => !call.startsWith('sudo ')), ['dpkg --configure -a'], `${apt}: the recovery is only dpkg --configure -a`);
    assertSafe(calls);
  }
});

test('a stalled fetch is given up so that checkout can retry it (#4476)', () => {
  const workflow = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows', '_quality.yml'), 'utf8');
  assert.match(workflow, /\nenv:\n  GIT_HTTP_LOW_SPEED_LIMIT: '1000'\n  GIT_HTTP_LOW_SPEED_TIME: '60'\n/, 'set for every job of the workflow');
});
