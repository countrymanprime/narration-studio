// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Class guard for issue 3431: no toast is made or drawn outside the one mechanism, so none can lack a bounded lifetime. `ToastRegion` is drawn only by
// `OverlayHost`; the only code that builds a `ToastMessage` is the overlay service (every `notify` and `overlay.toast` ends there); and a toast's timer,
// `toastLifetimeMs` in `Toast.tsx`, has no branch that skips it for a tone (the old `sticky` error). A second queue or a hand-built message fails here.
const SRC = __dirname;

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (/\.(tsx?|css)$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name)) yield path;
  }
}

const rel = (path: string) => relative(SRC, path).split(sep).join('/');
const files = [...sources(SRC)].map((path) => ({ path: rel(path), text: readFileSync(path, 'utf8') }));
const usersOf = (pattern: RegExp) => files.filter((file) => pattern.test(file.text)).map((file) => file.path);

describe('toasts have one mechanism and every toast has a bounded lifetime (#3431)', () => {
  it('draws the toast region only in the overlay host', () => {
    expect(usersOf(/<ToastRegion\b/).sort()).toEqual(['overlay/OverlayHost.tsx']);
  });

  it('builds a ToastMessage only in the overlay service', () => {
    expect(usersOf(/:\s*ToastMessage\s*=\s*\{|as ToastMessage\b|satisfies ToastMessage\b/).sort()).toEqual(['overlay/overlayService.ts']);
  });

  it('starts the timer of every toast, whatever its tone', () => {
    const toast = readFileSync(join(SRC, 'components/primitives/Toast.tsx'), 'utf8');
    expect(toast).toMatch(/const stays = toastLifetimeMs\(message\)/);
    const timer = toast.slice(toast.indexOf('const fade = window.setTimeout'), toast.indexOf('const fade = window.setTimeout') + 200);
    expect(timer).toContain('stays');
    // Only a pointer on the toast or focus in it may hold the timer.
    expect(toast).toMatch(/useEffect\(\(\) => \{\n(?:\s+\/\/[^\n]*\n)?\s+if \(held\) \{\n\s+setLeaving\(false\);\n\s+return;\n\s+\}/);
  });
});

// Owner rule (#4227, `.claude/rules/product-rules.md`): no screen space is kept empty for a transient element. Toasts, popovers, tooltips, menus and hints float over
// the page; none gets a bar, slot or strip. What this catches: a custom property for one of them that is not on the list below (the old `--toast-slot` and `--toast-h`),
// and padding, margin, height, a grid track or a flex basis that reads one of their properties. What it does not catch: room kept by a fixed number (`pb-20` under a page
// for a toast) or by an element sized to match one; the visual suite's toast specs measure that the page uses the whole window.
describe('no space is reserved for a transient element (#4227)', () => {
  const TRANSIENT = '(?:toast|popover|tooltip|menu|hint)';
  /** The properties a transient element may have: its colours, and where the bars along the bottom end (`--toast-clear`), which a float reads to stand above them. */
  const ALLOWED = new Set(['--toast-bg', '--toast-text', '--toast-clear']);

  it('names no custom property for a toast, popover, tooltip, menu or hint outside the allowed list', () => {
    const found = new Set<string>();
    for (const file of files)
      for (const match of file.text.matchAll(new RegExp(`--${TRANSIENT}-[a-z-]+`, 'g'))) if (!ALLOWED.has(match[0])) found.add(`${file.path}: ${match[0]}`);
    expect([...found]).toEqual([]);
  });

  it('lays out nothing by a transient element: no padding, margin, height, grid track or basis reads one of their properties', () => {
    const utility = new RegExp(`(?:^|[\\s"'\`:])-?(?:p|px|py|pt|pb|m|my|mt|mb|h|min-h|max-h|grid-rows|basis|gap|gap-y)-\\[[^\\]\\s]*var\\(--${TRANSIENT}-`);
    const style = new RegExp(`(?:padding|margin|height|gridTemplateRows|flexBasis|rowGap)[A-Za-z]*\\s*:\\s*[^;,}\\n]*var\\(--${TRANSIENT}-`);
    expect(files.filter((file) => utility.test(file.text) || style.test(file.text)).map((file) => file.path)).toEqual([]);
  });

  it('keeps the shell free of anything sized for a toast', () => {
    const shell = readFileSync(join(SRC, 'components/layout/AppShell.tsx'), 'utf8');
    expect(shell).not.toMatch(/toast/i);
  });
});
