// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, beforeEach } from 'vitest';
import { ROWS } from './rows';
import { mockGuides } from '../../../api/mockGuides';

/**
 * The class guard for the settings parity rule (issue 2815, docs/research/2026-11-settings-parity-audit.md): everything a page lets the narrator
 * configure has an equivalent row on the Settings page. Three places a persisted setting enters the UI are scanned: host bindings that set or
 * choose something, window-kept (localStorage) keys, and files that write a host settings field. Each hit must be COVERED (a registry row that edits the same value) or EXEMPT (the audit's stated reason). The exempt lists are shrink-only: a new setting control
 * needs a row, not an entry. A cap per list fails the run if one grows; lower the cap when an entry leaves.
 */
const SRC = join(__dirname, '../../..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.(test|stories|gen)\.|\.d\.ts$/.test(name) ? [path] : [];
  });
}
const ALL = sources(SRC);
const text = (path: string) => readFileSync(path, 'utf8');
const rel = (path: string) => path.slice(SRC.length + 1);

const rowIds = new Set(ROWS.map((row) => row.id));

type Parity = { covered: Record<string, string>; exempt: Record<string, string>; cap: number };

function check(found: string[], { covered, exempt, cap }: Parity) {
  for (const [name, id] of Object.entries(covered)) expect(rowIds.has(id), `${name} points at ${id}, which is not a Settings row`).toBe(true);
  for (const name of Object.keys(exempt)) expect(name in covered, `${name} is both covered and exempt`).toBe(false);
  for (const [name, reason] of Object.entries(exempt)) expect(reason.length, `${name} needs a reason`).toBeGreaterThan(15);
  expect(
    found.filter((name) => !(name in covered) && !(name in exempt)),
    'a setting control with no Settings row',
  ).toEqual([]);
  expect(found.length).toBeGreaterThan(0);
  // The cap is the exempt list's length, not a ceiling above it: adding an exemption fails here (add a Settings row instead), and so does
  // removing one without lowering the cap, which would leave room for one to come back unreviewed.
  expect(Object.keys(exempt).length, 'the exempt list and its cap differ: a new exemption needs the owner, a removed one lowers the cap').toBe(cap);
  for (const [name, reason] of Object.entries(exempt))
    expect(reason, `${name} is still marked GAP: build its Settings row or give the reason`).not.toMatch(/^GAP\b/);
  for (const name of [...Object.keys(covered), ...Object.keys(exempt)]) expect(found, `${name} is listed but no longer exists`).toContain(name);
}

// ---- Host bindings named Set / Choose / Enable / Disable.
const BINDING = /^\s+([a-z][A-Za-z]*(?:Set|Choose|Enable|Disable)(?:[A-Z][A-Za-z]*)?)\s*\(/gm;
const bindings = [
  ...new Set(
    readdirSync(join(SRC, 'api/contracts')).flatMap((file) => [...text(join(SRC, 'api/contracts', file)).matchAll(BINDING)].map((match) => match[1]!)),
  ),
].sort();

const DATA = 'Edits project content (a record, a link, a status), not a preference.';
const BINDINGS: Parity = {
  covered: {
    voiceTracksSetLayout: 'daw.layout',
    chapterSyncSetEnabled: 'daw.sync',
    voiceTracksSetNarrator: 'daw.voices',
    voiceTracksSetCharacters: 'daw.voices',
    chapterCreateDefaultSet: 'daw.newChapter',
    voiceTracksSetNotAVoice: 'daw.voices',
    windowSetZoom: 'look.zoom',
    dawChoose: 'daw.engine',
    pronunciationOnlineKeySet: 'voice.mwKey',
  },
  exempt: {
    audacityEnableModule: 'A one-off action that turns on Audacity’s scripting module; it stores nothing the app reads back.',
    bookmarksSetStop: DATA,
    boothVoiceSet: DATA,
    chapterTrackSet: DATA,
    dawSetFxRangeParam: 'Edits one effect on a range of audio in the DAW, which is content.',
    dawChooseFxForRange: 'Applies an effect to a range of audio in the DAW, which is an edit.',
    dawSetMonitorLevel: 'The DAW’s own monitor level, read back from the DAW; the app keeps no copy.',
    editingRetryModeSet: DATA,
    findingsSetType: DATA,
    manuscriptSetChapterStatus: DATA,
    manuscriptSetChapterKind: DATA,
    marksSetStatus: DATA,
    pickupsSetIncluded: DATA,
    pickupsSetDone: DATA,
    previewPinSet: DATA,
    proofingChooseRender: DATA,
    recorderSetTakeLine: DATA,
    recorderSetTakeKeeper: DATA,
    scriptPrepSetChapter: DATA,
    guideSetLocked: DATA,
    guideSetSpeakerColor: DATA,
    guideTypeSetColour: 'The Story Bible type colours are edited in Settings’ Entry types row (project.types); this is that row’s own write.',
    guideTypeSetSpeaks: 'The Story Bible type’s Can speak is edited in Settings’ Entry types row (project.types); this is that row’s own write.',
    voiceSampleSetPrimary: DATA,
    masteringChooseProvider: 'No control calls it (it is on the unwired-bindings list); a row comes with the control, if one is ever drawn.',
    editingSetSourceChoice: 'A per-chapter choice recorded with that chapter’s analysis (source-choice.json), not a preference for the project.',
  },
  cap: 26,
};

// ---- Keys the window keeps in localStorage.
const KEY = /['"`](narration(?:\.[A-Za-z.]+|-ui-[A-Za-z-]+))(?:['"`]|\$\{)/g;
// A per-project key is built by `projectStorageKey(name, folder)` (projectFolder.ts) from a `PROJECT_KEY… = 'page.what'` constant, so the scan reads those
// as the prefix `narration.<name>.` the helper puts the folder after.
const PROJECT_KEY = /\bPROJECT_KEY\w*\s*=\s*'([A-Za-z.]+)'/g;
const projectKeys = ALL.flatMap((path) => [...text(path).matchAll(PROJECT_KEY)].map((m) => `narration.${m[1]!}.`));
const storageKeys = [...new Set([...ALL.flatMap((path) => [...text(path).matchAll(KEY)].map((m) => m[1]!)), ...projectKeys])].sort();

const STORAGE: Parity = {
  covered: {
    'narration-ui-theme': 'look.theme',
    'narration-ui-motion': 'look.motion',
    'narration-ui-take-tone': 'daw.startTone',
    'narration-ui-ribbon-scroll-step': 'look.waveScrollStep',
    'narration.script.text': 'look.reader',
    'narration.booth.textSize': 'look.boothSize',
    'narration-ui-editing-output': 'look.playback',
    'narration.storyBible.sort': 'look.entrySort',
  },
  exempt: {
    'narration-ui-demo-play-motion': 'A development switch for recorded demos, not offered to a narrator.',
    'narration.script.definitions': 'The old home of the definition source, read once and moved to the host (voice.dict); nothing writes it.',
    'narration.teleprompter.device': 'The old home of the microphone, read once and moved to the host (daw.mic); nothing writes it.',
    'narration.script.reader.position.': 'Where the Script reader was scrolled to in each project: remembered position, not a preference.',
    'narration.booth.chapterPlaces.': 'Where the Booth was in each chapter: remembered position, not a preference.',
    'narration.proof.lastChapter.': "The project's one last chapter, shared by every page that works in a chapter: remembered position, not a preference.",
    'narration.settings.lastCategory.': 'The category Settings was last on: remembered position, not a preference.',
    'narration.master.diagnosticsSource.':
      "The kind of file (rendered chapters or raw recordings) Master & QC Diagnostics checks: a per-project choice of one check's input, kept so the page reopens as it was left, not a preference of the app.",
    'narration.readAloud.flags': 'Read only; nothing writes it.',
    'narration.chapterTracks.copy.':
      "The copy of the project's tracks and chapter links the last run read, so a relaunch paints before the host answers: a cache, safe to delete, not a preference.",
    'narration.chapterTracks.index': 'The list of projects that hold such a copy, so the oldest goes first: a cache, safe to delete, not a preference.',
  },
  cap: 11,
};

// ---- Files that write a host settings field outside the Settings page.
const writers = ALL.filter((path) => text(path).includes('saveSettings(') && !rel(path).startsWith('components/settings/') && !/^(api|ports)\//.test(rel(path)))
  .map(rel)
  .sort();

const WRITERS: Parity = {
  covered: {
    'components/production/ManuscriptImport.tsx': 'app.importClose',
    'components/recordingcheck/background/BackgroundChecks.tsx': 'stt.background',
    'components/script/scriptPageHost.ts': 'voice.dict',
    'components/booth/useTeleprompterSession.ts': 'daw.mic',
    'components/connection/startDaw.ts': 'daw.autoLauncher',
    'components/booth/frame/usePunchPreroll.ts': 'daw.punchPreroll',
    'components/editing/backups/useBackupSettings.ts': 'daw.backups',
    'components/editing/effects/useFxFavourites.ts': 'daw.fxFavourites',
    'components/proof/proofOptions/useProjectOptions.ts': 'proofing.preview',
    'components/editing/effects/useFxCap.ts': 'daw.fxCap',
    'tips/tipsStore.ts': 'app.tips',
  },
  exempt: {},
  cap: 0,
};

// The binding scan above reads names that contain Set, Choose, Enable or Disable after a lowercase start; a name that starts with `set` does
// not match it. The one such binding that is a preference gets its row checked here instead of being added to the scan.
// The Settings page as a new narrator finds it: no guide closed, so "First-use tips" is not marked changed.
beforeEach(() => {
  mockGuides.closed = false;
});

describe('the schedule basis (issue 2815)', () => {
  it('is saved by a binding the contracts declare, and has a Settings row', () => {
    const contracts = readdirSync(join(SRC, 'api/contracts')).map((file) => text(join(SRC, 'api/contracts', file)));
    expect(contracts.some((source) => /\bsetProductionRateBasis\s*\(/.test(source))).toBe(true);
    expect(rowIds.has('project.rateBasis')).toBe(true);
  });
});

describe('settings parity (issue 2815)', () => {
  it('every host binding that sets or chooses something has a Settings row or a stated reason', () => check(bindings, BINDINGS));
  it('every window-kept key has a Settings row or a stated reason', () => check(storageKeys, STORAGE));
  it('every file that writes a host setting has a Settings row or a stated reason', () => check(writers, WRITERS));
});
