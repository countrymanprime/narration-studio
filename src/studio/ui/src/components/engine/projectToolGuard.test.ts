// Class guard for #3382 d: a screen that names the tool the project records with goes through `useProjectTool`, never the capability report's `useDawKind()`
// (REAPER until Audacity answers). The files below still read the report, as #4205 lists; a new caller fails here, so it is either added to that list on
// purpose or uses the one projection. It checks callers of the hook `useDawKind()` only: a read of `capabilities.daw` straight off a report (the setup chip's
// own, which `useProjectTool` corrects) is not seen, and #4205 keeps the list of those.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === 'node_modules' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(entry) && !/\.(test|stories)\.(ts|tsx)$/.test(entry) ? [path] : [];
  });
}

// The hook itself, the one projection (whose last resort is the report), and the callers #4205 lists as still on the report.
const STILL_ON_THE_REPORT = [
  'App.tsx',
  'components/editing/cleanup/CleanupTab.tsx',
  'components/editing/effects/EffectsTab.tsx',
  'components/engine/useProjectTool.ts',
  'components/master/DiagnosticsSection.tsx',
  'components/pickups/PickupsPage.tsx',
  'components/proof/CompareRun.tsx',
  'studio/StudioProvider.tsx',
  'useDawKind.ts',
];

// The readers of the Audacity link: the app shell's (shared with the pages under it), the panel's card, the tools menu's and Settings' card, which act on
// it (Check again, link, unlink), and the standalone fallback in useProjectTool. A page that only names the tool takes the shell's through
// `useCurrentProjectTool`; a new reader here is a second copy of the link that can disagree with the header.
const LINK_READERS = [
  'App.tsx',
  'components/engine/EnginePanel.tsx',
  'components/engine/useAudacityLink.ts',
  'components/engine/useDawToolsSource.ts',
  'components/engine/useProjectTool.ts',
  'components/settings/controls/EngineBody.tsx',
];

describe('the project’s tool has one projection', () => {
  it('no new screen starts a reader of the Audacity link of its own', () => {
    const readers = sources(SRC)
      .filter((file) => readFileSync(file, 'utf8').includes('useAudacityLink('))
      .map((file) => relative(SRC, file).split('\\').join('/'))
      .sort();
    expect(readers).toEqual([...LINK_READERS].sort());
  });

  it('no new screen calls useDawKind() to name the project’s tool', () => {
    const callers = sources(SRC)
      .filter((file) => readFileSync(file, 'utf8').includes('useDawKind()'))
      .map((file) => relative(SRC, file).split('\\').join('/'))
      .sort();
    expect(callers).toEqual([...STILL_ON_THE_REPORT].sort());
  });
});
