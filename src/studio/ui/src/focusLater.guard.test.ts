// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Class guard for #4685: focus given after a wait (a timer, a frame, an answer from the host) takes the keyboard from a narrator who has gone on
// typing or tabbing. It goes through `askFocus` (hooks/focusIsLost.ts), which gives it only if they have not. This scan finds a `focus()` written
// inside `setTimeout`, `requestAnimationFrame` or `queueMicrotask`, or after an `await`. It does not follow a call into a function that focuses.
//
// The exceptions, `file#N` for the Nth such call of a file, each with why it stays. The list only shrinks: moving a call to `askFocus` deletes its
// line, and a new bare call fails here.

const SRC = join(__dirname);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.(test|stories)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const DEFERRERS = new Set(['setTimeout', 'requestAnimationFrame', 'queueMicrotask']);
const FOCUSERS = new Set(['focus', 'focusHoldingKeys']);

const calleeName = (call: ts.CallExpression): string | undefined =>
  ts.isIdentifier(call.expression) ? call.expression.text : ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : undefined;

/** The lines of one source text that focus something late. */
export function lateFocuses(source: string, fileName = 'probe.tsx'): number[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.TSX);
  const found: number[] = [];
  /** Whether an `await` of the same function comes before `node`. */
  const afterAwait = (node: ts.Node): boolean => {
    let fn: ts.Node | undefined = node.parent;
    while (fn && !ts.isFunctionLike(fn)) fn = fn.parent;
    if (!fn) return false;
    let seen = false;
    const look = (child: ts.Node): void => {
      if (ts.isFunctionLike(child)) return;
      if (ts.isAwaitExpression(child) && child.end <= node.pos) seen = true;
      ts.forEachChild(child, look);
    };
    ts.forEachChild(fn, look);
    return seen;
  };
  const visit = (node: ts.Node, deferred: boolean): void => {
    if (ts.isCallExpression(node)) {
      const name = calleeName(node);
      if (name && FOCUSERS.has(name) && (deferred || afterAwait(node))) found.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
      if (name && DEFERRERS.has(name)) {
        node.arguments.forEach((argument) => visit(argument, true));
        return;
      }
    }
    ts.forEachChild(node, (child) => visit(child, deferred));
  };
  visit(file, false);
  return found;
}

const EXCEPTIONS: Record<string, string> = {
  'App.tsx#1': 'Still to move (#4685): A frame after a project switch closed a layer: only from nowhere.',
  'components/booth/listening/useStopFailedSentence.ts#1': 'Still to move (#4685): After a message goes: from nowhere or from another message.',
  'components/booth/page/BoothNextPage.tsx#1': 'Still to move (#4685): A frame after a chapter change: from nowhere or the page.',
  'components/delivery/page/OutputPanel.tsx#1': 'Still to move (#4685): The dialog gave back to the button that opened it, at once.',
  'components/delivery/profile/ProfileCard.tsx#1':
    'Still to move (#4685): The select the host answer disabled: only from nowhere, though the narrator may have gone on.',
  'components/engine/DawToolsMenu.tsx#1': 'Still to move (#4685): A tool’s form closing hands back at once.',
  'components/layout/RunningMark.tsx#1': 'Still to move (#4685): A microtask as the mark leaves with the focus on it, before any input.',
  'components/pickups/list/PickupsTable.tsx#1': 'Still to move (#4685): A frame after a row is removed.',
  'components/pickups/list/PickupsTable.tsx#2': 'Still to move (#4685): After the host answers: takes the focus whatever the narrator did meanwhile.',
  'components/primitives/ContextMenu.tsx#1': 'Still to move (#4685): The line’s focus after its menu: from nowhere or the menu (focusReturn’s rules).',
  'components/primitives/Toast.tsx#1': 'Where a message gives focus back has its own rules (#4125).',
  'components/primitives/Toast.tsx#2': 'Where a message gives focus back has its own rules (#4125).',
  'components/proof/inspector/FindingThread.tsx#1': 'Still to move (#4685): After the reply saves: only from nowhere or the Add button.',
  'components/schedule/SchedulePage.tsx#1': 'Still to move (#4685): A frame after a change: only from nowhere with no dialog open.',
  'components/script/page/layout/useDrawerFocus.ts#1': 'Still to move (#4685): A drawer opening, before the narrator can act on it.',
  'components/settings/CreditsPanel.tsx#1': 'Still to move (#4685): After Clear’s dialog closes; takes the focus without asking.',
  'components/settings/UpdatesPanel.tsx#1': 'Still to move (#4685): After the check answers: takes the focus whatever the narrator did meanwhile.',
  'components/settings/row/SettingRowView.tsx#1': 'Still to move (#4685): After a reset is written: takes the focus whatever the narrator did meanwhile.',
};

describe('the scan itself', () => {
  it.each([
    'setTimeout(() => box.focus(), 0)',
    'window.setTimeout(() => { if (x) box?.focus({ preventScroll: true }); }, 50)',
    'requestAnimationFrame(() => ref.current?.focus())',
    'queueMicrotask(() => { later(() => box.focus()); })',
    'async function f() { await host.read(); box.focus(); }',
    'const f = async () => { const ok = await ask(); if (ok) ref.current?.focus(); }',
    'setTimeout(() => focusHoldingKeys(box), 0)',
  ])('sees %s', (code) => expect(lateFocuses(code)).toHaveLength(1));
  it.each([
    'box.focus()',
    'async function f() { box.focus(); await host.read(); }',
    'async function f() { await host.read(); setState(1); } function g() { box.focus(); }',
    'setTimeout(() => setOpen(false), 0)',
    'setTimeout(() => ask.give(() => box), 0)',
  ])('leaves %s alone', (code) => expect(lateFocuses(code)).toEqual([]));
});

describe('focus given late goes through askFocus', () => {
  const found = sources(SRC).flatMap((path) => {
    const name = relative(SRC, path).split(sep).join('/');
    return lateFocuses(readFileSync(path, 'utf8'), name).map((line, i) => ({ key: `${name}#${i + 1}`, line }));
  });

  it('has no bare late focus outside the exceptions', () => {
    const bare = found.filter(({ key }) => !(key in EXCEPTIONS)).map(({ key, line }) => `${key} (line ${line})`);
    expect(bare, 'give it with askFocus (hooks/focusIsLost.ts), asked at the press that wants it').toEqual([]);
  });

  it('keeps no exception for a call that is gone', () => {
    const keys = new Set(found.map(({ key }) => key));
    expect(Object.keys(EXCEPTIONS).filter((key) => !keys.has(key))).toEqual([]);
  });
});
