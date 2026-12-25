import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const COMPONENTS = join(__dirname, '..');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name) ? [path] : [];
  });

// #4398: a row made sticky with a negative `bottom` reaches over its container's padding, so it hangs off the dialog the day that padding moves. A dialog's
// buttons go in its own action row (`actions`, or `DialogActions` from the body), which never scrolls.
describe('dialog footers', () => {
  it('no component keeps a row in view with a negative sticky bottom', () => {
    const offenders = walk(COMPONENTS)
      .filter((path) => /(?<![\w-])bottom-\[(?:-|calc\(-)/.test(readFileSync(path, 'utf8')))
      .map((path) => relative(COMPONENTS, path));
    expect(offenders).toEqual([]);
  });
});
