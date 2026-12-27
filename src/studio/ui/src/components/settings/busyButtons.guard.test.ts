// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Class guard for #4864: a button switched off with `disabled` while its own work is out drops the keyboard to the page. The pressed button
// takes `pending`, which holds it without switching it off. This scan finds a Button or IconButton of Settings whose `disabled` reads a
// "work is out" name and that has no `pending`.
//
// The exceptions, by file and count, each with why it stays. The list only shrinks.
const ALLOWED: Record<string, number> = {
  // Cancel, while Save beside it is the pressed one.
  'DeliveryProfileEditor.tsx': 1,
  // Edit and Delete start no work of their own.
  'DeliveryProfilesPanel.tsx': 2,
  // The recorder takes the keyboard back when a save ends (its `shown` effect), and a row's Reset hands it to Change first.
  'KeyboardPanel.tsx': 5,
  // New starts no work of its own, and Clear credits opens a question: the saves that switch it off are of the fields the keyboard is in.
  'CreditsPanel.tsx': 2,
  // Choose a project file opens a picker and starts no work here.
  'controls/EngineBody.tsx': 1,
  // Check now takes the keyboard back when the check ends.
  'UpdatesPanel.tsx': 2,
};

// Part of a name counts (`savingValues`, `isPending`).
const WORK_OUT = /busy|pending|saving|checking|testing|starting|reading|linking|loading|working|clearing|removing|switching/i;

/** How many buttons of this source are switched off by work of their own. */
export function switchedOffWhileBusy(source: string): number {
  const file = ts.createSourceFile('probe.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = 0;
  const visit = (node: ts.Node): void => {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && /^(Icon)?Button$/.test(node.tagName.getText(file))) {
      const attribute = (name: string) =>
        node.attributes.properties.find((entry): entry is ts.JsxAttribute => ts.isJsxAttribute(entry) && entry.name.getText(file) === name);
      if (!attribute('pending') && WORK_OUT.test(attribute('disabled')?.initializer?.getText(file) ?? '')) found += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx$/.test(entry.name) && !/\.(test|stories)\.tsx$/.test(entry.name) ? [path] : [];
  });

describe('Settings buttons while their work is out (#4864)', () => {
  it('finds a button switched off by its own work, and not one that is pending', () => {
    expect(switchedOffWhileBusy('<Button disabled={busy} onClick={go}>Go</Button>')).toBe(1);
    expect(switchedOffWhileBusy('<IconButton disabled={reading.isPending("a")} />')).toBe(1);
    expect(switchedOffWhileBusy('<Button disabled={savingValues}>Go</Button>')).toBe(1);
    expect(switchedOffWhileBusy('<Button pending={mine} disabled={busy}>Go</Button>')).toBe(0);
    expect(switchedOffWhileBusy('<Button disabled={!selected}>Go</Button>')).toBe(0);
  });

  it('takes `pending`, not `disabled`, on the pressed button', () => {
    const found = Object.fromEntries(
      sources(__dirname)
        .map((path) => [relative(__dirname, path).split(sep).join('/'), switchedOffWhileBusy(readFileSync(path, 'utf8'))] as const)
        .filter(([, count]) => count > 0),
    );
    expect(found).toEqual(ALLOWED);
  });
});
