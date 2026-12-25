import { describe, expect, it } from 'vitest';
import { chapterTrackRows } from './chapterTrackRows';
import type { ManuscriptChapter, Track, TrackMapping } from '../../types';

function chapter(overrides: Partial<ManuscriptChapter> = {}): ManuscriptChapter {
  return { id: 'chapter-1', title: 'Chapter One', index: 0, wordCount: 10, status: 'not_started', ...overrides };
}

function track(overrides: Partial<Track> = {}): Track {
  return { guid: 'guid-1', index: 0, name: 'Chapter 1', color: '', muted: false, soloed: false, depth: 0, isFolder: false, items: [], ...overrides };
}

function mapping(overrides: Partial<TrackMapping> = {}): TrackMapping {
  return { trackGuid: 'guid-1', chapterId: 'chapter-1', chapterTitle: 'Chapter One', confirmedAt: '2026-01-01T00:00:00Z', ...overrides };
}

describe('chapterTrackRows', () => {
  it('reports a chapter with no confirmed mapping as unlinked', () => {
    const rows = chapterTrackRows([chapter()], [track()], []);

    expect(rows).toEqual([{ chapter: chapter(), state: 'unlinked', linkCount: 0 }]);
  });

  it('reports a chapter whose confirmed track still exists as linked, with the track name', () => {
    const rows = chapterTrackRows([chapter()], [track()], [mapping()]);

    expect(rows).toEqual([{ chapter: chapter(), mapping: mapping(), trackName: 'Chapter 1', state: 'linked', linkCount: 1 }]);
  });

  it('reports a chapter whose confirmed track no longer exists as missing, with no track name', () => {
    const rows = chapterTrackRows([chapter()], [track({ guid: 'a-different-guid' })], [mapping()]);

    expect(rows).toEqual([{ chapter: chapter(), mapping: mapping(), trackName: undefined, state: 'missing', linkCount: 1 }]);
  });

  it('hides reference chapters, which have no audio to link', () => {
    const rows = chapterTrackRows([chapter({ id: 'chapter-2', contentKind: 'reference' })], [track()], []);

    expect(rows).toEqual([]);
  });

  // #3363: two links are one answer on every screen (the Booth already said several): the row says so and names the first track.
  it('reports more than one confirmed mapping on a chapter as several, with the first mapping', () => {
    const first = mapping({ trackGuid: 'guid-1' });
    const second = mapping({ trackGuid: 'guid-2' });
    const rows = chapterTrackRows([chapter()], [track({ guid: 'guid-1' }), track({ guid: 'guid-2', name: 'Other' })], [first, second]);

    expect(rows).toEqual([{ chapter: chapter(), mapping: first, trackName: 'Chapter 1', state: 'several', linkCount: 2 }]);
  });

  it('counts every link of a chapter with more than two', () => {
    const rows = chapterTrackRows(
      [chapter()],
      [track({ guid: 'guid-1' })],
      [mapping({ trackGuid: 'guid-1' }), mapping({ trackGuid: 'guid-2' }), mapping({ trackGuid: 'guid-3' })],
    );

    expect(rows[0]?.linkCount).toBe(3);
  });
});

describe('chapterTrackRows and a track not saved yet (#3416)', () => {
  it('flags a linked row only while the list says the track is not in the saved file', () => {
    expect(chapterTrackRows([chapter()], [track({ notSaved: true })], [mapping()])[0]).toMatchObject({ state: 'linked', notSaved: true });
    expect(chapterTrackRows([chapter()], [track()], [mapping()])[0].notSaved).toBeUndefined();
    expect(chapterTrackRows([chapter()], [], [mapping()])[0]).toMatchObject({ state: 'missing' });
  });
});
