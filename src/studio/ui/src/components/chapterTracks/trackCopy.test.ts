// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { projectStorageKey } from '../../projectFolder';
import type { ChapterTrackLinks } from '../../api/contracts/chapterTrackMap';
import {
  createCopyWriter,
  readTrackCopy,
  TRACK_COPY_INDEX_KEY,
  TRACK_COPY_MAX_DETAIL_CHARS,
  TRACK_COPY_MAX_PROJECTS,
  PROJECT_KEY_COPY,
  writeTrackCopy,
} from './trackCopy';
import type { TrackCopy } from '../../api/contracts/trackCopy';

const stamp = { saved: '00000000000000aa', live: 'absent' as const, revision: '' };
const outline = (name: string) => ({
  guid: `{${name}}`,
  index: 0,
  name,
  color: '',
  muted: false,
  soloed: false,
  depth: 0,
  isFolder: false,
  itemCount: 2,
  playableCount: 2,
  missingSourceCount: 0,
  unsupportedCount: 0,
  span: { start: 0, end: 5 },
  linkedChapterId: '',
});
const copyOf = (folder: string, overrides: Partial<TrackCopy> = {}): TrackCopy => ({
  schema: 1,
  folder,
  documentId: 'doc',
  writtenAt: 1,
  links: { stamp, readAt: 10, mappings: [] },
  tracks: { stamp, readAt: 11, path: 'a.rpp', source: 'saved', reason: 'not_running', message: 'm', revision: '', outline: [outline('Ch 1')] },
  ...overrides,
});
const keyOf = (folder: string) => projectStorageKey(PROJECT_KEY_COPY, folder);

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('the copy of a project’s tracks in browser storage', () => {
  it('round-trips both parts under narration.chapterTracks.copy.<folderKey>', () => {
    writeTrackCopy('C:\\Projects\\Alice', copyOf('c:/projects/alice'));
    expect(window.localStorage.getItem('narration.chapterTracks.copy.c:/projects/alice')).not.toBeNull();
    // The same folder spelled the other way is the same copy.
    expect(readTrackCopy('C:/Projects/Alice/', 'doc')).toEqual(copyOf('c:/projects/alice'));
  });

  it('ignores a copy of another manuscript document, folder or schema, and removes a corrupt one', () => {
    writeTrackCopy('C:/Projects/Alice', copyOf('c:/projects/alice'));
    expect(readTrackCopy('C:/Projects/Alice', 'other-document')).toBeUndefined();
    window.localStorage.setItem(keyOf('C:/Projects/Alice'), JSON.stringify(copyOf('c:/projects/bob')));
    expect(readTrackCopy('C:/Projects/Alice', 'doc')).toBeUndefined();
    window.localStorage.setItem(keyOf('C:/Projects/Alice'), JSON.stringify({ ...copyOf('c:/projects/alice'), schema: 2 }));
    expect(readTrackCopy('C:/Projects/Alice', 'doc')).toBeUndefined();
    // Another build's schema is left for that build.
    expect(window.localStorage.getItem(keyOf('C:/Projects/Alice'))).not.toBeNull();
    window.localStorage.setItem(keyOf('C:/Projects/Alice'), '{not json');
    expect(readTrackCopy('C:/Projects/Alice', 'doc')).toBeUndefined();
    expect(window.localStorage.getItem(keyOf('C:/Projects/Alice'))).toBeNull();
    window.localStorage.setItem(keyOf('C:/Projects/Alice'), JSON.stringify({ ...copyOf('c:/projects/alice'), tracks: { path: 1 } }));
    expect(readTrackCopy('C:/Projects/Alice', 'doc')).toBeUndefined();
    expect(window.localStorage.getItem(keyOf('C:/Projects/Alice'))).toBeNull();
  });

  it('drops a copy read after the clock now, and keeps one within a minute of it', () => {
    const folder = 'C:/Projects/Alice';
    const base = copyOf('c:/projects/alice');
    const future = (readAt: number): TrackCopy => ({ ...base, links: { ...base.links!, readAt } });
    writeTrackCopy(folder, future(Date.now() + 24 * 3600_000));
    expect(readTrackCopy(folder, 'doc')).toBeUndefined();
    writeTrackCopy(folder, future(Date.now() + 5_000));
    expect(readTrackCopy(folder, 'doc')?.links).toBeTruthy();
  });

  it('reads nothing with no project or no document', () => {
    writeTrackCopy('C:/Projects/Alice', copyOf('c:/projects/alice'));
    expect(readTrackCopy('', 'doc')).toBeUndefined();
    expect(readTrackCopy('C:/Projects/Alice', '')).toBeUndefined();
  });

  it('keeps at most four projects, the oldest written going first', () => {
    for (const name of ['a', 'b', 'c', 'd', 'e']) writeTrackCopy(`C:/p/${name}`, copyOf(`c:/p/${name}`));
    expect(TRACK_COPY_MAX_PROJECTS).toBe(4);
    expect(readTrackCopy('C:/p/a', 'doc')).toBeUndefined();
    for (const name of ['b', 'c', 'd', 'e']) expect(readTrackCopy(`C:/p/${name}`, 'doc')).toBeDefined();
    expect(JSON.parse(window.localStorage.getItem(TRACK_COPY_INDEX_KEY)!)).toHaveLength(4);
    // Writing a project again moves it to the newest, so the next to go is another.
    writeTrackCopy('C:/p/b', copyOf('c:/p/b'));
    writeTrackCopy('C:/p/f', copyOf('c:/p/f'));
    expect(readTrackCopy('C:/p/b', 'doc')).toBeDefined();
    expect(readTrackCopy('C:/p/c', 'doc')).toBeUndefined();
  });

  it('drops the links’ detail past the budget and keeps the rest', () => {
    const huge: ChapterTrackLinks = {
      project: 'ready',
      message: 'x'.repeat(TRACK_COPY_MAX_DETAIL_CHARS),
      projectFile: '',
      savedAt: '',
      tracks: [],
      chapters: [],
    };
    writeTrackCopy('C:/p/a', copyOf('c:/p/a', { links: { stamp, readAt: 10, mappings: [], details: huge } }));
    const read = readTrackCopy('C:/p/a', 'doc')!;
    expect(read.links?.details).toBeUndefined();
    expect(read.links?.readAt).toBe(10);
    expect(read.tracks?.outline).toHaveLength(1);
    writeTrackCopy('C:/p/b', copyOf('c:/p/b', { links: { stamp, readAt: 10, mappings: [], details: { ...huge, message: 'small' } } }));
    expect(readTrackCopy('C:/p/b', 'doc')!.links?.details?.message).toBe('small');
  });

  it('removes the oldest other copy when the storage is full and retries once', () => {
    writeTrackCopy('C:/p/a', copyOf('c:/p/a'));
    writeTrackCopy('C:/p/b', copyOf('c:/p/b'));
    const real = Storage.prototype.setItem;
    let refused = 1;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === keyOf('C:/p/c') && refused-- > 0) throw new DOMException('full', 'QuotaExceededError');
      return real.call(this, key, value);
    });
    writeTrackCopy('C:/p/c', copyOf('c:/p/c'));
    expect(readTrackCopy('C:/p/c', 'doc')).toBeDefined();
    expect(readTrackCopy('C:/p/a', 'doc')).toBeUndefined();
    expect(readTrackCopy('C:/p/b', 'doc')).toBeDefined();
  });

  it('ignores index entries that are not copy keys and never removes them', () => {
    window.localStorage.setItem('narration.settings.theme', 'dark');
    window.localStorage.setItem('someOtherApp', 'x');
    window.localStorage.setItem(TRACK_COPY_INDEX_KEY, JSON.stringify(['k1', 'k2', 'k3', 'narration.settings.theme', 'someOtherApp']));
    writeTrackCopy('C:/p/a', copyOf('c:/p/a'));
    expect(window.localStorage.getItem('narration.settings.theme')).toBe('dark');
    expect(window.localStorage.getItem('someOtherApp')).toBe('x');
    expect(JSON.parse(window.localStorage.getItem(TRACK_COPY_INDEX_KEY)!)).toEqual([keyOf('C:/p/a')]);
  });

  it('a write that cannot fit leaves the other projects’ copies alone and leaves no copy the index does not name', () => {
    writeTrackCopy('C:/p/a', copyOf('c:/p/a'));
    writeTrackCopy('C:/p/b', copyOf('c:/p/b'));
    writeTrackCopy('C:/p/c', copyOf('c:/p/c'));
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === keyOf('C:/p/c')) throw new DOMException('full', 'QuotaExceededError');
      return real.call(this, key, value);
    });
    writeTrackCopy('C:/p/c', copyOf('c:/p/c'));
    expect(readTrackCopy('C:/p/a', 'doc')).toBeDefined();
    expect(readTrackCopy('C:/p/b', 'doc')).toBeDefined();
    // Its own older copy is stale now: it is removed, not left untracked.
    expect(window.localStorage.getItem(keyOf('C:/p/c'))).toBeNull();
    const index: string[] = JSON.parse(window.localStorage.getItem(TRACK_COPY_INDEX_KEY)!);
    expect(index.sort()).toEqual([keyOf('C:/p/a'), keyOf('C:/p/b')].sort());
  });

  it('gives up silently when the storage stays full or is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => writeTrackCopy('C:/p/a', copyOf('c:/p/a'))).not.toThrow();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readTrackCopy('C:/p/a', 'doc')).toBeUndefined();
  });

  describe('the writer', () => {
    it('writes in an idle callback, only when a part changed', async () => {
      vi.useFakeTimers();
      try {
        const setItem = vi.spyOn(Storage.prototype, 'setItem');
        const writer = createCopyWriter('C:/p/a', 'doc');
        const part = copyOf('c:/p/a').links!;
        writer.set('links', part);
        expect(setItem).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(5);
        expect(readTrackCopy('C:/p/a', 'doc')?.links).toEqual(part);
        const writes = setItem.mock.calls.length;
        // The same answer read again (only its time differs) writes nothing.
        writer.set('links', { ...part, readAt: 99 });
        await vi.advanceTimersByTimeAsync(5);
        expect(setItem.mock.calls.length).toBe(writes);
        writer.set('tracks', copyOf('c:/p/a').tracks!);
        await vi.advanceTimersByTimeAsync(5);
        const both = readTrackCopy('C:/p/a', 'doc')!;
        expect(both.links).toEqual(part);
        expect(both.tracks?.outline[0]?.name).toBe('Ch 1');
      } finally {
        vi.useRealTimers();
      }
    });

    it('writes what is waiting when it is flushed, and nothing when nothing is', () => {
      const writer = createCopyWriter('C:/p/a', 'doc');
      writer.flush();
      expect(window.localStorage.length).toBe(0);
      writer.set('links', copyOf('c:/p/a').links!);
      writer.flush();
      expect(readTrackCopy('C:/p/a', 'doc')?.links?.readAt).toBe(10);
    });
  });
});
