// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Class guard for #4304 (reuse): a list of chapters, titles, names or folders is spoken by `nameList` (plural.ts: "A, B and C", a count past a cap), never joined
// with ' and ' by hand, which prints one run-on line for 40 chapters and cannot tell a title that holds "and" from the joiner. This guard sees one spelling only:
// `<list named chapters/titles/names/headings/folders/named>.join(' and ')`. It does not see a fixed pair of words ("a Narrator track and the master"), a list under another
// name (`users.join(' and ')` in DeliveryProfilesPanel), or the hand-written copies of `nameList` (`slice(0, -1).join(', ')} and ...`, in stopRecordingSpec, ModelsPane,
// TargetPopover, chapterSyncText and PreviewPanel): those are listed in the body of PR 4305 as follow-up, and no allowlist stands in for them here.
const SRC = __dirname;

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (/\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name)) yield path;
  }
}

/** A name-bearing list (`chapters`, `item.chapters`, `titles`, `names`, `chapterNames`) joined with ' and ', in any of the three quote styles. */
const HAND_JOINED = /\b\w*(?:[Cc]hapters?|[Tt]itles|[Nn]ames?|[Hh]eadings|[Ff]olders|named)\s*\.join\(\s*(['"`]) and \1\s*\)/g;

const handJoined = (text: string): string[] => [...text.matchAll(HAND_JOINED)].map((m) => m[0]);

describe('the scan itself', () => {
  it.each([
    "item.chapters.join(' and ')",
    'chapters.join(" and ")',
    'chapterNames.join(` and `)',
    "titles.join(' and ')",
    "named.join(' and ')",
    "shownFolders.join(' and ')",
  ])('sees %s', (code) => expect(handJoined(code).length).toBe(1));
  it.each(["[a, b].filter(Boolean).join(' and ')", "users.join(' and ')", "chapters.join(', ')", "nameList(item.chapters, 'chapter', 3)"])(
    'leaves %s alone',
    (code) => expect(handJoined(code)).toEqual([]),
  );
});

describe('a list of names is spoken by nameList', () => {
  it('no UI source joins chapters, titles or names with " and "', () => {
    const found: string[] = [];
    for (const file of sources(SRC)) {
      for (const hit of handJoined(readFileSync(file, 'utf8'))) found.push(`${relative(SRC, file).split(sep).join('/')}: ${hit}`);
    }
    expect(found).toEqual([]);
  });
});
