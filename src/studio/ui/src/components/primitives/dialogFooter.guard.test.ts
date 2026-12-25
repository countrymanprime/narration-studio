import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const COMPONENTS = join(__dirname, '..');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name) ? [path] : [];
  });

// A negative `bottom`, however Tailwind spells it: `-bottom-4`, `bottom-[-1rem]`, `bottom-[calc(-1*x)]`, `bottom-[calc(x*-1)]`.
const NEGATIVE_BOTTOM = /(?<![\w-])(?:-bottom-[\w[]|bottom-\[(?:-|calc\((?:-|[^\]]*\*-1)))/;
const hangs = (line: string): boolean => /(?<![\w-])sticky(?![\w-])/.test(line) && NEGATIVE_BOTTOM.test(line);

// Not in a dialog: the Proof inspector is pinned to the page's bottom edge, over the page area's own padding.
const ALLOWED = ['proof/inspector/Inspector.tsx'];

// #4398: a row made sticky with a negative `bottom` reaches over its container's padding, so it hangs off the dialog the day that padding moves. A dialog's
// buttons go in its own action row (`actions`, or `DialogActions` from the body), which never scrolls.
describe('dialog footers', () => {
  it('sees every spelling of a sticky row with a negative bottom', () => {
    for (const offset of ['-bottom-4', '-bottom-[1.1rem]', 'bottom-[-1.1rem]', 'bottom-[calc(-1*var(--space-6))]', 'bottom-[calc(var(--space-6)*-1)]'])
      expect(hangs(`className="sticky ${offset}"`), offset).toBe(true);
    for (const fine of ['sticky bottom-0', 'absolute -bottom-1', 'sticky -mb-4 bottom-4']) expect(hangs(fine), fine).toBe(false);
  });

  it('no component keeps a sticky row in view with a negative bottom', () => {
    const offenders = walk(COMPONENTS)
      .filter((path) => readFileSync(path, 'utf8').split('\n').some(hangs))
      .map((path) => relative(COMPONENTS, path).split(sep).join('/'));
    expect(offenders).toEqual(ALLOWED);
  });
});
