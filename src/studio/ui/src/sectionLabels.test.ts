// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// `SectionLabel` is the small capital label over a section (#4399, one thing per job). This ratchet counts the class strings outside the design system that
// write their own (uppercase and semibold or bold). A file's count may only go down; delete its entry at zero.
// Not in #4399's list: chips, group headings in lists and nav, a status word in a thread. Each leaves as its page is next changed.
const CEILING: Record<string, number> = {
  'src/components/booth/CompanionShell.tsx': 1,
  'src/components/booth/ResumePrompt.tsx': 1,
  'src/components/booth/reading/SpeakerChip.tsx': 1,
  'src/components/editing/cleanup/CleanupTab.tsx': 1,
  'src/components/editing/drawer/FoundList.tsx': 1,
  'src/components/editing/strip/TimelineStrip.tsx': 1,
  'src/components/help/ShortcutSheet.tsx': 1,
  'src/components/production/ChapterTrackPanel.tsx': 1,
  'src/components/proof/CompareRun.tsx': 1,
  'src/components/proof/inspector/FindingThread.tsx': 1,
  'src/components/script/page/rail/threads/NoteCard.tsx': 1,
  'src/components/settings/models/AssetRow.tsx': 1,
  'src/components/settings/page/CategoryNav.tsx': 1,
};

const ui = join(__dirname, '..');
const components = join(ui, 'src', 'components');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'primitives' ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.(test|stories)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Quoted and template strings that draw capitals in a heavy weight: one for each label written by hand. */
const handWritten = (source: string): number =>
  (source.match(/(["'`])(?:(?!\1)[^\\\n]|\\.)*\1/g) ?? []).filter((text) => /(?<![\w-])uppercase(?![\w-])/.test(text) && /font-(semibold|bold)/.test(text))
    .length;

describe('section labels', () => {
  const found = Object.fromEntries(
    sources(components)
      .map((file) => [relative(ui, file).replaceAll('\\', '/'), handWritten(readFileSync(file, 'utf8'))] as const)
      .filter(([, count]) => count > 0),
  );

  it('are not written by hand in a file that has no leave to', () => {
    const grew = Object.entries(found).filter(([file, count]) => count > (CEILING[file] ?? 0));
    expect(grew, 'use SectionLabel (primitives/SectionLabel.tsx)').toEqual([]);
  });

  it('leave no allowance behind once a file is fixed', () => {
    const stale = Object.entries(CEILING).filter(([file, count]) => (found[file] ?? 0) < count);
    expect(stale, 'lower or delete the entry').toEqual([]);
  });

  it('sees a label written by hand', () => {
    expect(handWritten("const a = 'text-xs font-semibold uppercase'; const b = 'normal-case font-semibold'; const c = 'uppercase';")).toBe(1);
  });
});
