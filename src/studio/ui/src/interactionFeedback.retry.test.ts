// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { ERROR_TOAST_RETRY, RETRY_TODO_ERROR_TOASTS } from './interactionFeedback.catalog';

// docs/architecture/interaction-feedback.md#retry: every error toast is judged for whether pressing Retry may repeat the action, and a
// toast judged `yes` carries it. The scan reads the source with the TypeScript parser, like interactionFeedback.test.ts.

/** The most read-failure toasts still waiting for a Retry (`retry-todo`). Lower it when the list shrinks; raising it is how a toast would slip past, so it never goes up. */
const TODO_CEILING = 0;

const uiRoot = join(__dirname, '..');
const srcRoot = __dirname;
const NOT_UNDER_TEST = /\.(test|stories)\.tsx?$/;
/** The hook that raises every `useErrorToast` toast: its own `overlay.toast` is the mechanism, not a site. */
const MECHANISM = 'src/hooks/useErrorToast.ts';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !NOT_UNDER_TEST.test(entry.name) ? [path] : [];
  });
}

/** `owned`: raised on the topic of its component's own toasts (`useOwnToasts`), or by `useErrorToast`, so it goes with the component. */
type Site = { key: string; kind: 'notify' | 'toast' | 'hook'; hasRetry: boolean; owned: boolean };

const isError = (node: ts.Node | undefined) => !!node && ts.isStringLiteral(node) && node.text === 'error';
const toneIsError = (node: ts.Node | undefined, file: ts.SourceFile) =>
  !!node &&
  ts.isObjectLiteralExpression(node) &&
  node.properties.some((p) => ts.isPropertyAssignment(p) && p.name.getText(file) === 'tone' && isError(p.initializer));
const hasAction = (node: ts.Node | undefined, file: ts.SourceFile) =>
  !!node && ts.isObjectLiteralExpression(node) && node.properties.some((p) => p.name?.getText(file) === 'action');

/** Every `notify(_, 'error')`, `x.toast(_, { tone: 'error' })` and `useErrorToast(_)` in a file, keyed `<name>#<n>` in source order. */
export function errorToastSites(source: string, name: string): Site[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const sites: Site[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const called = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
      const [, second, third] = node.arguments;
      let kind: Site['kind'] | undefined;
      let hasRetry = false;
      if (called === 'notify' && isError(second)) [kind, hasRetry] = ['notify', third !== undefined && !(ts.isIdentifier(third) && third.text === 'undefined')];
      else if (called === 'toast' && toneIsError(second, file)) [kind, hasRetry] = ['toast', hasAction(second, file)];
      else if (called === 'useErrorToast') [kind, hasRetry] = ['hook', node.arguments.length > 1];
      const owned = kind === 'hook' || node.arguments.some((arg) => /\w+Toasts\.topic\b/.test(arg.getText(file)));
      if (kind) sites.push({ key: `${name}#${sites.length + 1}`, kind, hasRetry, owned });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return sites;
}

const GONE_WITH_THE_BOOTH = 'Its topic is dismissed when the Booth goes.';
const SHELL_READ = 'A read of the shell, not of a page: its Retry works wherever the narrator is.';
const A_WRITE = 'A change that was not kept: the narrator can still send it after leaving.';
/** The error toasts with a button that do not go through `useOwnToasts`, with why. Settings is left out: its page is judged with #4849. */
const OUTLIVES_ITS_PAGE: Record<string, string> = {
  'src/components/booth/listening/useStopFailedSentence.ts#1': 'The microphone may still be open: the message has to be seen wherever the narrator is.',
  'src/components/booth/page/BoothNextPage.tsx#1': GONE_WITH_THE_BOOTH,
  'src/components/booth/page/BoothNextPage.tsx#5': GONE_WITH_THE_BOOTH,
  'src/components/booth/page/useBoothPage.ts#6': GONE_WITH_THE_BOOTH,
  'src/components/booth/record/useRecordControl.ts#2': GONE_WITH_THE_BOOTH,
  'src/components/booth/suspected/SuspectedLines.tsx#1': A_WRITE,
  'src/components/chapterTracks/ChapterTrackState.tsx#1': SHELL_READ,
  'src/components/chapterTracks/ChapterTrackState.tsx#2': SHELL_READ,
  'src/components/chapterTracks/ChapterTrackState.tsx#3': SHELL_READ,
  'src/components/editing/CleanupAction.tsx#1': 'A press that could not list the changes, not a read of the page.',
  'src/components/editing/EditingCheckPanel.tsx#1': 'A save that failed after its panel closed: the Retry is what outlives it, on purpose.',
  'src/components/editing/EditingCheckPanel.tsx#2': 'A check that did not start, not a read of the page.',
  'src/components/editing/takes/prep/usePrepSteps.tsx#5': 'A press that could not list the changes, not a read of the page.',
  'src/components/engine/useVoiceTracks.ts#1': SHELL_READ,
  'src/components/production/ManuscriptImport.tsx#1': A_WRITE,
  'src/components/production/ProductionPage.tsx#2': A_WRITE,
  'src/components/production/report/ReportDialog.tsx#1': 'A folder that did not open, not a read.',
  'src/components/production/useChapterTools.tsx#2': SHELL_READ,
  'src/components/proof/inspector/HearIt.tsx#1': 'A play that did not start, not a read.',
  'src/components/script/scriptPageHost.ts#1': A_WRITE,
  'src/components/storybible/GuideDetail.tsx#3': A_WRITE,
  'src/components/storybible/GuideDetail.tsx#6': A_WRITE,
  'src/main.tsx#1': "The mock build's test hook.",
  'src/main.tsx#3': "The mock build's test hook.",
};

const actual = sourceFiles(srcRoot)
  .map((path) => relative(uiRoot, path).split(sep).join('/'))
  .filter((name) => name !== MECHANISM)
  .flatMap((name) => errorToastSites(readFileSync(join(uiRoot, name), 'utf8'), name));
const actualKeys = new Set(actual.map((site) => site.key));

describe('the error toast scan', () => {
  test('finds the three ways to say an error and what carries a Retry', () => {
    const source = `
      notify('a', 'error');
      notify('b', 'info');
      notify('c', 'error', retryAction(go));
      notify('g', 'error', undefined, 'topic');
      overlay.toast('d', { tone: 'error' });
      overlay.toast('e', { tone: 'error', action: retryAction(go) });
      overlay.toast('f');
      useErrorToast(message);
      useErrorToast(message, again);
      overlay.toast('h', { tone: 'error', topic: ownToasts.topic, action: retryAction(go) });`;
    expect(errorToastSites(source, 'probe.tsx')).toEqual([
      { key: 'probe.tsx#1', kind: 'notify', hasRetry: false, owned: false },
      { key: 'probe.tsx#2', kind: 'notify', hasRetry: true, owned: false },
      { key: 'probe.tsx#3', kind: 'notify', hasRetry: false, owned: false },
      { key: 'probe.tsx#4', kind: 'toast', hasRetry: false, owned: false },
      { key: 'probe.tsx#5', kind: 'toast', hasRetry: true, owned: false },
      { key: 'probe.tsx#6', kind: 'hook', hasRetry: false, owned: true },
      { key: 'probe.tsx#7', kind: 'hook', hasRetry: true, owned: true },
      { key: 'probe.tsx#8', kind: 'toast', hasRetry: true, owned: true },
    ]);
  });
});

describe('the retry column', () => {
  const todo = new Set(RETRY_TODO_ERROR_TOASTS);

  test('every error toast is judged or on the shrink-only retry-todo list', () => {
    const missing = [...actualKeys].filter((key) => !(key in ERROR_TOAST_RETRY) && !todo.has(key));
    expect(missing, 'judge the toast in ERROR_TOAST_RETRY: yes (and give it a Retry), no, or n/a, with the reason').toEqual([]);
  });

  test('the retry-todo list never grows, holds only toasts that exist, and holds nothing judged', () => {
    expect(RETRY_TODO_ERROR_TOASTS.length).toBeLessThanOrEqual(TODO_CEILING);
    expect(
      RETRY_TODO_ERROR_TOASTS.filter((key) => !actualKeys.has(key)),
      'a gone or renumbered toast leaves the list',
    ).toEqual([]);
    expect(
      RETRY_TODO_ERROR_TOASTS.filter((key) => key in ERROR_TOAST_RETRY),
      'a judged toast leaves the list',
    ).toEqual([]);
    expect(todo.size).toBe(RETRY_TODO_ERROR_TOASTS.length);
  });

  test('no judgment is for a toast that is gone, and every one says why', () => {
    expect(Object.keys(ERROR_TOAST_RETRY).filter((key) => !actualKeys.has(key))).toEqual([]);
    expect(
      Object.entries(ERROR_TOAST_RETRY)
        .filter(([, judgment]) => judgment.reason.trim().length < 15)
        .map(([key]) => key),
    ).toEqual([]);
  });

  test('a toast judged yes carries a Retry, and one that carries a Retry is judged yes', () => {
    const wrong = actual
      .filter((site) => site.key in ERROR_TOAST_RETRY)
      .filter((site) => (ERROR_TOAST_RETRY[site.key].retry === 'yes') !== site.hasRetry)
      .map((site) => site.key);
    expect(wrong).toEqual([]);
  });

  // #3857: a read's Retry acts for the page that asked, so its toast goes with that page.
  test('an error toast with a Retry goes with what raised it, or says why it outlives it', () => {
    const outlives = actual.filter((site) => site.hasRetry && !site.owned && !site.key.startsWith('src/components/settings/')).map((site) => site.key);
    expect(outlives.sort()).toEqual(Object.keys(OUTLIVES_ITS_PAGE).sort());
  });
});
