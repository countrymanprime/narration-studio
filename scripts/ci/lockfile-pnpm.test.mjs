import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// A pnpm newer than the repository's writes its own `packageManagerDependencies` document at the top of the lockfile. Nothing runs it,
// but `pnpm audit` reads it: a pnpm 12 entry left there read as a critical finding and hid the real ones (#5044).
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('pnpm-lock.yaml records no pnpm other than the one package.json pins', () => {
  const pinned = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).packageManager.replace(/^pnpm@/, '');
  const lock = readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8');
  const recorded = [...lock.matchAll(/^ {2}pnpm@([^:(]+):/gm)].map((match) => match[1]);
  assert.deepEqual(
    recorded.filter((version) => version !== pinned),
    [],
    `pnpm-lock.yaml records pnpm ${recorded.join(', ')}, package.json pins ${pinned}: delete the lockfile's extra first document`,
  );
});
