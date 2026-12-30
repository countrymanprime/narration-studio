import type { ChapterWithOptionalLines } from '../contracts/manuscript';
// The mock host (mockApi.ts): its seeds and shared state.
import type { AudacityLinkMockSeed } from '../audacityLinkMock';
import type { DawChoiceMockSeed } from '../dawChoiceMock';
import type {
  ApprovedCharacterReference,
  CreditValues,
  Finding,
  GuideDialogueCue,
  GuideEntity,
  CharacterRegion,
  ManuscriptParagraph,
  TeleprompterDevice,
  TrackMapping,
  TracksDiscovery,
  TracksProject,
} from '../../types';
import type { JobEnded } from '../contracts/system';
import {
  WIRE_CHAPTERS,
  WIRE_CHARACTER_REFERENCES,
  WIRE_CHARACTER_REGIONS,
  WIRE_DIALOGUE_CUES,
  WIRE_ENTITIES,
  WIRE_PARAGRAPHS,
  WIRE_TRACKS_PROJECT,
  wireClone,
} from '../mockFixtures';
import type { MockImportKind } from '../mockImportPreview';
import type { MockReaperInputSeed, MockReaperSeed, TeleprompterSeed } from '../teleprompterMock';
import type { CoverageSeed } from '../coverageMock';
import type { PreviewSeed } from '../previewMock';
import type { StagesSeed } from '../stagesMock';
import type { ProofingRenderSeed } from '../proofingRenderMock';
import type { MockResumeSeed } from '../resumeMockSeed';
import type { MockReaper } from '../findingsMock';
import type { MockMeasureSeed } from '../measureMock';
import type { MockExportSeed } from '../renderEncodeMasterMock';
import type { MockDeliveryProfileSeed } from '../deliveryProfilesMock';
import type { MockDiagnosticsSeed } from '../diagnosticsMock';
import type { EditingSeed } from '../editingMock';
import type { CleanupActionSeed } from '../cleanupActionMock';
import type { ProductionSeed } from '../productionMock';
import type { MockAssetSeed } from '../assetInstallMock';
import type { MockSettingsSeed } from './settings';
import type { MockUpdateSeed } from './update';
import type { DawMockScript, DawMockSeed } from '../dawMock';
import type { ProvidersMockSeed } from '../providersMock';
import type { MasteringMockSeed } from '../masteringMock';
import type { RecordingMockSeed } from '../recordingMock';
import type { VoiceSamplesSeed } from '../voiceSamplesMock';

// What createMockApi boots from (the seeds), and the host state more than one domain reads or writes.
// manuscriptCandidate boots a project with no imported manuscript but a
// manuscript file waiting in its folder (Home offers to import it).
// teleprompter boots with a session already part-way through the first chapter.
export const MOCK_BIBLE_READS = ['entries', 'suggestions', 'sources', 'scan', 'prompts'] as const;
export type MockBibleRead = (typeof MOCK_BIBLE_READS)[number];

/** The reads `?mockHold=name:3s` delays or fails, by the name the switch uses. */
export const SLOW_READS = ['overview', 'plan', 'chapters', 'pickups', 'checks', 'delivery', 'notes', 'prep'] as const;
export type SlowRead = (typeof SLOW_READS)[number];

export type MockApiSeed = {
  projectFolder?: string;
  tracksCandidates?: string[];
  /** The project's tracks sit in REAPER folders (`?mockTrackFolders=1`). */
  trackFolders?: boolean;
  /** What TracksLive answers: the saved project because REAPER is not answering (`?mockLiveTracks=saved`), or the first read and then a
   * refusal on every later one (`failing`), or a refusal on every read, the first included (`unreadable`). Left out, REAPER answers with its tracks. */
  liveTracks?: 'saved' | 'failing' | 'unreadable';
  /** A Voice folders project: Chapter 1 linked to a folder of voice tracks, Extras assigned two characters (`?mockVoiceFolders=1`). */
  voiceFolders?: boolean;
  /** With `voiceFolders`: the linked folder holds no voice tracks yet (`?mockVoiceFolders=empty`, #4228), the state the Booth's no-voice dropdown shows. */
  voiceFoldersEmpty?: boolean;
  /** Every track of the saved project holds no item, as when the chapter was never recorded (`?mockEmptyTracks=1`): Editing's note says the track is empty. */
  emptyTracks?: boolean;
  /** The saved project the host reads, in place of the Alice fixtures (`?mockBookHours=N&mockBookTracks=1`, fixtures/bookSize.ts), so a sized book has the tracks and takes of a sized book. */
  tracksProject?: TracksProject;
  /** Chapters 2 and 3's linked tracks sit inside Chapter 1's folder in REAPER, as the append bug left the owner's project (#2838,
   * `?mockNestedChapters=1`): the Chapter links panel offers to move them out. */
  nestedChapters?: boolean;
  noManuscript?: boolean;
  /** With `noManuscript`: the host holds one the page has not heard of, so the first commit asks for a reset (#4922). */
  unseenManuscript?: boolean;
  /** `?mockImportHangs=1`: the host never answers the import's commit, for the review while it waits (#4940). */
  importHangs?: boolean;
  /** `?mockImportFails=1`: the import fails because its file has gone, for the open window's words (#4958). */
  importFails?: boolean;
  /** The Pickups list cannot be read: every read is refused with a reason (`unreadable`), or never answers (`loading`). */
  pickupList?: 'unreadable' | 'loading';
  /** The sample open pickups are spread over every chapter, one each, so Next up has several chapters to name (`?mockPickupChapters=many`, #4304). */
  pickupChapters?: 'many';
  /** Replaces the Alice chapters at boot (fixtures/scenario.ts); the bundled manuscript then does not load over them. */
  chapters?: ChapterWithOptionalLines[];
  /** Replaces the Alice paragraphs at boot; seed it with `chapters`. */
  paragraphs?: ManuscriptParagraph[];
  manuscriptCandidate?: { path: string; name: string };
  teleprompter?: TeleprompterSeed;
  /** The project's own credits values at boot (the credits on the teleprompter with every token resolved). */
  creditValues?: CreditValues;
  /** Adds a chapter announcement template with this body to the library at boot. */
  chapterAnnouncement?: string;
  /** Drops the closing credit templates from the seeded library the
   * Home table's Closing credits row then shows "Not set up" with a link to Settings > Credits. */
  creditsMissingClosing?: boolean;
  /** Widens `creditsProjectValues().detected` past Title/Author to every token the front matter parser can find
   * including one low-confidence candidate, so
   * Settings > Credits' per-field source caption can be seen on every field, not just the two the default mock
   * always detects. */
  creditsDetected?: boolean;
  /** Boots a project whose credits setup prompt asks (`?mockCredits=setup`). Without it the mock boots as if the narrator already chose "Don't ask", so the prompt never
   * covers the other states. */
  creditsSetup?: boolean;
  /** The project's retail sample at boot: by paragraph id, or by lines of the chapter at this index in the
   * manuscript once it has loaded (the bundled text replaces the seed's paragraph ids). */
  retailSample?: { startParagraphId: string; endParagraphId: string } | { chapterIndex: number; startLine: number; endLine: number };
  /** Makes every Story Bible preview fail with this text once the voice is installed. */
  previewError?: string;
  /** Makes that payload arrive in the wrong shape, through the real `parseWire`, so the failure screens can be seen without a host. */
  invalidPayload?: 'bootstrap' | 'manuscript' | 'storybible' | 'production';
  /** Tells the app at once that live updates from the host are degraded, so the notice can be seen without a failing host. */
  liveUpdatesDegraded?: boolean;
  /** Tells the app this text at once, as the host does after keeping a file it could not read. */
  notice?: string;
  /** Makes every Story Bible edit hang, as a Python process that has not answered would, so the busy state can be seen without a host. */
  holdEdits?: boolean;
  /** Which manuscript an import picks: a Word file (the default) or a Markdown one, which has the chapter heading level choice. */
  importPreview?: MockImportKind;
  /** Boots the update state (see `MockUpdateSeed`). */
  update?: MockUpdateSeed;
  /** How the next voice or model download behaves (see `MockAssetSeed`). */
  assets?: MockAssetSeed;
  /** `?mockAssetsList=`: the list of downloads never answers (`loading`) or fails to read (`fails`), so Models & downloads shows its loading rows or its error. */
  assetsList?: 'loading' | 'fails';
  /** `?mockLocalModel=none`: no local model for unknown speakers is installed, as in the app today; unset, the mock's stand-in is. */
  localModel?: 'none';
  /**
   * `?mockAssetsVerify=`: what Check the files answers. `damaged` and `absent` find the asset damaged or gone (and the list then says so),
   * `fails` refuses with the host's sentence, `silent` refuses with no words, `hangs` never answers. Unset, a check finds the files whole.
   */
  assetsVerify?: 'damaged' | 'absent' | 'fails' | 'silent' | 'hangs';
  /**
   * `?mockMove=`: how moving the downloads behaves. `copying` and `verifying` hold the move there (40 and 80 percent) until it is cancelled,
   * `fails` ends it in a failure sentence, `moved` boots with the downloads already moved and the old copy not yet answered for. Unset, a
   * move runs through its steps to the end. `cancel` makes the folder dialog answer as if the narrator closed it.
   */
  assetMove?: 'copying' | 'verifying' | 'fails' | 'moved' | 'cancel';
  /** `?mockAssetNames=long`: the Whisper model's name is a long one, to see a row hold its actions at 390 px. */
  assetNames?: 'long';
  /** `?mockHold=`: the reads named here never answer, so the page that makes them stays on its loading skeleton: the Production overview, the Story Bible's entries. */
  held?: readonly ('overview' | 'entities')[];
  /** `?mockHold=tracks:12s`: the track list and chapter-link reads answer this many ms late (`Infinity` for bare `tracks`: never), as a host busy at launch answers them (#4303). */
  heldTracksMs?: number;
  /** `?mockHold=overview:6s,pickups:3s` or `overview:fails`: these reads answer that long late, or fail, to see Production fill and its failures (#3749). */
  slowReads?: Readonly<Partial<Record<SlowRead, number | 'fails'>>>;
  /** `?mockOpenFolder=fail`: the file manager refuses to open the reports folder, so the dialog's failure toast with Retry can be seen. */
  openFolder?: 'fail';
  /** `?mockPlan=`: the read of the production plan (the Schedule's) never answers (`loading`) or fails (`fails`), so the Schedule shows its loading skeleton or its error. */
  planRead?: 'loading' | 'fails';
  /** `?mockChapters=`: the read of the manuscript's chapters never answers (`loading`) or fails (`fails`), so a page that reads them shows its loading skeleton or its error.
   * `reread-hangs` answers while the app is on `/` and never once it has moved to another page, so a link to a chapter the list lacks stays on the address gate's "Checking this link…". */
  chaptersRead?: 'loading' | 'fails' | 'reread-hangs';
  /** `?mockProfileRead=`: the read of the delivery profiles fails (`fails`), or the narrator's own profiles cannot be read, so the host judges by the default
   * and says why (`unreadable`, delivery_profiles.go): Master & QC says so and offers Retry. */
  profileRead?: 'fails' | 'unreadable';
  /** `?mockCuesRead=`: the read of the dialogue cues of the chapters a reader draws fails (`fails`), so Script says so and offers Retry. */
  cuesRead?: 'fails';
  /** The credit template library cannot be read, so the chapter list holds no credits either (creditschapters.go). */
  creditsRead?: 'fails';
  /**
   * `?mockBibleReads=`: the Story Bible's reads that fail. `entries` fails every read of the entries after the first. `suggestions` is a suggestions
   * file that cannot be read, which refuses everything the host does with that file (extraction/store).
   */
  bibleReads?: readonly MockBibleRead[];
  /** `?mockGuideSave=fails`: an entry's Save is refused a moment after it is pressed, so a failure can land once the narrator has moved on. */
  guideSave?: 'fails';
  /** `?mockSettings=`: how the settings file behaves (see `MockSettingsSeed`). */
  settings?: MockSettingsSeed;
  /** What `teleprompterDevices` reports; defaults to `WIRE_TELEPROMPTER_DEVICES`. An empty array exercises the picker's no-devices fallback. */
  teleprompterDevices?: TeleprompterDevice[];
  /** `?mockLevel=`: the RMS in dBFS of every input level the teleprompter mock sends, for a still meter. */
  teleprompterLevel?: number;
  /** `?mockRoomTone=`: the room tone in dBFS the host has kept for every microphone. */
  teleprompterRoomTone?: number;
  /** `?mockChapterRead=`: the read of one chapter's check state fails (`fails`), so Editing's and Proof's chapter views show their error and Retry. */
  chapterRead?: 'fails';
  /** `?mockReaperState=`: what `readAloudReaperState` answers for every chapter (see `MockReaperSeed`). */
  reaperState?: MockReaperSeed;
  /** `?mockReaperInput=`: what `teleprompterReaperInput` answers (see `MockReaperInputSeed`). */
  reaperInput?: MockReaperInputSeed;
  /** Which resume card state `teleprompterLocate` answers for every chapter (see `MockResumeSeed`). */
  resume?: MockResumeSeed;
  /** Boots with the manuscript's last narration chapter already removed from recording, so the "Removed from recording" list and its Restore can be seen without driving a removal. */
  removedChapter?: boolean;
  /** Chapter sync's consent at boot: `ask` has not been asked yet (the consent
   * dialog shows), `off` answered Not now, and `linked` is on and, once something subscribes, runs a sync that links the
   * confident chapters and sends the batch for the toast. `unsaved` is on, with REAPER holding unsaved edits and a Sync
   * activity row from a save in REAPER. `pickups` is on, with a pickup track beside the first chapter's track. `activity` is on, with Chapter 1 linked by sync and Chapter 2 by the narrator, and a Sync
   * activity list of three batches (the engine panel's activity state). Unset, sync is on and has run before with nothing new, so no dialog or
   * toast covers the other states. */
  chapterSync?: 'ask' | 'off' | 'linked' | 'unsaved' | 'pickups' | 'activity' | 'needs-you' | 'background';
  /** Background recording checks at boot (`src/studio/desktop/coverage_background.go`): `confirm` has two changed chapters and the
   * first-time notice unanswered, so the notice shows; `running` has a background check of the first chapter in progress (the
   * coverage mock holds it at 42%) with one more chapter waiting; `waiting` has two chapters waiting while REAPER records.
   * Unset, checks are on, answered, and nothing waits. */
  backgroundChecks?: 'confirm' | 'running' | 'waiting';
  /** Whether the mock project boots with a linked DAW project file. Defaults to true. */
  dawFileLinked?: boolean;
  /** Makes the next `linkDawFile()` call link a file outside the project folder (a separate DAW folder), with its note. */
  dawLinkOutside?: boolean;
  /**
   * Simulates a live REAPER heartbeat whose open project disagrees with the linked file: the
   * mock otherwise never grows a heartbeat, so `dawReachable`/`dawProjectMatches` stay false. Used by the engine
   * chip's "Wrong REAPER project open" state.
   */
  dawEngineMismatch?: boolean;
  /**
   * Simulates REAPER running with the project linked to the second recent project (Voltage and the Undercroft), so the project
   * picker shows its "REAPER is running with a project linked to" banner. Unset, the mock has no REAPER session.
   */
  dawRunningProject?: boolean;
  /**
   * Whether `dawCatalogList()`'s REAPER entry reports installed (docs/architecture/daw-integration.md).
   * Defaults to true; false shows the not-detected state and its "Get REAPER" button.
   */
  dawCatalogInstalled?: boolean;
  /** Seeds the confirmed chapter-track mapping, so a link's state (a
   * missing track, in particular) can be seen without going through Confirm in the UI first. */
  chapterTrackMappings?: TrackMapping[];
  /** Boots LineIdentityState already at this result, so "Link chapters" states can be seen without stepping through a run. */
  lineIdentity?: 'success' | 'conflict' | 'error';
  /** Boots PickupsState already at this result, so the pickup list's states can be seen without stepping through a run. */
  pickups?: 'import-success' | 'next-success' | 'export-success' | 'error';
  /** Boots RenderConfigState already at this result, so "Prepare chapter render" states can be seen without stepping through a run. */
  renderConfig?: 'success' | 'no-regions' | 'error';
  /** Boots CleanupToolsState already at this result, so the cleanup launcher's states can be seen without a launch. 'error' also makes every launch fail. */
  cleanupTools?: 'launched' | 'error';
  /** How a project-state check answers 'changed' (count 42, one more than the last
   * comparison's 41, the default), 'unchanged' (41), or 'error' (REAPER is not open from this app). */
  projectState?: 'changed' | 'unchanged' | 'error';
  /** Boots ChapterTagsPreview already at this result, so "Embed chapter tags" states can be seen without a real render. */
  chapterTags?: 'idle' | 'ready' | 'not-rendered';
  /** Makes chapterTagsEmbed always reject, to review the error state. */
  chapterTagsEmbedAlwaysErrors?: boolean;
  /** Makes chapterRegionsCreate always reject, to review "Create chapter regions…"'s error state. */
  regionsCreateAlwaysErrors?: boolean;
  /** Makes systemOpenLogFolder refuse with the Windows host's sentence (`?mockLogFolder=refused`), to see the refusal toast. */
  logFolderRefused?: boolean;
  /** Seeds the recording coverage mock (a refusal for every start, or stale chapters), see `CoverageSeed`. */
  coverage?: CoverageSeed;
  /** Seeds the stage recommendations mock (a chapter's recording evidence, a live confirmation, a dismissal), see `StagesSeed`. */
  stages?: StagesSeed;
  /** Seeds a chapter's chosen render, see `ProofingRenderSeed`. */
  proofingRender?: ProofingRenderSeed;
  /**
   * Boots without the offline dictionary (`missing`) or with one that fails its check (`damaged`), so a lookup answers with its first-use
   * gate. A download seed of `assets` boots without it too.
   */
  dictionary?: 'missing' | 'damaged';
  /** Seeds the findings store the review bindings answer from; defaults to `WIRE_FINDINGS` (an empty list is an empty queue). */
  findings?: Finding[];
  /** The findings' analyzer runs again right after the page first lists them, so a decision on what it showed is refused as stale. */
  findingsRerun?: boolean;
  /** What the Review page's REAPER does for Go to, Loop and Stop; connected when not given. */
  reaper?: MockReaper;
  /** Holds a started measurement part way through, so its real progress can be looked at, or breaks it. */
  measure?: MockMeasureSeed;
  /** Holds a started export part way through, so its real progress can be looked at. */
  renderExport?: MockExportSeed;
  /** Holds a started multi-platform package build part way through, so its per-profile progress can be looked at,
   * separately from `renderExport` (which would also hold the export job itself
   * mid-run, leaving no completed files to build packages from). */
  renderPackageMulti?: MockExportSeed;
  /** What Master & QC's export picker chooses: `many` is a 40-chapter book, `long` gives the files very long names (the approval
   * dialog's capped list); the five usual files otherwise. */
  renderExportPick?: 'many' | 'long';
  /** Holds a started diagnostics check part way through, or breaks it. */
  diagnostics?: MockDiagnosticsSeed;
  /** Seeds the editing-readiness check mock (a refusal, a held-running state, or seeded candidates), see `EditingSeed`. */
  editing?: EditingSeed;
  cleanupAction?: CleanupActionSeed;
  /** Seeds the preview-candidates mock (an outcome or seeded candidates), see `PreviewSeed`. */
  preview?: PreviewSeed;
  /** Seeds the production mock: a plan (deadline, contracted amount, milestones) and optionally a time log, see `ProductionSeed`. */
  production?: ProductionSeed;
  /** The project's Delivery limits, by key (`true_peak_dbtp_max: '-3'`), set as if saved in Settings. */
  deliveryLimits?: Record<string, string>;
  /**
   * `mixed` adds a buttonless Front Matter chapter (contentKind 'opening', a 3-digit word count) before the Alice
   * chapters and raises one chapter's word count to 5 digits, so the header alignment mock has a mix of 3-, 4- and
   * 5-digit counts and a row with no Read aloud button alongside rows that have one
   * plus four heading shapes - source capitals with a subtitle, no
   * subtitle, a long subtitle, a title already ending in a colon - for chapterName()/TitleSubtitle.
   * Off by default so every existing screenshot is unchanged.
   */
  mockManuscript?: 'mixed' | 'long';
  /** Boots with a custom delivery profile chosen for the project; ACX judges otherwise. */
  deliveryProfile?: MockDeliveryProfileSeed;
  /** Seeds the DAW capabilities mock (which DAW, reachability, per-capability toggles), see `DawMockSeed`. */
  daw?: DawMockSeed;
  /** How the mock DAW behaves once the app starts it (`?mockDaw=live|late|quiet|different|refuse|restart`; dawMock.ts). Unset: it answers shortly after the launch. */
  dawScript?: DawMockScript;
  /** The project's DAW choice and folder (`?mockDawChoice=`; dawChoiceMock.ts). */
  dawChoice?: DawChoiceMockSeed;
  /** How far the app is from talking to Audacity (`?mockAudacityLink=`; audacityLinkMock.ts). */
  audacityLink?: AudacityLinkMockSeed;
  /** Seeds the provider capabilities mock (platform, installed asset counts), see `ProvidersMockSeed`. */
  providers?: ProvidersMockSeed;
  /**
   * Boots the character bible with no approved references and no saved-project regions yet,
   * so its empty state can be seen. Unset boots with
   * `WIRE_CHARACTER_REGIONS` and `WIRE_CHARACTER_REFERENCES` (one changed-since-approval reference among them).
   */
  characterContinuity?: 'empty';
  /** Boots with voice samples saved (`?mockVoiceSamples=`), see `VoiceSamplesSeed`. Unset boots with none. */
  voiceSamples?: VoiceSamplesSeed;
  /** Seeds the mastering chain mock (whether a project is open, its stored choice), see `MasteringMockSeed`. */
  mastering?: MasteringMockSeed;
  /** `?mockZoom=`: the window's real zoom level at boot, as a fraction (1.25 is 125%).
   * Defaults to 1.0, a fresh window. */
  zoom?: number;
  /** Seeds the built-in recorder mock (engine, takes, a take recording, devices), see `RecordingMockSeed`. */
  recording?: RecordingMockSeed;
};

export const wireContext = (payload: string) => ({ boundary: 'host.binding', payload });

// The confirmed chapter-track mapping is keyed to one mock documentId, since the mock always has exactly one
// manuscript document loaded.
export const mockDocumentId = 'mock-document-1';

/** The host state more than one domain reads or writes, kept in one place so every domain sees the same values. */
export type MockState = {
  entities: GuideEntity[];
  chapters: ChapterWithOptionalLines[];
  paragraphs: ManuscriptParagraph[];
  /** One counter for every id the mock hands out (Story Bible entities, reader bookmarks, notes). */
  nextId: number;
  tracksDiscovery: TracksDiscovery;
  chapterTrackMappings: TrackMapping[];
  /** The manuscript document the links belong to: the host makes a new one (a new id) each time a manuscript is imported or replaced. */
  documentId: string;
  /** Tracks ChapterTrackCreate has added this session, for the next one's GUID and index. */
  createdTracks: number;
  /** A repair moved the `?mockNestedChapters=1` chapters out of the first chapter's folder. */
  chaptersUnnested: boolean;
  /** How many times TracksLive was read, so `liveTracks: 'failing'` answers the first read only. */
  liveTrackReads: number;
  /** The mock's TracksStamp `saved` token: a counter every mock change to the tracks, the links or the manuscript raises, as a changed file changes the host's stamp. */
  savedStamp: number;
  jobEndListeners: Set<(event: JobEnded) => void>;
  endJob: (event: JobEnded) => void;
  /** The Story Bible's dialogue cues. */
  dialogueCues: GuideDialogueCue[];
  /** The saved REAPER project's regions, for approving one as a voice reference. */
  regions: CharacterRegion[];
  /** Every approved (or previously approved) voice reference. */
  characterReferences: ApprovedCharacterReference[];
};

export function createMockState(initial: MockApiSeed): MockState {
  // One candidate auto-selects (like the Go host); several leave the choice to the narrator.
  const tracksCandidates = initial.tracksCandidates ?? [WIRE_TRACKS_PROJECT.path];
  // A job that ends tells whoever listens, after the call that started it has returned, the way the host does. The mock ends
  // only the Story Bible rebuild this way: its comparison run is driven by a timer the visual suite steps through, and a toast raised at
  // the end of one would land in every screenshot of the results.
  const jobEndListeners = new Set<(event: JobEnded) => void>();
  return {
    entities: wireClone(WIRE_ENTITIES),
    chapters: wireClone(initial.chapters ?? WIRE_CHAPTERS),
    paragraphs: wireClone(initial.paragraphs ?? WIRE_PARAGRAPHS),
    nextId: 1,
    tracksDiscovery: { candidates: tracksCandidates, selected: tracksCandidates.length === 1 ? tracksCandidates[0] : '' },
    // A seed built before links had an origin reads as the narrator's own link, as the host reads a v1 file.
    documentId: mockDocumentId,
    chapterTrackMappings: wireClone(initial.chapterTrackMappings ?? []).map((link) => ({ origin: 'manual', match: null, ...link })),
    createdTracks: 0,
    chaptersUnnested: false,
    liveTrackReads: 0,
    savedStamp: 0,
    jobEndListeners,
    endJob: (event) => void setTimeout(() => jobEndListeners.forEach((listener) => listener(event)), 0),
    dialogueCues: wireClone(WIRE_DIALOGUE_CUES),
    regions: initial.characterContinuity === 'empty' ? [] : wireClone(WIRE_CHARACTER_REGIONS),
    characterReferences: initial.characterContinuity === 'empty' ? [] : wireClone(WIRE_CHARACTER_REFERENCES),
  };
}
