import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { chapterTrackLinksSchema } from './schemas/chapterTrackMap';
import { tracksLiveSchema } from './schemas/tracks';
import { summarizeTrack } from './chapterTrackSummary';

const golden = (file: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../../../tests/fixtures/contracts/${file}`, import.meta.url)), 'utf8'));

// The host builds ChapterTrackLinks' track rows with summarizeTrack (src/studio/desktop/chapterlinks.go) over the project TracksLive lays out; the UI's one copy
// of that counting must give the same numbers on the fixtures both are pinned by, the tracks the golden `tracks-live-live.json` and `chapter-track-links-ready.json`
// share.
describe('summarizeTrack', () => {
  it("gives the host's counts, span and order on the tracks-live golden", () => {
    const live = tracksLiveSchema.parse(golden('tracks-live-live.json'));
    const links = chapterTrackLinksSchema.parse(golden('chapter-track-links-ready.json'));
    expect(links.tracks.length).toBeGreaterThan(0);
    const summarized = live.project.tracks.filter((track) => links.tracks.some((row) => row.guid === track.guid)).map((track) => summarizeTrack(track, []));
    expect(summarized).toEqual(links.tracks);
    expect(links.tracks.some((row) => row.itemCount > 0 && row.span !== null)).toBe(true);
  });

  it('counts a missing source and an unsupported item apart from the playable ones', () => {
    const item = {
      guid: '',
      position: 2,
      length: 3,
      name: '',
      sourceKind: 'WAVE',
      sourceFile: '',
      sourceAvailable: true,
      supported: true,
      takeGuid: '',
      sourceStart: 0,
      playRate: 1,
    };
    const track = { guid: '{A}', index: 0, name: 'T', color: '', muted: false, soloed: false, depth: 0, isFolder: false };
    const row = summarizeTrack({ ...track, items: [item, { ...item, position: 10, sourceAvailable: false }, { ...item, position: 0, supported: false }] }, [
      { trackGuid: '{A}', chapterId: 'c-1', chapterTitle: '', confirmedAt: '', origin: 'manual', match: null },
    ]);
    expect(row).toMatchObject({
      itemCount: 3,
      playableCount: 1,
      missingSourceCount: 1,
      unsupportedCount: 1,
      span: { start: 0, end: 13 },
      linkedChapterId: 'c-1',
    });
  });
});
