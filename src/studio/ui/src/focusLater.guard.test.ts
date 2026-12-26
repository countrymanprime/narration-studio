// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Class guard for #4685: focus given after a wait (a timer, a frame, an answer from the host) takes the keyboard from a narrator who has gone on
// typing or tabbing. It goes through `askFocus` (hooks/focusIsLost.ts), which gives it only if they have not. This scan finds a `focus()`, or a call
// of a function of the same file that focuses, inside `setTimeout`, `requestAnimationFrame`, `queueMicrotask`, `then`, `catch` or `finally`, or
// after an `await`, and such a function passed to one of those by name. It does not follow a focusing function into another file.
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

const PROMISE_CALLBACKS = new Set(['then', 'catch', 'finally']);

/** The functions of this source that focus something themselves, by the name they are declared with (a `useCallback` around one counts). */
function focusingNames(file: ts.SourceFile): Set<string> {
  const names = new Set(['focusPageMain']);
  const focuses = (node: ts.Node): boolean =>
    (ts.isCallExpression(node) && FOCUSERS.has(calleeName(node) ?? '')) || (ts.forEachChild(node, (child) => focuses(child) || undefined) ?? false);
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name && focuses(node)) names.add(node.name.text);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const made = node.initializer;
      const wrapped = ts.isCallExpression(made) && calleeName(made) === 'useCallback' ? made.arguments[0] : made;
      if (wrapped && (ts.isArrowFunction(wrapped) || ts.isFunctionExpression(wrapped)) && focuses(wrapped)) names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return names;
}

/** The lines of one source text that focus something late. */
export function lateFocuses(source: string, fileName = 'probe.tsx'): number[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.TSX);
  const found: number[] = [];
  const named = focusingNames(file);
  const note = (node: ts.Node) => found.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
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
      if (name && (FOCUSERS.has(name) || (ts.isIdentifier(node.expression) && named.has(name))) && (deferred || afterAwait(node))) note(node);
      if (name && (DEFERRERS.has(name) || (ts.isPropertyAccessExpression(node.expression) && PROMISE_CALLBACKS.has(name)))) {
        visit(node.expression, deferred);
        node.arguments.forEach((argument) => {
          if (ts.isIdentifier(argument) && named.has(argument.text)) note(argument);
          visit(argument, true);
        });
        return;
      }
    }
    ts.forEachChild(node, (child) => visit(child, deferred));
  };
  visit(file, false);
  return found;
}

const EXCEPTIONS: Record<string, string> = {
  'App.tsx#1': 'Still to move (#4685): a frame after a project switch closed a layer: only from nowhere.',
  'App.tsx#2': 'Still to move (#4685): the jumped-to place, tried a few times as the page draws.',
  'App.tsx#3': 'Still to move (#4685): the jumped-to place, tried a few times as the page draws.',
  'App.tsx#4': '`afterHandBack`, which gives through askFocus.',
  'components/booth/listening/useStopFailedSentence.ts#1': 'Still to move (#4685): after a message goes: from nowhere or from another message.',
  'components/booth/listening/useStopFailedSentence.ts#2': 'Still to move (#4685): after a message goes: from nowhere or from another message.',
  'components/booth/page/BoothNextPage.tsx#1': 'Still to move (#4685): a frame after a chapter change: from nowhere or the page.',
  'components/delivery/page/OutputPanel.tsx#1': 'Still to move (#4685): back to the button that opened the dialog, at once.',
  'components/delivery/profile/ProfileCard.tsx#1':
    'Still to move (#4685): the select the host answer disabled: only from nowhere, though the narrator may have gone on.',
  'components/engine/DawToolsMenu.tsx#1': 'Still to move (#4685): a tool’s form closing hands back at once.',
  'components/layout/AppShell.tsx#1': 'Still to move (#4685): to the page after the drawer or a move, at once.',
  'components/layout/AppShell.tsx#2': 'Still to move (#4685): to the page after the drawer or a move, at once.',
  'components/layout/RunningMark.tsx#1': 'Still to move (#4685): a microtask as the mark leaves with the focus on it, before any input.',
  'components/master/MasterToSpecPanel.tsx#1': 'Still to move (#4685): after the export starts or is planned: the host answer comes first.',
  'components/master/MasterToSpecPanel.tsx#2': 'Still to move (#4685): after the export starts or is planned: the host answer comes first.',
  'components/pickups/list/PickupsTable.tsx#1':
    'Still to move (#4685): after a row goes or the host answers: takes the focus whatever the narrator did meanwhile.',
  'components/pickups/list/PickupsTable.tsx#2':
    'Still to move (#4685): after a row goes or the host answers: takes the focus whatever the narrator did meanwhile.',
  'components/primitives/ContextMenu.tsx#1': 'Still to move (#4685): the line’s focus after its menu: from nowhere or the menu.',
  'components/primitives/Dialog.tsx#1': 'Where a dialog puts and returns focus has its own rules.',
  'components/primitives/Dialog.tsx#2': 'Where a dialog puts and returns focus has its own rules.',
  'components/primitives/Dialog.tsx#3': 'Where a dialog puts and returns focus has its own rules.',
  'components/primitives/Dialog.tsx#4': 'Where a dialog puts and returns focus has its own rules.',
  'components/primitives/Toast.tsx#1': 'Where a message gives focus back has its own rules (#4125).',
  'components/primitives/Toast.tsx#2': 'Where a message gives focus back has its own rules (#4125).',
  'components/primitives/Toast.tsx#3': 'Where a message gives focus back has its own rules (#4125).',
  'components/primitives/Toast.tsx#4': 'Where a message gives focus back has its own rules (#4125).',
  'components/primitives/Toast.tsx#5': 'Where a message gives focus back has its own rules (#4125).',
  'components/primitives/Toast.tsx#6': 'Where a message gives focus back has its own rules (#4125).',
  'components/primitives/focusReturn.ts#1': 'How popovers return focus has its own rules.',
  'components/production/pipeline/useRovingCells.ts#1': 'Still to move (#4685): a row drawn a frame or two after it was asked for.',
  'components/production/pipeline/useRovingCells.ts#2': 'Still to move (#4685): a row drawn a frame or two after it was asked for.',
  'components/production/useProductionPageCommands.ts#1': 'Still to move (#4685): a row drawn a frame or two after it was asked for.',
  'components/production/useProductionPageCommands.ts#2': 'Still to move (#4685): a row drawn a frame or two after it was asked for.',
  'components/proof/inspector/FindingThread.tsx#1': 'Still to move (#4685): after the reply saves: only from nowhere or the Add button.',
  'components/schedule/SchedulePage.tsx#1': 'Still to move (#4685): after a change to the milestones, a frame later or after the host answers.',
  'components/schedule/SchedulePage.tsx#2': 'Still to move (#4685): after a change to the milestones, a frame later or after the host answers.',
  'components/schedule/SchedulePage.tsx#3': 'Still to move (#4685): after a change to the milestones, a frame later or after the host answers.',
  'components/script/page/ScriptPage.tsx#1': 'Still to move (#4685): arriving on the page, and back from a dialog or a fill-in, soon after.',
  'components/script/page/ScriptPage.tsx#2': 'Still to move (#4685): arriving on the page, and back from a dialog or a fill-in, soon after.',
  'components/script/page/ScriptPage.tsx#3': 'Still to move (#4685): arriving on the page, and back from a dialog or a fill-in, soon after.',
  'components/script/page/ScriptPage.tsx#4': 'Still to move (#4685): arriving on the page, and back from a dialog or a fill-in, soon after.',
  'components/script/page/layout/useDrawerFocus.ts#1': 'Still to move (#4685): a drawer opening, before the narrator can act on it.',
  'components/script/page/layout/useDrawerFocus.ts#2': 'Still to move (#4685): a drawer opening, before the narrator can act on it.',
  'components/settings/CreditsPanel.tsx#1': 'Still to move (#4685): after Clear’s dialog closes; takes the focus without asking.',
  'components/settings/KeyboardPanel.tsx#1': 'Still to move (#4685): the shortcut recorder closing once the write answers.',
  'components/settings/UpdatesPanel.tsx#1': 'Still to move (#4685): after the check answers: takes the focus whatever the narrator did meanwhile.',
  'components/settings/row/SettingRowView.tsx#1': 'Still to move (#4685): after a reset is written: takes the focus whatever the narrator did meanwhile.',
  'components/settings/row/SettingRowView.tsx#2': 'Still to move (#4685): after a reset is written: takes the focus whatever the narrator did meanwhile.',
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
    'write().finally(() => box.focus())',
    'const back = () => box.focus(); setTimeout(back, 0)',
    'const back = useCallback(() => box.focus(), []); requestAnimationFrame(() => back())',
    'function back() { box.focus(); } read().then(back)',
    'setTimeout(() => focusPageMain(), 0)',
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
