// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Class guard (#3962, reuse): a count of days in a cell or a sentence ("3 d") is written by `daysShort` in `components/schedule/dates.ts` and nowhere else, so
// "Past due by 3 d" and "est. 3 d after due" print the number the same way (grouped, one unit). A page does not join a number to " d" itself. Tests and stories write
// the expected strings on purpose; `api/` and `fixtures/` (host stand-ins) are not scanned.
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
  .filter((file) => file !== 'components/schedule/dates.ts' && !/^(api|fixtures)\//.test(file));
// A placeholder then " d" (a template or JSX), " d" held alone in a string, or the days to a due date spelled out (`plural(n, 'day')`, or a string that is only " past").
const HAND_WRITTEN = [/\}\s+d(?![\w/])/, /['"`]\s+d['"`]/, /plural\([^)]*['"]day['"]\s*\)[^\n]{0,40}\b(?:past|left|overdue)\b/, /['"`]\s*past['"`]/];
const hits = (text: string): boolean => HAND_WRITTEN.some((pattern) => pattern.test(text));

describe('a count of days goes through daysShort', () => {
  it('sees each way of writing one by hand', () => {
    for (const sample of [
      "plural(Math.abs(k.daysLeft), 'day') + ' past'",
      "`${n}${late ? ' past' : ''}`",
      '`Late by ${late} d`',
      '<b>{late} d late</b>',
      "String(n) + ' d'",
      'const UNIT = " d";',
    ]) {
      expect(hits(sample), sample).toBe(true);
    }
    expect(hits('daysShort(late)')).toBe(false);
    expect(hits('`${x} days left`')).toBe(false);
    expect(hits('`${a} d/day`')).toBe(false);
  });
  it('writes none by hand', () => {
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.filter((file) => hits(readFileSync(join(SRC, file), 'utf8')));
    expect(offenders, 'use daysShort (components/schedule/dates.ts)').toEqual([]);
  });
});
