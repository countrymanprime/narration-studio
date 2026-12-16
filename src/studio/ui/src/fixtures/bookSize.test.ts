import { describe, expect, it } from 'vitest';
import { mockRecordedLength } from '../api/chapterTrackMatchMock';
import { bookOfHours, bookTracks } from './bookSize';

describe('bookTracks', () => {
  const { chapters } = bookOfHours(17);
  const { tracksProject, chapterTrackMappings } = bookTracks(chapters);

  it('gives every chapter its own track of 100 takes, linked to it', () => {
    expect(tracksProject.tracks).toHaveLength(chapters.length);
    expect(new Set(tracksProject.tracks.map((track) => track.guid)).size).toBe(chapters.length);
    expect(tracksProject.tracks.every((track) => track.items.length === 100)).toBe(true);
    expect(chapterTrackMappings.map((link) => link.chapterId)).toEqual(chapters.map((chapter) => chapter.id));
    expect(chapterTrackMappings.map((link) => link.trackGuid)).toEqual(tracksProject.tracks.map((track) => track.guid));
  });

  it('has takes with distinct guids, laid end to end over the chapter narrated length', () => {
    const items = tracksProject.tracks.flatMap((track) => track.items);
    expect(new Set(items.map((item) => item.guid)).size).toBe(items.length);
    const seconds = mockRecordedLength(chapters[0].id, tracksProject, chapterTrackMappings, true);
    expect(seconds).toEqual({ recordedSeconds: expect.closeTo((chapters[0].wordCount * 3600) / 9000, 3) });
  });
});
