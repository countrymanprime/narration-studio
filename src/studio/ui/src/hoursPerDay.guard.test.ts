// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Class guard (#3962, reuse): a pace in hours a day ("1.5 h/day") is written by `hoursPerDay` in `components/schedule/dates.ts` and nowhere else, so the
// verdict pill, the worked-out sums and the help text read the same. A page does not write "h/day" or "h of work a day" itself. Tests and stories write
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
const HAND_WRITTEN = [/h\/day/, /\bh of work a day\b/, /\bhours? (?:of work )?(?:a|per) day\b/i];
const hits = (text: string): boolean => HAND_WRITTEN.some((pattern) => pattern.test(text));

describe('a pace in hours a day goes through hoursPerDay', () => {
  it('sees each way of writing one by hand', () => {
    for (const sample of ['`${n.toFixed(1)} h/day`', 'it assumes 1.5 h of work a day.', 'needs 2 hours a day', 'about 2 hours per day']) {
      expect(hits(sample), sample).toBe(true);
    }
    expect(hits('hoursPerDay(PACE)')).toBe(false);
  });
  it('writes none by hand', () => {
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.filter((file) => hits(readFileSync(join(SRC, file), 'utf8')));
    expect(offenders, 'use hoursPerDay (components/schedule/dates.ts)').toEqual([]);
  });
});
