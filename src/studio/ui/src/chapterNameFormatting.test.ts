// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { mayHold } from './test/firstLook';

// docs/design/design-system.md: one formatter (chapterName.ts) and one component (primitives/TitleSubtitle)
// draw a chapter's name everywhere. This ratchet (in the style of rawNatives.test.ts) counts every other read
// of `.subtitle` inside a JSX expression or a template literal in src/components/** - the two places text actually
// reaches the screen - and fails when a file's count goes up. A file's count may only go down; lower its entry (or
// delete it at zero) in the same change that moves the site onto chapterName()/TitleSubtitle. A plain `.subtitle` read
// outside JSX or a template (deciding which subtitle to keep, matching a word span) is not display text and is not
// counted.
const ALLOW_LIST = new Set([
  join('src', 'components', 'primitives', 'TitleSubtitle.tsx'),
  // Decides which subtitle survives the import review's own choices (join it, drop it, keep it) - not a display site.
  join('src', 'components', 'production', 'importReviewModel.ts'),
  // Fits the sidecar's tracked title tokens - not a display site.
  join('src', 'components', 'booth', 'readerModel.ts'),
  // Renders the read-aloud heading's own stacked title/subtitle, the same visual convention TitleSubtitle.tsx
  // uses - but cannot use that primitive itself, since the title here is per-word tracked markup, not a plain string.
  join('src', 'components', 'booth', 'ReaderText.tsx'),
]);

// One entry per file that still reads `.subtitle` directly, with its count. Moving a site onto TitleSubtitle lowers
// its entry; at zero the entry goes.
const CEILING: Record<string, number> = {
  // The Production page's chapter tools: the pipeline rows go through chapterName(); the one
  // read is the ChapterTrackPanel call's prop handoff (`subtitle={...?.subtitle}`), so the slide-over title can draw the
  // chapter's full name through chapterName(..., context('Track')).
  [join('src', 'components', 'production', 'useChapterTools.tsx')]: 1,
  // The review row hands the heading's subtitle to TitleSubtitle (`subtitle={heading.subtitle}`), the one read left; it is not a formatted
  // chapter name joined with a dash.
  [join('src', 'components', 'production', 'ImportReview.tsx')]: 1,
};

const uiRoot = join(__dirname, '..');
const componentsRoot = join(uiRoot, 'src', 'components');
const SOURCE = /\.tsx?$/;
const NOT_UNDER_TEST = /\.(test|stories)\.tsx?$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return SOURCE.test(entry.name) && !NOT_UNDER_TEST.test(entry.name) ? [path] : [];
  });
}

// A `.subtitle` property read while inside a JSX expression ({...}, in a child or an attribute) or a template literal
// span - where the read reaches the screen as text - counts. A plain `.subtitle` read elsewhere (a ternary condition
// that only decides which case to take, an object literal field) does not.
export function countSubtitleReads(source: string, fileName = 'probe.tsx'): number {
  if (!mayHold(source, /\bsubtitle\b/)) return 0;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let count = 0;
  const visit = (node: ts.Node, insideDisplay: boolean): void => {
    const inside =
      insideDisplay ||
      ts.isJsxExpression(node) ||
      ts.isTemplateExpression(node) ||
      ts.isTaggedTemplateExpression(node) ||
      ts.isNoSubstitutionTemplateLiteral(node);
    if (inside && ts.isPropertyAccessExpression(node) && node.name.text === 'subtitle') count += 1;
    ts.forEachChild(node, (child) => visit(child, inside));
  };
  visit(file, false);
  return count;
}

describe('a chapter name is drawn through chapterName()/TitleSubtitle, not a raw .subtitle read (docs/design/design-system.md#base-ui-wrappers-style ratchet)', () => {
  const files = sourceFiles(componentsRoot)
    .map((file) => relative(uiRoot, file))
    .filter((file) => !ALLOW_LIST.has(file));
  const counts = new Map(files.map((file) => [file, countSubtitleReads(readFileSync(join(uiRoot, file), 'utf8'), file)]));

  test('no file gained a raw .subtitle read outside the allow-list', () => {
    const grew = [...counts].filter(([file, count]) => count > (CEILING[file] ?? 0));
    expect(grew, 'draw the name through chapterName()/TitleSubtitle instead, or add the site to CEILING with a reason').toEqual([]);
  });

  test('no ceiling entry is stale', () => {
    const stale = Object.entries(CEILING).filter(([file, allowed]) => (counts.get(file) ?? 0) < allowed);
    expect(stale, 'a file lost a raw .subtitle read: lower its ceiling (delete the entry at zero)').toEqual([]);
  });

  test('the scan finds a .subtitle read inside JSX and inside a template literal, and ignores one outside both', () => {
    expect(countSubtitleReads('const a = <p>{chapter.subtitle}</p>;')).toBe(1);
    expect(countSubtitleReads('const a = <p title={chapter.subtitle} />;')).toBe(1);
    expect(countSubtitleReads('const a = <p>{chapter./* a */subtitle}</p>;')).toBe(1);
    expect(countSubtitleReads('const a = <p>{chapter. // a\nsubtitle}</p>;')).toBe(1);
    expect(countSubtitleReads(String.raw`const a = <p>{chapter.sub\u0074itle}</p>;`)).toBe(1);
    expect(countSubtitleReads('const a = `${chapter.subtitle}`;')).toBe(1);
    expect(countSubtitleReads('const a = chapter.subtitle ? chapter.subtitle : "";')).toBe(0);
    expect(countSubtitleReads('const a = { subtitle: chapter.subtitle };')).toBe(0);
  });
});

describe('the allow-list still holds', () => {
  test.each([...ALLOW_LIST])('%s exists', (file) => {
    expect(() => readFileSync(join(uiRoot, file), 'utf8')).not.toThrow();
  });
});

// #4361: a page shows a chapter's name as `headingName` does (colon, a numbered heading's own separator). The dash form `chapterName` joins is what
// `chapterHeading` reads the parts from and what the sidecars share, so no component asks for it: only the short and plain forms.
export function countDashNames(source: string, fileName = 'probe.tsx'): number {
  if (!mayHold(source, /\bchapterName\b/)) return 0;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  // The names the formatter is imported as: a component's own helper of the same name is not it.
  const imported = new Set<string>();
  let count = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isImportSpecifier(node) && (node.propertyName ?? node.name).text === 'chapterName') imported.add(node.name.text);
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && imported.has(node.expression.text)) {
      const form = node.arguments[1];
      if (!form || !ts.isStringLiteral(form) || form.text === 'full') count += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return count;
}

describe('no page shows the dash-joined chapter name', () => {
  test('nothing asks chapterName() for a form that joins with a dash', () => {
    // The two modules that make the names read the dash form's parts.
    const formatters = [join(uiRoot, 'src', 'chapterHeading.ts'), join(uiRoot, 'src', 'chapterName.ts')];
    const dashed = sourceFiles(join(uiRoot, 'src'))
      .filter((file) => !formatters.includes(file))
      .filter((file) => countDashNames(readFileSync(file, 'utf8'), file) > 0)
      .map((file) => relative(uiRoot, file));
    expect(dashed, 'show the name through headingName() (chapterHeading.ts)').toEqual([]);
  });

  test('the guard sees the default, the full and the context forms, and passes the short and plain ones', () => {
    const from = "import { chapterName, context } from '../chapterName';\n";
    expect(countDashNames(`${from}chapterName(c); chapterName(c, 'full'); chapterName(c, context('A'));`)).toBe(3);
    expect(countDashNames(`${from}chapterName(c, 'short'); chapterName(c, 'plain');`)).toBe(0);
    expect(countDashNames("import { chapterName as named } from '../chapterName'; named(c);")).toBe(1);
    expect(countDashNames('const chapterName = (id: string) => id; chapterName(x);')).toBe(0);
  });
});
