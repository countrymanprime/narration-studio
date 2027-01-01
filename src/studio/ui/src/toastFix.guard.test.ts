// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

// Owner rule (#5046): never put a fix behind a toast. The app fixes it by itself, or asks in a modal; a toast only reports
// (.claude/rules/product-rules.md). This guard reads the source with the TypeScript parser and fails on a toast button that is a way
// out of a problem: `retryAction(...)`, the second argument of `useErrorToast` (its Retry), and any `{ label, onAction }` whose label is
// not one of the buttons that fix nothing. The ones that were there when the rule was made are counted in `STILL_BEHIND_A_TOAST`, which
// only shrinks (docs/research/2027-01-toast-fix-audit.md).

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

/** Labels that fix nothing: they take back something that worked, or only open something. */
const NOT_A_FIX = new Set(['Undo', 'Go back', 'Open', 'Show details']);
/** Toast buttons that fix nothing under another label, by file, with why. */
const ALSO_NOT_A_FIX: Record<string, string> = {
  'src/App.tsx': 'A job-end toast\u2019s button only opens what the job made (`follow.label`).',
  'src/components/recordingcheck/background/BackgroundChecks.tsx': '"Resume" takes back the Pause the narrator just pressed.',
  'src/overlay/overlayService.ts': '`toastUndo`: its button undoes a change that worked, whatever its label.',
  'src/main.tsx': 'The mock build\u2019s test hook; the shipped build drops it.',
};
/** Where the button itself is made, so not a toast of its own. */
const MAKERS = new Set([MECHANISM, 'src/components/primitives/Toast.tsx']);

/** The lines of the toast buttons in a file that are a way out of a problem. */
export function fixesBehindToasts(source: string, name: string): number[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines: number[] = [];
  const found = (node: ts.Node) => lines.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const [, retry] = node.arguments;
      if (node.expression.text === 'retryAction') found(node);
      // A literal third argument (`{ held }`) is options; the second is the Retry.
      if (node.expression.text === 'useErrorToast' && retry && retry.getText(file) !== 'undefined') found(node);
    }
    if (ts.isObjectLiteralExpression(node)) {
      const property = (key: string) => node.properties.find((p) => p.name?.getText(file) === key);
      const label = property('label');
      if (label && property('onAction')) {
        const text = ts.isPropertyAssignment(label) && ts.isStringLiteral(label.initializer) ? label.initializer.text : undefined;
        if (text === undefined || !NOT_A_FIX.has(text)) found(node);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
}

/** The toast buttons that still carry a fix, by file. Only shrinks: a file drops out as its toasts are converted, and no count goes up. */
const STILL_BEHIND_A_TOAST: Record<string, number> = {
  'src/components/booth/CompanionShell.tsx': 1,
  'src/components/booth/ResumePrompt.tsx': 1,
  'src/components/booth/frame/LevelsMenu.tsx': 1,
  'src/components/booth/listening/useStopFailedSentence.ts': 1,
  'src/components/booth/page/BoothNextPage.tsx': 3,
  'src/components/booth/page/useBoothPage.ts': 2,
  'src/components/booth/page/useBoothStoryBible.ts': 1,
  'src/components/booth/record/useRecordControl.ts': 1,
  'src/components/booth/samples/useBoothSamples.ts': 2,
  'src/components/booth/suspected/SuspectedLines.tsx': 1,
  'src/components/booth/useSaidAfterTake.ts': 1,
  'src/components/booth/voices/useBoothVoices.ts': 1,
  'src/components/chapterTracks/ChapterTrackState.tsx': 3,
  'src/components/credits/setupSaves.ts': 1,
  'src/components/delivery/page/OutputPanel.tsx': 1,
  'src/components/delivery/page/Preflight.tsx': 1,
  'src/components/editing/CleanupAction.tsx': 1,
  'src/components/editing/EditingCheckPanel.tsx': 5,
  'src/components/editing/backups/BackupsInspector.tsx': 1,
  'src/components/editing/backups/useBackups.ts': 1,
  'src/components/editing/bar/useScriptPlayback.ts': 1,
  'src/components/editing/cleanup/CleanupTab.tsx': 1,
  'src/components/editing/effects/AddEffect.tsx': 1,
  'src/components/editing/effects/CoverageStrip.tsx': 1,
  'src/components/editing/effects/ProjectFx.tsx': 1,
  'src/components/editing/page/EditingBody.tsx': 1,
  'src/components/editing/page/NoAudioMark.tsx': 1,
  'src/components/editing/page/useLines.ts': 2,
  'src/components/editing/range/cut/useCutWords.tsx': 1,
  'src/components/editing/range/replace/ReplaceDialog.tsx': 1,
  'src/components/editing/stack/RetryBar.tsx': 1,
  'src/components/editing/takes/prep/usePrepSteps.tsx': 1,
  'src/components/editing/takes/useTakeAudition.ts': 1,
  'src/components/engine/useLiveTracks.ts': 1,
  'src/components/master/DiagnosticsSection.tsx': 1,
  'src/components/master/MasterToSpecPanel.tsx': 1,
  'src/components/master/MasteringChain.tsx': 1,
  'src/components/masterqc/page/MasterPage.tsx': 1,
  'src/components/masterqc/page/MeasureRun.tsx': 1,
  'src/components/pickups/PickupsPage.tsx': 1,
  'src/components/production/ManuscriptImport.tsx': 1,
  'src/components/production/ProductionPage.tsx': 1,
  'src/components/production/report/ReportDialog.tsx': 1,
  'src/components/production/useChapterTools.tsx': 1,
  'src/components/proof/inspector/HearIt.tsx': 2,
  'src/components/script/bookmarks/model/useBookmarkCommands.ts': 1,
  'src/components/script/page/ScriptPage.tsx': 1,
  'src/components/script/page/rail/words/DefinitionBlock.tsx': 1,
  'src/components/script/scriptPageHost.ts': 1,
  'src/components/settings/BackupsSection.tsx': 2,
  'src/components/settings/CreditsPanel.tsx': 7,
  'src/components/settings/DeliveryProfilesPanel.tsx': 1,
  'src/components/settings/KeyboardPanel.tsx': 1,
  'src/components/settings/RetailSamplePanel.tsx': 1,
  'src/components/settings/UpdatesPanel.tsx': 2,
  'src/components/settings/analysis/AnalysisToolsSection.tsx': 1,
  'src/components/settings/controls/AppearanceBodies.tsx': 1,
  'src/components/settings/controls/CreditsBody.tsx': 1,
  'src/components/settings/controls/EngineBody.tsx': 1,
  'src/components/settings/controls/MicBody.tsx': 2,
  'src/components/settings/controls/MwKeyBody.tsx': 1,
  'src/components/settings/data/settingsForms.tsx': 1,
  'src/components/settings/page/MarksPanel.tsx': 1,
  'src/components/settings/page/ModelsPane.tsx': 1,
  'src/components/settings/page/ScopedFieldsPanel.tsx': 2,
  'src/components/settings/page/SettingsPage.tsx': 1,
  'src/components/settings/page/StoryBibleTypesPanel.tsx': 1,
  'src/components/storybible/source/NamePronunciation.tsx': 1,
  'src/components/storybible/source/PronunciationCandidates.tsx': 1,
  'src/components/storybible/useToldRead.ts': 1,
  'src/components/storybible/voicesamples/VoiceSamplesBody.tsx': 1,
  'src/hooks/useStaleRecordedNotice.ts': 1,
};

// While a Retry is still on the list above: a read's Retry acts for the page that asked, so its toast goes with that page (#3857).
const GONE_WITH_THE_BOOTH = 'Its topic is dismissed when the Booth goes.';
const SHELL_READ = 'A read of the shell, not of a page: its Retry works wherever the narrator is.';
const A_WRITE = 'A change that was not kept: the narrator can still send it after leaving.';
/** The error toasts with a button that do not go through `useOwnToasts`, with why. Settings is left out: its page is judged with #4849. */
const OUTLIVES_ITS_PAGE: Record<string, string> = {
  'src/components/booth/listening/useStopFailedSentence.ts#1': 'The microphone may still be open: the message has to be seen wherever the narrator is.',
  'src/components/booth/page/BoothNextPage.tsx#1': GONE_WITH_THE_BOOTH,
  'src/components/booth/page/BoothNextPage.tsx#5': GONE_WITH_THE_BOOTH,
  'src/components/booth/page/useBoothPage.ts#7': GONE_WITH_THE_BOOTH,
  'src/components/booth/record/useRecordControl.ts#2': GONE_WITH_THE_BOOTH,
  'src/components/booth/suspected/SuspectedLines.tsx#1': A_WRITE,
  'src/components/chapterTracks/ChapterTrackState.tsx#1': SHELL_READ,
  'src/components/chapterTracks/ChapterTrackState.tsx#2': SHELL_READ,
  'src/components/chapterTracks/ChapterTrackState.tsx#3': SHELL_READ,
  'src/components/editing/CleanupAction.tsx#1': 'A press that could not list the changes, not a read of the page.',
  'src/components/editing/EditingCheckPanel.tsx#1': 'A save that failed after its panel closed: the Retry is what outlives it, on purpose.',
  'src/components/editing/EditingCheckPanel.tsx#2': 'A check that did not start, not a read of the page.',
  'src/components/editing/takes/prep/usePrepSteps.tsx#5': 'A press that could not list the changes, not a read of the page.',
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

const read = (name: string) => readFileSync(join(uiRoot, name), 'utf8');
const names = sourceFiles(srcRoot).map((path) => relative(uiRoot, path).split(sep).join('/'));
const actual = names.filter((name) => name !== MECHANISM).flatMap((name) => errorToastSites(read(name), name));

describe('no fix behind a toast', () => {
  test('finds a Retry, a hook\u2019s retry and a button under any other label', () => {
    const source = `
      overlay.toast('a', { tone: 'error', action: retryAction(go) });
      useErrorToast(message);
      useErrorToast(message, undefined, { held });
      useErrorToast(message, again);
      overlay.toast('b', { action: { label: 'Check again', onAction: go } });
      overlay.toast('c', { action: { label: CHECK, onAction: go } });
      overlay.toast('d', { action: { label: 'Undo', onAction: go } });
      overlay.toast('e', { action: { label: 'Show details', onAction: go } });`;
    expect(fixesBehindToasts(source, 'probe.tsx')).toEqual([2, 5, 6, 7]);
  });

  test('no toast carries a fix, beyond the ones still to be converted', () => {
    const found = Object.fromEntries(
      names
        .filter((name) => !MAKERS.has(name) && !(name in ALSO_NOT_A_FIX))
        .map((name) => [name, fixesBehindToasts(read(name), name).length] as const)
        .filter(([, count]) => count > 0),
    );
    // A new one: fix it by itself, or ask in a modal. A converted one: lower its count here, or drop the file.
    expect(found).toEqual(STILL_BEHIND_A_TOAST);
  });
});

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

describe('an error toast with a button', () => {
  test('goes with what raised it, or says why it outlives it', () => {
    const outlives = actual.filter((site) => site.hasRetry && !site.owned && !site.key.startsWith('src/components/settings/')).map((site) => site.key);
    expect(outlives.sort()).toEqual(Object.keys(OUTLIVES_ITS_PAGE).sort());
  });
});
