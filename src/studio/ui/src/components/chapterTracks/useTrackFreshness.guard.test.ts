import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../..');
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.(test|stories)\./.test(name) ? [path] : [];
  });
}

// The stamp decides whether a copy of the tracks may stand in for a read, so one place asks for it and keeps it with the answer it was taken before (#4303).
describe('who asks the host for the tracks stamp', () => {
  it('only useTrackFreshness calls it (the api layer implements it)', () => {
    const callers = sources(root)
      .filter((path) => !relative(root, path).startsWith('api/'))
      .filter((path) => /\.tracksStamp\(/.test(readFileSync(path, 'utf8')))
      .map((path) => relative(root, path));
    expect(callers).toEqual(['components/chapterTracks/useTrackFreshness.ts']);
  });
});
