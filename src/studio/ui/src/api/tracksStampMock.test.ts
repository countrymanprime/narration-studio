// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createMockApi } from './mockApi';

afterEach(() => {
  delete window.__NARRATION_MOCK_DAW__;
});

// The mock's TracksStamp (src/studio/desktop/tracks_stamp.go): `saved` moves with every change to the tracks, the links or the manuscript, `live` follows the
// mock DAW, and `changeQuietly` changes the saved project without moving `saved`, so a page that trusts the stamp can be shown to be wrong.
describe('the mock tracks stamp', () => {
  it('moves `saved` with a link change and keeps it for a read', async () => {
    const api = createMockApi();
    const first = await api.tracksStamp();
    expect((await api.tracksStamp()).saved).toBe(first.saved);
    await api.tracksLive();
    await api.chapterTrackLinks();
    expect((await api.tracksStamp()).saved).toBe(first.saved);
    const chapter = (await api.chapterTrackLinks()).chapters[0];
    await api.chapterTrackUnlink(chapter.chapterId);
    const after = await api.tracksStamp();
    expect(after.saved).not.toBe(first.saved);
    await api.chapterTrackSet(chapter.chapterId, (await api.tracksList()).tracks[0].guid);
    expect((await api.tracksStamp()).saved).not.toBe(after.saved);
  });

  it('moves `saved` with a manuscript change', async () => {
    const api = createMockApi();
    const before = (await api.tracksStamp()).saved;
    const chapter = (await api.chapterTrackLinks()).chapters.find((row) => !row.chapterId.startsWith('credits'))!;
    await api.manuscriptSetChapterStatus(chapter.chapterId, 'editing');
    expect((await api.tracksStamp()).saved).not.toBe(before);
  });

  it('follows the mock DAW in `live` and sends its revision only while present', async () => {
    const api = createMockApi();
    const control = window.__NARRATION_MOCK_DAW__!;
    control.heartbeat();
    const present = await api.tracksStamp();
    expect(present.live).toBe('present');
    expect(present.revision).toBe((await api.tracksLive()).revision);
    control.openProject('other');
    expect(await api.tracksStamp()).toMatchObject({ live: 'absent', revision: '' });
    control.quiet();
    expect((await api.tracksStamp()).live).toBe('absent');
  });

  it('`changeQuietly` changes the saved tracks and leaves the stamp as it was', async () => {
    const api = createMockApi();
    const before = await api.tracksStamp();
    const tracks = (await api.tracksList()).tracks.length;
    window.__NARRATION_MOCK_DAW__!.changeQuietly();
    expect((await api.tracksList()).tracks).toHaveLength(tracks + 1);
    expect(await api.tracksStamp()).toEqual(before);
  });
});
