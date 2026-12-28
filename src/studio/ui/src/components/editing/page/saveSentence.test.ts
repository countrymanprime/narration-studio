// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { saveSentence } from './useSaveInDaw';

const alice = { name: '“Alice”' };
const stuck = { name: '“Alice”', problem: 'it needs a name.' };

// The council's table (#4617): one message, the problem first.
describe('what Ctrl+S says', () => {
  it.each([
    ['both saved', alice, { ok: true }, 'Saved “Alice” and the project in REAPER.', false],
    ['the entry not', stuck, { ok: true }, '“Alice” was not saved: it needs a name. The project in REAPER was saved.', true],
    ['REAPER not', alice, { ok: false, why: 'REAPER is recording.' }, 'Saved “Alice”. The project in REAPER was not saved: REAPER is recording.', true],
    ['none linked', alice, { ok: false, unlinked: true }, 'Saved “Alice”. No REAPER project is linked.', false],
    [
      'neither',
      stuck,
      { ok: false, why: 'REAPER is recording.' },
      '“Alice” was not saved: it needs a name. The project in REAPER was not saved either: REAPER is recording.',
      true,
    ],
  ])('%s', (_, form, daw, text, failed) => {
    expect(saveSentence([form], daw, 'REAPER', [])).toEqual({ text, failed });
  });

  it('says the part that is done while the other is still out', () => {
    expect(saveSentence([alice], undefined, 'REAPER', []).text).toBe('Saved “Alice”.');
    expect(saveSentence([], { ok: true }, 'REAPER', []).text).toBe('Saved the project in REAPER.');
  });

  it('does not call text typed while the save was out saved', () => {
    expect(saveSentence([{ ...alice, since: () => true }], { ok: true }, 'REAPER', []).text).toBe(
      'Saved “Alice” and the project in REAPER. What you typed since is not saved yet.',
    );
  });

  it('names two forms, and what it does not send', () => {
    expect(saveSentence([alice, { name: '“Bob”' }], { ok: true }, 'REAPER', []).text).toBe('Saved “Alice”, “Bob” and the project in REAPER.');
    expect(saveSentence([], { ok: true }, 'REAPER', ['Your reply is not sent yet.']).text).toBe('Saved the project in REAPER. Your reply is not sent yet.');
  });
});

it('says a form saved in part was saved and what of it was not, with no word of the project’s success (#3447)', () => {
  const form = { name: '“Hatter”', problem: 'a cue’s speaker was not: The file is in use.', partly: true as const };
  expect(saveSentence([form], { ok: true }, 'REAPER', [])).toEqual({
    text: '“Hatter” was saved, but a cue’s speaker was not: The file is in use.',
    failed: true,
  });
});
