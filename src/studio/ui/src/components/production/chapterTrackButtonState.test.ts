import { describe, expect, it } from 'vitest';
import type { ChapterTrackLink, ManuscriptChapter, Track, TrackMapping } from '../../types';
import { chapterTrackRows } from '../engine/chapterTrackRows';
import { uncheckedList } from '../chapterTracks/chapterLink';
import { chapterTrackButtonLabel, chapterTrackButtonState, followLiveTracks, noShowableTrackReason, showableTrackGuid } from './chapterTrackButtonState';

const base: ChapterTrackLink = {
  chapterId: 'c-1',
  chapterTitle: 'Chapter 6',
  status: 'none',
  track: null,
  candidates: [],
  warnings: [],
  links: [],
  recordedEnd: null,
  members: [],
};

const track = { trackGuid: '{T}', trackName: 'CHAPTER SIX', trackIndex: 5, score: 1, source: 'confirmed' as const, region: null };

describe('chapterTrackButtonState', () => {
  it('reads a confirmed link with no warnings as linked', () => {
    const link: ChapterTrackLink = { ...base, status: 'confirmed', track };
    expect(chapterTrackButtonState(link)).toEqual({ kind: 'linked', trackName: 'CHAPTER SIX', trackGuid: '{T}' });
    expect(chapterTrackButtonLabel('Chapter 6', chapterTrackButtonState(link), 'flat')).toBe('Track for Chapter 6: CHAPTER SIX, linked');
  });

  it('reads a confirmed link with a rename warning as renamed', () => {
    const link: ChapterTrackLink = { ...base, status: 'confirmed', track, warnings: ['confirmed-track-renamed'] };
    expect(chapterTrackButtonState(link)).toEqual({ kind: 'renamed', trackName: 'CHAPTER SIX', trackGuid: '{T}' });
  });

  it('reads a matched or uncertain, unconfirmed status as suggested', () => {
    for (const status of ['matched', 'uncertain'] as const) {
      const link: ChapterTrackLink = { ...base, status, track };
      expect(chapterTrackButtonState(link)).toEqual({ kind: 'suggested', trackName: 'CHAPTER SIX', trackGuid: '{T}' });
    }
    expect(chapterTrackButtonLabel('Chapter 6', chapterTrackButtonState({ ...base, status: 'matched', track }), 'flat')).toBe(
      'Track for Chapter 6: suggested CHAPTER SIX, not confirmed',
    );
  });

  it('reads ambiguous status, or a confirmed-links-conflict warning, as ambiguous with a count', () => {
    const byStatus: ChapterTrackLink = { ...base, status: 'ambiguous', candidates: [track, { ...track, trackGuid: '{U}' }] };
    expect(chapterTrackButtonState(byStatus)).toEqual({ kind: 'ambiguous', count: 2 });
    const byWarning: ChapterTrackLink = {
      ...base,
      status: 'confirmed',
      track,
      warnings: ['confirmed-links-conflict'],
      links: [
        { trackGuid: '{T}', chapterId: 'c-1', chapterTitle: 'Chapter 6', confirmedAt: '2026-01-01T00:00:00Z' },
        { trackGuid: '{U}', chapterId: 'c-1', chapterTitle: 'Chapter 6', confirmedAt: '2026-01-01T00:00:00Z' },
      ],
    };
    expect(chapterTrackButtonState(byWarning)).toEqual({ kind: 'ambiguous', count: 2 });
  });

  it('reads a confirmed-track-missing warning as missing, even over a confirmed status', () => {
    const link: ChapterTrackLink = { ...base, status: 'confirmed', track, warnings: ['confirmed-track-missing'] };
    expect(chapterTrackButtonState(link)).toEqual({ kind: 'missing' });
    expect(chapterTrackButtonLabel('Chapter 6', { kind: 'missing' }, 'flat')).toBe('Track for Chapter 6: linked track is missing');
  });

  it('reads a none status with no candidates as not linked', () => {
    expect(chapterTrackButtonState(base)).toEqual({ kind: 'unlinked' });
    expect(chapterTrackButtonLabel('Chapter 6', { kind: 'unlinked' }, 'flat')).toBe('Track for Chapter 6: not linked');
  });
});

describe('showableTrackGuid (#3168)', () => {
  it('is the track only for a confirmed link to a track that is there', () => {
    expect(showableTrackGuid({ ...base, status: 'confirmed', track })).toBe('{T}');
    expect(showableTrackGuid({ ...base, status: 'confirmed', track, warnings: ['confirmed-track-renamed'] })).toBe('{T}');
  });
  it('is nothing for a missing track, a suggestion, an ambiguous match, no link or no chapter', () => {
    const mapping = { trackGuid: '{T}' } as ChapterTrackLink['links'][number];
    expect(showableTrackGuid({ ...base, status: 'confirmed', track, links: [mapping], warnings: ['confirmed-track-missing'] })).toBeUndefined();
    expect(showableTrackGuid({ ...base, status: 'matched', track })).toBeUndefined();
    expect(showableTrackGuid({ ...base, status: 'ambiguous', track, links: [mapping] })).toBeUndefined();
    expect(showableTrackGuid(base)).toBeUndefined();
    expect(showableTrackGuid(undefined)).toBeUndefined();
  });
});

describe('followLiveTracks', () => {
  const confirmed: ChapterTrackLink = {
    ...base,
    status: 'confirmed',
    track,
    links: [{ trackGuid: '{T}', chapterId: 'c-1', chapterTitle: 'Chapter 6', confirmedAt: '2026-01-01T00:00:00Z' }],
  };

  it('leaves a link alone when the tracks are not known yet or it is not a confirmed link', () => {
    expect(followLiveTracks(confirmed, undefined)).toBe(confirmed);
    const suggested = { ...confirmed, status: 'matched' as const };
    expect(followLiveTracks(suggested, [])).toBe(suggested);
  });

  it('marks a confirmed link missing when the live list has no such track, once', () => {
    const gone = followLiveTracks(confirmed, [{ guid: '{Other}', name: 'Other' }]);
    expect(chapterTrackButtonState(gone).kind).toBe('missing');
    expect(followLiveTracks(gone, []).warnings.filter((w) => w === 'confirmed-track-missing')).toHaveLength(1);
  });

  it('calls several links several, whichever of their tracks is there', () => {
    const two = { ...confirmed, links: [...confirmed.links, { ...confirmed.links[0], trackGuid: '{U}' }], warnings: ['confirmed-track-missing' as const] };
    const allGone = followLiveTracks(two, []);
    expect(chapterTrackButtonState(allGone).kind).toBe('ambiguous');
    expect(allGone.warnings).not.toContain('confirmed-track-missing');
  });

  it('draws a track that is there under the name it has now', () => {
    const renamed = followLiveTracks(confirmed, [{ guid: '{T}', name: 'New Name' }]);
    expect(renamed.track?.trackName).toBe('New Name');
    expect(followLiveTracks(confirmed, [{ guid: '{T}', name: 'CHAPTER SIX' }])).toBe(confirmed);
  });
});

// The class guard of #3415: the Engine row, the Link chapters dialog and the DAW tools read a chapter's link through `chapterTrackRows`; the
// board, its row menu and the chapter track panel read it through `followLiveTracks`. Whatever REAPER's track list does, the two must say the same:
// the same Missing state and the same name. This holds the two derivations to each other; the rendered drives are the ProductionPage test (the board's
// cell and the row menu on a deleted track) and the Engine tests. The Booth, the Editing page and Proof read the link elsewhere (`linkStateOf`,
// the host) and are not in this guard: tracked on #3416.
describe('every surface says the same about a track renamed or deleted in REAPER (#3415)', () => {
  const link: ChapterTrackLink = {
    ...base,
    status: 'confirmed',
    track,
    links: [{ trackGuid: '{T}', chapterId: 'c-1', chapterTitle: 'Chapter 6', confirmedAt: '2026-01-01T00:00:00Z' }],
  };
  const chapter = { id: 'c-1', title: 'Chapter 6', subtitle: '', kind: 'narration' } as unknown as ManuscriptChapter;
  const mappings = link.links as unknown as TrackMapping[];
  const live = (tracks: { guid: string; name: string }[]) => tracks.map((t, index) => ({ ...t, index, items: [] }) as unknown as Track);

  const scenarios: [string, { guid: string; name: string }[]][] = [
    ['unchanged', [{ guid: '{T}', name: 'CHAPTER SIX' }]],
    ['renamed', [{ guid: '{T}', name: 'Renamed in REAPER' }]],
    ['deleted', [{ guid: '{Other}', name: 'Other' }]],
    ['all tracks deleted', []],
  ];

  it.each(scenarios)('%s', (_name, tracks) => {
    const [row] = chapterTrackRows([chapter], live(tracks), mappings);
    const followed = chapterTrackButtonState(followLiveTracks(link, tracks));
    expect(followed.kind === 'missing').toBe(row.state === 'missing');
    if (followed.kind === 'linked' || followed.kind === 'renamed') expect(followed.trackName).toBe(row.trackName);
    // Show in REAPER is on exactly when the Engine row says Linked.
    expect(showableTrackGuid(followLiveTracks(link, tracks)) !== undefined).toBe(row.state === 'linked');
  });
});

describe('noShowableTrackReason (#3363)', () => {
  const mapping = { trackGuid: '{T}' } as ChapterTrackLink['links'][number];
  it('says what the link is, not just that none is linked', () => {
    expect(noShowableTrackReason(base, 'flat')).toMatch(/^No chapter track is linked/);
    expect(noShowableTrackReason(undefined, 'flat')).toMatch(/^No chapter track is linked/);
    expect(noShowableTrackReason({ ...base, status: 'confirmed', track, links: [mapping], warnings: ['confirmed-track-missing'] }, 'flat')).toMatch(
      /missing from the project/,
    );
    expect(noShowableTrackReason({ ...base, status: 'matched', track }, 'flat')).toMatch(/only a suggestion: link it first/);
    expect(noShowableTrackReason({ ...base, status: 'ambiguous', candidates: [track, track] }, 'flat')).toMatch(/More than one track could be/);
    // Several confirmed links are several links, not candidates.
    expect(
      noShowableTrackReason(
        {
          ...base,
          status: 'confirmed',
          track,
          links: [mapping, { ...mapping, trackGuid: '{U}' }],
          warnings: ['confirmed-links-conflict'],
        },
        'flat',
      ),
    ).toMatch(/linked to more than one track/);
  });
});

describe('followLiveTracks before the live list is read (#3363)', () => {
  it('already calls several links several, and not missing', () => {
    const mapping = { trackGuid: '{T}' } as ChapterTrackLink['links'][number];
    const saved: ChapterTrackLink = {
      ...base,
      status: 'confirmed',
      track,
      links: [mapping, { ...mapping, trackGuid: '{U}' }],
      warnings: ['confirmed-track-missing'],
    };
    const followed = followLiveTracks(saved, undefined);
    expect(followed.warnings).toEqual(['confirmed-links-conflict']);
    expect(chapterTrackButtonState(followed).kind).toBe('ambiguous');
    // One link with no live list stays as read.
    const one = { ...base, status: 'confirmed' as const, track, links: [mapping], warnings: ['confirmed-track-missing' as const] };
    expect(followLiveTracks(one, undefined)).toBe(one);
  });
});

describe('a track the DAW has and the saved file does not (#3416)', () => {
  const links = [{ trackGuid: '{T}', chapterId: 'c-1', chapterTitle: 'Chapter 6', confirmedAt: '2026-01-01T00:00:00Z' }];
  const live = [{ guid: '{T}', name: 'CHAPTER SIX', index: 5, notSaved: true }];

  it('is linked and not saved, whether or not the links were read from the saved file', () => {
    const merged: ChapterTrackLink = { ...base, status: 'confirmed', track, links };
    const fromFile: ChapterTrackLink = { ...base, links, warnings: ['confirmed-track-missing'] };
    for (const link of [merged, fromFile]) {
      expect(chapterTrackButtonState(followLiveTracks(link, live))).toEqual({ kind: 'linked', trackName: 'CHAPTER SIX', trackGuid: '{T}', notSaved: true });
    }
  });

  it('is missing once the live list has no such track', () => {
    const link: ChapterTrackLink = { ...base, status: 'confirmed', track, links };
    expect(chapterTrackButtonState(followLiveTracks(link, [])).kind).toBe('missing');
  });
});

const UNANSWERED = uncheckedList({ reason: 'not_running', message: '', error: '', readAt: 1, busy: false })!;

describe('the DAW list not read (#3416)', () => {
  const link: ChapterTrackLink = {
    ...base,
    status: 'confirmed',
    track,
    links: [{ trackGuid: '{T}', chapterId: 'c-1', chapterTitle: 'Chapter 6', confirmedAt: '2026-01-01T00:00:00Z' }],
  };

  it("says can't tell, not missing, and claims neither", () => {
    const followed = chapterTrackButtonState(followLiveTracks(link, [], UNANSWERED));
    expect(followed).toEqual({ kind: 'missing', unchecked: UNANSWERED });
    expect(noShowableTrackReason(followLiveTracks(link, [], UNANSWERED), 'flat')).toBe(
      'Can’t tell whether the linked track is still there: REAPER did not answer',
    );
  });

  it('leaves a track the saved file has as linked', () => {
    expect(chapterTrackButtonState(followLiveTracks(link, [{ guid: '{T}', name: 'CHAPTER SIX' }], UNANSWERED)).kind).toBe('linked');
  });

  it('is unchecked while the DAW did not answer, could not list everything, or has not answered yet, each with its reason', () => {
    const live = { reason: '', message: '', error: '', readAt: 1, busy: false };
    const why = (over: Partial<typeof live>) => uncheckedList({ ...live, ...over })?.why ?? null;
    expect(why({})).toBeNull();
    expect(why({ reason: 'not_running' })).toBe('REAPER did not answer');
    expect(why({ reason: 'failed' })).toBe('REAPER did not answer');
    expect(why({ reason: 'outdated' })).toBe('the app’s script in REAPER is out of date');
    expect(why({ reason: 'too_many' })).toBe('REAPER has more tracks than the app can list');
    expect(why({ reason: 'standalone' })).toBe('REAPER is not connected to this app');
    expect(why({ reason: 'other_project' })).toBe('REAPER has another project open');
    expect(why({ reason: 'unsupported', message: 'REAPER cannot list its tracks to this app.' })).toBe('REAPER cannot list its tracks to this app');
    // Audacity's snapshot: the list is the one it gave.
    expect(why({ reason: 'unsupported' })).toBeNull();
    expect(why({ error: 'x' })).toBeNull();
    expect(why({ error: 'x', readAt: null as unknown as number })).toBe('REAPER did not answer');
    // The first read: out, and nothing heard yet. A project whose tracks are never read live (none out) is not "checking" for good.
    expect(why({ readAt: null as unknown as number, busy: true })).toBe('');
    expect(why({ readAt: null as unknown as number })).toBeNull();
    expect(why({ busy: true })).toBeNull();
    // A first read given up.
    expect(uncheckedList({ ...live, readAt: null, unanswered: true })?.why).toBe('REAPER did not answer');
  });
});

describe('a saved-file guess by name is never drawn as the linked track (#3416)', () => {
  const link: ChapterTrackLink = {
    ...base,
    status: 'matched',
    track: { ...track, trackGuid: '{Older}', trackIndex: 0 },
    warnings: ['confirmed-track-missing'],
    links: [{ trackGuid: '{T}', chapterId: 'c-1', chapterTitle: 'Chapter 6', confirmedAt: '2026-01-01T00:00:00Z' }],
  };

  it('takes the live track’s guid and number once REAPER’s list has it', () => {
    const followed = followLiveTracks(link, [{ guid: '{T}', name: 'CHAPTER SIX', index: 8, notSaved: true }]);
    expect(followed.track).toMatchObject({ trackGuid: '{T}', trackIndex: 8 });
    expect(showableTrackGuid(followed)).toBe('{T}');
  });

  it('draws no track while the linked one is missing or can’t be told', () => {
    expect(followLiveTracks(link, []).track).toBeNull();
    expect(followLiveTracks(link, [], UNANSWERED)).toMatchObject({ track: null, unchecked: UNANSWERED });
  });
});
