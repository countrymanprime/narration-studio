// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { wireSettings } from '../../../api/mockFixtures';
import { CUSTOM, WIDE_BODIES } from '../controls/registry';
import { changedIsCovered } from '../data/customChanged';
import { RESETTABLE_ROWS } from '../data/rowResets';
import { CATEGORIES } from './categories';
import { PANEL_ROWS } from './panelFields';
import { choiceLabel } from '../data/values';
import { reaperPathProblem, ROWS } from './rows';
import { search } from './search';

// config/defaults.json is the host's repo default layer; a row's `def` is what the page compares a value with to decide "Changed".
const DEFAULTS: Record<string, Record<string, string>> = JSON.parse(readFileSync(join(__dirname, '../../../../../../../config/defaults.json'), 'utf8'));

// config/tts-assets.json is the approved voice catalog: the host offers each of its voices as a Preview voice choice.
const VOICES: Array<{ id: string; displayName: string }> = JSON.parse(
  readFileSync(join(__dirname, '../../../../../../../config/tts-assets.json'), 'utf8'),
).voices;

describe('the settings registry', () => {
  it('names every voice in config/tts-assets.json, in its order, as a Preview voice option with its download', () => {
    const row = ROWS.find((candidate) => candidate.field?.key === 'tts_voice_id')!;
    expect(VOICES.length).toBeGreaterThan(1);
    expect(Object.keys(row.options ?? {})).toEqual(VOICES.map((voice) => voice.id));
    for (const voice of VOICES) expect(row.options?.[voice.id]?.asset, voice.id).toEqual({ kind: 'tts', id: voice.id });
  });

  it('gives every row a unique id and a category that exists', () => {
    const ids = ROWS.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const row of ROWS) expect(CATEGORIES.map((category) => category.id)).toContain(row.cat);
  });

  it('keeps each host row’s default equal to config/defaults.json', () => {
    for (const row of ROWS.filter((candidate) => candidate.field)) {
      const { tool, key } = row.field!;
      expect(row.def, row.id).toBe(DEFAULTS[tool]?.[key] ?? '');
    }
  });

  it('lists a host field once', () => {
    const fields = ROWS.flatMap((row) => (row.field ? [`${row.field.tool}.${row.field.key}`] : []));
    expect(new Set(fields).size).toBe(fields.length);
  });

  it('has no row for General.log_verbosity, which nothing reads', () => {
    expect(ROWS.some((row) => row.field?.key === 'log_verbosity')).toBe(false);
  });

  it('puts every category in a group and gives each one something to show', () => {
    for (const category of CATEGORIES.filter((candidate) => candidate.id !== 'models'))
      expect(
        ROWS.some((row) => row.cat === category.id),
        category.id,
      ).toBe(true);
  });
});

describe('the removed Sync activity row (#3671)', () => {
  it('is not in Settings or its search: the chapter sync log is kept in the project folder for diagnostics only', () => {
    expect(ROWS.some((candidate) => candidate.id === 'daw.syncActivity')).toBe(false);
    expect(search('chapter sync log').some((hit) => hit.row.id === 'daw.syncActivity')).toBe(false);
  });
});

describe('the Transcriptions at once row (#2251)', () => {
  const row = ROWS.find((candidate) => candidate.id === 'stt.workers')!;
  it('says what Automatic does and shows the host’s plan live', () => {
    expect(row.label).toBe('Transcriptions at once');
    expect(row.live).toBe('workerPlan');
    for (const words of ['copy of the transcription model', 'half this computer’s processors', 'free memory', 'A number you choose is kept'])
      expect(row.more).toContain(words);
  });
  it('is found by the words a narrator uses', () => {
    for (const query of ['transcriptions at once', 'workers', 'parallel processes', 'ram', 'automatic'])
      expect(search(query).some((hit) => hit.row.id === 'stt.workers')).toBe(true);
  });
});

describe('the two chunk length rows (#2980)', () => {
  const coverage = ROWS.find((candidate) => candidate.id === 'stt.chunk')!;
  const compare = ROWS.find((candidate) => candidate.id === 'stt.compareChunk')!;
  it('are named for what each one chunks, not both "Chunk length"', () => {
    expect(coverage.label).toBe('Recording check piece length');
    expect(compare.label).toBe('Compare piece length');
    expect(coverage.field).toEqual({ tool: 'RecordingCoverage', key: 'chunk_seconds' });
    expect(compare.field).toEqual({ tool: 'TranscriptCompare', key: 'chunk_seconds' });
  });
  it('each names the page panel that edits the same key, so a change made there is not a surprise here', () => {
    expect(compare.also).toBe('Proof › Compare options');
    expect(coverage.also).toBe('Production › Recording check rules');
  });
  it('each shows its own choices and default', () => {
    expect(Object.keys(coverage.options ?? {})).toEqual(['0', '60', '120', '300', '600', '900']);
    expect(Object.keys(compare.options ?? {})).toEqual(['30', '60', '300', '600']);
    expect(coverage.def).toBe(DEFAULTS.RecordingCoverage!.chunk_seconds);
    expect(compare.def).toBe(DEFAULTS.TranscriptCompare!.chunk_seconds);
  });
  it('a stored value Settings does not list is named with its unit or called invalid (#3196)', () => {
    expect(choiceLabel(compare, '0')).toBe('0 s');
    expect(choiceLabel(coverage, '0')).toBe('Each file whole');
    expect(choiceLabel(coverage, '240')).toBe('240 s');
    for (const odd of ['abc', '-5', '60.5', ' 60', '1e3', 'NaN']) expect(choiceLabel(coverage, odd)).toBe(`${odd} (invalid)`);
    expect(choiceLabel(coverage, '')).toBe('Not set');
  });
  it('each has its own one-line help and its own details', () => {
    for (const row of [coverage, compare]) expect(row.desc.length, row.id).toBeLessThanOrEqual(60);
    expect(compare.desc).not.toBe(coverage.desc);
    expect(compare.more).toBeTruthy();
    expect(compare.more).not.toBe(coverage.more);
  });
  it('are found by their own words', () => {
    expect(search('compare chunk').map((hit) => hit.row.id)).toContain('stt.compareChunk');
    expect(search('compare chunk').map((hit) => hit.row.id)).not.toContain('stt.chunk');
    expect(search('coverage chunk').map((hit) => hit.row.id)).toContain('stt.chunk');
    expect(search('coverage chunk').map((hit) => hit.row.id)).not.toContain('stt.compareChunk');
    expect(search('whole file').map((hit) => hit.row.id)).toContain('stt.chunk');
  });
});

describe('the Preview voice engine row (#2980)', () => {
  const row = ROWS.find((candidate) => candidate.field?.key === 'tts_provider')!;
  it('is a read-only fact about Piper that search finds', () => {
    expect(row).toMatchObject({ cat: 'voice', fact: true, scope: 'computer', def: 'piper' });
    expect(row.options?.piper?.label).toBe('Piper');
    expect(row.desc.length).toBeLessThanOrEqual(60);
    expect(row.more).toBeTruthy();
    for (const query of ['piper', 'preview voices', 'text to speech engine'])
      expect(
        search(query).map((hit) => hit.row.id),
        query,
      ).toContain(row.id);
  });
});

describe('app.debug', () => {
  it('is found by the words a narrator uses for the log and its folder (#2730)', () => {
    for (const query of ['logs', 'log folder', 'file manager', 'run.jsonl', 'explorer'])
      expect(
        search(query).some((hit) => hit.row.id === 'app.debug'),
        query,
      ).toBe(true);
  });
});

describe('search', () => {
  it('finds a setting by a word that is not in its name', () => {
    expect(search('whisper').some((hit) => hit.row.id === 'stt.model')).toBe(true);
  });
  it('needs every word to match', () => {
    expect(search('whisper nothingelse')).toEqual([]);
  });
  it('finds a setting only one page reads under the topic it belongs to', () => {
    const hit = search('breath').find((candidate) => candidate.row.id === 'editing.cleanup');
    expect(hit?.cat).toBe('Recording & DAW');
  });
  it('leaves out a row the caller hides', () => {
    expect(search('reaper', (row) => !row.needs).some((hit) => hit.row.needs)).toBe(false);
  });
});

describe('the REAPER program check', () => {
  it('lets an empty value and a full path to reaper through', () => {
    for (const ok of [
      '',
      '  ',
      'C:\\Program Files\\REAPER\\reaper.exe',
      'D:\\Audio\\REAPER (x64)\\REAPER.EXE',
      '/Applications/REAPER.app/Contents/MacOS/REAPER',
      '/opt/REAPER/reaper',
    ]) {
      expect(reaperPathProblem(ok)).toBeUndefined();
    }
  });
  it('refuses anything else in the host’s words, and the row carries the check', () => {
    for (const bad of ['reaper', 'notepad.exe', 'C:\\Program Files\\REAPER\\', 'C:\\reaper.exe.bak', 'REAPER 7']) {
      expect(reaperPathProblem(bad)).toBe('This is not the path to reaper.exe. Use the full path, such as C:\\Program Files\\REAPER\\reaper.exe.');
    }
    expect(ROWS.find((row) => row.id === 'daw.reaperPath')?.check).toBe(reaperPathProblem);
  });
});

describe('the background check rows (#2251)', () => {
  const row = (id: string) => {
    const found = ROWS.find((candidate) => candidate.id === id);
    if (!found) throw new Error(`no row ${id}`);
    return found;
  };

  it('warn about a large model and say nothing about the light pair', () => {
    for (const id of ['stt.backgroundModel', 'stt.backgroundRecheck']) {
      expect(row(id).heavy?.('large-v3-turbo')).toMatch(/much slower/);
      expect(row(id).heavy?.('tiny')).toBeUndefined();
      expect(row(id).heavy?.('small')).toBeUndefined();
    }
    expect(row('stt.backgroundRecheck').heavy?.('none')).toBeUndefined();
  });

  it('warn when the processors asked for pass half the computer', () => {
    const processors = row('stt.backgroundProcessors');
    const cores = navigator.hardwareConcurrency || 4;
    expect(processors.heavy?.('0')).toBeUndefined();
    expect(processors.heavy?.(String(cores))).toMatch(/may slow down/);
  });

  it('default to tiny with small as the double-check', () => {
    expect(row('stt.backgroundModel').def).toBe('tiny');
    expect(row('stt.backgroundRecheck').def).toBe('small');
  });
});

describe('the Models folder row is found by the words a narrator uses for moving it', () => {
  it.each(['move', 'keep', 'bigger drive', 'location', 'download location', 'drive', 'change location'])('"%s" lists it first', (words) => {
    expect(search(words)[0]?.row?.id).toBe('models.folder');
  });
});

describe('settings a page reads are filed under their topic (#3673)', () => {
  const panelRows = Object.keys(PANEL_ROWS);

  it('has no category that groups settings by where else they are set', () => {
    expect(CATEGORIES.map((category) => category.id)).not.toContain('pages');
    expect(ROWS.every((row) => CATEGORIES.some((category) => category.id === row.cat))).toBe(true);
  });

  it('gives each panel row a body, a place in Changed and in Reset, and a category of its own', () => {
    for (const id of panelRows) {
      const row = ROWS.find((candidate) => candidate.id === id);
      expect(row, `${id} is a row`).toBeTruthy();
      expect(row!.field, `${id} draws a panel, not one field`).toBeUndefined();
      expect(CUSTOM[id], `${id} has a body`).toBeTruthy();
      expect(WIDE_BODIES.has(id), `${id} is drawn under its label`).toBe(true);
      expect(changedIsCovered(row!), `${id} is read by Changed`).toBe(true);
      expect((RESETTABLE_ROWS as readonly string[]).includes(id), `${id} is reset by the header`).toBe(true);
    }
  });

  it('draws no host key twice: a key a row of its own edits is never also in a panel', () => {
    const rowKeys = new Set(ROWS.flatMap((row) => (row.field ? [`${row.field.tool}.${row.field.key}`] : [])));
    for (const id of panelRows) {
      const { tool, wanted } = PANEL_ROWS[id]!;
      for (const { key } of wireSettings()[tool] ?? []) {
        if (wanted(key)) expect(rowKeys.has(`${tool}.${key}`), `${tool}.${key} is drawn by ${id} and by a row`).toBe(false);
      }
    }
  });
});

describe('a panel draws only settings a narrator chooses', () => {
  it('the Recording check rules panel leaves out the background-checks notice flag (found by the ux review)', () => {
    expect(PANEL_ROWS['stt.rules']!.wanted('background_checks_confirmed')).toBe(false);
  });
});

describe('the mock host sends every field a panel row draws (found by the narrator walkthrough)', () => {
  it('the DAW fields hold the Audacity backup window and retention, so that row has controls in the mock', () => {
    const keys = (wireSettings().DAW ?? []).map((field) => field.key);
    expect(keys).toEqual(expect.arrayContaining(['backups.window_seconds', 'backups.retention_days']));
  });
});

describe('every layer the old Recording check rules panel offered is still offered (found by the intent review)', () => {
  it('the processors for background checks keep a This project value, as the old panel let a narrator set', () => {
    expect(ROWS.find((row) => row.id === 'stt.backgroundProcessors')!.scope).toBe('both');
  });
});

describe('the Audacity backups row says which layer it writes (found by the qa-breaker, N3)', () => {
  it('is a row a project may override, not "This project": the save goes to the layer in force, Global unless the project has its own', () => {
    expect(ROWS.find((row) => row.id === 'daw.backups')!.scope).toBe('both');
  });
});

describe('panel rows are found by the words the panels themselves use', () => {
  it('finds the favourite effects by "favorite" and the compare marker colours by "color"', () => {
    expect(search('favorite').some((hit) => hit.row.id === 'daw.fxFavourites')).toBe(true);
    expect(search('misread color').some((hit) => hit.row.id === 'stt.compareColours')).toBe(true);
  });
});

describe('the Shortcuts row is found by what a narrator types for the take key (#4175)', () => {
  const row = ROWS.find((candidate) => candidate.id === 'keys.map')!;
  it.each(['record / stop', 'take key', 'pedal', 'footswitch', 'F8', 'space', 'stop recording'])('"%s" finds it', (term) => {
    expect(`${row.label} ${row.syn ?? ''}`.toLowerCase()).toContain(term.toLowerCase());
  });
});
