import { describe, expect, it } from 'vitest';
import { audioOf } from './chapterSource';
import { READING_TRACKS } from '../../engine/destination';
import { checkRecordingsReason, noAudioText } from './noAudioText';

describe('noAudioText', () => {
  it('a plain track with nothing on it says the track is empty', () => {
    expect(noAudioText({ kind: 'empty' }, 'Chapter 1', 'REAPER', 'flat').headline).toBe('Chapter 1’s track has no audio on it, so there is nothing to edit.');
  });
  it('a folder of voices with nothing on any voice says so, and where to record', () => {
    const text = noAudioText({ kind: 'empty', folder: true }, 'Chapter 1', 'REAPER', 'flat');
    expect(text.headline).toBe('Chapter 1’s folder has no audio on any of its voice tracks, so there is nothing to edit.');
    expect(text.next).toBe('Record the chapter onto a voice track inside that folder in REAPER, then save the project.');
  });
  it('the built-in recorder has no folder to name', () => {
    expect(noAudioText({ kind: 'empty', folder: true }, 'Chapter 1', null, 'flat').headline).toBe(
      'Nothing is recorded for Chapter 1 yet, so there is no audio to edit.',
    );
  });
  it('unsaved changes in the DAW say to save, not to record, in a headline short enough for Play’s hint', () => {
    const text = noAudioText({ kind: 'empty', folder: true, unsaved: true }, 'Chapter 1', 'REAPER', 'flat');
    expect(text.headline).toBe('Chapter 1 has no saved audio, and REAPER has unsaved changes.');
    expect(text.headline.length).toBeLessThanOrEqual(80);
    expect(text.next).toBe('A recording may be waiting there. Save the project in REAPER, then read again.');
  });
  it('a link to a track the saved project lacks says the track is not in it, not that a recording is waiting', () => {
    const text = noAudioText({ kind: 'empty', unsaved: true, missing: true }, 'Chapter 1', 'REAPER', 'flat');
    expect(text.headline).toBe('Chapter 1’s track is not in the saved project, and REAPER has unsaved changes.');
    expect(text.headline.length).toBeLessThanOrEqual(80);
    expect(text.next).toBe('It may have been added since the last save. Save the project in REAPER, then read again.');
  });
  it('a DAW that could not say whether it has unsaved changes is asked to be saved, never told to record again', () => {
    const text = noAudioText({ kind: 'empty', unsaved: 'unknown' }, 'Chapter 1', 'REAPER', 'flat');
    expect(text.headline).toBe('Chapter 1 has no saved audio, and REAPER did not say if it has unsaved changes.');
    expect(text.next).toBe('Save the project in REAPER, then read again.');
  });
});

describe('checkRecordingsReason (#4042)', () => {
  it('is nothing with audio, the page’s own cause when the tracks could not be read, and that there is nothing to check otherwise', () => {
    expect(checkRecordingsReason({ kind: 'ready' })).toBeUndefined();
    expect(checkRecordingsReason({ kind: 'unreadable', reason: 'The tracks could not be read.' })).toBe('The tracks could not be read.');
    for (const kind of ['unlinked', 'missing'] as const) expect(checkRecordingsReason({ kind })).toBe('This chapter has no audio to check yet.');
    expect(checkRecordingsReason({ kind: 'empty' })).toBe('This chapter has no audio to check yet.');
  });
});

// #4303: a chapter whose tracks have not been read says so; it is never told it has no audio, whatever the DAW is.
describe('a chapter whose tracks are being read', () => {
  it('is not known to have audio or none: reading, unless the alignment already names an item the project has', () => {
    expect(audioOf('reading', 0, 0)).toEqual({ kind: 'reading' });
    expect(audioOf('reading', 0, 2)).toEqual({ kind: 'ready' });
  });
  it('says "Reading tracks…" for the DAW and for the built-in recorder, and makes no claim that nothing is recorded', () => {
    expect(noAudioText({ kind: 'reading' }, 'Chapter 1', 'REAPER', 'flat').headline).toBe(READING_TRACKS);
    expect(noAudioText({ kind: 'reading' }, 'Chapter 1', null, 'flat').headline).toBe(READING_TRACKS);
    expect(checkRecordingsReason({ kind: 'reading' })).toBe(READING_TRACKS);
  });
});

it('says the track could not be checked, never that it is gone, while the list cannot be trusted (#3416)', () => {
  const unchecked = { label: 'Can’t tell', why: 'the app’s script in REAPER is out of date' };
  expect(noAudioText({ kind: 'missing', unchecked }, 'Chapter 1', 'REAPER', 'flat').headline).toBe(
    'Can’t tell whether the linked track is still there: the app’s script in REAPER is out of date. Chapter 1 has no audio to edit meanwhile.',
  );
});

it('closes the first read’s sentence with its own ellipsis only (#3416)', () => {
  const unchecked = { label: 'Checking…', why: '', muted: true as const };
  expect(noAudioText({ kind: 'missing', unchecked }, 'Chapter 1', 'REAPER', 'flat').headline).toBe(
    'Checking the tracks… Chapter 1 has no audio to edit meanwhile.',
  );
});
