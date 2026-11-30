// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Class guard (#3962, reuse): a multiple ("1.25×", "3×", "0.94×") is written by `timesLabel` in `timesLabel.ts` and nowhere else, so a playback rate and a
// work ratio read the same on every page. A page does not write `${n}×` or `n + '×'` itself. `api/` and `fixtures/` (host stand-ins) are not scanned.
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
// A template placeholder or a quoted string joined straight to a times sign.
const HAND_WRITTEN = /\}×|[+]\s*['"`]×|['"`]×['"`]\s*[+]/;

describe('multiples go through timesLabel', () => {
  it('sees its own pattern', () => {
    expect(HAND_WRITTEN.test('`${rate}×`')).toBe(true);
    expect(HAND_WRITTEN.test("String(n) + '×'")).toBe(true);
    expect(HAND_WRITTEN.test('×')).toBe(false);
  });
  it('writes no multiple by hand', () => {
    const offenders = files.filter((file) => HAND_WRITTEN.test(readFileSync(join(SRC, file), 'utf8')));
    expect(offenders, 'use timesLabel (src/timesLabel.ts) for every "N×"').toEqual([]);
  });
});
