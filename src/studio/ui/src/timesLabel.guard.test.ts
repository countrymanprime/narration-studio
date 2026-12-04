// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Class guard (#3962, reuse): a multiple ("1.25×", "3×", "0.94×") is written by `timesLabel` in `timesLabel.ts` and nowhere else, so a playback rate and a
// work ratio read the same on every page. A page does not join a number to the times sign itself. Test and story files are not scanned: they write the
// expected strings on purpose. `api/` and `fixtures/` (host stand-ins) are not scanned either.
const SRC = __dirname;
function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (/\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name)) yield path;
  }
}
const files = [...sources(SRC)]
  .map((path) => relative(SRC, path).split(sep).join('/'))
  .filter((file) => file !== 'timesLabel.ts' && !/^(api|fixtures)\//.test(file));
// The ways a number meets the sign: a template or JSX placeholder then the sign (with or without a space, or as `&times;`), a string holding the sign alone
// (a constant, a `+ '×'`, a `.concat('×')`, an array join), or the sign opening a template placeholder.
const HAND_WRITTEN = [/\}\s*(?:×|&times;)/, /\\u00d7|\\xd7/i, /\d\s*&times;/, /['"`]\s*×\s*['"`]/, /['"`]\s*×\s*\$\{/, /[+]\s*['"`]\s*×/];

const hits = (text: string): boolean => HAND_WRITTEN.some((pattern) => pattern.test(text));

describe('multiples go through timesLabel', () => {
  it('sees each way of writing one by hand', () => {
    for (const sample of [
      '`${rate}×`',
      '`${rate} ×`',
      '<b>{rate}×</b>',
      '<b>{rate}&times;</b>',
      '3&times;',
      "const SIGN = '×';",
      "String(n) + '×'",
      "String(n).concat('×')",
      '`×${n}`',
      "const SIGN = '\\u00d7';",
      '[n, "×"].join("")',
    ]) {
      expect(hits(sample), sample).toBe(true);
    }
    expect(hits('a × b')).toBe(false);
    // A close button's entity is not a multiple.
    expect(hits('<button aria-label="Close">&times;</button>')).toBe(false);
  });
  it('writes no multiple by hand', () => {
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.filter((file) => hits(readFileSync(join(SRC, file), 'utf8')));
    expect(offenders, 'use timesLabel (src/timesLabel.ts) for every "N×"').toEqual([]);
  });
});
