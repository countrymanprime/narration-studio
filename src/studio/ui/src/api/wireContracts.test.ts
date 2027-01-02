import { SOLO_LEFT_SENTENCE } from './dawMock';
import { readdirSync, readFileSync } from 'node:fs';
import { DAW_CHOSEN_CHAIN } from './contracts/daw';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { DESKTOP_HOST_API_VERSION } from '../hostApi';
import { AUDACITY_LINK_MOCK_SEEDS, type AudacityLinkMockName, type AudacityLinkMockSeed } from './audacityLinkMock';
import { createMockApi } from './mockApi';
import type { ManuscriptChapterList } from './contracts/manuscript';
import {
  backedUpAnswer,
  backupRestoredAnswer,
  noBackupAnswer,
  DAW_ANSWERS,
  filePreviewAnswer,
  quietestOf,
  fileRevealAnswer,
  fxChainAddedAnswer,
  fxBypassAnswer,
  fxCompareAnswer,
  fxChooseAnswer,
  FX_CHOSEN,
  FX_COMPARE_PASS,
  fxSettingSetAnswer,
  fxSettingsReadAnswer,
  FX_RANGE_SETTINGS,
  fxChainRemovedAnswer,
  nothingToStackAnswer,
  rangeCutAnswer,
  rolledAnswer,
  takeSplitAnswer,
  rangeGainAnswer,
  repairClickAnswer,
  trimmedAnswer,
  takesStackedAnswer,
  takesUnstackedAnswer,
} from '../fixtures/daw';
import { notLastAnswer, undoneAnswer } from '../fixtures/dawUndo';
import { DAW_SETUPS } from '../fixtures/daw';
import { createMockDawClient } from '../ports/daw';
import { withFxRange } from '../components/editing/range/fx/fxFixtures';
import { createExtractionMock } from './extractionMock';
import type { JobEnded, ScopedSettingField } from './contracts/system';
import type { ProjectStateState } from './contracts/projectstate';
import type { EditCutRequest } from './contracts/editCuts';
import type { WordFxRequest } from './contracts/wordFx';
import type { ExportRequest } from './contracts/renderEncodeMaster';
import { WIRE_CHAPTERS, WIRE_FINDINGS, WIRE_ONE_WORD_MISREAD, WIRE_TAKE_REVIEW_FINDINGS, WIRE_TRACKS_PROJECT, WIRE_TRANSCRIPT } from './mockFixtures';
import { bookmarkSchema as spotBookmarkSchema, bookmarksSchema } from './schemas/bookmarks';
import { boothPunchSchema, boothVoiceAddedSchema, boothVoiceSchema, voiceTracksStateSchema } from './schemas/voiceTracks';
import { createVoiceTracksMock } from './voiceTracksMock';
import { voiceSampleAnswerSchema, voiceSamplesChangedSchema, voiceSamplesRemovedSchema, voiceSamplesSchema } from './schemas/voiceSamples';
import { VOICE_SAMPLE_SENTENCES, type VoiceSampleMarkRequest } from './contracts/voiceSamples';
import { passageMapSchema, passageMarkSchema } from './schemas/passageMap';
import { acceptedWordSchema, acceptedWordsChangeSchema, acceptedWordsSchema } from './schemas/editLog';
import { editCutSchema, editCutsChangeSchema, editCutsSchema } from './schemas/editCuts';
import {
  narratorsChangeSchema,
  narratorsSchema,
  replaceAnswerSchema,
  retakeAnswerSchema,
  retakePlanSchema,
  replaceFileAnswerSchema,
  replaceFilePeaksSchema,
  replacePlanSchema,
  replacementsChangeSchema,
  replacementsSchema,
} from './schemas/replace';
import { wordFxChangeSchema, wordFxListSchema, wordFxSchema } from './schemas/wordFx';
import type { EditStackRecordRequest } from './contracts/editStacks';
import { passageStackSchema, retryModeAnswerSchema, stackChangeSchema, stackListSchema } from './schemas/editStacks';
import { markSchema, markThreadDeletedSchema, markTypeSchema, marksSchema, marksTypesChangedSchema, threadMessageSchema } from './schemas/marks';
import { scriptPrepChapterSchema, scriptPrepSchema } from './schemas/scriptPrep';
import {
  extractionDecisionSchema,
  extractionImportPlanSchema,
  extractionImportPromptSchema,
  extractionImportResultSchema,
  extractionImportUndoneSchema,
  extractionScanJobSchema,
  extractionSourceSchema,
  extractionSourcesSchema,
  extractionSuggestionSchema,
  extractionSuggestionsSchema,
} from './schemas/extraction';
import { workspaceSnapResultSchema } from './schemas/workspaceSnap';
import { levelMatchApplyResultSchema, levelMatchPreviewResultSchema } from './schemas/cleanup';
import { editingSourceChoiceSchema } from './schemas/editing';
import { pronunciationCandidateSchema, pronunciationSourceSchema, pronunciationSourcesSchema } from './schemas/pronunciationSources';
import { takeEvidenceResultSchema, takeFigureSchema } from './schemas/takeEvidence';
import { pronunciationOnlineKeyStatusSchema, pronunciationOnlineResultSchema } from './schemas/pronunciationOnline';
import { MOCK_MEASURE_PATHS } from './measureMock';
import { judgeMock } from './coverageMock';
import { MOCK_REAPER_INPUT_SEEDS, MOCK_REAPER_SEEDS, mockLastReading } from './teleprompterMock';
import { deliveryQcEvidenceSchema, deliveryReportExportSchema, measureJobSchema, measurePickResultSchema } from './schemas/measure';
import { exportJobSchema, exportPlanSchema, multiPackageJobSchema, packageFolderResultSchema, packageJobSchema } from './schemas/renderEncodeMaster';
import { MOCK_EXPORT_ITEMS, MOCK_EXPORT_PATHS, createRenderEncodeMasterMock } from './renderEncodeMasterMock';
import { isIgnorable, mockChainDigest, mockChainName } from './masteringMock';
import { deliveryProfileSchema, deliveryProfilesStateSchema } from './schemas/deliveryProfiles';
import { MOCK_ACX, evaluateMockFile, mockCustomProfile } from './deliveryProfilesMock';
import { diagnosticsJobSchema } from './schemas/diagnostics';
import {
  chapterKindResultSchema,
  chapterSchema,
  chapterListSchema,
  chaptersSchema,
  fileSelectionSchema,
  notesSchema,
  paragraphIdsSchema,
  paragraphsSchema,
  readerStateSchema,
  manuscriptSearchResultSchema,
  workJobSchema,
} from './schemas/manuscript';
import { chapterSyncPreviewSchema, chapterSyncStateSchema } from './schemas/chapterSync';
import { assetCatalogSchema, assetFolderPickSchema, assetInstallJobSchema, assetMoveStateSchema, assetVerifyResultSchema } from './schemas/assets';
import { definitionSourceOf, definitionSourceSchema, settingsForScopeSchema } from './schemas/settings';
import { keymapOverridesSchema } from './schemas/keymap';
import {
  COVERAGE_EVALUATOR_REASONS,
  COVERAGE_REFUSAL_REASONS,
  coverageEnginesSchema,
  coverageGapReviewsSchema,
  coverageWorkerPlanSchema,
  coverageResultSchema,
  coverageStartResultSchema,
  coverageStateSchema,
} from './schemas/coverage';
import {
  workspaceAlignmentResultSchema,
  workspaceFXChainsResultSchema,
  workspacePeaksResultSchema,
  workspaceTakesResultSchema,
  workspaceUseTakeResultSchema,
  workspaceProjectFxResultSchema,
} from './schemas/workspace';
import { USE_TAKE_MESSAGES } from './workspaceTakesMock';
import { pinnedPreviewSchema, previewResultSchema } from './schemas/preview';
import { STAGE_REFUSAL_REASONS, STAGE_UNKNOWN_CAUSES, stageDecisionResultSchema, stageRecommendationsSchema } from './schemas/stages';
import { proofingChooseRenderResultSchema, proofingRenderSchema } from './schemas/proofingRender';
import {
  productionOverviewSchema,
  productionPlanSchema,
  productionReportExportSchema,
  reportsFolderResultSchema,
  productionReportPreviewSchema,
  productionStartResultSchema,
  productionStopResultSchema,
} from './schemas/production';
import { PRODUCTION_SCENARIOS } from './productionMock';
import { findingMarkerSchema, findingNavigationSchema, findingSchema, findingsPageSchema, findingsSummarySchema } from './schemas/findings';
import { tracksChangedSchema, tracksDiscoverySchema, tracksLiveSchema, tracksProjectSchema, tracksStampSchema } from './schemas/tracks';
import {
  chapterRegionPlanSchema,
  chapterRegionsCreatedSchema,
  chapterTrackLinksSchema,
  chapterTrackMappingSchema,
  chapterTrackMatchSchema,
  chapterTrackSetSchema,
  chapterCreateOptionsSchema,
  chapterTrackCreateSchema,
  chapterFoldersSchema,
  trackMappingSchema,
  trackSelectResultSchema,
} from './schemas/chapterTrackMap';
import { ttsInstallJobSchema } from './schemas/tts';
import { updateJobSchema, updateStatusSchema } from './schemas/update';
import { startResultSchema, whisperInstallJobSchema } from './schemas/whisper';
import {
  dawLaunchResultSchema,
  dawLinkResultSchema,
  projectDefaultLocationSchema,
  projectFolderSelectionSchema,
  projectSwitchResultSchema,
  recentProjectsSchema,
  runningDawProjectSchema,
} from './schemas/project';
import {
  creditsAnnouncementsSchema,
  creditsChangedSchema,
  creditsProjectValuesResultSchema,
  creditsRecordedLengthsSchema,
  creditsSetupStateSchema,
  creditsRenderResultSchema,
  creditsStatusesSchema,
  creditTemplateSchema,
  creditTemplatesSchema,
  retailSampleAnswerSchema,
} from './schemas/credits';
import { dawCatalogListSchema } from './schemas/dawCatalog';
import {
  guideCreatedSchema,
  guideDeletedSchema,
  guideDialogueCuesSchema,
  speakerAttributionSchema,
  guideEntitiesSchema,
  guideAliasRemoveResultSchema,
  guideMergeResultSchema,
  guidePreviewSchema,
  guideTypesChangedSchema,
  guideTypesSchema,
  guidePronunciationSchema,
} from './schemas/storyBible';
import { approvedCharacterReferencesSchema, characterRegionsSchema, characterReferenceSchema } from './schemas/character';
import {
  bootstrapSchema,
  diagnosticsPreviewSchema,
  projectAttachStateSchema,
  readySchema,
  saveDiagnosticsResultSchema,
  traceBatchResultSchema,
  windowZoomSchema,
} from './schemas/system';
import {
  readAloudReaperStateSchema,
  readAloudRecordingSchema,
  teleprompterReaperInputSchema,
  teleprompterDevicesResultSchema,
  teleprompterRoomToneSchema,
  teleprompterEventSchema,
  teleprompterFlagFindingsSchema,
  teleprompterReadingSchema,
  teleprompterLocateResultSchema,
  teleprompterResumeFollowSchema,
  teleprompterStartResultSchema,
  teleprompterStateSchema,
} from './schemas/teleprompter';
import {
  equivalenceAddedSchema,
  equivalenceRemovedSchema,
  equivalencesSchema,
  hintSuggestionsSchema,
  hintsSchema,
  lastCompletedSchema,
  transcriptStateSchema,
} from './schemas/transcript';
import { lineIdentityStartResultSchema, lineIdentityStateSchema } from './schemas/lineidentity';
import { pickupListSchema, pickupsImportResultSchema, pickupsOpenCountSchema, pickupsStartResultSchema, pickupsStateSchema } from './schemas/pickups';
import { renderConfigStartResultSchema, renderConfigStateSchema, renderConfigSuggestedFolderSchema } from './schemas/renderconfig';
import { cleanupToolsStartResultSchema, cleanupToolsStateSchema } from './schemas/cleanuptools';
import {
  dawBackupsFileSchema,
  dawCapabilitiesSchema,
  dawChoiceSchema,
  dawFxRangeCompareSchema,
  dawFxRangeChoiceSchema,
  dawFxRangeSettingsSchema,
  dawLastActionSchema,
  dawMetersSchema,
  dawMonitorLevelSchema,
  dawPunchPrerollSchema,
  dawPlaceSchema,
  dawPositionSchema,
  dawPreviewSchema,
  dawProjectEditedSchema,
  wordTimesSchema,
  chapterNewerTakeSchema,
  dawProjectStateSchema,
  dawGapPlacesSchema,
  dawResultSchema,
  dawTransportSchema,
  audacityLinkSchema,
} from './schemas/daw';
import { providerCapabilitiesSchema } from './schemas/providers';
import { chainNamesSchema, masteringProvidersSchema } from './schemas/mastering';
import { recorderDevicesResultSchema, recorderLevelSchema, recorderStateSchema } from './schemas/recording';
import { projectStateChangedSchema, projectStateStartResultSchema, projectStateStateSchema } from './schemas/projectstate';
import { chapterTagsEmbedResultSchema, chapterTagsPreviewSchema } from './schemas/chaptertags';
import { dictionaryLookupResultSchema } from './schemas/dictionary';
import { unknownKeys } from './schemas/strictness';
import { GOLDEN } from './contractGoldens';
import { parseWire, parseWireJson, type WireContext } from './wire/parseWire';
import { WireError } from './wire/WireError';
import type { DawPreviewPosition } from './contracts/daw';
import { creditsRows } from '../components/booth/readerModel';

// docs/architecture/wire-contracts.md: the fixtures are the contract. Every payload the Go host and the Python sidecars write to
// tests/fixtures/contracts/ is validated here by the same schemas the app runs, and so is every answer the mock client gives;
// both are also checked strictly, so a key the schema does not declare fails here even though the app itself would ignore it.
const GOLDEN_DIR = fileURLToPath(new URL('../../../../../tests/fixtures/contracts/', import.meta.url));
const ctx = (payload: string): WireContext => ({ boundary: 'contract.test', payload });

/** Validates `value`, and fails on any key the schema does not declare. */
function expectMatches(schema: z.ZodType, value: unknown, payload: string): void {
  parseWire(schema, value, ctx(payload));
  expect(unknownKeys(schema, value), `${payload} has keys its schema does not declare`).toEqual([]);
}

// One row per committed file, in contractGoldens/<feature area>.ts: which schema owns it. A new file with no row fails the first test below.

const readGolden = (file: string): unknown => JSON.parse(readFileSync(`${GOLDEN_DIR}${file}`, 'utf8'));

/** The manuscript's own chapters: the mock's chapter list also holds the credits (opening first, closing last), which these cases are not about. */
const ownChapters = async (api: { manuscriptChapters(): Promise<ManuscriptChapterList> }) =>
  (await api.manuscriptChapters()).chapters.filter((chapter) => !chapter.isCredits);

describe('golden payloads written by the Go host and the Python sidecars', () => {
  it('every committed file has a schema, and every schema row has a file', () => {
    const committed = readdirSync(GOLDEN_DIR)
      .filter((name) => name.endsWith('.json'))
      .sort();
    expect(committed).toEqual(Object.keys(GOLDEN).sort());
  });

  it.each(Object.entries(GOLDEN))('%s matches its schema and declares nothing the schema lacks', (file, schema) => {
    expectMatches(schema, readGolden(file), file);
  });

  it('the golden Bootstrap carries the API version this UI is built for', () => {
    expect(parseWire(bootstrapSchema, readGolden('bootstrap-manuscript.json'), ctx('bootstrap')).apiVersion).toBe(DESKTOP_HOST_API_VERSION);
  });

  it('the coverage reason lists are the ones the host declares', () => {
    const declared = z.object({ refusal: z.array(z.string()), evaluator: z.array(z.string()) }).parse(readGolden('coverage-reasons.json'));
    expect([...COVERAGE_REFUSAL_REASONS]).toEqual(declared.refusal);
    expect([...COVERAGE_EVALUATOR_REASONS]).toEqual(declared.evaluator);
  });

  it('the recording check worker plan: the golden parses, and the mock plans like the host', async () => {
    const parsed = parseWire(coverageWorkerPlanSchema, readGolden('coverage-worker-plan.json'), ctx('coverage worker plan'));
    expect(parsed.workers).toBeGreaterThanOrEqual(1);
    expect(() => parseWire(coverageWorkerPlanSchema, { ...parsed, extra: 1 }, ctx('coverage worker plan'))).toThrow();
    expect(() => parseWire(coverageWorkerPlanSchema, { ...parsed, limit: 'luck' }, ctx('coverage worker plan'))).toThrow();

    const api = createMockApi();
    const automatic = await api.coverageWorkerPlan({ model: 'small' });
    expectMatches(coverageWorkerPlanSchema, automatic, 'mock coverage worker plan');
    // The host's golden: small on 8 processors with 6000 MB free plans 4; the mock's 8 processors and 12 GB plan the same.
    expect([automatic.workers, automatic.threadsEach, automatic.limit]).toEqual([parsed.workers, parsed.threadsEach, parsed.limit]);
    expect((await api.coverageWorkerPlan({ model: 'large-v3' })).workers).toBe(2);
    expect((await api.coverageWorkerPlan({ model: 'small', workers: 3 })).workers).toBe(3);
  });

  it('the recording check engines: the golden parses, the mock answers the same engines and refuses the same unknown model', async () => {
    const golden = readGolden('coverage-engines.json');
    const parsed = parseWire(coverageEnginesSchema, golden, ctx('coverage engines'));
    expect(parsed.engines.map((engine) => engine.id)).toContain(parsed.default);
    expect(parsed.engines.every((engine) => engine.family === 'whisper')).toBe(true);
    expect(() => parseWire(coverageEnginesSchema, { ...parsed, extra: 1 }, ctx('coverage engines'))).toThrow();
    expect(() => parseWire(coverageEnginesSchema, { ...parsed, engines: [{ ...parsed.engines[0], family: 'moonshine' }] }, ctx('coverage engines'))).toThrow();
    expect(() => parseWire(coverageEnginesSchema, { ...parsed, engines: [{ ...parsed.engines[0], extra: 1 }] }, ctx('coverage engines'))).toThrow();

    const api = createMockApi();
    const mocked = await api.coverageEngines();
    expectMatches(coverageEnginesSchema, mocked, 'mock coverage engines');
    expect(mocked.engines.map((engine) => engine.id)).toContain(mocked.default);
    await expect(api.coverageStart('any-chapter', { model: 'moonshine-tiny' })).rejects.toThrow('not in the approved catalog');
    const chapters = await ownChapters(api);
    const chapter = chapters.find((item) => item.recordedFraction !== undefined);
    if (!chapter) throw new Error('the mock chapters carry a measured recordedFraction');
    expect((await api.coverageStart(chapter.id, { model: mocked.default })).status).toBe('started');
  });

  it('a recording check gap review: the goldens parse, the mock answers the same shapes and refuses what the host refuses', async () => {
    const note = parseWire(findingSchema, readGolden('coverage-gap-review-accepted.json'), ctx('accepted gap'));
    expect(note).toMatchObject({ analyzer: 'recording-check', category: 'pickup', confidence: null, review: { status: 'accepted' } });
    const reviews = parseWire(coverageGapReviewsSchema, readGolden('coverage-gap-review-reviews.json'), ctx('gap reviews'));
    expect(Object.values(reviews)).toEqual(['accepted']);
    expect(() => parseWire(coverageGapReviewsSchema, { a: 'dismissed' }, ctx('gap reviews'))).toThrow();
    expect(() => parseWire(coverageGapReviewsSchema, { a: 1 }, ctx('gap reviews'))).toThrow();

    const measured = (await ownChapters(createMockApi())).find((chapter) => chapter.recordedFraction !== undefined);
    if (!measured) throw new Error('the mock chapters carry a measured recordedFraction');
    const chapterId = measured.id;
    const api = createMockApi({}, { coverage: { pickups: [chapterId] } });
    const checked = await api.coverageResult(chapterId);
    const gaps = checked.result?.gaps ?? [];
    expect(checked.state).toBe('current');
    expect(gaps.length).toBeGreaterThan(1);
    const [first, second] = gaps;
    if (!first || !second) throw new Error('the mock check has two gaps');
    expect(await api.coverageGapReviews(chapterId)).toEqual({});

    const before = (await api.findingsSummary()).total;
    const accepted = await api.coverageGapAccept(chapterId, first.id);
    expectMatches(findingSchema, accepted, 'mock accepted gap');
    // The mock's first gap is a line said twice: a duplicate read (an edit), as the host files it (issue #2251 item 30).
    expect(first.repeatOf).toBeDefined();
    expect(accepted).toMatchObject({ category: 'duplicate_read', confidence: null, review: { status: 'accepted' }, evidence: { repeat_of: first.repeatOf } });
    expect((await api.findingsSummary()).total).toBe(before + 1);
    expect(await api.coverageGapAccept(chapterId, first.id)).toEqual(accepted);
    expect((await api.findingsSummary()).total).toBe(before + 1);

    await api.coverageGapIgnore(chapterId, second.id);
    expect((await api.findingsSummary()).total).toBe(before + 1);
    // Any other gap stays a pickup.
    const fresh = createMockApi({}, { coverage: { pickups: [chapterId] } });
    expect(second.repeatOf).toBeUndefined();
    expect(await fresh.coverageGapAccept(chapterId, second.id)).toMatchObject({ category: 'pickup' });
    const read = await api.coverageGapReviews(chapterId);
    expectMatches(coverageGapReviewsSchema, read, 'mock gap reviews');
    expect(read).toEqual({ [first.id]: 'accepted', [second.id]: 'ignored' });

    await expect(api.coverageGapAccept(chapterId, 'missing:nope:1')).rejects.toThrow('not in this chapter');
    await expect(api.coverageGapIgnore(chapterId, '../../x')).rejects.toThrow('not in this chapter');
    await expect(api.coverageGapAccept(chapterId, second.id)).rejects.toThrow('stays ignored');
    await expect(api.coverageGapIgnore(chapterId, first.id)).rejects.toThrow('already a note');
    await expect(api.coverageGapAccept('never-checked', first.id)).rejects.toThrow('out of date or was never run');

    // A new check is a new evidence key: the old reviews no longer match, the accepted note stays a note.
    expect((await api.coverageStart(chapterId)).status).toBe('started');
    await vi.waitFor(async () => expect((await api.coverageState()).phase).toBe('complete'), { timeout: 5000 });
    expect(await api.coverageGapReviews(chapterId)).toEqual({});
    expect((await api.findingsSummary()).total).toBe(before + 1);
  });

  it('a coverage region keeps its bounds, and a missing bound reads as absent', () => {
    const current = parseWire(coverageResultSchema, readGolden('coverage-result-current.json'), ctx('coverage result'));
    const [tail] = current.result?.regions ?? [];
    expect(tail.before).toEqual({ itemIndex: 1, itemGuid: '{ITEM-B}', sourceTime: 0.3 });
    expect(tail.after).toBeUndefined();
    // A result stored before the sidecar reported bounds has neither key.
    const golden = z
      .looseObject({ result: z.looseObject({ regions: z.array(z.record(z.string(), z.unknown())) }) })
      .parse(readGolden('coverage-result-current.json'));
    const regions = golden.result.regions.map(({ before: _before, after: _after, ...rest }) => rest);
    const older = { ...golden, result: { ...golden.result, regions } };
    const [oldTail] = parseWire(coverageResultSchema, older, ctx('coverage result')).result?.regions ?? [];
    expect([oldTail.before, oldTail.after]).toEqual([undefined, undefined]);
  });

  it('a coverage report carries the gap taxonomy; a result stored before it reads as no gaps', () => {
    for (const name of ['coverage-result-current.json', 'coverage-result-stale.json', 'coverage-result-cascade.json']) {
      const report = parseWire(coverageResultSchema, readGolden(name), ctx('coverage result')).result;
      expect(report?.gaps).toEqual([]);
      expect(report?.unfinished).toEqual({ start: 0, end: 0 });
    }
    const golden = z.looseObject({ result: z.looseObject({}) }).parse(readGolden('coverage-result-current.json'));
    const older = Object.fromEntries(Object.entries(golden.result).filter(([key]) => key !== 'gaps' && key !== 'unfinished'));
    const parsed = parseWire(coverageResultSchema, { ...golden, result: older }, ctx('coverage result'));
    expect([parsed.result?.gaps, parsed.result?.unfinished]).toEqual([[], { start: 0, end: 0 }]);
  });

  it('an extra gap that says the chapter text again names what it repeats; any other gap has no repeatOf', () => {
    const [gap] = parseWire(coverageResultSchema, readGolden('coverage-result-repeat.json'), ctx('coverage result')).result?.gaps ?? [];
    expect(gap).toMatchObject({ kind: 'extra', text: 'sorry beginning to get', repeatOf: 'beginning to get' });
  });

  it('a gap has a known kind and a confidence that is null or comes with its reason', () => {
    const golden = z.looseObject({ result: z.looseObject({}) }).parse(readGolden('coverage-result-current.json'));
    const gap = {
      id: 'missing:p-1:0',
      kind: 'missing',
      paragraphIds: ['p-1'],
      tokenCount: 2,
      firstWord: 'a',
      lastWord: 'b',
      confidence: null,
      confReason: 'no_word_scores',
    };
    const withGap = (change: Record<string, unknown>) => ({ ...golden, result: { ...golden.result, gaps: [{ ...gap, ...change }] } });
    expect(parseWire(coverageResultSchema, withGap({}), ctx('coverage result')).result?.gaps[0].confidence).toBeNull();
    expect(() => parseWire(coverageResultSchema, withGap({ kind: 'bogus' }), ctx('coverage result'))).toThrow();
    expect(() => parseWire(coverageResultSchema, withGap({ confidence: 0.9, confReason: undefined }), ctx('coverage result'))).toThrow();
  });

  it("a coverage result carries the host's judgement, and the mock judges its reports by the same rule", () => {
    for (const name of ['coverage-result-current.json', 'coverage-result-stale.json']) {
      const golden = parseWire(coverageResultSchema, readGolden(name), ctx('coverage result'));
      expect(golden.judgement).toBeDefined();
      expect(golden.result && judgeMock(golden.result, golden.judgement?.thresholds)).toEqual(golden.judgement);
    }
    for (const name of ['coverage-result-never.json', 'coverage-result-unmapped.json']) {
      expect(parseWire(coverageResultSchema, readGolden(name), ctx('coverage result')).judgement).toBeUndefined();
    }
  });

  it('the mock last reading passes the reading schema, and a read past the last word does not', () => {
    expectMatches(teleprompterReadingSchema, mockLastReading('c-0001', 812, 900), 'mock teleprompter reading');
    const golden = z.looseObject({}).parse(readGolden('teleprompter-reading.json'));
    expect(() => parseWire(teleprompterReadingSchema, { ...golden, read: 5, tokens: 4 }, ctx('teleprompter reading'))).toThrow();
  });

  it('the mock meter sends a level, refuses while reading and ends with meter_stopped, all passing the event schema', async () => {
    const api = createMockApi({}, { teleprompterLevel: -18 });
    const events: unknown[] = [];
    api.subscribeTeleprompterEvent((event) => events.push(event));
    await api.teleprompterMeterStart('Microphone Array (Realtek(R) Audio)');
    await api.teleprompterMeterStop();
    expect(events).toEqual([
      { type: 'level', peak: -9, rms: -18 },
      { type: 'meter_stopped', error: null },
    ]);
    events.forEach((event) => expectMatches(teleprompterEventSchema, event, 'mock meter event'));
  });

  it('the mock pauses only a running session, and its paused state passes the state schema', async () => {
    const api = createMockApi({}, { teleprompter: 'listening' });
    const states: unknown[] = [];
    api.subscribeTeleprompterState((state) => states.push(state));
    await api.teleprompterState();
    await api.teleprompterPause(true);
    expect(await api.teleprompterState()).toMatchObject({ phase: 'running', paused: true, message: 'Paused.' });
    await api.teleprompterPause(false);
    expect(await api.teleprompterState()).toMatchObject({ phase: 'running', paused: false });
    states.forEach((state) => expectMatches(teleprompterStateSchema, state, 'mock paused state'));
    await api.teleprompterStop();
    await expect(api.teleprompterPause(true)).rejects.toThrow('no teleprompter session is running');
  });

  it("every mock REAPER state passes the schema and says what the host's golden says for the same case", async () => {
    const golden = z.record(z.string(), readAloudReaperStateSchema).parse(readGolden('read-aloud-reaper-states.json'));
    for (const seed of MOCK_REAPER_SEEDS) {
      const api = createMockApi({}, { reaperState: seed });
      const [chapter] = await ownChapters(api);
      const state = await api.readAloudReaperState(chapter.id);
      expectMatches(readAloudReaperStateSchema, state, `mock reaper state ${seed}`);
      // "unavailable" is the mock's own standalone case; the host's golden has no record for it.
      if (seed !== 'unavailable') expect([state.status, state.reason]).toEqual([golden[seed].status, golden[seed].reason]);
    }
  });

  it("every mock record start and record stop passes the schema and agrees with the host's golden for the same REAPER state", async () => {
    const golden = z.record(z.string(), readAloudRecordingSchema).parse(readGolden('read-aloud-recordings.json'));
    for (const seed of MOCK_REAPER_SEEDS) {
      // Record is switched on in the mock DAW, so the seed alone decides what the host would answer.
      const api = createMockApi({}, { reaperState: seed, daw: {} });
      const [chapter] = await ownChapters(api);
      const started = await api.readAloudRecordStart(chapter.id);
      const stopped = await api.readAloudRecordStop();
      expectMatches(readAloudRecordingSchema, started, `mock record start ${seed}`);
      expectMatches(readAloudRecordingSchema, stopped, `mock record stop ${seed}`);
      // "unavailable" is the mock's own standalone case, which the read-aloud-reaper-states check above skips too.
      if (seed === 'unavailable') continue;
      expect([started.outcome, started.reason]).toEqual([golden[`${seed}.start`].outcome, golden[`${seed}.start`].reason]);
      expect([stopped.outcome, stopped.reason]).toEqual([golden[`${seed}.stop`].outcome, golden[`${seed}.stop`].reason]);
    }
  });

  it('the mock answers a stop of a take started in the DAW in the schema, as a stop of its own take (#5052)', async () => {
    const api = createMockApi({}, { daw: {} });
    const [chapter] = await ownChapters(api);
    await api.readAloudRecordStart(chapter.id);
    const stopped = await api.readAloudRecordStopDawTake();
    expectMatches(readAloudRecordingSchema, stopped, 'mock stop of a DAW take');
    expect(stopped).toMatchObject({ outcome: 'stopped' });
  });

  it("the host's built-in recorder answers pass the schema, and the mock answers a start, a stop and each refusal alike", async () => {
    const golden = z.record(z.string(), readAloudRecordingSchema).parse(readGolden('read-aloud-recordings-builtin.json'));
    Object.entries(golden).forEach(([name, result]) => expectMatches(readAloudRecordingSchema, result, `host built-in record ${name}`));

    const api = createMockApi({}, { daw: { daw: 'Built-in' }, recording: { engine: 'builtin' } });
    const started = await api.readAloudRecordStart('chapter-1');
    expectMatches(readAloudRecordingSchema, started, 'mock built-in record start');
    expect(started).toEqual(golden.start);
    expect(await api.readAloudRecordStop()).toEqual(golden.stop);
    const idle = await api.readAloudRecordStop();
    expectMatches(readAloudRecordingSchema, idle, 'mock built-in record stop with no take');
    expect(idle).toEqual(golden['stop with no take']);
  });

  it("the host's record starts at a punch all pass the schema, and the mock answers a start, a bad time and no link alike", async () => {
    const golden = z.record(z.string(), readAloudRecordingSchema).parse(readGolden('readaloud-record-start-at.json'));
    Object.entries(golden).forEach(([name, result]) => expectMatches(readAloudRecordingSchema, result, `host record start at ${name}`));

    const api = createMockApi({}, { daw: {} });
    const [chapter] = await ownChapters(api);
    const started = await api.readAloudRecordStartAt(chapter.id, 30);
    expectMatches(readAloudRecordingSchema, started, 'mock record start at');
    expect([started.outcome, started.message, started.position]).toEqual([golden.started.outcome, golden.started.message, golden.started.position]);
    for (const at of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(await api.readAloudRecordStartAt(chapter.id, at)).toEqual(golden.bad_time);
    }
    const unlinked = await createMockApi({}, { reaperState: 'no_link', daw: {} }).readAloudRecordStartAt(chapter.id, 30);
    expect([unlinked.outcome, unlinked.reason]).toEqual([golden.no_link.outcome, golden.no_link.reason]);
  });

  it('answers a start from the end in the recording shape', async () => {
    const api = createMockApi({}, { daw: {} });
    const [chapter] = await ownChapters(api);
    const started = await api.readAloudRecordStartAtEnd(chapter.id);
    expectMatches(readAloudRecordingSchema, started, 'mock record start at the end');
    expect(started.outcome).toBe('started');
  });

  it("every mock REAPER input answer passes the schema, preselects only a listed microphone, and matches the host's golden", async () => {
    const golden = z.record(z.string(), teleprompterReaperInputSchema).parse(readGolden('teleprompter-reaper-inputs.json'));
    for (const seed of MOCK_REAPER_INPUT_SEEDS) {
      const api = createMockApi({}, { reaperInput: seed });
      const input = await api.teleprompterReaperInput('');
      expectMatches(teleprompterReaperInputSchema, input, `mock reaper input ${seed}`);
      expect([input.status, input.reason]).toEqual([golden[seed].status, golden[seed].reason]);
      const listed = (await api.teleprompterDevices()).devices.map((device) => device.name);
      if (input.device !== undefined) expect(listed).toContain(input.device);
    }
    expect(() => parseWire(teleprompterReaperInputSchema, { status: 'no_match', device: 'X', message: '', candidates: [] }, ctx('reaper input'))).toThrow();
  });

  it('the stage cause and refusal lists are the ones the host declares', () => {
    expect([...STAGE_UNKNOWN_CAUSES]).toEqual(z.array(z.string()).parse(readGolden('stages-causes.json')));
    expect([...STAGE_REFUSAL_REASONS]).toEqual(z.array(z.string()).parse(readGolden('stages-refusal-reasons.json')));
  });

  it('recordedFraction is only on the chapter the coverage measured', () => {
    const chapters = parseWire(chaptersSchema, readGolden('manuscript-chapters-measured.json'), ctx('chapters'));
    expect(chapters.map((chapter) => chapter.recordedFraction)).toEqual([0.75, ...chapters.slice(1).map(() => undefined)]);
    const unmeasured = parseWire(chaptersSchema, readGolden('manuscript-chapters.json'), ctx('chapters'));
    expect(unmeasured.every((chapter) => chapter.recordedFraction === undefined)).toBe(true);
  });

  it('the chapter list answer names the project it was read from (#4040)', () => {
    const answer = readGolden('manuscript-chapters-answer.json');
    expectMatches(chapterListSchema, answer, 'chapter list answer');
    const list = parseWire(chapterListSchema, answer, ctx('chapters'));
    expect(list.project).toBe('C:/Projects/Alice');
    expect(list.chapters.length).toBeGreaterThan(0);
  });

  it('the mock chapter list names the folder its bootstrap names', async () => {
    const api = createMockApi();
    const list = await api.manuscriptChapters();
    expectMatches(chapterListSchema, list, 'mock chapter list');
    expect(list.project).toBe((await api.bootstrap()).projectFolder);
  });

  it('the credits are chapters of the list: opening first, closing last, marked isCredits', () => {
    const chapters = parseWire(chaptersSchema, readGolden('manuscript-chapters-with-credits.json'), ctx('chapters'));
    expect(chapters.map((chapter) => chapter.id)).toEqual(['credits-opening', ...chapters.slice(1, -1).map((chapter) => chapter.id), 'credits-closing']);
    expect(chapters.filter((chapter) => chapter.isCredits).map((chapter) => chapter.id)).toEqual(['credits-opening', 'credits-closing']);
  });

  it('recordedSeconds is only on a chapter with a linked track, and the others say why', () => {
    const chapters = parseWire(chaptersSchema, readGolden('manuscript-chapters-recorded.json'), ctx('chapters'));
    expect(chapters.map((chapter) => chapter.recordedSeconds)).toEqual([2520.5, ...chapters.slice(1).map(() => undefined)]);
    expect(chapters.map((chapter) => chapter.recordedUnavailable)).toEqual([undefined, 'unlinked', ...chapters.slice(2).map(() => undefined)]);
  });

  it('recordedThrough is only on the chapter the recording reaches, and the board passes it through', () => {
    const chapters = parseWire(chaptersSchema, readGolden('manuscript-chapters-recorded-through.json'), ctx('chapters'));
    expect(chapters[0]?.recordedThrough).toEqual({
      paragraphId: 'p-000002',
      paragraph: 2,
      word: 3,
      percent: 62,
      complete: false,
      source: 'booth',
      confident: true,
    });
    expect(chapters.slice(1).every((chapter) => chapter.recordedThrough === undefined)).toBe(true);
    expect(() =>
      parseWire(chaptersSchema, [{ ...chapters[0], recordedThrough: { ...chapters[0]?.recordedThrough, percent: 140 } }], ctx('chapters')),
    ).toThrow();
    // The paragraph number is a 1-based place, never 0.
    expect(() =>
      parseWire(chaptersSchema, [{ ...chapters[0], recordedThrough: { ...chapters[0]?.recordedThrough, paragraph: 0 } }], ctx('chapters')),
    ).toThrow();
  });

  it('the golden completed run keeps its rows and marker states through the schema', () => {
    const state = parseWire(transcriptStateSchema, readGolden('transcript-success.json'), ctx('transcript'));
    expect(state.rows.map((row) => row.markerState)).toEqual(['pending', 'existing']);
    expect(state.runId).toBe('1789000000000000');
  });

  // The Keymap.overrides row carries a JSON document as its
  // text value; parseWireJson and keymapOverridesSchema are the one way to read it (never a bare JSON.parse).
  it('the golden Keymap.overrides default has no bindings yet, read with parseWireJson and its own schema', () => {
    const settings = parseWire(settingsForScopeSchema, readGolden('settings-global.json'), ctx('settings global'));
    const overrides = settings.Keymap?.find((field) => field.key === 'overrides');
    expect(overrides?.kind).toBe('text');
    const document = parseWireJson(keymapOverridesSchema, overrides?.effectiveValue ?? '', ctx('keymap overrides'));
    expect(document).toEqual({ version: 1, bindings: {} });
  });
});

describe('Script.definition_source in the settings answer (SN-M93)', () => {
  it('the golden settings offer web, local and api, read as web unset and as the stored choice once saved', () => {
    const unset = parseWire(settingsForScopeSchema, readGolden('settings-definition-source.json'), ctx('settings definition source'));
    const field = unset.Script?.find((item) => item.key === 'definition_source');
    expect(field?.choices).toEqual(definitionSourceSchema.options);
    expect(field?.isSet).toBe(false);
    expect(definitionSourceOf(unset)).toBe('web');
    const local = parseWire(settingsForScopeSchema, readGolden('settings-definition-source-local.json'), ctx('settings definition source local'));
    expect(definitionSourceOf(local)).toBe('local');
    expect(definitionSourceOf(parseWire(settingsForScopeSchema, readGolden('settings-global.json'), ctx('settings global')))).toBe('web');
  });

  it('a value this build does not know, or an older host without the field, reads as web', () => {
    const field = {
      key: 'definition_source',
      label: 'Show definitions from',
      kind: 'choice' as const,
      choices: ['web'],
      value: 'x',
      isSet: true,
      effectiveValue: 'thesaurus',
      effectiveSource: 'global',
    };
    expect(definitionSourceOf({ Script: [field] })).toBe('web');
    expect(definitionSourceOf({})).toBe('web');
  });

  it('the mock answers the field through the same schema, and a save shows in the next read', async () => {
    const api = createMockApi();
    const before = parseWire(settingsForScopeSchema, await api.settingsForScope('global'), ctx('mock settings'));
    expect(definitionSourceOf(before)).toBe('web');
    await api.saveSettings('Script', 'global', { definition_source: 'api' });
    expect(definitionSourceOf(parseWire(settingsForScopeSchema, await api.settingsForScope('global'), ctx('mock settings')))).toBe('api');
  });
});

describe('Editing.fx_cap_pct in the settings answer (SN-E106)', () => {
  const capField = (settings: Record<string, ScopedSettingField[]>) => settings.Editing?.find((item) => item.key === 'fx_cap_pct');

  it('the golden settings offer a whole percent from 1 to 100 that reads as 10 unset and as the stored cap once saved', () => {
    const unset = capField(parseWire(settingsForScopeSchema, readGolden('settings-fx-cap.json'), ctx('settings fx cap')));
    expect(unset).toMatchObject({ kind: 'number', isSet: false, effectiveValue: '10', number: { min: 1, max: 100, step: 1, unit: '%' } });
    const set = capField(parseWire(settingsForScopeSchema, readGolden('settings-fx-cap-set.json'), ctx('settings fx cap set')));
    expect(set).toMatchObject({ isSet: true, value: '25', effectiveValue: '25', effectiveSource: 'project' });
    expect(capField(parseWire(settingsForScopeSchema, readGolden('settings-project.json'), ctx('settings project')))?.effectiveValue).toBe('10');
  });

  it('the mock answers the field through the same schema, and a project save shows in the next read', async () => {
    const api = createMockApi();
    const before = parseWire(settingsForScopeSchema, await api.settingsForScope('project'), ctx('mock settings'));
    expect(capField(before)).toMatchObject({ effectiveValue: '10', number: { min: 1, max: 100, step: 1 } });
    await api.saveSettings('Editing', 'project', { fx_cap_pct: '30' });
    expect(capField(parseWire(settingsForScopeSchema, await api.settingsForScope('project'), ctx('mock settings')))?.effectiveValue).toBe('30');
  });
});

describe('Booth.words_per_page in the settings answer', () => {
  const pageField = (settings: Record<string, ScopedSettingField[]>) => settings.Booth?.find((item) => item.key === 'words_per_page');

  it('the golden settings offer a whole number of words from 50 to 1000 that reads as 250 unset and as the stored figure once saved', () => {
    const unset = pageField(parseWire(settingsForScopeSchema, readGolden('settings-words-per-page.json'), ctx('settings words per page')));
    expect(unset).toMatchObject({ kind: 'number', isSet: false, effectiveValue: '250', number: { min: 50, max: 1000, step: 1, unit: 'words' } });
    const set = pageField(parseWire(settingsForScopeSchema, readGolden('settings-words-per-page-set.json'), ctx('settings words per page set')));
    expect(set).toMatchObject({ isSet: true, value: '300', effectiveValue: '300', effectiveSource: 'project' });
    expect(pageField(parseWire(settingsForScopeSchema, readGolden('settings-project.json'), ctx('settings project')))?.effectiveValue).toBe('250');
  });

  it('the mock answers the field through the same schema, and a project save shows in the next read', async () => {
    const api = createMockApi();
    const before = parseWire(settingsForScopeSchema, await api.settingsForScope('project'), ctx('mock settings'));
    expect(pageField(before)).toMatchObject({ effectiveValue: '250', number: { min: 50, max: 1000, step: 1 } });
    await api.saveSettings('Booth', 'project', { words_per_page: '300' });
    expect(pageField(parseWire(settingsForScopeSchema, await api.settingsForScope('project'), ctx('mock settings')))?.effectiveValue).toBe('300');
  });
});

describe('answers of the mock client (it must pass the schemas the real host answers are held to)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ready and the default bootstrap', async () => {
    const api = createMockApi();
    expectMatches(readySchema, await api.ready(), 'mock ready');
    expectMatches(bootstrapSchema, await api.bootstrap(), 'mock bootstrap');
  });

  it.each([
    ['a project with no manuscript', { noManuscript: true }],
    ['a project offering a manuscript file', { manuscriptCandidate: { path: 'C:/Projects/Alice/manuscript.docx', name: 'manuscript.docx' } }],
    ['a standalone launch with no project', { projectFolder: '' }],
  ])('bootstrap for %s', async (_name, initial) => {
    expectMatches(bootstrapSchema, await createMockApi({}, initial).bootstrap(), 'mock bootstrap');
  });

  it('the fixture transcript state', () => {
    expectMatches(transcriptStateSchema, WIRE_TRANSCRIPT, 'WIRE_TRANSCRIPT');
  });

  it('the transcript state through a whole comparison run, including marker export', async () => {
    vi.useFakeTimers();
    const api = createMockApi();
    const seen: unknown[] = [];
    api.subscribeTranscript((state) => seen.push(structuredClone(state)));
    await expect(api.transcriptStart({ model: 'small', chunk: '60', workers: '1', hints: '' })).resolves.toEqual({ status: 'started' });
    await vi.advanceTimersByTimeAsync(60_000);
    await api.transcriptExportMarkers();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(seen.length).toBeGreaterThan(3);
    for (const state of seen) expectMatches(transcriptStateSchema, state, 'mock transcript state');
    expect(new Set(seen.map((state) => (state as { phase: string }).phase)).size).toBeGreaterThan(2);
  });

  it('the teleprompter state and events through a session, from idle to stopped', async () => {
    vi.useFakeTimers();
    const api = createMockApi();
    const events: unknown[] = [];
    const states: unknown[] = [];
    api.subscribeTeleprompterEvent((event) => events.push(event));
    api.subscribeTeleprompterState((state) => states.push(state));
    expectMatches(teleprompterStateSchema, await api.teleprompterState(), 'mock teleprompter idle');
    const chapter = (await ownChapters(api))[0];
    await api.teleprompterStart({ chapter: chapter?.id ?? '', device: 'Microphone' });
    await vi.advanceTimersByTimeAsync(120_000);
    await api.teleprompterStop();
    expect(new Set(events.map((event) => (event as { type: string }).type))).toEqual(new Set(['script', 'level', 'partial', 'position', 'flag']));
    for (const event of events) expectMatches(teleprompterEventSchema, event, 'mock teleprompter event');
    for (const state of states) expectMatches(teleprompterStateSchema, state, 'mock teleprompter state');
  });

  it.each(['listening', 'waiting', 'done'] as const)('a teleprompter session the host kept running (%s)', async (seed) => {
    const api = createMockApi({}, { teleprompter: seed });
    const state = await api.teleprompterState();
    expect(state.position?.status).toBe(seed);
    expectMatches(teleprompterStateSchema, state, `mock teleprompter ${seed}`);
  });

  it('a teleprompter session the host kept running with suspected flags raised (flagged)', async () => {
    const api = createMockApi({}, { teleprompter: 'flagged' });
    const events: unknown[] = [];
    api.subscribeTeleprompterEvent((event) => events.push(event));
    const state = await api.teleprompterState();
    expectMatches(teleprompterStateSchema, state, 'mock teleprompter flagged');
    expect(state.position?.status).toBe('listening');
    await vi.waitFor(() => expect(events.length).toBeGreaterThan(0));
    for (const event of events) expectMatches(teleprompterEventSchema, event, 'mock teleprompter seeded flag');
    expect(new Set(events.map((event) => (event as { kind: string }).kind))).toEqual(new Set(['misread', 'skipped', 'restart', 'extra']));
  });

  it('a teleprompter session whose suspected flags the confirmation pass has judged (checked)', async () => {
    const api = createMockApi({}, { teleprompter: 'checked' });
    const events: { type: string; id?: number; state?: string }[] = [];
    api.subscribeTeleprompterEvent((event) => events.push(event));
    expectMatches(teleprompterStateSchema, await api.teleprompterState(), 'mock teleprompter checked');
    await vi.waitFor(() => expect(events.some((event) => event.type === 'flag_check')).toBe(true));
    for (const event of events) expectMatches(teleprompterEventSchema, event, 'mock teleprompter checked event');
    const flagIds = new Set(events.filter((event) => event.type === 'flag').map((event) => event.id));
    const verdicts = events.filter((event) => event.type === 'flag_check');
    expect(verdicts.map((event) => event.state)).toEqual(['confirmed', 'cleared']);
    for (const verdict of verdicts) expect(flagIds.has(verdict.id)).toBe(true);
  });

  it('the teleprompter device list', async () => {
    const api = createMockApi();
    expectMatches(teleprompterDevicesResultSchema, await api.teleprompterDevices(), 'mock teleprompter devices');
    const empty = createMockApi({}, { teleprompterDevices: [] });
    expectMatches(teleprompterDevicesResultSchema, await empty.teleprompterDevices(), 'mock teleprompter devices, none found');
  });

  it('the kept room tone', async () => {
    expectMatches(teleprompterRoomToneSchema, await createMockApi().teleprompterRoomTone('USB Mic'), 'mock room tone, none kept');
    const kept = await createMockApi({}, { teleprompterRoomTone: -58.6 }).teleprompterRoomTone('USB Mic');
    expectMatches(teleprompterRoomToneSchema, kept, 'mock room tone, kept');
    expect(kept.db).toBe(-58.6);
  });

  it('teleprompterSeek moves a running session to the requested word, reported as a restart jump', async () => {
    const api = createMockApi();
    const events: unknown[] = [];
    api.subscribeTeleprompterEvent((event) => events.push(event));
    const chapter = (await ownChapters(api))[0];
    await api.teleprompterStart({ chapter: chapter?.id ?? '', device: 'Microphone' });

    await api.teleprompterSeek(3);

    const seek = events.at(-1);
    expectMatches(teleprompterEventSchema, seek, 'mock teleprompter seek event');
    expect(seek).toMatchObject({ type: 'position', read: 3, committed: 3, jump: 'restart' });
  });

  it('the TeleprompterLocate answers, one per status the mock project reaches', async () => {
    const api = createMockApi();
    const chapters = await ownChapters(api);
    const found = await api.teleprompterLocate(chapters[0].id);
    expectMatches(teleprompterLocateResultSchema, found, 'mock teleprompter locate, found');
    expect(found).toMatchObject({ status: 'found', tail: { to: 612.4 } });
    if (found.status === 'asset_required' || !found.located?.sentence) throw new Error('expected a located sentence');
    expect(found.located.sentence.start).toBeLessThanOrEqual(found.located.last ?? -1);
    expect(found.located.sentence.end).toBeGreaterThan(found.located.last ?? Infinity);

    const missing = await api.teleprompterLocate(chapters[1].id);
    expectMatches(teleprompterLocateResultSchema, missing, 'mock teleprompter locate, source missing');
    expect(missing.status).toBe('source_missing');

    const last = chapters[chapters.length - 1].id;
    const noTrack = await api.teleprompterLocate(last);
    expectMatches(teleprompterLocateResultSchema, noTrack, 'mock teleprompter locate, no track');
    expect(noTrack.status).toBe('no_track');

    const picked = await api.teleprompterLocate(last, { trackGuid: '{0E4D1D7F-D039-674D-87E6-719376DE95EC}' });
    expect(picked.status).toBe('found');
    await expect(api.teleprompterLocate(last, { trackGuid: '{00000000-0000-4000-8000-000000000000}' })).rejects.toThrow(/not in the selected/);
    await expect(api.teleprompterLocate('not-a-real-chapter')).rejects.toThrow();
  });

  it('the TeleprompterResumeFollow and Unfollow answers', async () => {
    const api = createMockApi();
    const chapters = await ownChapters(api);
    const tracked = await api.teleprompterResumeFollow(chapters[0].id);
    expectMatches(teleprompterResumeFollowSchema, tracked, 'mock resume follow, a tracked chapter');
    expect(tracked).toEqual({ following: false, reason: 'unavailable' });
    const untracked = await api.teleprompterResumeFollow(chapters[chapters.length - 1].id);
    expectMatches(teleprompterResumeFollowSchema, untracked, 'mock resume follow, no track');
    expect(untracked).toEqual({ following: false, reason: 'no_track' });
    expectMatches(teleprompterResumeFollowSchema, await api.teleprompterResumeUnfollow(), 'mock resume unfollow');
    await expect(api.teleprompterResumeFollow(chapters[0].id, '{00000000-0000-4000-8000-000000000000}')).rejects.toThrow(/not in the selected/);
    await expect(api.teleprompterResumeFollow('not-a-real-chapter')).rejects.toThrow();
  });

  // `?mockResume=` (main.tsx) reaches every resume card state on the first chapter; each answer is still one the real host could send.
  it.each([
    ['low_confidence', 'low_confidence'],
    ['not_found', 'not_found'],
    ['ambiguous', 'no_track'],
    ['none', 'no_track'],
    ['no_recording', 'no_recording'],
    ['source_missing', 'source_missing'],
    ['source_unsupported', 'source_unsupported'],
  ] as const)('the ?mockResume=%s seed answers TeleprompterLocate with %s', async (resume, status) => {
    const api = createMockApi({}, { resume });
    const chapters = await ownChapters(api);

    const result = await api.teleprompterLocate(chapters[0].id);

    expectMatches(teleprompterLocateResultSchema, result, `mock teleprompter locate, ${resume} seed`);
    expect(result.status).toBe(status);
  });

  it('the ambiguous seed offers the tied tracks, and reads the one the narrator picks', async () => {
    const api = createMockApi({}, { resume: 'ambiguous' });
    const chapters = await ownChapters(api);

    const offered = await api.teleprompterLocate(chapters[0].id);
    if (offered.status === 'asset_required') throw new Error('expected a track match');
    expect(offered.match.status).toBe('ambiguous');
    expect(offered.match.candidates.length).toBeGreaterThan(1);

    const picked = await api.teleprompterLocate(chapters[0].id, { trackGuid: offered.match.candidates[0].trackGuid });
    expectMatches(teleprompterLocateResultSchema, picked, 'mock teleprompter locate, ambiguous seed after a pick');
    expect(picked.status).toBe('found');
  });

  it('the error seed rejects TeleprompterLocate, as a failed read of the .rpp or the sidecar does', async () => {
    const api = createMockApi({}, { resume: 'error' });
    const chapters = await ownChapters(api);

    await expect(api.teleprompterLocate(chapters[0].id)).rejects.toThrow(/could not read/);
  });

  it('TeleprompterLocate asks for the model before transcribing a readable track', async () => {
    const api = createMockApi({}, { assets: 'missing' });
    const chapters = await ownChapters(api);

    const required = await api.teleprompterLocate(chapters[0].id);

    expectMatches(teleprompterLocateResultSchema, required, 'mock teleprompter locate, asset required');
    expect(required.status).toBe('asset_required');
  });

  it('teleprompterSaveFlags answers one suspected finding per flag, and a dismissal is kept', async () => {
    const api = createMockApi();
    const chapter = (await ownChapters(api))[0];
    const paragraph = (await api.manuscriptParagraphs(chapter?.id ?? ''))[0];
    const base = { paragraphId: paragraph?.id ?? '', scriptStart: 0, scriptEnd: 1, dismissed: false };
    const flags = [
      { ...base, kind: 'misread' as const, wordStart: 0, wordEnd: 1, heard: 'hello', dismissed: true },
      { ...base, kind: 'extra' as const, wordStart: 1, wordEnd: 2, heard: 'um' },
      { ...base, kind: 'skipped' as const, wordStart: 2, wordEnd: 3, heard: '' },
      { ...base, kind: 'restart' as const, wordStart: 0, wordEnd: 3, heard: 'the first words' },
    ];
    const saved = await api.teleprompterSaveFlags(chapter?.id ?? '', flags);
    expectMatches(teleprompterFlagFindingsSchema, saved, 'mock teleprompter saved flags');
    expect(saved.map((finding) => finding.review.status)).toEqual(['dismissed', 'unreviewed', 'unreviewed', 'unreviewed']);
    // Only a misread is scored, by sound (#2251 item 27); the schema refuses a score on any other kind.
    expect(saved.map((finding) => finding.confidence !== null)).toEqual([true, false, false, false]);
    expect(teleprompterFlagFindingsSchema.safeParse([{ ...saved[1], confidence: 0.5 }]).success).toBe(false);
    expect(teleprompterFlagFindingsSchema.safeParse([{ ...saved[0], confidence: 1.5 }]).success).toBe(false);
    const again = await api.teleprompterSaveFlags(
      chapter?.id ?? '',
      flags.map((flag) => ({ ...flag, dismissed: false })),
    );
    expect(again[0].review.status).toBe('dismissed');
    await expect(
      api.teleprompterSaveFlags(chapter?.id ?? '', [{ ...base, kind: 'misread', paragraphId: 'nope', wordStart: 0, wordEnd: 1, heard: '' }]),
    ).rejects.toThrow(/nope/);
  });

  it('a finding saved by teleprompterSaveFlags is one the findings port knows, so a dismissal can be undone and shows as decided', async () => {
    const api = createMockApi();
    const chapter = (await ownChapters(api))[0];
    const paragraph = (await api.manuscriptParagraphs(chapter?.id ?? ''))[0];
    const flag = {
      paragraphId: paragraph?.id ?? '',
      kind: 'skipped' as const,
      wordStart: 0,
      wordEnd: 1,
      scriptStart: 0,
      scriptEnd: 1,
      heard: '',
      dismissed: true,
    };
    const [saved] = await api.teleprompterSaveFlags(chapter?.id ?? '', [flag]);
    expect(saved.review.status).toBe('dismissed');
    expect((await api.findingsGet(saved.id)).review.status).toBe('dismissed');
    const undone = await api.findingsReview({ id: saved.id, evidenceVersion: saved.evidence_version ?? '', status: 'unreviewed', note: '' });
    expect(undone.review.status).toBe('unreviewed');
    // The undo is what the findings store says, so saving the same flag again does not dismiss it a second time.
    const [again] = await api.teleprompterSaveFlags(chapter?.id ?? '', [{ ...flag, dismissed: false }]);
    expect(again.review.status).toBe('unreviewed');
  });

  it('teleprompterSeek rejects when no session is running', async () => {
    const api = createMockApi();

    await expect(api.teleprompterSeek(3)).rejects.toThrow(/no teleprompter session/);
  });

  it('the project-attach event', () => {
    const attached: unknown[] = [];
    const api = createMockApi();
    api.subscribeProjectAttach((state) => attached.push(state));
    void api.switchProject('C:/Projects/Other', 'Other');
    expect(attached).toHaveLength(1);
    expectMatches(projectAttachStateSchema, attached[0], 'mock system:attached');
  });
});

describe('answers of the mock client for the manuscript, Story Bible and project bindings', () => {
  it('the reader, its chapters, paragraphs, notes, search and saved state', async () => {
    const api = createMockApi();
    const chapters = await ownChapters(api);
    expectMatches(chaptersSchema, chapters, 'mock chapters');
    expectMatches(readerStateSchema, await api.readerState(), 'mock reader state');
    expectMatches(paragraphsSchema, await api.manuscriptParagraphs(chapters[0]?.id ?? ''), 'mock paragraphs');
    expectMatches(paragraphIdsSchema, await api.manuscriptParagraphIds(), 'mock paragraph ids');
    expectMatches(manuscriptSearchResultSchema, await api.manuscriptSearch('alice'), 'mock search');
    expectMatches(notesSchema, await api.noteList(), 'mock notes');
    expectMatches(chapterSchema, await api.manuscriptSetChapterStatus(chapters[0]?.id ?? '', 'recording'), 'mock chapter status');
  });

  // Consent, the first sync and its batch, Undo, chaptersync:state, unsaved edits,
  // the Sync activity and each chapter's status.
  it('chapter sync answers and events', async () => {
    const quiet = await createMockApi().chapterSyncState();
    expectMatches(chapterSyncStateSchema, quiet, 'mock chapter sync, synced before');
    expect(quiet).toMatchObject({ consent: 'on', ask: false, batch: null });

    const api = createMockApi({}, { chapterSync: 'ask' });
    const seen: unknown[] = [];
    api.subscribeChapterSync((state) => seen.push(state));
    const asking = await api.chapterSyncState();
    expectMatches(chapterSyncStateSchema, asking, 'mock chapter sync, asking');
    expect(asking).toMatchObject({ consent: 'undecided', ask: true });
    const preview = await api.chapterSyncPreview();
    expectMatches(chapterSyncPreviewSchema, preview, 'mock chapter sync preview');
    expect(preview.autoLink.length).toBeGreaterThan(0);
    const synced = await api.chapterSyncSetEnabled(true);
    expectMatches(chapterSyncStateSchema, synced, 'mock chapter sync, synced');
    expect(synced.batch?.linked.map((link) => link.trackGuid)).toEqual(preview.autoLink.map((link) => link.trackGuid));
    const undone = await api.chapterSyncUndo(preview.autoLink[0].trackGuid);
    expectMatches(chapterSyncStateSchema, undone, 'mock chapter sync, undone');
    expect((await api.chapterSyncPreview()).autoLink.map((link) => link.trackGuid)).not.toContain(preview.autoLink[0].trackGuid);
    expect(synced.activity[0]).toEqual(synced.batch);
    for (const state of seen) expectMatches(chapterSyncStateSchema, state, 'mock chaptersync:state');
    expect(seen.length).toBeGreaterThanOrEqual(2);

    // REAPER holds unsaved edits, and the Sync activity keeps a row from a save in REAPER.
    const unsaved = await createMockApi({}, { chapterSync: 'unsaved' }).chapterSyncState();
    expectMatches(chapterSyncStateSchema, unsaved, 'mock chapter sync, unsaved edits');
    expect(unsaved).toMatchObject({ consent: 'on', unsavedEdits: true, batch: null });
    expect(unsaved.activity.map((row) => row.trigger)).toEqual(['watch']);

    // The engine panel's Sync activity: three batches, one automatic and one manual link.
    const activity = await createMockApi({}, { chapterSync: 'activity' }).chapterSyncState();
    expectMatches(chapterSyncStateSchema, activity, 'mock chapter sync, the engine panel activity');
    expect(activity.activity.map((row) => row.trigger)).toEqual(['watch', 'watch', 'consent']);
    expect(activity.chapters.slice(0, 2).map((row) => row.origin)).toEqual(['auto', 'manual']);

    // A status row per narration chapter, the recording check's own answer, with no Check press.
    expect(quiet.chapters.length).toBeGreaterThan(0);
    const staleApi = createMockApi({}, { coverage: { stale: [quiet.chapters[0].chapterId] } });
    const staleState = await staleApi.chapterSyncState();
    expectMatches(chapterSyncStateSchema, staleState, 'mock chapter sync, a stale row');
    expect(staleState.chapters[0]).toMatchObject({ freshness: 'stale', reasons: ['item_trimmed'] });

    // A chapter's pickup track, named on its row.
    const pickups = await createMockApi({}, { chapterSync: 'pickups' }).chapterSyncState();
    expectMatches(chapterSyncStateSchema, pickups, 'mock chapter sync, a pickup track');
    expect(pickups.chapters.filter((row) => row.pickupTrackGuid !== '')).toHaveLength(1);
  });

  // Remove from recording clears the chapter's links, and Restore brings it back.
  it('a chapter removed from recording and restored', async () => {
    const api = createMockApi();
    const [first] = await ownChapters(api);
    const tracks = await api.chapterTrackLinks();
    const guid = tracks.tracks[0]?.guid ?? '';
    await api.chapterTrackSet(first.id, guid);
    const removed = await api.manuscriptSetChapterKind(first.id, 'reference');
    expectMatches(chapterKindResultSchema, removed, 'mock chapter removed');
    expect(removed).toMatchObject({ previousKind: 'narration', chapter: { contentKind: 'reference', removedFromRecording: true } });
    expect(removed.clearedLinks.map((link) => link.trackGuid)).toEqual([guid]);
    const restored = await api.manuscriptSetChapterKind(first.id, 'narration');
    expectMatches(chapterKindResultSchema, restored, 'mock chapter restored');
    expect(restored.chapter.removedFromRecording).toBeUndefined();
    expect(restored.clearedLinks).toEqual([]);
    await expect(api.manuscriptSetChapterKind('no-such-chapter', 'reference')).rejects.toThrow('unknown manuscript chapter');
  });

  it('the manuscript import jobs from file selection to a committed import', async () => {
    const api = createMockApi();
    const selection = await api.selectManuscript();
    expectMatches(fileSelectionSchema, selection, 'mock file selection');
    const jobId = selection.jobId ?? '';
    expectMatches(workJobSchema, await api.manuscriptImportState(jobId), 'mock import state');
    expectMatches(workJobSchema, await api.manuscriptImportPreview(jobId, { markdownHeadingLevel: 1 }), 'mock import preview');
    expectMatches(workJobSchema, await api.manuscriptImportCommit(jobId, { confirmedReset: true }), 'mock import commit');
  });

  it.each(['docx', 'markdown', 'repaired', 'text'] as const)(
    'the %s import preview the review dialog is built on, sections of every kind and character suggestions',
    async (kind) => {
      const api = createMockApi({}, { importPreview: kind });
      const jobId = (await api.selectManuscript()).jobId ?? '';
      const job = await api.manuscriptImportPreview(jobId, { markdownHeadingLevel: 1 });
      expectMatches(workJobSchema, job, `mock ${kind} import preview`);
      expect(job.preview?.format).toBe({ docx: 'docx', markdown: 'markdown', repaired: 'docx', text: 'txt' }[kind]);
      // Every subtitle says where its line goes when it is turned off, as the host's does (a plain-text line returns to the text).
      const subtitled = job.preview?.sections?.filter((section) => section.subtitle) ?? [];
      expect(subtitled.length).toBeGreaterThan(0);
      for (const section of subtitled) expect(section.subtitleOff).toBe(kind === 'text' ? 'body' : 'title');
      expect(job.preview?.notices !== undefined).toBe(kind === 'repaired');
      expect(new Set(job.preview?.sections?.map((section) => section.contentKind))).toEqual(new Set(['narration', 'opening', 'reference']));
      expect(job.preview?.characterCandidates).toHaveLength(3);
      expectMatches(
        workJobSchema,
        await api.manuscriptImportCommit(jobId, { confirmedReset: false, selection: { subtitleOverrides: { [subtitled[0]?.id ?? '']: false } } }),
        `mock ${kind} import commit`,
      );
    },
  );

  it('the Story Bible entities, created id and preview answers', async () => {
    const api = createMockApi();
    expectMatches(guideEntitiesSchema, await api.guideEntities(), 'mock entities');
    expectMatches(guideCreatedSchema, { id: await api.guideCreate('New', 'Character', []) }, 'mock guide create');
    const entity = (await api.guideEntities())[0];
    expectMatches(guidePreviewSchema, await api.guidePreview(entity?.id ?? ''), 'mock preview');
  });

  it('Delete Story Bible data answers two counts, and the mock empties the Story Bible and the suggestions but no voice samples', async () => {
    const golden = parseWire(guideDeletedSchema, readGolden('guide-delete-all.json'), ctx('guide delete all'));
    expect(golden).toEqual({ entries: 1, suggestions: 0 });
    expect(guideDeletedSchema.safeParse({ entries: -1, suggestions: 0 }).success).toBe(false);
    expect(guideDeletedSchema.safeParse({ entries: 1 }).success).toBe(false);

    const api = createMockApi();
    const entries = (await api.guideEntities()).length;
    const suggestions = (await api.extractionList()).length;
    const samples = (await api.voiceSamplesList()).totals.count;
    const deleted = await api.guideDeleteAll();
    expectMatches(guideDeletedSchema, deleted, 'mock guide delete all');
    expect(deleted).toEqual({ entries, suggestions });
    expect(await api.guideEntities()).toEqual([]);
    expect(await api.extractionList()).toEqual([]);
    expect(await api.guideDialogueCues()).toEqual([]);
    expect((await api.voiceSamplesList()).totals.count).toBe(samples);
    expect(await api.guideDeleteAll()).toEqual({ entries: 0, suggestions: 0 });
  });

  it('a removed name answers its undo id, and the undo puts it back where it was or refuses with the reason', async () => {
    const golden = parseWire(guideAliasRemoveResultSchema, readGolden('guide-alias-remove.json'), ctx('guide alias remove'));
    expect(golden.undoId).toMatch(/^[0-9a-f]{16}$/);
    const api = createMockApi();
    const entry = (await api.guideEntities()).find((entity) => entity.aliases.length > 0)!;
    const name = entry.aliases[0]!.text;
    const before = await api.guideEntities();
    const removed = await api.guideAliasRemove(entry.id, name);
    expectMatches(guideAliasRemoveResultSchema, removed, 'mock guide alias remove');
    await api.guideAliasRestore(entry.id, removed.undoId);
    expect(await api.guideEntities()).toEqual(before);
    await expect(api.guideAliasRestore(entry.id, removed.undoId)).rejects.toThrow('not kept');
    const again = await api.guideAliasRemove(entry.id, name);
    await api.guideEdit(entry.id, { aliases: name });
    await expect(api.guideAliasRestore(entry.id, again.undoId)).rejects.toThrow('it is already in the list');
  });

  it('the Story Bible merge answers its undo id, and the undo gives both entries back or refuses with the reason', async () => {
    const golden = parseWire(guideMergeResultSchema, readGolden('guide-merge.json'), ctx('guide merge'));
    expect(golden.undoId).toMatch(/^[0-9a-f]{16}$/);
    expect(guideMergeResultSchema.safeParse({ undoId: 'NOT-AN-ID' }).success).toBe(false);
    expect(guideMergeResultSchema.safeParse({ ...golden, targetId: 'alice' }).success).toBe(false);

    const api = createMockApi();
    const before = await api.guideEntities();
    const merged = await api.guideMerge('march-hare', 'mad-hatter');
    expectMatches(guideMergeResultSchema, merged, 'mock guide merge');
    const after = await api.guideEntities();
    expect(after.map((entity) => entity.id)).not.toContain('march-hare');
    expect(after.find((entity) => entity.id === 'mad-hatter')?.aliases.map((alias) => alias.text)).toContain('March Hare');
    await api.guideUnmerge(merged.undoId);
    expect(await api.guideEntities()).toEqual(before);
    await expect(api.guideUnmerge(merged.undoId)).rejects.toThrow('That merge can no longer be undone.');

    const again = await api.guideMerge('march-hare', 'mad-hatter');
    await api.guideEdit('mad-hatter', { description: 'Edited.' });
    await expect(api.guideUnmerge(again.undoId)).rejects.toThrow('Hatter changed after the merge, so it cannot be undone.');
    await expect(api.guideMerge('alice', 'alice')).rejects.toThrow('Cannot merge an entity into itself.');
  });

  it('the Story Bible dialogue cues and their correction', async () => {
    const api = createMockApi();
    const cues = await api.guideDialogueCues();
    expectMatches(guideDialogueCuesSchema, cues, 'mock dialogue cues');
    const unknown = cues.find((cue) => cue.speaker_entity_id === null);
    expect(unknown).toBeDefined();
    await api.guideCorrectCue(unknown?.id ?? '', 'alice');
    const corrected = (await api.guideDialogueCues()).find((cue) => cue.id === unknown?.id);
    expect(corrected).toMatchObject({ speaker_entity_id: 'alice', speaker_source: 'correction', corrected: true });
    // "unknown" clears a correction back to unknown, the same as an empty string.
    await api.guideCorrectCue(unknown?.id ?? '', 'unknown');
    const cleared = (await api.guideDialogueCues()).find((cue) => cue.id === unknown?.id);
    expect(cleared).toMatchObject({ speaker_entity_id: null, speaker_source: 'correction', corrected: true });
    await expect(api.guideCorrectCue('not-a-real-cue', 'alice')).rejects.toThrow();
  });

  it('with the local model turned on in Settings, a run fills the lines the rules leave unknown as suggestions with a reason, and undo takes them back', async () => {
    const api = createMockApi();
    const unknownBefore = (await api.guideDialogueCues()).filter((cue) => cue.speaker_entity_id === null).map((cue) => cue.id);
    expect(unknownBefore.length).toBeGreaterThan(0);
    const off = await api.guideAttributeSpeakers();
    expect(off).toMatchObject({ modelFilled: 0, modelNote: '' });
    await api.saveSettings('ManuscriptGuide', 'global', { speaker_fallback: 'true' });
    const on = await api.guideAttributeSpeakers();
    expectMatches(speakerAttributionSchema, on, 'mock attribution with the local model');
    expect(on.modelFilled).toBeGreaterThan(0);
    expect(on.filled).toBeGreaterThanOrEqual(on.modelFilled);
    const cues = await api.guideDialogueCues();
    expectMatches(guideDialogueCuesSchema, cues, 'mock dialogue cues with a model suggestion');
    const suggested = cues.filter((cue) => cue.speaker_source === 'local-model');
    expect(suggested).toHaveLength(on.modelFilled);
    expect(suggested.every((cue) => unknownBefore.includes(cue.id) && !cue.corrected && cue.speaker_entity_id && cue.evidence.reason)).toBe(true);
    expect(on.previous.filter((row) => suggested.some((cue) => cue.id === row.cueId))).toHaveLength(on.modelFilled);
    await api.guideRestoreSpeakers(on.previous);
    const undone = await api.guideDialogueCues();
    expect(undone.filter((cue) => cue.speaker_source === 'local-model')).toEqual([]);
    expect(undone.every((cue) => cue.evidence.reason === undefined)).toBe(true);
    // A line the narrator confirmed is never asked about.
    const first = unknownBefore[0]!;
    await api.guideCorrectCue(first, '');
    await api.guideAttributeSpeakers();
    expect((await api.guideDialogueCues()).find((cue) => cue.id === first)).toMatchObject({
      speaker_entity_id: null,
      speaker_source: 'correction',
      corrected: true,
    });
  });

  it('the mock agrees with the host on a re-run, the switch turned off, a confirm and the project scope', async () => {
    const api = createMockApi();
    await api.saveSettings('ManuscriptGuide', 'global', { speaker_fallback: 'true' });
    const on = await api.guideAttributeSpeakers();
    expect(on.modelFilled).toBeGreaterThan(0);
    const suggested = (await api.guideDialogueCues()).filter((cue) => cue.speaker_source === 'local-model');
    // A second run with nothing new changes nothing, and the suggestion outlives the switch being turned off.
    expect(await api.guideAttributeSpeakers()).toMatchObject({ filled: 0, changed: 0, modelFilled: 0, previous: [] });
    await api.saveSettings('ManuscriptGuide', 'global', { speaker_fallback: 'false' });
    expect(await api.guideAttributeSpeakers()).toMatchObject({ filled: 0, changed: 0, modelFilled: 0, previous: [] });
    expect((await api.guideDialogueCues()).filter((cue) => cue.speaker_source === 'local-model')).toEqual(suggested);
    // Confirming a suggested line drops the model's reason.
    const line = suggested[0]!;
    await api.guideCorrectCue(line.id, line.speaker_entity_id!);
    const confirmed = (await api.guideDialogueCues()).find((cue) => cue.id === line.id);
    expect(confirmed).toMatchObject({ speaker_source: 'correction', corrected: true });
    expect(confirmed?.evidence.reason).toBeUndefined();
    // The three settings are this computer's: a project cannot hold them.
    await expect(api.saveSettings('ManuscriptGuide', 'project', { speaker_fallback: 'true' })).rejects.toThrow(/global/);
    await expect(api.saveSettings('ManuscriptGuide', 'project', { speaker_fallback_max_quotes: '200' })).rejects.toThrow(/global/);
    // A suggestion whose entry is deleted goes back to unknown at the next run, reason gone.
    const other = createMockApi();
    await other.saveSettings('ManuscriptGuide', 'global', { speaker_fallback: 'true' });
    await other.guideAttributeSpeakers();
    const filled = (await other.guideDialogueCues()).find((cue) => cue.speaker_source === 'local-model')!;
    await other.saveSettings('ManuscriptGuide', 'global', { speaker_fallback: 'false' });
    await other.guideDelete(filled.speaker_entity_id!);
    await other.guideAttributeSpeakers();
    const orphan = (await other.guideDialogueCues()).find((cue) => cue.id === filled.id);
    expect(orphan).toMatchObject({ speaker_entity_id: null, speaker_source: 'unknown' });
    expect(orphan?.evidence.reason).toBeUndefined();
    // The local model is never started from a scan.
    expect((await api.extractionSources()).find((source) => source.id === 'local-model')).toMatchObject({ runs: false, available: true });
  });

  it("undo never restores a local model's suggestion: the reason is not kept, so the line goes back to unknown, as the host does", async () => {
    const api = createMockApi();
    await api.guideRestoreSpeakers([{ cueId: 'cue-1', speakerEntityId: 'alice', speakerSource: 'local-model' }]);
    const cue = (await api.guideDialogueCues()).find((row) => row.id === 'cue-1');
    expect(cue).toMatchObject({ speaker_entity_id: null, speaker_source: 'unknown' });
    expect(cue?.evidence.reason).toBeUndefined();
  });

  it("the dialogue cues of some chapters are the whole book's cues, filtered", async () => {
    const api = createMockApi();
    const all = await api.guideDialogueCues();
    const chapterId = all[0]?.chapterId ?? '';
    const some = await api.guideDialogueCuesIn([chapterId, 'not-a-real-chapter']);
    expectMatches(guideDialogueCuesSchema, some, 'mock dialogue cues of some chapters');
    expect(some.length).toBeGreaterThan(0);
    expect(some).toEqual(all.filter((cue) => cue.chapterId === chapterId));
    expect(await api.guideDialogueCuesIn([])).toEqual([]);
  });

  it('attributing speakers fills only unconfirmed lines, reports what moved, and a re-run changes nothing', async () => {
    const api = createMockApi();
    const cueOf = async (id: string) => (await api.guideDialogueCues()).find((cue) => cue.id === id);
    // Blank the machine's suggestion on cue-1 (an undo does this), then confirm cue-2 as the narrator's own choice.
    await api.guideRestoreSpeakers([{ cueId: 'cue-1', speakerEntityId: null, speakerSource: 'unknown' }]);
    await api.guideCorrectCue('cue-2', 'alice');
    const first = await api.guideAttributeSpeakers();
    expectMatches(speakerAttributionSchema, first, 'mock speaker attribution');
    expect(first).toMatchObject({ filled: 1, changed: 0, keptConfirmed: 1 });
    expect(first.previous).toEqual([{ cueId: 'cue-1', speakerEntityId: null, speakerSource: 'unknown' }]);
    expect(await cueOf('cue-1')).toMatchObject({ speaker_entity_id: 'mad-hatter', corrected: false });
    // The confirmed line is exactly as the narrator left it.
    expect(await cueOf('cue-2')).toMatchObject({ speaker_entity_id: 'alice', speaker_source: 'correction', corrected: true });
    // A re-run with nothing new changes nothing and says so.
    const again = await api.guideAttributeSpeakers();
    expect(again).toMatchObject({ filled: 0, changed: 0, keptConfirmed: 1, previous: [] });
    // Undo puts the suggestion back; it never overwrites a line confirmed since.
    await api.guideCorrectCue('cue-1', 'alice');
    expect(await api.guideRestoreSpeakers(first.previous)).toBe(0);
    expect(await cueOf('cue-1')).toMatchObject({ speaker_entity_id: 'alice', corrected: true });
  });

  it('the Story Bible review flags and speaker colour', async () => {
    const api = createMockApi();
    const entity = (await api.guideEntities()).find(
      (row) => row.category === 'Character' && row.aliases.length > 0 && !row.locked && row.id !== 'white-rabbit',
    );
    if (!entity) throw new Error('the mock has no unlocked character with an alias');
    const read = async () => (await api.guideEntities()).find((row) => row.id === entity.id);
    await api.guideFlagReview(entity.id);
    await api.guideFlagReview(entity.id, 0);
    expect((await read())?.review).toEqual({ entry: true, aliases: [entity.aliases[0].text] });
    await api.guideMarkReviewed(entity.id, 0);
    expect((await read())?.review).toEqual({ entry: true, aliases: [] });
    await api.guideMarkReviewed(entity.id);
    expect(await read()).toMatchObject({ review: { entry: false, aliases: [] }, review_state: 'reviewed' });
    await api.guideSetSpeakerColor(entity.id, 3);
    expect((await read())?.speaker_color).toBe(3);
    await api.guideSetSpeakerColor(entity.id, null);
    expect((await read())?.speaker_color).toBeUndefined();
    await expect(api.guideSetSpeakerColor(entity.id, 8)).rejects.toThrow('1 to 7');
    const place = (await api.guideEntities()).find((row) => row.category !== 'Character' && !row.locked);
    if (place) await expect(api.guideSetSpeakerColor(place.id, 2)).rejects.toThrow('type can speak');
    expectMatches(guideEntitiesSchema, await api.guideEntities(), 'mock entities after review and colour');
  });

  it('the Story Bible types: the defaults, then an add, a colour, Can speak, a rename that moves entries and the refused removes', async () => {
    const api = createMockApi();
    const defaults = await api.guideTypes();
    expectMatches(guideTypesSchema, defaults, 'mock Story Bible types');
    expect(defaults.filter((row) => row.speaks).map((row) => row.name)).toEqual(['Character']);
    expect(await api.guideTypesChanged()).toBe(false);
    expect(guideTypesChangedSchema.parse(readGolden('guide-types-changed-default.json'))).toBe(false);
    await api.guideTypeAdd(' Creature ');
    expect(await api.guideTypesChanged()).toBe(true);
    expect(guideTypesChangedSchema.parse(readGolden('guide-types-changed.json'))).toBe(true);
    await expect(api.guideTypeAdd('creature')).rejects.toThrow('already');
    await expect(api.guideTypeAdd('Needs Review')).rejects.toThrow('own use');
    await api.guideTypeSetColour('Creature', 'rose');
    await api.guideTypeSetSpeaks('Creature', true);
    expect((await api.guideTypes()).at(-1)).toEqual({ name: 'Creature', colour: 'rose', speaks: true });
    const character = (await api.guideEntities()).find((row) => row.category === 'Character');
    await api.guideTypeRename('Character', 'Person');
    if (character) expect((await api.guideEntities()).find((row) => row.id === character.id)?.category).toBe('Person');
    await expect(api.guideTypeRename('Person', '')).rejects.toThrow('one line');
    if (character) await expect(api.guideTypeRemove('Person')).rejects.toThrow('in use');
    await api.guideTypeRemove('Creature');
    await api.guideTypeRestore('Creature');
    await api.guideTypeRemove('Creature');
    await expect(api.guideTypeRemove('Creature')).rejects.toThrow('no type');
    if (!character) expect(await api.guideTypesChanged()).toBe(false);
    expectMatches(guideTypesSchema, await api.guideTypes(), 'mock Story Bible types after edits');
  });

  it('the Story Bible types schema refuses an empty list and a colour outside the palette', () => {
    expect(guideTypesSchema.safeParse([]).success).toBe(false);
    expect(guideTypesSchema.safeParse([{ name: 'Character', colour: 'pink', speaks: true }]).success).toBe(false);
  });

  it('the character bible: regions, approving a reference, revoking it and removing every reference', async () => {
    const api = createMockApi();
    const regions = await api.characterListRegions();
    expectMatches(characterRegionsSchema, regions, 'mock regions');
    expect(regions.length).toBeGreaterThan(0);
    const region = regions[0];
    const reference = await api.characterApprove('alice', region.guid, 'Anchor take.');
    expectMatches(characterReferenceSchema, reference, 'mock reference');
    expect(reference.characterId).toBe('alice');
    expect(reference.regionGuid).toBe(region.guid);
    const referenced = await api.characterReferences();
    expectMatches(approvedCharacterReferencesSchema, referenced, 'mock references');
    expect(referenced.some((row) => row.id === reference.id && !row.changedSinceApproval)).toBe(true);
    await api.characterRevoke(reference.id);
    expect((await api.characterReferences()).some((row) => row.id === reference.id)).toBe(false);
    // Approving a region that is not in the saved project is refused (the real host validates it too).
    await expect(api.characterApprove('alice', 'not-a-real-region', '')).rejects.toThrow();
    const seeded = await api.characterReferences();
    expect(seeded.length).toBeGreaterThan(0);
    await api.characterRemoveVoiceData();
    expect(await api.characterReferences()).toHaveLength(0);
  });

  it('the dictionary lookup answers: a word it has, one it does not, and the first-use gate', async () => {
    const api = createMockApi();
    const found = await api.systemLookup('“Curious,”');
    expectMatches(dictionaryLookupResultSchema, found, 'mock lookup');
    expect(found.status === 'ok' && found.query === 'curious' && found.entries.length).toBe(1);
    expectMatches(dictionaryLookupResultSchema, await api.systemLookup('zorblax'), 'mock lookup of a word it does not have');
    expectMatches(
      dictionaryLookupResultSchema,
      await createMockApi({}, { dictionary: 'missing' }).systemLookup('curious'),
      'mock lookup, asking for the dictionary',
    );
    await expect(api.systemLookup('two words')).rejects.toThrow(/single word/);
  });

  it('save diagnostics answers the saved path and the preview answers the manifest', async () => {
    const api = createMockApi();
    expectMatches(saveDiagnosticsResultSchema, await api.systemSaveDiagnostics(), 'mock save diagnostics');
    expectMatches(traceBatchResultSchema, await api.systemTraceBatch('{"events":[]}'), 'mock trace batch');
    expectMatches(diagnosticsPreviewSchema, await api.systemDiagnosticsPreview(), 'mock diagnostics preview');
  });

  it('the window zoom binding reads and sets a level', async () => {
    const api = createMockApi();
    const idle = await api.windowZoom();
    expectMatches(windowZoomSchema, idle, 'mock window zoom, idle');
    expect(idle.level).toBe(1.0);
    const zoomed = await api.windowSetZoom(1.25);
    expectMatches(windowZoomSchema, zoomed, 'mock window zoom, set to 125%');
    expect(zoomed.level).toBe(1.25);
    expect((await api.windowZoom()).level).toBe(1.25);
    // Defensively clamped, the same range the real host's `nearestZoomStep` promises.
    expect((await api.windowSetZoom(5)).level).toBe(2.0);
    expect((await api.windowSetZoom(0.1)).level).toBe(1.0);
    const seeded = await createMockApi({}, { zoom: 1.5 }).windowZoom();
    expect(seeded.level).toBe(1.5);
    expectMatches(windowZoomSchema, readGolden('window-zoom.json'), 'window-zoom.json');
  });

  it('the project picker answers', async () => {
    const api = createMockApi({}, { projectFolder: '' });
    expectMatches(recentProjectsSchema, await api.projectRecents(), 'mock recents');
    expectMatches(recentProjectsSchema, await api.removeRecentProject('C:\\Projects\\Voltage-and-the-Undercroft'), 'mock recents after remove');
    expectMatches(recentProjectsSchema, await api.setProjectPinned('C:\\Projects\\Voltage-and-the-Undercroft', true), 'mock recents after pin');
    expectMatches(runningDawProjectSchema, await api.projectRunningDaw(), 'mock running DAW project');
    expectMatches(projectFolderSelectionSchema, await api.selectProjectFolder(), 'mock folder selection');
    expectMatches(projectSwitchResultSchema, await api.switchProject('C:/Projects/Other', 'Other'), 'mock switch');
    expectMatches(projectSwitchResultSchema, await api.createProject('C:/Projects/New', 'New'), 'mock create');
    expectMatches(projectDefaultLocationSchema, await api.projectDefaultLocation(), 'mock default location');
  });

  it('the DAW link binding answers, linked inside the project and linked from another folder', async () => {
    expectMatches(dawLinkResultSchema, await createMockApi().linkDawFile(), 'mock link');
    expectMatches(dawLinkResultSchema, await createMockApi({}, { dawLinkOutside: true }).linkDawFile(), 'mock link, another folder');
  });

  it('the DAW launch binding answers', async () => {
    expectMatches(dawLaunchResultSchema, await createMockApi().launchDaw(), 'mock launch');
  });

  it('the credits template library, project values and preview answers', async () => {
    const api = createMockApi();
    const templates = await api.creditsTemplates();
    expectMatches(creditTemplatesSchema, templates, 'mock credit templates');
    expect(templates.length).toBeGreaterThan(0);
    expect(await api.creditsChanged()).toBe(false);
    expect(creditsChangedSchema.parse(readGolden('credits-changed-default.json'))).toBe(false);
    const created = await api.saveCreditsTemplate('', 'opening', 'My opening', '[Title], by [Author].');
    expectMatches(creditTemplateSchema, created, 'mock saved credit template');
    const updated = await api.saveCreditsTemplate(created.id, 'opening', 'My opening (edited)', '[Title].');
    expect(updated.id).toBe(created.id);
    const duplicated = await api.duplicateCreditsTemplate(templates[0].id);
    expectMatches(creditTemplateSchema, duplicated, 'mock duplicated credit template');
    expect(await api.creditsChanged()).toBe(true);
    expect(creditsChangedSchema.parse(readGolden('credits-changed.json'))).toBe(true);
    expect(duplicated.id).not.toBe(templates[0].id);
    await api.deleteCreditsTemplate(created.id);
    await api.deleteCreditsTemplate(duplicated.id);
    expect(await api.creditsChanged()).toBe(false);
    expect((await api.creditsTemplates()).some((template) => template.id === created.id)).toBe(false);

    const values = await api.creditsProjectValues();
    expectMatches(creditsProjectValuesResultSchema, values, 'mock credits project values');
    const saved = await api.saveCreditsProjectValues({ title: 'Neon', author: 'A. Writer' });
    expect(await api.creditsChanged()).toBe(true);
    expectMatches(creditsProjectValuesResultSchema.shape.values, saved, 'mock saved credits project values');
    const preview = await api.creditsPreview('[Title], written by [Author], narrated by [Narrator].');
    expectMatches(creditsRenderResultSchema, preview, 'mock credits preview');
    expect(preview.text).toBe('Neon, written by A. Writer, narrated by [Narrator].');
    expect(preview.unresolved).toEqual(['Narrator']);
  });

  // The prompt asks, "Not now", and a save that only fills.
  it('the credits setup prompt answers', async () => {
    const quiet = await createMockApi().creditsSetupState();
    expectMatches(creditsSetupStateSchema, quiet, 'mock credits setup, answered before');
    expect(quiet).toMatchObject({ needed: false, banner: false, dismissed: 'project' });

    const api = createMockApi({}, { creditsSetup: true });
    const asked = await api.creditsSetupState();
    expectMatches(creditsSetupStateSchema, asked, 'mock credits setup, asking');
    expect(asked.needed).toBe(true);
    expect(asked.fields.map((field) => field.token)).toEqual(['Title', 'Author', 'Narrator']);
    expect(asked.fields[0].candidate?.value).toBe('Alice’s Adventures in Wonderland');
    const notNow = await api.creditsSetupDismiss('session');
    expectMatches(creditsSetupStateSchema, notNow, 'mock credits setup, not now');
    expect(notNow).toMatchObject({ needed: false, banner: true, dismissed: 'session' });
    await api.saveCreditsProjectValues({ title: 'My Own Title' });
    const saved = await api.creditsSetupSave({ title: 'Alice', author: 'Lewis Carroll', narrator: 'Ada Finch' }, true);
    expectMatches(creditsSetupStateSchema, saved, 'mock credits setup, saved');
    expect(saved).toMatchObject({ needed: false, banner: false, fields: [] });
    expect((await api.creditsProjectValues()).values.title).toBe('My Own Title');
  });

  it('the chapter announcements and retail sample answers', async () => {
    const api = createMockApi();
    const announcements = await api.creditsChapterAnnouncements('[Chapter]{: [Chapter Title]}.');
    expectMatches(creditsAnnouncementsSchema, announcements, 'mock chapter announcements');
    expect(announcements[0].result.text).toBe('Chapter 1: Down the Rabbit-Hole.');

    expectMatches(retailSampleAnswerSchema, await api.creditsRetailSample(), 'mock retail sample, none');
    const chapter = (await ownChapters(api))[1];
    const [first, , third] = (await api.manuscriptParagraphIds())[chapter.id] ?? [];
    const saved = await api.saveCreditsRetailSample(first.id, third.id);
    expectMatches(retailSampleAnswerSchema, saved, 'mock saved retail sample');
    expect(saved.sample).toMatchObject({ startChapterId: chapter.id, startLine: 1, endLine: 3 });
    expect(await api.creditsRetailSample()).toEqual(saved);
    await expect(api.saveCreditsRetailSample(first.id, 'p-9999')).rejects.toThrow(/pick the range again/);
    expectMatches(retailSampleAnswerSchema, await api.saveCreditsRetailSample('', ''), 'mock cleared retail sample');
  });

  it('the credits row statuses', async () => {
    const api = createMockApi();
    expectMatches(creditsStatusesSchema, await api.creditsStatuses(), 'mock credits statuses, empty');
    expect(await api.creditsStatuses()).toEqual({});

    const afterOpening = await api.setCreditsStatus('opening', 'finalized');
    expectMatches(creditsStatusesSchema, afterOpening, 'mock credits statuses, opening set');
    expect(afterOpening).toEqual({ opening: 'finalized' });

    const afterClosing = await api.setCreditsStatus('closing', 'recording');
    expectMatches(creditsStatusesSchema, afterClosing, 'mock credits statuses, both set');
    expect(afterClosing).toEqual({ opening: 'finalized', closing: 'recording' });
    expect(await api.creditsStatuses()).toEqual(afterClosing);
  });

  it('the credits rows recorded lengths, never leaking a manuscript chapter link', async () => {
    const api = createMockApi();
    const unlinked = await api.creditsRecordedLengths();
    expectMatches(creditsRecordedLengthsSchema, unlinked, 'mock credits recorded lengths, neither linked');
    expect(unlinked).toEqual({ opening: { recordedUnavailable: 'unlinked' }, closing: { recordedUnavailable: 'unlinked' } });

    const tracks = await api.tracksList();
    const confirmed = await api.chapterTrackSet('credits-opening', tracks.tracks[0].guid);
    expect(confirmed.link.chapterTitle).toBe('Opening credits');

    const afterLink = await api.creditsRecordedLengths();
    expectMatches(creditsRecordedLengthsSchema, afterLink, 'mock credits recorded lengths, opening linked');
    expect(afterLink.closing).toEqual({ recordedUnavailable: 'unlinked' });
    expect('recordedSeconds' in afterLink.opening).toBe(true);

    // The linked track went to credits-opening, never to a manuscript chapter of the same track.
    const chapters = await ownChapters(api);
    expect(chapters.every((chapter) => chapter.recordedUnavailable === 'unlinked')).toBe(true);
  });

  it('the DAW catalog list and open-download-page answers, detected and not detected', async () => {
    const detected = await createMockApi().dawCatalogList();
    expectMatches(dawCatalogListSchema, detected, 'mock catalog, detected');
    expect(detected[0]?.installed).toBe(true);
    const notDetected = await createMockApi({}, { dawCatalogInstalled: false }).dawCatalogList();
    expectMatches(dawCatalogListSchema, notDetected, 'mock catalog, not detected');
    expect(notDetected[0]?.installed).toBe(false);
    expect(notDetected[0]?.path).toBeUndefined();
    await expect(createMockApi().dawCatalogOpenDownloadPage('reaper')).resolves.toBeUndefined();
    await expect(createMockApi().dawCatalogOpenDownloadPage('not-a-real-daw')).rejects.toThrow(/Unknown DAW catalog entry/);
  });

  it('pronunciation lookup opens for a known source and refuses an unknown one', async () => {
    const api = createMockApi();
    await expect(api.pronunciationLookupOpen('forvo', 'Mock Turtle')).resolves.toBeUndefined();
    await expect(api.pronunciationLookupOpen('youglish', 'café')).resolves.toBeUndefined();
    await expect(api.pronunciationLookupOpen('merriam_webster', 'croquet')).resolves.toBeUndefined();
    await expect(api.pronunciationLookupOpen('howjsay', 'croquet')).resolves.toBeUndefined();
    // @ts-expect-error an unknown source is a build-time error too; the mock also rejects it at runtime.
    await expect(api.pronunciationLookupOpen('wiktionary', 'croquet')).rejects.toThrow(/Unknown pronunciation lookup source/);
  });

  it('the Commons audio link opens for a word the fixture index has, and refuses one it does not', async () => {
    const api = createMockApi();
    await expect(api.pronunciationCommonsAudioOpen('Happy')).resolves.toBeUndefined();
    await expect(api.pronunciationCommonsAudioOpen('gloomy')).rejects.toThrow(/No Wikimedia Commons audio file/);
    await expect(api.pronunciationCommonsAudioOpen('   ')).rejects.toThrow(/empty word/);
  });

  it('the online pronunciation lookup: the key status, a lookup, the cache and a confirmed batch', async () => {
    const api = createMockApi();
    const absent = await api.pronunciationOnlineKeyStatus();
    expectMatches(pronunciationOnlineKeyStatusSchema, absent, 'mock key status');
    expect(absent.present).toBe(false);
    // Nothing is sent without the narrator's own key.
    await expect(api.pronunciationOnlineLookup('croquet')).rejects.toThrow(/key/);
    await expect(api.pronunciationOnlineKeySet('not a key')).rejects.toThrow(/does not look like/);
    const present = await api.pronunciationOnlineKeySet('0b5c1a3e-7d2f-4e6a-9c8b-2f1e0d9c8b7a');
    expectMatches(pronunciationOnlineKeyStatusSchema, present, 'mock key set');
    expect(JSON.stringify(present)).not.toContain('0b5c1a3e');
    const found = await api.pronunciationOnlineLookup('croquet');
    expectMatches(pronunciationOnlineResultSchema, found, 'mock lookup');
    expect(found).toMatchObject({ found: true, cached: false });
    expect((await api.pronunciationOnlineLookup('Croquet')).cached).toBe(true);
    expectMatches(pronunciationOnlineResultSchema, await api.pronunciationOnlineLookup('quorlen'), 'mock lookup, not found');
    // One word only: a passage or a file name is refused, as the host refuses it.
    await expect(api.pronunciationOnlineLookup('The Mock Turtle sighed deeply')).rejects.toThrow(/one word/);
    await expect(api.pronunciationOnlineLookup('C:\\Books\\alice.docx')).rejects.toThrow(/one word/);
    await expect(api.pronunciationOnlineSignUpOpen()).resolves.toBeUndefined();
    expectMatches(pronunciationOnlineKeyStatusSchema, await api.pronunciationOnlineKeyClear(), 'mock key clear');
  });
});

describe('answers of the mock client for the settings, voice, model, transcript and tracks bindings', () => {
  it('the Settings fields of both scopes, and a saved setting', async () => {
    const api = createMockApi();
    expectMatches(settingsForScopeSchema, await api.settingsForScope('global'), 'mock global settings');
    expectMatches(settingsForScopeSchema, await api.settingsForScope('project'), 'mock project settings');
    expectMatches(bootstrapSchema, await api.saveSettings('General', 'global', { log_verbosity: 'verbose' }), 'mock saved settings');
  });

  it('the voice and model install jobs', async () => {
    const api = createMockApi();
    const voice = (await api.assetsList()).assets.find((asset) => asset.kind === 'tts')?.id ?? '';
    const started = await api.ttsInstall(voice);
    for (const job of [
      started,
      await api.ttsInstallState(started.id),
      await api.ttsInstallState(started.id),
      await api.ttsInstallState(started.id),
      await api.ttsInstallCancel(started.id),
    ]) {
      expectMatches(ttsInstallJobSchema, job, 'mock voice install job');
    }
    const model = (await api.assetsList()).assets.find((asset) => asset.kind === 'whisper')?.id ?? '';
    const running = await api.whisperInstall(model);
    for (const job of [
      running,
      await api.whisperInstallState(running.id),
      await api.whisperInstallState(running.id),
      await api.whisperInstallState(running.id),
    ]) {
      expectMatches(whisperInstallJobSchema, job, 'mock model install job');
    }
  });

  it('moving the downloads: the folder picker and the move job, from start to the end, as the mock answers them', async () => {
    const api = createMockApi();
    expectMatches(assetFolderPickSchema, await api.assetsFolderPick(), 'mock folder pick');
    expectMatches(assetMoveStateSchema, await api.assetsMoveState(), 'mock move, idle');
    const started = await api.assetsMoveStart('D:/Audio/Models');
    expectMatches(assetMoveStateSchema, started, 'mock move, started');
    const phases = new Set<string>();
    for (let step = 0; step < 6; step += 1) {
      const state = await api.assetsMoveState();
      expectMatches(assetMoveStateSchema, state, 'mock move, polled');
      phases.add(state.phase);
    }
    expect([...phases]).toEqual(['copying', 'verifying', 'success']);
    const moved = await api.assetsList();
    expectMatches(assetCatalogSchema, moved, 'mock asset list after a move');
    expect([moved.cacheRoot, moved.custom, moved.previousRoot === moved.defaultRoot]).toEqual(['D:/Audio/Models', true, true]);
    await expect(api.assetsMoveStart('E:/Other')).rejects.toThrow(/old copy/);
    await api.assetsMoveKeepOld();
    expect((await api.assetsList()).previousRoot).toBe('');
    await expect(api.assetsMoveStart('relative')).rejects.toThrow(/full path/);
    await api.assetsMoveStart('');
    for (let step = 0; step < 3; step += 1) await api.assetsMoveState();
    const back = await api.assetsList();
    expect([back.cacheRoot === back.defaultRoot, back.custom, back.previousRoot]).toEqual([true, false, 'D:/Audio/Models']);
    await api.assetsMoveDeleteOld();
    await expect(api.assetsMoveDeleteOld()).rejects.toThrow(/no old copy/i);
  });

  it('a move can be cancelled and the folder stays', async () => {
    const api = createMockApi({}, { assetMove: 'copying' });
    await api.assetsMoveStart('D:/Audio/Models');
    expectMatches(assetMoveStateSchema, await api.assetsMoveCancel(), 'mock move, cancelled');
    const list = await api.assetsList();
    expect([list.custom, list.previousRoot]).toEqual([false, '']);
  });

  it('the list of every approved asset, its install job and a verify', async () => {
    const api = createMockApi();
    const catalog = await api.assetsList();
    expectMatches(assetCatalogSchema, catalog, 'mock asset list');
    expect(catalog.assets.map((asset) => asset.kind)).toEqual([
      'tts',
      'tts',
      'tts',
      'tts',
      'whisper',
      'spacy',
      'dictionary',
      'analysis',
      'analysis',
      'analysis',
    ]);
    const voice = catalog.assets[0];
    const started = await api.assetsInstall(voice.kind, voice.id);
    for (const job of [started, await api.assetsInstallState(started.id), await api.assetsInstallState(started.id), await api.assetsInstallState(started.id)]) {
      expectMatches(assetInstallJobSchema, job, 'mock asset install job');
    }
    expect((await api.assetsList()).assets[0].installState).toBe('installed');
    expectMatches(assetInstallJobSchema, await api.assetsInstallCancel(started.id), 'mock asset install cancel');
    expectMatches(assetVerifyResultSchema, await api.assetsVerify(voice.kind, voice.id), 'mock asset verify');
    await api.assetsRemove(voice.kind, voice.id);
    expect((await api.assetsList()).assets[0].installState).toBe('not_installed');
    await expect(api.assetsInstall('moonshine', 'x')).rejects.toThrow(/not in the approved catalog/);
  });

  it('the asset list: the golden lists the analysis tools with their consent facts, and a list without them still parses', async () => {
    const golden = parseWire(assetCatalogSchema, readGolden('assets-list.json'), ctx('assets list'));
    const tools = golden.assets.filter((asset) => asset.kind === 'analysis');
    expect(tools.map((tool) => tool.id)).toEqual(['gliner', 'booknlp-small', 'booknlp-big']);
    expect(new Set(tools.map((tool) => tool.kindLabel))).toEqual(new Set(['Analysis tool']));
    expect(tools[0]).toMatchObject({
      downloadHost: 'huggingface.co, files.pythonhosted.org',
      ramGB: 2,
      minutesPerBook: 2,
      source: 'gliner',
      rank: 1,
      recommended: true,
    });
    // Every file of each is pinned, so each can be installed and none carries a reason it cannot.
    expect(tools.map((tool) => [tool.id, (tool.unavailableReason ?? '').length > 0])).toEqual([
      ['gliner', false],
      ['booknlp-small', false],
      ['booknlp-big', false],
    ]);
    for (const other of golden.assets.filter((asset) => asset.kind !== 'analysis')) expect(other.unavailableReason).toBeUndefined();
    // The mock lists no analysis tool, so it is the older payload: no entry carries a consent fact, and it parses.
    expectMatches(assetCatalogSchema, await createMockApi().assetsList(), 'mock asset list without consent facts');
  });

  it('the first-use gates for a model that is not installed, and a start that goes ahead', async () => {
    const api = createMockApi();
    const model = (await api.assetsList()).assets.find((asset) => asset.kind === 'whisper')?.id ?? '';
    expectMatches(startResultSchema, await api.transcriptStart({ model, chunk: '60', workers: '1', hints: '' }), 'mock transcript start');
    await api.assetsRemove('whisper', model);
    const gate = await api.transcriptStart({ model, chunk: '60', workers: '1', hints: '' });
    expect(gate.status).toBe('asset_required');
    expectMatches(startResultSchema, gate, 'mock transcript first-use gate');
    const chapter = (await ownChapters(api))[0]?.id ?? '';
    expectMatches(teleprompterStartResultSchema, await api.teleprompterStart({ chapter, device: 'Microphone' }), 'mock teleprompter start');
  });

  it.each(['whisper', 'moonshine'] as const)('the teleprompter first-use gate names the engine whose model is missing (%s)', async (engine) => {
    const api = createMockApi({}, { assets: 'missing' });
    const chapter = (await ownChapters(api))[0]?.id ?? '';
    const gate = await api.teleprompterStart({ chapter, device: 'Microphone', engine });
    expectMatches(teleprompterStartResultSchema, gate, `mock teleprompter first-use gate (${engine})`);
    expect(gate.status === 'asset_required' && gate.engine).toBe(engine);
  });

  it('the last completed run, the hints and the equivalence answer', async () => {
    const api = createMockApi();
    expectMatches(lastCompletedSchema, (await api.transcriptLastCompleted()) ?? null, 'mock last completed run');
    expectMatches(hintSuggestionsSchema, await api.transcriptSuggestHints(), 'mock hint suggestions');
    expectMatches(hintsSchema, await api.transcriptHints(), 'mock hints');
    const withMisread = createMockApi({}, { findings: [...WIRE_FINDINGS, WIRE_ONE_WORD_MISREAD] });
    expectMatches(equivalenceAddedSchema, await withMisread.transcriptAddEquivalence(WIRE_ONE_WORD_MISREAD.id), 'mock equivalence');
    expectMatches(equivalenceAddedSchema, await withMisread.transcriptAddEquivalenceWords('mad', 'made'), 'mock typed equivalence');
    const pairs = await withMisread.transcriptEquivalences();
    expectMatches(equivalencesSchema, { pairs }, 'mock equivalences');
    expectMatches(equivalenceRemovedSchema, await withMisread.transcriptRemoveEquivalence(pairs[0]!), 'mock equivalence removal');
  });

  it.each(['available', 'found', 'failed', 'current', 'development', undefined] as const)('the update status the mock host answers (%s)', async (seed) => {
    const api = createMockApi({}, seed ? { update: seed } : {});
    expectMatches(updateStatusSchema, await api.updateStatus(), 'mock update status');
    expectMatches(updateStatusSchema, await api.updateCheck(), 'mock update check');
  });

  it.each(['downloading', 'available', 'download-fails'] as const)('the update download the mock host reports (%s)', async (seed) => {
    vi.useFakeTimers();
    const api = createMockApi({}, { update: seed });
    const started = await api.updateDownload();
    expectMatches(updateJobSchema, started, 'mock update download');
    for (let step = 0; step < 12; step++) {
      await vi.advanceTimersByTimeAsync(300);
      expectMatches(updateJobSchema, await api.updateJobState(started.id), 'mock update job');
    }
    expectMatches(updateJobSchema, await api.updateJobCancel(started.id), 'mock update job cancelled');
  });

  it('the update event the mock host sends when a background check found a release', async () => {
    vi.useFakeTimers();
    const seen: unknown[] = [];
    createMockApi({}, { update: 'found' }).subscribeUpdate((status) => seen.push(status));
    await vi.advanceTimersByTimeAsync(10);
    expect(seen).toHaveLength(1);
    expectMatches(updateStatusSchema, seen[0], 'mock update:status');
  });

  it('the Tracks answers', async () => {
    const api = createMockApi();
    expectMatches(tracksDiscoverySchema, await api.tracksDiscover(), 'mock tracks discovery');
    expectMatches(tracksProjectSchema, await api.tracksList(), 'mock tracks project');
    expectMatches(tracksLiveSchema, await api.tracksLive(), 'mock live tracks');
    // daw_tracks_changed and the read's revision: the host golden parses, the key is required, and the mock sends the event when a track is added in REAPER,
    // with the revision its next read answers.
    expectMatches(tracksChangedSchema, readGolden('daw-tracks-changed.json'), 'daw-tracks-changed.json');
    expect(tracksChangedSchema.safeParse({}).success).toBe(false);
    expect(tracksChangedSchema.safeParse({ revision: 'not hex' }).success).toBe(false);
    expect(tracksChangedSchema.safeParse({ revision: '' }).success).toBe(true);
    expect(tracksLiveSchema.safeParse({ ...(await api.tracksLive()), revision: undefined }).success).toBe(false);
    // TracksStamp: the host golden parses, `saved` is 16 hex digits or '', `live` is one of three, and the mock's answer passes the same schema.
    expectMatches(tracksStampSchema, readGolden('tracks-stamp.json'), 'tracks-stamp.json');
    expectMatches(tracksStampSchema, await api.tracksStamp(), 'mock tracks stamp');
    expect(tracksStampSchema.safeParse({ saved: '', live: 'unknown', revision: '' }).success).toBe(true);
    expect(tracksStampSchema.safeParse({ saved: 'XYZ', live: 'present', revision: '' }).success).toBe(false);
    expect(tracksStampSchema.safeParse({ saved: '', live: 'maybe', revision: '' }).success).toBe(false);
    expect(tracksStampSchema.safeParse({ saved: '', live: 'absent' }).success).toBe(false);
    const changes: unknown[] = [];
    const adds = createMockApi({}, { reaperState: 'no_link' });
    const stopChanges = adds.subscribeTracksChanged((change) => changes.push(change));
    const created = await adds.chapterTrackCreate((await ownChapters(adds))[0].id);
    expect(created.outcome).toBe('created');
    stopChanges();
    expect(changes).toHaveLength(1);
    expectMatches(tracksChangedSchema, changes[0], 'mock daw_tracks_changed');
    expect(changes[0]).toEqual({ revision: (await adds.tracksLive()).revision });
    const folders = createMockApi({}, { trackFolders: true });
    expectMatches(tracksProjectSchema, await folders.tracksList(), 'mock tracks project in folders');
    expectMatches(tracksLiveSchema, await folders.tracksLive(), 'mock live tracks in folders');
    expectMatches(chapterTrackLinksSchema, await folders.chapterTrackLinks(), 'mock chapter links in folders');
    expectMatches(chapterTrackMatchSchema, await folders.chapterTrackMatch((await ownChapters(folders))[0].id), 'mock chapter match in folders');
    const several = createMockApi({}, { tracksCandidates: ['C:/A/A.rpp', 'C:/A/B.rpp'] });
    expectMatches(tracksDiscoverySchema, await several.tracksSelect('C:/A/B.rpp'), 'mock tracks selection');
    expectMatches(tracksDiscoverySchema, await createMockApi({}, { tracksCandidates: [] }).tracksDiscover(), 'mock tracks discovery, none found');
  });

  it('the ChapterTrackMap answers', async () => {
    const api = createMockApi();
    const empty = await api.chapterTrackMapList();
    expectMatches(chapterTrackMappingSchema, empty, 'mock chapter-track map, none confirmed');
    expect(empty.mappings).toHaveLength(0);

    const chapters = await ownChapters(api);
    const confirmed = (await api.chapterTrackSet(chapters[0].id, '{0E4D1D7F-D039-674D-87E6-719376DE95EC}')).link;
    expectMatches(trackMappingSchema, confirmed, 'mock chapter-track map confirmation');
    expect(confirmed.chapterTitle).toBe(chapters[0].title);

    const listed = await api.chapterTrackMapList();
    expectMatches(chapterTrackMappingSchema, listed, 'mock chapter-track map, one confirmed');
    expect(listed.mappings).toHaveLength(1);

    const cleared = await api.chapterTrackUnlink(confirmed.chapterId);
    expectMatches(chapterTrackMappingSchema, cleared, 'mock chapter-track map after unlink');
    expect(cleared.mappings).toHaveLength(0);

    await expect(api.chapterTrackSet('not-a-real-chapter', '{0E4D1D7F-D039-674D-87E6-719376DE95EC}')).rejects.toThrow();
  });

  it('the ChapterFolders answers: clean, nested with its moves, repaired, stale and refused, each through the schema (#2838)', async () => {
    expectMatches(chapterFoldersSchema, await createMockApi().chapterFoldersCheck(), 'mock chapter folders, clean');
    const api = createMockApi({}, { nestedChapters: true });
    const nested = await api.chapterFoldersCheck();
    expectMatches(chapterFoldersSchema, nested, 'mock chapter folders, nested');
    expect(nested.outcome).toBe('nested');
    expect(nested.expected.length).toBeGreaterThan(0);
    const stale = await api.chapterFoldersRepair([]);
    expectMatches(chapterFoldersSchema, stale, 'mock chapter folders, stale');
    expect(stale.outcome).toBe('stale');
    const repaired = await api.chapterFoldersRepair(nested.expected);
    expectMatches(chapterFoldersSchema, repaired, 'mock chapter folders, repaired');
    expect(repaired.outcome).toBe('repaired');
    expect((await api.chapterFoldersCheck()).outcome).toBe('clean');
    const refused = await createMockApi({}, { nestedChapters: true, reaperState: 'recording_elsewhere' }).chapterFoldersCheck();
    expectMatches(chapterFoldersSchema, refused, 'mock chapter folders, refused');
    expect(refused.outcome).toBe('refused');
  });

  // #3271: after a Voice folders project makes a chapter's folder, the folder is only in REAPER until the narrator saves; the host still lists its
  // Narrator (chapterVoices reads what the app made) and records on it, so the mock answers the same.
  it('after ChapterTrackCreate in a Voice folders project, BoothVoiceGet lists the Narrator the app made and the take records on it', async () => {
    const api = createMockApi({}, { reaperState: 'no_link', voiceFolders: true });
    const chapters = await ownChapters(api);
    const created = await api.chapterTrackCreate(chapters[0].id);
    if (created.outcome !== 'created' || !created.voice) throw new Error('expected a created folder with its Narrator');
    const voice = await api.boothVoiceGet(chapters[0].id);
    expect(voice).toMatchObject({ outcome: 'selected', trackGuid: created.voice.guid });
  });

  it("ChapterTrackCreate is refused while the DAW records a take, in the host's words: the Audio engine panel offers no create that REAPER would turn away (walkthrough 2)", async () => {
    const api = createMockApi({}, { reaperState: 'no_link', daw: { transport: { playing: true, recording: true, position: 12 } } });
    const chapters = await ownChapters(api);
    const refused = await api.chapterTrackCreate(chapters[0].id);
    expectMatches(chapterTrackCreateSchema, refused, 'mock chapter track create, DAW recording');
    expect(refused).toMatchObject({ outcome: 'refused', reason: 'recording', message: 'REAPER is recording. Stop the take, then create the track.' });
  });

  it('the ChapterTrackCreate answers: created and linked, each refusal, and a chapter the manuscript does not have', async () => {
    const api = createMockApi({}, { reaperState: 'no_link' });
    const chapters = await ownChapters(api);
    expect((await api.readAloudReaperState(chapters[0].id)).status).toBe('no_link');
    const created = await api.chapterTrackCreate(chapters[0].id);
    expectMatches(chapterTrackCreateSchema, created, 'mock chapter track create, created');
    if (created.outcome !== 'created') throw new Error('expected a created track');
    expect(created.link).toMatchObject({ chapterId: chapters[0].id, trackGuid: created.track.guid });
    expect(created.mappings.filter((mapping) => mapping.chapterId === chapters[0].id)).toHaveLength(1);
    // The host reads the new link: the chapter that had no track is ready to record.
    expect((await api.readAloudReaperState(chapters[0].id)).status).toBe('ready');
    // A second create for the chapter is refused, naming its track (#2958, B2); after Clear, the track's name is taken (F2).
    const second = await api.chapterTrackCreate(chapters[0].id);
    expectMatches(chapterTrackCreateSchema, second, 'mock chapter track create, already linked');
    expect(second).toMatchObject({ outcome: 'refused', reason: 'already_linked' });
    await api.chapterTrackUnlink(chapters[0].id);
    const taken = await api.chapterTrackCreate(chapters[0].id);
    expectMatches(chapterTrackCreateSchema, taken, 'mock chapter track create, name taken');
    expect(taken).toMatchObject({ outcome: 'refused', reason: 'name_taken' });
    await expect(api.chapterTrackCreate('not-a-real-chapter')).rejects.toThrow();
    // `?mockReaperState=no_link` is a chapter with no link: a link chapter sync made on its own does not count, so the Booth's Create a new
    // track adds and links one (the visual state booth / record-unlinked-created).
    const noLink = createMockApi({}, { reaperState: 'no_link', chapterSync: 'ask' });
    await noLink.chapterSyncSetEnabled(true);
    expect((await noLink.chapterTrackMapList()).mappings.some((link) => link.chapterId === 'chapter-1' && link.origin === 'auto')).toBe(true);
    const unlinked = await noLink.chapterTrackCreate('chapter-1');
    expectMatches(chapterTrackCreateSchema, unlinked, 'mock chapter track create, no_link scene');
    expect(unlinked.outcome).toBe('created');
    for (const reaperState of ['unavailable', 'recording_elsewhere'] as const) {
      const refused = await createMockApi({}, { reaperState }).chapterTrackCreate(chapters[0].id);
      expectMatches(chapterTrackCreateSchema, refused, `mock chapter track create, refused (${reaperState})`);
      expect(refused.outcome).toBe('refused');
    }
  });

  it('ChapterCreateOptions lists nothing to choose for a flat project, and the known voices and Extras for a Voice folders project (#3748)', async () => {
    const flat = createMockApi({}, { reaperState: 'no_link' });
    const none = await flat.chapterCreateOptions();
    expectMatches(chapterCreateOptionsSchema, none, 'mock chapter create options, flat');
    expect(none).toMatchObject({ folders: false, voices: [] });
    const api = createMockApi({}, { reaperState: 'no_link', voiceFolders: true });
    await api.voiceTracksSetCharacters('Dragon 🐉', ['dragon']);
    const options = await api.chapterCreateOptions();
    expectMatches(chapterCreateOptionsSchema, options, 'mock chapter create options, folders');
    expect(options).toMatchObject({
      folders: true,
      narrator: 'Narrator',
      voices: [{ name: 'Dragon 🐉', checked: true }],
      extras: { name: 'Extras', checked: true },
    });
  });

  it('ChapterTrackCreate with a choice makes the folder with the Narrator, the chosen voices and Extras in order, and the next options remember it (#3748)', async () => {
    const api = createMockApi({}, { reaperState: 'no_link', voiceFolders: true });
    await api.voiceTracksSetCharacters('Dragon', ['dragon']);
    await api.voiceTracksSetCharacters('Mara', ['mara']);
    const chapters = await ownChapters(api);
    const created = await api.chapterTrackCreate(chapters[1].id, { voices: ['Mara'], extras: true });
    expectMatches(chapterTrackCreateSchema, created, 'mock chapter track create, folder with a choice');
    if (created.outcome !== 'created') throw new Error('expected a created folder');
    expect(created.children?.map((child) => child.name)).toEqual(['Narrator', 'Mara', 'Extras']);
    const live = await api.tracksLive();
    const folder = live.project.tracks.find((track) => track.guid === created.track.guid);
    const names = live.project.tracks
      .filter((track) => (folder?.index ?? -1) < track.index && track.index <= (folder?.index ?? -1) + 3)
      .map((track) => track.name);
    expect(names).toEqual(['Narrator', 'Mara', 'Extras']);
    const options = await api.chapterCreateOptions();
    expect(options.voices).toEqual([
      { name: 'Dragon', checked: false },
      { name: 'Mara', checked: true },
    ]);
  });

  // Walkthrough: the mock marks the Extras track as the host does, so the Booth cannot arm it; a project that gives characters to Extras keeps it a voice.
  it('a created Extras is marked not-a-voice in the project, unless the project gives characters to a track called Extras (#3748)', async () => {
    const kept = createMockApi({}, { reaperState: 'no_link', voiceFolders: true });
    const keptChapters = await ownChapters(kept);
    await kept.chapterTrackCreate(keptChapters[1].id);
    expect((await kept.voiceTracksGet()).notVoiceGuids).toEqual([]);
    const api = createMockApi({}, { reaperState: 'no_link', voiceFolders: true });
    await api.voiceTracksSetCharacters('Extras', []);
    const chapters = await ownChapters(api);
    const created = await api.chapterTrackCreate(chapters[1].id);
    if (created.outcome !== 'created') throw new Error('expected a created folder');
    const extras = created.children?.find((child) => child.name === 'Extras');
    expect(extras).toMatchObject({ notVoice: true });
    expect((await api.voiceTracksGet()).notVoiceGuids).toEqual([extras?.guid.toLowerCase()]);
  });

  it('the ChapterTrackCreate answer in a Voice folders project: a folder with a Narrator, both in the live track list at once', async () => {
    const api = createMockApi({}, { reaperState: 'no_link', voiceFolders: true });
    const chapters = await ownChapters(api);
    const created = await api.chapterTrackCreate(chapters[1].id);
    expectMatches(chapterTrackCreateSchema, created, 'mock chapter track create, folder');
    if (created.outcome !== 'created' || !created.voice) throw new Error('expected a created folder with a voice');
    expect(created.voice.name).toBe('Narrator');
    expect(created.link.trackGuid).toBe(created.track.guid);
    const live = await api.tracksLive();
    const folder = live.project.tracks.find((track) => track.guid === created.track.guid);
    const voice = live.project.tracks.find((track) => track.guid === created.voice?.guid);
    expect(folder).toMatchObject({ isFolder: true, depth: 0, name: created.track.name });
    expect(voice).toMatchObject({ isFolder: false, depth: 1, name: 'Narrator', index: (folder?.index ?? -1) + 1 });
    await api.voiceTracksSetLayout('flat');
    const plain = await api.chapterTrackCreate(chapters[2].id);
    if (plain.outcome !== 'created') throw new Error('expected a created track');
    expect(plain.voice).toBeUndefined();
  });

  it('the ChapterTrackSet, ChapterTrackUnlink and ChapterTrackLinks answers', async () => {
    const api = createMockApi();
    const chapters = await ownChapters(api);
    const ready = await api.chapterTrackLinks();
    expectMatches(chapterTrackLinksSchema, ready, 'mock chapter track links, ready');
    expect(ready.project).toBe('ready');
    expect(ready.tracks.length).toBeGreaterThan(0);

    const [first, second] = WIRE_TRACKS_PROJECT.tracks;
    await api.chapterTrackSet(chapters[0].id, first.guid);
    const moved = await api.chapterTrackSet(chapters[1].id, first.guid);
    expectMatches(chapterTrackSetSchema, moved, 'mock chapter track set, displacing a link');
    expect(moved.displaced?.chapterId).toBe(chapters[0].id);
    const relinked = await api.chapterTrackSet(chapters[1].id, second.guid);
    expect(relinked.displaced).toBeNull();
    expect(relinked.mappings.filter((mapping) => mapping.chapterId === chapters[1].id)).toHaveLength(1);

    const unlinked = await api.chapterTrackUnlink(chapters[1].id);
    expectMatches(chapterTrackMappingSchema, unlinked, 'mock chapter track unlink');
    expect(unlinked.mappings).toHaveLength(0);
    await expect(api.chapterTrackSet('not-a-real-chapter', first.guid)).rejects.toThrow();

    const noProject = await createMockApi({}, { tracksCandidates: [] }).chapterTrackLinks();
    expectMatches(chapterTrackLinksSchema, noProject, 'mock chapter track links, no project');
    expect(noProject.project).toBe('none');
    expect(noProject.tracks).toHaveLength(0);
  });

  it("TrackSelectInReaper selects the track, and agrees with the host's golden for standalone; the golden's unsupported parses", async () => {
    const golden = z.record(z.string(), trackSelectResultSchema).parse(readGolden('track-select-results.json'));
    const [first] = WIRE_TRACKS_PROJECT.tracks;

    const selected = await createMockApi().trackSelectInReaper(first.guid);
    expectMatches(trackSelectResultSchema, selected, 'mock track select');
    expect(selected).toEqual({ outcome: 'selected', trackGuid: first.guid });

    const standalone = await createMockApi({}, { reaperState: 'unavailable' }).trackSelectInReaper(first.guid);
    expectMatches(trackSelectResultSchema, standalone, 'mock track select, standalone');
    expect([standalone.outcome, standalone.reason]).toEqual([golden.standalone.outcome, golden.standalone.reason]);

    // A DAW that cannot select a track from this app (no `track_select` capability): the host's own refusal, the one the experimental switch had.
    expect([golden.unsupported.outcome, golden.unsupported.reason]).toEqual(['refused', 'unsupported']);

    await expect(createMockApi().trackSelectInReaper('')).rejects.toThrow();
  });

  it('the ChapterRegionsPreview and ChapterRegionsCreate answers', async () => {
    const api = createMockApi();
    const chapters = await ownChapters(api);
    const [first] = WIRE_TRACKS_PROJECT.tracks;
    await api.chapterTrackSet(chapters[0].id, first.guid);
    const plan = await api.chapterRegionsPreview(first.guid, first.guid);
    expectMatches(chapterRegionPlanSchema, plan, 'mock chapter regions preview');
    expect(plan.rows.map((row) => row.kind)).toEqual(['opening', 'chapter', 'closing']);
    expect(plan.skipped.length).toBeGreaterThan(0);
    const created = await api.chapterRegionsCreate(first.guid, '', false);
    expectMatches(chapterRegionsCreatedSchema, created, 'mock chapter regions created');
    expect(created.sent).toBe(2);

    const noProject = createMockApi({}, { tracksCandidates: [] });
    expectMatches(chapterRegionPlanSchema, await noProject.chapterRegionsPreview('', ''), 'mock chapter regions, no project');
    await expect(noProject.chapterRegionsCreate('', '', false)).rejects.toThrow();
  });

  it('the chapter list carries recorded seconds only for a chapter with a linked track', async () => {
    const api = createMockApi();
    const chapters = await ownChapters(api);
    expectMatches(chaptersSchema, chapters, 'mock chapters, nothing linked');
    expect(chapters.every((chapter) => chapter.recordedUnavailable === 'unlinked' && chapter.recordedSeconds === undefined)).toBe(true);

    const [first] = WIRE_TRACKS_PROJECT.tracks;
    await api.chapterTrackSet(chapters[0].id, first.guid);
    const linked = await ownChapters(api);
    expectMatches(chaptersSchema, linked, 'mock chapters, one linked');
    expect(linked[0].recordedSeconds).toBeGreaterThan(0);
    expect(linked[0].recordedUnavailable).toBeUndefined();
  });

  it('the ChapterTrackMatch answers', async () => {
    const api = createMockApi();
    const chapters = await ownChapters(api);
    const matched = await api.chapterTrackMatch(chapters[0].id);
    expectMatches(chapterTrackMatchSchema, matched, 'mock chapter-track match, matched by name');
    expect(matched.status).toBe('matched');
    expect(matched.recordedEnd).not.toBeNull();

    const last = chapters[chapters.length - 1].id;
    const unmatched = await api.chapterTrackMatch(last);
    expectMatches(chapterTrackMatchSchema, unmatched, 'mock chapter-track match, no track');
    expect(unmatched.status).toBe('none');
    expect(unmatched.track).toBeNull();

    await api.chapterTrackSet(last, '{DA2D209F-D10F-5E46-93E7-098D96499ED0}');
    const confirmed = await api.chapterTrackMatch(last);
    expectMatches(chapterTrackMatchSchema, confirmed, 'mock chapter-track match, confirmed');
    expect(confirmed.status).toBe('confirmed');

    await expect(api.chapterTrackMatch('not-a-real-chapter')).rejects.toThrow();
  });

  it('the line-identity state through a stamp and a read run, and its seeded states', async () => {
    vi.useFakeTimers();
    const api = createMockApi();
    const seen: unknown[] = [];
    api.subscribeLineIdentity((state) => seen.push(structuredClone(state)));
    expectMatches(
      lineIdentityStartResultSchema,
      await api.lineIdentityStamp([{ itemGuid: '{A}', lineId: 'c-0001', text: 'Chapter One' }], false),
      'mock stamp start',
    );
    await vi.advanceTimersByTimeAsync(300);
    expectMatches(lineIdentityStartResultSchema, await api.lineIdentityRead(), 'mock read start');
    await vi.advanceTimersByTimeAsync(300);
    expect(seen.length).toBeGreaterThan(3);
    for (const state of seen) expectMatches(lineIdentityStateSchema, state, 'mock lineidentity:state');
    expectMatches(lineIdentityStateSchema, await api.lineIdentityState(), 'mock line-identity state');
    for (const seed of ['success', 'conflict', 'error'] as const) {
      expectMatches(lineIdentityStateSchema, await createMockApi({}, { lineIdentity: seed }).lineIdentityState(), `mock line-identity seed ${seed}`);
    }
  });

  it('lineIdentityStamp refuses an empty row list, the way the Go service does', async () => {
    await expect(createMockApi().lineIdentityStamp([], false)).rejects.toThrow(/select at least one item/);
  });

  it('the pickups state through import, export, resolve and count, and its seeded states', async () => {
    vi.useFakeTimers();
    const api = createMockApi();
    const seen: unknown[] = [];
    api.subscribePickups((state) => seen.push(structuredClone(state)));
    const imported = await api.pickupsImport('start,note,tag\n1.5,Mispronounced,narrator\n9.25,Second pickup,\n');
    expectMatches(pickupsImportResultSchema, imported, 'mock import start');
    expect(imported.rowErrors).toEqual([]);
    await vi.advanceTimersByTimeAsync(300);
    expectMatches(pickupsStartResultSchema, await api.pickupsResolve(1.5), 'mock resolve start');
    await vi.advanceTimersByTimeAsync(300);
    expectMatches(pickupsStartResultSchema, await api.pickupsExport(), 'mock export start');
    await vi.advanceTimersByTimeAsync(300);
    expectMatches(pickupsStartResultSchema, await api.pickupsCount(), 'mock count start');
    await vi.advanceTimersByTimeAsync(300);
    expect(seen.length).toBeGreaterThan(5);
    for (const state of seen) expectMatches(pickupsStateSchema, state, 'mock pickups:state');
    expectMatches(pickupsStateSchema, await api.pickupsState(), 'mock pickups state');
    for (const seed of ['import-success', 'next-success', 'export-success', 'error'] as const) {
      expectMatches(pickupsStateSchema, await createMockApi({}, { pickups: seed }).pickupsState(), `mock pickups seed ${seed}`);
    }
  });

  it('the pickups state through reopen and list markers: a resolved pickup reopens and the markers carry both states', async () => {
    vi.useFakeTimers();
    const api = createMockApi({}, { pickups: 'import-success' });
    const seen: unknown[] = [];
    api.subscribePickups((state) => seen.push(structuredClone(state)));
    await api.pickupsResolve(42);
    await vi.advanceTimersByTimeAsync(300);
    expectMatches(pickupsStartResultSchema, await api.pickupsListMarkers(), 'mock list markers start');
    await vi.advanceTimersByTimeAsync(300);
    expect((await api.pickupsState()).markers).toEqual([
      { start: 9.25, state: 'open', tag: 'narrator', note: 'Mispronounced "labyrinthine"' },
      { start: 42, state: 'done', tag: '', note: 'Dog barked in the background' },
    ]);
    expectMatches(pickupsStartResultSchema, await api.pickupsReopen(42.1), 'mock reopen start');
    await vi.advanceTimersByTimeAsync(300);
    expect(await api.pickupsState()).toMatchObject({ phase: 'success', message: 'Marked this pickup open again.', markers: [] });
    await api.pickupsReopen(42);
    await vi.advanceTimersByTimeAsync(300);
    expect(await api.pickupsState()).toMatchObject({ phase: 'error', message: 'No resolved pickup was found at that position.' });
    for (const state of seen) expectMatches(pickupsStateSchema, state, 'mock pickups:state');
    await expect(api.pickupsReopen(-1)).rejects.toThrow(/pickup position/);
    await expect(api.pickupsReopen(Number.NaN)).rejects.toThrow(/pickup position/);
  });

  it('pickupsImport reports every unusable row and throws when none are usable', async () => {
    const api = createMockApi();
    await expect(api.pickupsImport('not-a-number,First\n')).rejects.toThrow(/no valid pickups/);
    const result = await api.pickupsImport('1.5,Good row\nnot-a-number,Bad row\n');
    expect(result.rowErrors).toEqual(['line 2: could not parse this row']);
  });

  it('the render-config state through a configure run, and its seeded states', async () => {
    vi.useFakeTimers();
    const api = createMockApi();
    const seen: unknown[] = [];
    api.subscribeRenderConfig((state) => seen.push(structuredClone(state)));
    expectMatches(renderConfigSuggestedFolderSchema, await api.renderConfigSuggestFolder(), 'mock suggested folder');
    expectMatches(renderConfigStartResultSchema, await api.renderConfigConfigure('C:/Books/Alice/renders'), 'mock configure start');
    await vi.advanceTimersByTimeAsync(300);
    expect(seen.length).toBeGreaterThan(1);
    for (const state of seen) expectMatches(renderConfigStateSchema, state, 'mock renderconfig:state');
    expectMatches(renderConfigStateSchema, await api.renderConfigState(), 'mock render-config state');
    for (const seed of ['success', 'no-regions', 'error'] as const) {
      expectMatches(renderConfigStateSchema, await createMockApi({}, { renderConfig: seed }).renderConfigState(), `mock render-config seed ${seed}`);
    }
  });

  it('renderConfigConfigure refuses an empty folder, the way the Go service does', async () => {
    await expect(createMockApi().renderConfigConfigure('   ')).rejects.toThrow(/output folder is required/);
  });

  it('the cleanup-tools state through a launch, and its seeded states', async () => {
    vi.useFakeTimers();
    const api = createMockApi();
    const seen: unknown[] = [];
    api.subscribeCleanupTools((state) => seen.push(structuredClone(state)));
    expectMatches(cleanupToolsStartResultSchema, await api.cleanupToolsLaunch('repair_pops_clicks'), 'mock cleanup launch start');
    await vi.advanceTimersByTimeAsync(300);
    expect(seen.length).toBeGreaterThan(2);
    for (const state of seen) expectMatches(cleanupToolsStateSchema, state, 'mock cleanuptools:state');
    expectMatches(cleanupToolsStateSchema, await api.cleanupToolsState(), 'mock cleanup-tools state');
    for (const seed of ['launched', 'error'] as const) {
      expectMatches(cleanupToolsStateSchema, await createMockApi({}, { cleanupTools: seed }).cleanupToolsState(), `mock cleanup-tools seed ${seed}`);
    }
  });

  it('the project-state check against the last comparison baseline', async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi();
      const seen: ProjectStateState[] = [];
      api.subscribeProjectState((state) => seen.push(structuredClone(state)));
      expectMatches(projectStateStartResultSchema, await api.projectStateCheck(), 'mock project-state check start');
      await vi.advanceTimersByTimeAsync(200);
      for (const state of seen) expectMatches(projectStateStateSchema, state, 'mock projectstate:state');
      const checked = seen[seen.length - 1];
      const baseline = (await api.transcriptLastCompleted())?.projectChangeCount;
      expect(baseline).toBe(41);
      const changed = await api.projectStateChangedSince(checked.changeCount ?? 0, baseline ?? 0);
      expectMatches(projectStateChangedSchema, changed, 'mock project-state changed since');
      expect(changed.changed).toBe(true);
      await expect(createMockApi({}, { projectState: 'error' }).projectStateCheck()).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it('cleanupToolsLaunch refuses a tool off the allow-list, the way the Go service does', async () => {
    await expect(createMockApi().cleanupToolsLaunch('40209' as never)).rejects.toThrow(/unknown cleanup tool/);
  });

  it('dawCapabilities and its subscribe emit the same picture, and match the host goldens for every launch kind', async () => {
    const api = createMockApi();
    expectMatches(dawCapabilitiesSchema, await api.dawCapabilities(), 'mock daw capabilities (default REAPER seed)');
    const seen: unknown[] = [];
    const unsubscribe = api.subscribeDawCapabilities((state) => seen.push(structuredClone(state)));
    expect(seen).toHaveLength(1);
    expectMatches(dawCapabilitiesSchema, seen[0], 'mock daw_capabilities_changed');
    unsubscribe();

    const standalone = await createMockApi({}, { daw: { daw: 'none' } }).dawCapabilities();
    expectMatches(dawCapabilitiesSchema, standalone, 'mock daw capabilities (standalone)');
    expect(standalone).toEqual(readGolden('daw-capabilities-standalone.json'));

    const audacity = await createMockApi({}, { daw: { daw: 'Audacity' } }).dawCapabilities();
    expectMatches(dawCapabilitiesSchema, audacity, 'mock daw capabilities (Audacity)');
    expect(audacity).toEqual(readGolden('daw-capabilities-audacity.json'));

    const builtIn = await createMockApi({}, { daw: { daw: 'Built-in' } }).dawCapabilities();
    expectMatches(dawCapabilitiesSchema, builtIn, 'mock daw capabilities (built-in recorder)');
    expect(builtIn).toEqual(readGolden('daw-capabilities-builtin.json'));

    // The host's own "daw-capabilities-reaper" golden is a REAPER launch with no live bridge at all (Bridge: false); the
    // mock's disconnected seed is the same shape.
    const disconnectedReaper = await createMockApi({}, { daw: { daw: 'REAPER', connected: false } }).dawCapabilities();
    expectMatches(dawCapabilitiesSchema, disconnectedReaper, 'mock daw capabilities (REAPER, not connected)');
    expect(disconnectedReaper).toEqual(readGolden('daw-capabilities-reaper.json'));
    // REAPER's Describer: punch is native and not destructive whether REAPER answers or not.
    expect(disconnectedReaper.capabilities.punch).toMatchObject({ mode: 'native' });
    expect(disconnectedReaper.capabilities.punch?.destructive).toBeUndefined();
    expect((await api.dawCapabilities()).capabilities.punch).toMatchObject({ mode: 'native' });
    // delete_range moves the cut audio to the muted Cuts track: cut_range is Experimental, native and not destructive.
    expect(disconnectedReaper.capabilities.cut_range).toMatchObject({ level: 'experimental', mode: 'native' });
    expect(disconnectedReaper.capabilities.cut_range?.destructive).toBeUndefined();
    // apply_fx_range puts take FX on a split piece and remove_fx_range takes them off: fx_range is Experimental, native and not
    // destructive.
    expect(disconnectedReaper.capabilities.fx_range).toMatchObject({ level: 'experimental', mode: 'native' });
    expect(disconnectedReaper.capabilities.fx_range?.destructive).toBeUndefined();
    // stack_takes makes later reads takes of the first read and moves their items to the Cuts track: Experimental, native and
    // not destructive.
    expect(disconnectedReaper.capabilities.stack_takes).toMatchObject({ level: 'experimental', mode: 'native' });
    expect(disconnectedReaper.capabilities.stack_takes?.destructive).toBeUndefined();
  });

  it('dawCapabilities reports a connected-but-unreachable REAPER as not_running, except the heartbeat capability itself', async () => {
    const state = await createMockApi({}, { daw: { daw: 'REAPER', connected: true, reachable: false } }).dawCapabilities();
    expect(state.reachable).toBe(false);
    expect(state.capabilities.navigate).toMatchObject({ available: false, reason: 'not_running' });
    expect(state.capabilities.heartbeat).toMatchObject({ available: true });
  });

  it('dawCapabilities reports every capability a linked, answering REAPER builds as available, with no setting to turn it on', async () => {
    const live = await createMockApi({}, { daw: {} }).dawCapabilities();
    for (const [key, support] of Object.entries(live.capabilities)) {
      if (support.level === 'supported' || support.level === 'experimental') expect(support, key).toMatchObject({ available: true });
    }
    expect(live.capabilities.punch).toMatchObject({ level: 'experimental', available: true });
  });

  // SN-D2: the call result and the capability depth fields.
  it('dawGapPlaces parses the host golden and the mock answers the same shape', async () => {
    expectMatches(dawGapPlacesSchema, readGolden('daw-gap-places.json'), 'daw-gap-places.json');
    const answered = await createMockApi().dawLocateGaps('5', [{ itemId: '{ITEM}', start: 1, end: 2 }]);
    expectMatches(dawGapPlacesSchema, answered, 'the mock');
  });

  it('dawResult parses the host goldens and rejects an undo count outside 0..12', () => {
    expectMatches(dawResultSchema, readGolden('daw-result-ok.json'), 'daw-result-ok.json');
    expectMatches(dawResultSchema, readGolden('daw-result-refused-stale.json'), 'daw-result-refused-stale.json');
    expectMatches(dawResultSchema, readGolden('daw-result-refused-recording.json'), 'daw-result-refused-recording.json');
    expectMatches(dawResultSchema, readGolden('daw-result-multi-step.json'), 'daw-result-multi-step.json');
    const ok = { ok: true, changed: true, message: 'Marker added.', undoSteps: 1 };
    expect(dawResultSchema.safeParse({ ...ok, undoSteps: -1 }).success).toBe(false);
    expect(dawResultSchema.safeParse({ ...ok, undoSteps: 13 }).success).toBe(false);
    expect(dawResultSchema.safeParse({ ...ok, undoSteps: 1.5 }).success).toBe(false);
  });

  // SN-D42: the refusal codes, `stale` and `recording`, beside the sentence.
  it('schema-accepts-the-code-and-nothing-else: dawResult takes code "stale" or "recording" and rejects any other code', () => {
    const golden = dawResultSchema.parse(readGolden('daw-result-refused-stale.json'));
    expect(golden.code).toBe('stale');
    expect(golden.refused).toBe(golden.message);
    const sentence = 'The project changed in REAPER since this was read. Read it again, then try again.';
    const stale = { ok: false, changed: false, message: sentence, undoSteps: 0, refused: sentence, code: 'stale' };
    expect(dawResultSchema.safeParse(stale).success).toBe(true);
    expect(dawResultSchema.parse(readGolden('daw-result-refused-recording.json')).code).toBe('recording');
    expect(dawResultSchema.parse({ ...stale, code: null }).code).toBeUndefined();
    for (const code of ['Stale', 'track_missing', 'Recording', '']) expect(dawResultSchema.safeParse({ ...stale, code }).success, code).toBe(false);
    expect(dawResultSchema.safeParse({ ...stale, undoSteps: 13 }).success).toBe(false);
  });

  it('dawCapabilities carries destructive and mode only where the declaration sets them, and rejects an unknown mode', async () => {
    const api = createMockApi({}, { daw: { reachable: false, depth: { punch: { destructive: true, mode: 'steps' }, record: { mode: 'native' } } } });
    const state = await api.dawCapabilities();
    expectMatches(dawCapabilitiesSchema, state, 'mock daw capabilities (with depth)');
    expect(state.capabilities.punch).toMatchObject({ available: false, reason: 'not_running', destructive: true, mode: 'steps' });
    expect(state.capabilities.record).toMatchObject({ mode: 'native' });
    expect(state.capabilities.record).not.toHaveProperty('destructive');
    expect(state.capabilities.markers).not.toHaveProperty('mode');
    const golden = dawCapabilitiesSchema.parse(readGolden('daw-capabilities-reaper.json'));
    const withMode = (mode: string) => ({
      ...golden,
      capabilities: { ...golden.capabilities, punch: { ...golden.capabilities.punch, destructive: true, mode } },
    });
    expect(dawCapabilitiesSchema.safeParse(withMode('steps')).success).toBe(true);
    expect(dawCapabilitiesSchema.safeParse(withMode('other')).success).toBe(false);
  });

  it('providerCapabilities matches the host goldens on Windows and on the Linux development host', async () => {
    const windows = await createMockApi().providerCapabilities();
    expectMatches(providerCapabilitiesSchema, windows, 'mock provider capabilities (default Windows seed)');
    expect(windows).toEqual(readGolden('provider-capabilities-windows.json'));

    const linux = await createMockApi({}, { providers: { platform: 'linux' } }).providerCapabilities();
    expectMatches(providerCapabilitiesSchema, linux, 'mock provider capabilities (Linux development host)');
    expect(linux).toEqual(readGolden('provider-capabilities-linux.json'));
    expect(linux.asr.moonshine?.support).toMatchObject({ available: false, reason: 'unsupported' });
    expect(linux.capture.dshow?.default).toBe(false);
  });

  it('providerCapabilities reports an installed count only for an asset kind with a catalog', async () => {
    const state = await createMockApi({}, { providers: { installed: { whisper: 2, tts: 0 } } }).providerCapabilities();
    expectMatches(providerCapabilitiesSchema, state, 'mock provider capabilities (seeded installs)');
    expect(state.asr.whisper?.asset).toEqual({ kind: 'whisper', installed: 2 });
    expect(state.tts.piper?.asset).toEqual({ kind: 'tts', installed: 0 });
    expect(state.asr.moonshine?.asset).toEqual({ kind: 'moonshine' });
    expect(state.pronunciation.cmu?.asset).toBeUndefined();
  });

  it('masteringProviders and masteringChooseProvider match the host goldens (mastering port)', async () => {
    const none = await createMockApi({}, { mastering: { hasProject: false } }).masteringProviders();
    expectMatches(masteringProvidersSchema, none, 'mock mastering chains (no project)');
    expect(none).toEqual(readGolden('mastering-providers-no-project.json'));

    const api = createMockApi();
    const chosen = await api.masteringChooseProvider('builtin');
    expectMatches(masteringProvidersSchema, chosen, 'mock mastering chains (builtin chosen)');
    expect(chosen).toEqual(readGolden('mastering-providers-builtin-chosen.json'));
    // The DAW row is Experimental: it can be chosen, and the project masters with it.
    const daw = await api.masteringChooseProvider('daw');
    expectMatches(masteringProvidersSchema, daw, 'mock mastering chains (daw chosen)');
    expect(daw).toEqual(readGolden('mastering-providers-daw-chosen.json'));
    // The Audacity row is Experimental too: it can be chosen the same way.
    const audacity = await api.masteringChooseProvider('audacity');
    expectMatches(masteringProvidersSchema, audacity, 'mock mastering chains (audacity chosen)');
    expect(audacity).toEqual(readGolden('mastering-providers-audacity-chosen.json'));
    // A row this version does not have is refused, and the saved choice stays.
    await expect(api.masteringChooseProvider('dolby-atmos')).rejects.toThrow('There is no mastering chain called "dolby-atmos".');
    expect((await api.masteringProviders()).choice).toBe('audacity');
    expect((await api.masteringChooseProvider('')).choice).toBeNull();

    // A row not available on this computer (the chain card's off row): refused with its sentence, as chooseMasteringProvider does.
    const off = createMockApi({}, { mastering: { unavailable: { audacity: "Audacity's effect macro is not available on this computer." } } });
    const offState = await off.masteringProviders();
    expectMatches(masteringProvidersSchema, offState, 'mock mastering chains (a row not available here)');
    expect(offState.providers.find((row) => row.name === 'audacity')?.support).toEqual({
      level: 'unsupported',
      available: false,
      reason: 'unsupported',
      message: "Audacity's effect macro is not available on this computer.",
    });
    await expect(off.masteringChooseProvider('audacity')).rejects.toThrow("Audacity's effect macro is not available on this computer.");

    const stale = await createMockApi({}, { mastering: { choice: 'dolby-atmos' } }).masteringProviders();
    expectMatches(masteringProvidersSchema, stale, 'mock mastering chains (a stored choice this version does not have)');
    expect(stale).toEqual(readGolden('mastering-providers-unknown-choice.json'));
  });

  it('the DAW choice while the app opens REAPER: the host golden and the mock agree on the state, the start and the bridge', async () => {
    const golden = parseWire(dawChoiceSchema, readGolden('daw-choice-starting.json'), ctx('daw choice starting'));
    expect({ state: golden.state, starting: golden.starting !== null, bridge: golden.bridge }).toEqual({
      state: 'starting',
      starting: true,
      bridge: { installed: true, startsWithReaper: true, problem: null },
    });
    for (const name of ['default', 'found', 'linked'] as const) {
      parseWire(dawChoiceSchema, readGolden(`daw-choice-${name}.json`), ctx(`daw choice ${name}`));
    }
    const mock = await createMockApi({}, { dawChoice: { linkedFile: 'Alice.rpp', bridge: false, starting: true }, daw: { connected: false } }).dawChoice();
    expectMatches(dawChoiceSchema, mock, 'mock daw choice (starting)');
    expect({ state: mock.state, starting: mock.starting !== null, bridge: mock.bridge }).toEqual({
      state: golden.state,
      starting: true,
      bridge: golden.bridge,
    });
  });

  it("the project's DAW choice: the mock passes the schema, lists every engine and links the one .rpp found", async () => {
    const linked = await createMockApi().dawChoice();
    expectMatches(dawChoiceSchema, linked, 'mock daw choice (linked, connected)');
    expect(linked.options.map((option) => option.daw)).toEqual(['REAPER', 'Audacity', 'Built-in']);
    const found = createMockApi({}, { dawChoice: { linkedFile: null, foundFiles: ['Alice.rpp'] }, daw: { connected: false } });
    const before = await found.dawChoice();
    expectMatches(dawChoiceSchema, before, 'mock daw choice (found)');
    // The mock words the same facts as the host's golden for a folder holding one .rpp.
    const golden = parseWire(dawChoiceSchema, readGolden('daw-choice-found.json'), ctx('daw choice'));
    expect({ daw: before.daw, source: before.source, state: before.state, linkedFile: before.linkedFile }).toEqual({
      daw: golden.daw,
      source: golden.source,
      state: golden.state,
      linkedFile: golden.linkedFile,
    });
    const after = await found.dawLinkFound();
    expectMatches(dawChoiceSchema, after, 'mock daw choice (after linking)');
    expect({ state: after.state, linkedFile: after.linkedFile, chosen: after.chosen }).toEqual({ state: 'linked', linkedFile: 'Alice.rpp', chosen: 'REAPER' });
    // No setting keeps the built-in recorder off: choosing it is taken.
    const experimental = createMockApi({}, { dawChoice: { linkedFile: null, foundFiles: ['Alice.rpp'] }, daw: { connected: false } });
    const builtin = await experimental.dawChoose('Built-in');
    expect({ daw: builtin.daw, state: builtin.state }).toEqual({ daw: 'Built-in', state: 'app' });
    expect((await experimental.recorderState()).engine).toBe('builtin');
    await expect(createMockApi({}, { dawChoice: { linkedFile: null, foundFiles: ['a.rpp', 'b.rpp'] } }).dawLinkFound()).rejects.toThrow(
      '2 REAPER project files',
    );
    expect(() => parseWire(dawChoiceSchema, { ...golden, path: 'C:/x.rpp' }, ctx('daw choice'))).toThrow();
  });

  it('the Audacity link: every seeded state passes the schema, the sentences match the host goldens, and the first-start steps move it on', async () => {
    const audacity = (audacityLink: AudacityLinkMockSeed | undefined) => createMockApi({}, { daw: { daw: 'Audacity' }, audacityLink });
    const read = async (seed: AudacityLinkMockSeed) => {
      const link = await audacity(seed).audacityLink();
      expectMatches(audacityLinkSchema, link, 'mock AudacityLink');
      return link;
    };
    // The same facts as the host's goldens (bindings_audacity_link_test.go): the mock's sentences are the host's.
    const strip = ({ heardSecondsAgo: _heard, ...rest }: { heardSecondsAgo: number | null }) => rest;
    const golden = (file: string) => readGolden(file) as { heardSecondsAgo: number | null };
    expect(strip(await read({ module: 'on', linkedFile: null }))).toEqual({ ...strip(golden('audacity-link-not-running.json')) });
    expect(strip(await read({ module: 'unknown' }))).toEqual(strip(golden('audacity-link-first-start.json')));
    expect(strip(await read({ module: 'on', running: true, pipe: 'silent' }))).toEqual(strip({ ...golden('audacity-link-dialog.json') }));
    for (const file of ['audacity-link-answering-linked.json', 'audacity-link-not-chosen.json']) expectMatches(audacityLinkSchema, readGolden(file), file);
    for (const name of Object.keys(AUDACITY_LINK_MOCK_SEEDS) as AudacityLinkMockName[]) {
      const link = await read(AUDACITY_LINK_MOCK_SEEDS[name]);
      expect(link.chosen, name).toBe(true);
      expect(link.message.length, name).toBeGreaterThan(10);
    }
    // An install that looks like Audacity 4 does not tick "Audacity 3 is installed" while the card says it cannot be linked (audacitylink.steps).
    expect((await read(AUDACITY_LINK_MOCK_SEEDS.audacity4)).steps.find((step) => step.id === 'installed')?.done).toBe(false);
    expect((await read(AUDACITY_LINK_MOCK_SEEDS['module-off'])).steps.find((step) => step.id === 'installed')?.done).toBe(true);
    // A project that records elsewhere reads nothing from Audacity.
    expect((await createMockApi().audacityLink()).chosen).toBe(false);

    // The two-start procedure, step by step.
    const api = audacity({ module: 'unknown' });
    expect((await api.audacityLink()).action).toBe('launch');
    await expect(api.audacityEnableModule()).rejects.toThrow(/start Audacity once/);
    await api.launchDaw();
    const firstStart = await api.audacityLink();
    expect(firstStart).toMatchObject({ state: 'module_off', running: true, action: 'none' });
    await expect(api.audacityEnableModule()).rejects.toThrow(/Close it first/);
    expect(await api.audacityLinkCheck()).toMatchObject({ running: false, action: 'enable_module' });
    expect(await api.audacityEnableModule()).toMatchObject({ state: 'not_running', action: 'launch' });
    await api.launchDaw();
    expect(await api.audacityLink()).toMatchObject({ state: 'answering', openProject: 'unlabelled' });
    const linked = await api.audacityLinkOpenProject();
    expect(linked).toMatchObject({ openProject: 'linked', linked: true });
    expectMatches(audacityLinkSchema, linked, 'mock link after linking the open project');
    // The label stays in the open project but nothing records its id any more: the card says the project is not linked, as the host does, not that it belongs to another one.
    const unlinked = await api.audacityUnlink();
    expect(unlinked).toMatchObject({ linked: false, linkedFile: null, openProject: 'unlabelled' });
    expect(unlinked.message).not.toMatch(/different project/);
    await expect(audacity({ module: 'on' }).audacityLinkOpenProject()).rejects.toThrow(/did not answer/);
  });

  it('subscribeAudacityLink pushes every change, and the schema rejects a missing sentence, an unknown state and an extra key', async () => {
    const api = createMockApi({}, { daw: { daw: 'Audacity' }, audacityLink: { module: 'on', running: true, pipe: 'answering', openProject: 'unlabelled' } });
    const pushed: unknown[] = [];
    const stop = api.subscribeAudacityLink((state) => pushed.push(structuredClone(state)));
    await api.audacityLinkOpenProject();
    stop();
    await api.audacityUnlink();
    expect(pushed).toHaveLength(1);
    expectMatches(audacityLinkSchema, pushed[0], 'mock audacity_link_changed');
    const valid = readGolden('audacity-link-answering-linked.json') as Record<string, unknown>;
    expect(audacityLinkSchema.safeParse(valid).success).toBe(true);
    expect(audacityLinkSchema.safeParse({ ...valid, message: '' }).success).toBe(false);
    expect(audacityLinkSchema.safeParse({ ...valid, state: 'asleep' }).success).toBe(false);
    expect(audacityLinkSchema.safeParse({ ...valid, linkedFile: 'C:/Audio/Book.aup3', path: 'C:/Audio/Book.aup3' }).success).toBe(false);
    expect(audacityLinkSchema.safeParse({ ...valid, heardSecondsAgo: -1 }).success).toBe(false);
    expect(audacityLinkSchema.safeParse({ ...valid, steps: [] }).success).toBe(false);
  });

  it('the built-in recorder matches the host goldens and records a take', async () => {
    const none = await createMockApi({}, { recording: { hasProject: false } }).recorderState();
    expectMatches(recorderStateSchema, none, 'mock recorder (no project)');
    expect(none).toEqual(readGolden('recorder-state-no-project.json'));
    expectMatches(recorderStateSchema, readGolden('recorder-state-recording.json'), 'recorder-state-recording.json');
    expect(await createMockApi().recorderDevices()).toEqual(readGolden('recorder-devices.json'));
    expectMatches(recorderDevicesResultSchema, await createMockApi({}, { recording: { devices: 'error' } }).recorderDevices(), 'mock recorder devices (error)');

    const api = createMockApi({}, { recording: { takes: 'none' } });
    const states: unknown[] = [];
    const levels: unknown[] = [];
    api.subscribeRecorderState((state) => states.push(state));
    api.subscribeRecorderLevel((level) => levels.push(level));
    // The project records with its DAW until the narrator chooses the built-in recorder (DawChoose), then the Booth's Record takes.
    await api.dawChoose('Built-in');
    expect((await api.recorderState()).engine).toBe('builtin');
    await api.saveSettings('Teleprompter', 'global', { input_device: 'Analogue 1 + 2 (Focusrite USB Audio)' });
    expect(await api.readAloudRecordStart('c-0001')).toEqual({ outcome: 'started' });
    const recording = await api.recorderState();
    expectMatches(recorderStateSchema, recording, 'mock recorder (recording)');
    expect(recording).toMatchObject({ phase: 'recording', take: 'Take 001' });
    expect(await api.readAloudRecordStop()).toEqual({ outcome: 'stopped' });
    await vi.waitFor(async () => expect((await api.recorderState()).phase).toBe('idle'));
    const done = await api.recorderState();
    expectMatches(recorderStateSchema, done, 'mock recorder (a take finished)');
    expect(done.takes.map((take) => take.name)).toEqual(['Take 001']);
    expect(done.last?.name).toBe('Take 001');
    for (const state of states) expectMatches(recorderStateSchema, state, 'mock recording:state');
    expect(levels.length).toBeGreaterThan(0);
    for (const level of levels) expectMatches(recorderLevelSchema, level, 'mock recording:level');

    const golden = readGolden('recorder-state-takes.json') as { takes: unknown[] };
    expect(Object.keys((await createMockApi({}, { recording: { engine: 'builtin' } }).recorderState()).takes[0]).sort()).toEqual(
      Object.keys(golden.takes[0] as object).sort(),
    );
    // The recorder's own edits ride on each take: hidden (kept, never deleted) and the cut list (the file is not rewritten).
    expect(
      parseWire(recorderStateSchema, readGolden('recorder-state-takes.json'), { boundary: 'golden', payload: 'recorder-state-takes.json' }).takes[0],
    ).toMatchObject({
      hidden: false,
      cuts: [],
    });
    await expect(createMockApi({}, { recording: { unavailable: true } }).dawChoose('Built-in')).rejects.toThrow('not available');
  });

  it('recorderSetTakeLine and recorderSetTakeKeeper mark and undo', async () => {
    const api = createMockApi({}, { recording: { engine: 'builtin' } });
    const seeded = await api.recorderState();
    const [first, second] = seeded.takes;

    const assigned = await api.recorderSetTakeLine(first.name, 'p-000001');
    expectMatches(recorderStateSchema, assigned, 'mock recorder (a take assigned a line)');
    expect(assigned.takes.find((take) => take.name === first.name)?.lineId).toBe('p-000001@mock-sha');

    const cleared = await api.recorderSetTakeLine(first.name, '');
    expect(cleared.takes.find((take) => take.name === first.name)?.lineId).toBeNull();
    await expect(api.recorderSetTakeLine('Take 999', 'p-000001')).rejects.toThrow('not a take in this project');

    // Two takes sharing a line: marking one the keeper hands the mark over from the other.
    await api.recorderSetTakeLine(first.name, 'p-000002');
    await api.recorderSetTakeLine(second.name, 'p-000002');
    const firstKept = await api.recorderSetTakeKeeper(first.name, true);
    expectMatches(recorderStateSchema, firstKept, 'mock recorder (a take marked keeper)');
    expect(firstKept.takes.find((take) => take.name === first.name)?.keeper).toBe(true);
    const secondKept = await api.recorderSetTakeKeeper(second.name, true);
    expect(secondKept.takes.find((take) => take.name === first.name)?.keeper).toBe(false);
    expect(secondKept.takes.find((take) => take.name === second.name)?.keeper).toBe(true);
    const undone = await api.recorderSetTakeKeeper(second.name, false);
    expect(undone.takes.every((take) => !take.keeper)).toBe(true);

    await expect(createMockApi({}, { recording: { hasProject: false } }).recorderSetTakeLine('Take 001', 'p-000001')).rejects.toThrow('open a project');
    await expect(createMockApi({}, { recording: { hasProject: false } }).recorderSetTakeKeeper('Take 001', true)).rejects.toThrow('open a project');
  });

  it('subscribeDawTransport pushes the seeded transport once, and matches the host goldens', () => {
    const seen = (seed: Parameters<typeof createMockApi>[1]): unknown[] => {
      const events: unknown[] = [];
      createMockApi({}, seed).subscribeDawTransport((state) => events.push(structuredClone(state)))();
      expect(events).toHaveLength(1);
      expectMatches(dawTransportSchema, events[0], 'mock daw_transport_changed');
      return events;
    };
    expect(seen({})[0]).toEqual(readGolden('daw-transport-stopped.json'));
    expect(seen({ daw: { transport: { playing: true, recording: false, position: 12.5 } } })[0]).toEqual(readGolden('daw-transport-playing.json'));
    expect(seen({ daw: { transport: { playing: true, recording: true, position: 12.5 } } })[0]).toEqual(readGolden('daw-transport-recording.json'));
    // With no heartbeat to read, the host reports neither, whatever REAPER was last doing.
    const quiet = { playing: false, recording: false };
    const recording = { playing: true, recording: true, position: 1 };
    expect(seen({ daw: { daw: 'none', transport: recording } })[0]).toEqual(quiet);
    // The built-in recorder is its own transport: it is recording while a take records, whatever a heartbeat would say.
    expect(seen({ daw: { daw: 'Built-in', transport: recording } })[0]).toEqual(readGolden('daw-transport-builtin-recording.json'));
    expect(seen({ daw: { daw: 'Built-in' } })[0]).toEqual(quiet);
    expect(seen({ daw: { connected: true, reachable: false, transport: recording } })[0]).toEqual(quiet);
    expect(seen({ daw: { connected: false, transport: recording } })[0]).toEqual(quiet);
  });

  it('dawProjectState answers the seeded project state, and matches the host goldens', async () => {
    const read = async (seed: Parameters<typeof createMockApi>[1]): Promise<unknown> => {
      const api = createMockApi({}, seed);
      const answered = await api.dawProjectState();
      expectMatches(dawProjectStateSchema, answered, 'mock DawProjectState');
      return answered;
    };
    const savedAt = '2026-09-26T08:40';
    expect(await read({})).toEqual(readGolden('daw-project-state-idle.json'));
    expect(await read({ daw: { savedAt } })).toEqual(readGolden('daw-project-state-saved.json'));
    expect(await read({ daw: { savedAt, unsavedChanges: true, transport: { playing: true, recording: false, position: 12.5 } } })).toEqual(
      readGolden('daw-project-state-unsaved.json'),
    );
    expect(await read({ daw: { savedAt, transport: { playing: true, recording: true, position: 40.25 } } })).toEqual(
      readGolden('daw-project-state-recording.json'),
    );
    // The built-in recorder keeps no saved project, and a take it records is the play state.
    expect(await read({ daw: { daw: 'Built-in', savedAt, unsavedChanges: true, transport: { playing: false, recording: true, position: 1 } } })).toEqual({
      ...(readGolden('daw-project-state-builtin-recording.json') as object),
    });
    // With no heartbeat to read (no DAW, REAPER not answering or not connected) it is the idle payload.
    const idle = readGolden('daw-project-state-idle.json');
    const live = { savedAt, unsavedChanges: true, transport: { playing: true, recording: true, position: 1 } };
    for (const daw of [
      { daw: 'none' as const, ...live },
      { daw: 'Audacity' as const, ...live },
      { reachable: false, ...live },
      { connected: false, ...live },
    ]) {
      expect(await read({ daw })).toEqual(idle);
    }
  });

  it('dawProjectStateSchema rejects a negative position, an unknown play state and an unknown key', () => {
    const valid = readGolden('daw-project-state-unsaved.json') as Record<string, unknown>;
    expect(dawProjectStateSchema.safeParse(valid).success).toBe(true);
    expect(dawProjectStateSchema.safeParse({ ...valid, playPosition: -1 }).success).toBe(false);
    expect(dawProjectStateSchema.safeParse({ ...valid, playState: 'paused' }).success).toBe(false);
    expect(dawProjectStateSchema.safeParse({ ...valid, projectFile: 'C:/Alice.rpp' }).success).toBe(false);
    expect(dawProjectStateSchema.safeParse({ ...valid, savedAt: undefined }).success).toBe(false);
  });

  it('chapterTagsPreview and its seeded states', async () => {
    expectMatches(chapterTagsPreviewSchema, await createMockApi().chapterTagsPreview(), 'mock chapter-tags preview idle');
    for (const seed of ['ready', 'not-rendered'] as const) {
      expectMatches(chapterTagsPreviewSchema, await createMockApi({}, { chapterTags: seed }).chapterTagsPreview(), `mock chapter-tags preview seed ${seed}`);
    }
  });

  it('chapterTagsEmbed writes a tagged copy, refuses a blank destination, and can be seeded to error', async () => {
    const api = createMockApi({}, { chapterTags: 'ready' });
    expectMatches(chapterTagsEmbedResultSchema, await api.chapterTagsEmbed('C:/Books/Alice/renders/Alice.mp3'), 'mock chapter-tags embed success');
    await expect(api.chapterTagsEmbed('   ')).rejects.toThrow(/choose the MP3 file/);
    await expect(
      createMockApi({}, { chapterTags: 'ready', chapterTagsEmbedAlwaysErrors: true }).chapterTagsEmbed('C:/Books/Alice/renders/Alice.mp3'),
    ).rejects.toThrow();
  });

  it('the measurement job answers, with every file measured, unavailable or refused', async () => {
    const api = createMockApi();
    expectMatches(measureJobSchema, await api.measureState(), 'mock measurement, idle');
    await expect(api.measureAnalyze(MOCK_MEASURE_PATHS)).rejects.toThrow(/not chosen in the file picker/);
    const picked = await api.measurePickFiles();
    expectMatches(measurePickResultSchema, picked, 'mock measurement picker');
    await expect(api.measureAnalyze([])).rejects.toThrow(/at least one file/);
    let job = await api.measureAnalyze(picked.paths);
    expectMatches(measureJobSchema, job, 'mock measurement, started');
    await expect(api.measureAnalyze(picked.paths)).rejects.toThrow(/already running/);
    let percent = job.percent;
    while (job.phase === 'running') {
      job = await api.measureState();
      expectMatches(measureJobSchema, job, `mock measurement, ${job.phase} at ${job.percent}%`);
      expect(job.percent).toBeGreaterThanOrEqual(percent);
      percent = job.percent;
    }
    expect(job.phase).toBe('success');
    expect(job.files.map((file) => file.status)).toEqual(['measured', 'measured', 'failed']);
    expect(job.files[1].report?.integrated_lufs).toBeNull();
    const pinned = measureJobSchema.parse(readGolden('measure-success.json'));
    expect(job.message).toBe(pinned.message);
    await api.measureAnalyze(picked.paths);
    await api.measureState();
    const cancelled = await api.measureCancel();
    expectMatches(measureJobSchema, cancelled, 'mock measurement, cancelled');
    expect(cancelled.files.map((file) => file.status)).toEqual(['cancelled', 'cancelled', 'cancelled']);
  });

  it('the export job masters (when asked) and encodes every picked file, in the shape the host pins', async () => {
    const api = createMockApi();
    expectMatches(exportJobSchema, await api.exportState(), 'mock export, idle');
    await expect(api.exportStart({ items: MOCK_EXPORT_ITEMS, master: false, format: 'mp3', approval: null })).rejects.toThrow(/not chosen in the file picker/);
    const picked = await api.exportPickFiles();
    expectMatches(measurePickResultSchema, picked, 'mock export picker');
    expect(picked.paths).toEqual(MOCK_EXPORT_PATHS);
    await expect(api.exportStart({ items: [], master: false, format: 'mp3', approval: null })).rejects.toThrow(/at least one file/);
    let job = await api.exportStart({ items: MOCK_EXPORT_ITEMS, master: true, format: 'mp3', approval: null });
    expectMatches(exportJobSchema, job, 'mock export, started');
    await expect(api.exportStart({ items: MOCK_EXPORT_ITEMS, master: true, format: 'mp3', approval: null })).rejects.toThrow(/already running/);
    let percent = job.percent;
    while (job.phase === 'running') {
      job = await api.exportState();
      expectMatches(exportJobSchema, job, `mock export, ${job.phase} at ${job.percent}%`);
      expect(job.percent).toBeGreaterThanOrEqual(percent);
      percent = job.percent;
    }
    expect(job.phase).toBe('success');
    expect(job.files.every((file) => file.status === 'done' && file.encodedPath && file.mastering)).toBe(true);

    await api.exportStart({ items: MOCK_EXPORT_ITEMS, master: false, format: 'mp3', approval: null });
    await api.exportState();
    const cancelledExport = await api.exportCancel();
    expectMatches(exportJobSchema, cancelledExport, 'mock export, cancelled');
    expect(cancelledExport.files.some((file) => file.status === 'cancelled')).toBe(true);
  });

  it("the export masters with the project's row and refuses an approval as export_job.go does (#2739)", async () => {
    const withRegions = MOCK_EXPORT_ITEMS.filter((item) => item.kind !== 'retail_sample');
    const start = (api: ReturnType<typeof createMockApi>, approval: ExportRequest['approval'], items = withRegions) =>
      api.exportStart({ items, master: true, format: 'mp3', approval });
    const daw = createMockApi({}, { mastering: { choice: 'daw' } });
    await daw.exportPickFiles();
    // The plan, as export_plan.go answers it: the row, what it needs, and each item's region; a retail sample has none, so an
    // export with one is refused whole, by the plan and the start alike.
    const plan = await daw.exportPlan({ items: withRegions, master: true, format: 'mp3', approval: null });
    expectMatches(exportPlanSchema, plan, 'mock export plan, daw row');
    expect([plan.provider, plan.needsApproval, plan.needsMacro]).toEqual(['daw', true, false]);
    // The chain the render runs, as dawChain.Chain answers it over masteringporttest's FakeDAW (#2932): each track, then the master,
    // with each track's mute, solo and mix and each plug-in's parameters (#2995).
    const mix = '7:825649450:779707780';
    expect(plan.chain).toEqual([
      { name: 'Voice', master: false, mute: false, solo: 0, mix, fx: [{ name: 'VST: ReaEQ (Cockos)', enabled: true, params: '0:7:11' }] },
      { name: 'Master', master: true, mute: false, solo: 0, mix, fx: [{ name: 'VST: ReaLimit (Cockos)', enabled: true, params: '0:7:11' }] },
    ]);
    const cut = createMockApi({}, { mastering: { choice: 'daw', chain: 'unreadable' } });
    await cut.exportPickFiles();
    await expect(cut.exportPlan({ items: withRegions, master: true, format: 'mp3', approval: null })).rejects.toThrow(
      /couldn't be read, so it can't be approved\. Choose the built-in chain, or untick Master before encoding\./,
    );
    // `?mockMasterChain=outdated`: a script older than #2995 cannot answer the settings, so the plan says to import it again.
    const old = createMockApi({}, { mastering: { choice: 'daw', chain: 'outdated' } });
    await old.exportPickFiles();
    await expect(old.exportPlan({ items: withRegions, master: true, format: 'mp3', approval: null })).rejects.toThrow(
      /can't be checked: the app's script in REAPER is older than this app\. Import it again from this app's REAPER folder/,
    );
    // `?mockMasterChain=toomany`: more plug-in settings than one read takes, so the plan refuses the chain (#3017 qa round 2).
    const many = createMockApi({}, { mastering: { choice: 'daw', chain: 'toomany' } });
    await many.exportPickFiles();
    await expect(many.exportPlan({ items: withRegions, master: true, format: 'mp3', approval: null })).rejects.toThrow(
      /has too many plug-in settings to check, so it can't be approved\. Choose the built-in chain, or untick Master before encoding\./,
    );
    // `?mockMasterChain=changes`: a setting moves after every read, so the approved render stops at its first file (#2995).
    const moving = createMockApi({}, { mastering: { choice: 'daw', chain: 'changes' } });
    await moving.exportPickFiles();
    const shown = await moving.exportPlan({ items: withRegions, master: true, format: 'mp3', approval: null });
    let moved = await start(moving, { provider: 'daw', macro: '', chainDigest: shown.chainDigest }, withRegions);
    while (moved.phase === 'running') moved = await moving.exportState();
    expect([moved.phase, moved.message]).toEqual(['error', expect.stringMatching(/changed after you approved it: approve the render again/)]);
    const plainRow = createMockApi();
    await plainRow.exportPickFiles();
    expect((await plainRow.exportPlan({ items: withRegions, master: true, format: 'mp3', approval: null })).chain).toEqual([]);
    // The digest binds the approval to the chain shown (#2932's review): the mock computes masteringport.ChainDigest's lines, pinned
    // against the Go golden, and its start refuses an approval of the DAW row without one, as approvalFor does.
    const golden = parseWire(exportPlanSchema, readGolden('export-plan-daw.json'), ctx('export plan golden'));
    expect(await mockChainDigest(golden.chain)).toBe(golden.chainDigest);
    // The mock cleans names exactly as chain.go does, over the host's own cases (qa round 2 on #2932, N5), and digests a chain with a
    // missing list or name without throwing (N3).
    const names = chainNamesSchema.parse(readGolden('chain-names.json'));
    for (const { raw, track, fx } of names.cases) {
      expect([mockChainName(raw, 'track'), mockChainName(raw, 'fx')], JSON.stringify(raw)).toEqual([track, fx]);
    }
    // The mock's \p{Default_Ignorable_Code_Point} is the host's derived set, code point for code point (round 4, N7).
    const mockIgnorable: [number, number][] = [];
    for (let point = 0; point <= 0x10ffff; point++) {
      if (point >= 0xd800 && point <= 0xdfff) continue;
      if (!isIgnorable(String.fromCodePoint(point))) continue;
      const last = mockIgnorable.at(-1);
      if (last && last[1] === point - 1) last[1] = point;
      else mockIgnorable.push([point, point]);
    }
    expect(mockIgnorable).toEqual(names.ignorable);
    // No default-ignorable character survives inside a name, as none survives in the host's (round 5, B1), except the Hangul
    // fillers, which a font draws as a blank and are kept inside a name (round 6).
    const fillers = new Set([0x115f, 0x1160, 0x3164, 0xffa0]);
    for (const [first, last] of names.ignorable) {
      for (let point = first; point <= last; point++) {
        const char = String.fromCodePoint(point);
        const inside = fillers.has(point) ? `E${char}Q` : 'EQ';
        expect([mockChainName(`E${char}Q`, 'fx'), mockChainName(`${char}EQ${char}`, 'fx')], point.toString(16)).toEqual([inside, 'EQ']);
      }
    }
    // Every cleaned name is NFC, as the host's are (round 6, qa B3).
    for (const { raw } of names.cases) expect(mockChainName(raw, 'fx'), JSON.stringify(raw)).toBe(mockChainName(raw, 'fx').normalize('NFC'));
    expect(await mockChainDigest([{ name: 'Voice', master: false, mute: false, solo: 0, mix: '', fx: null as never }])).toBe(
      await mockChainDigest([{ name: 'Voice', master: false, mute: false, solo: 0, mix: '', fx: [] }]),
    );
    // A missing mute, solo, mix or parameters digests too (#2995).
    expect(
      await mockChainDigest([
        {
          name: null as never,
          master: false,
          mute: null as never,
          solo: null as never,
          mix: null as never,
          fx: [{ name: null as never, enabled: true, params: null as never }],
        },
      ]),
    ).toMatch(/^sha256:/);
    expect(plan.chainDigest).toBe(await mockChainDigest(plan.chain));
    await expect(start(daw, { provider: 'daw', macro: '', chainDigest: '' })).rejects.toThrow(/does not say which FX chain you were shown/);
    expect(plan.items.map((item) => item.region)).toEqual(
      withRegions.map((item) => (item.kind === 'chapter' ? item.title : item.kind === 'credits_opening' ? 'Opening credits' : 'Closing credits')),
    );
    await expect(daw.exportPlan({ items: MOCK_EXPORT_ITEMS, master: true, format: 'mp3', approval: null })).rejects.toThrow(/Retail sample\.wav has no region/);
    await expect(start(daw, { provider: 'daw', macro: '' }, MOCK_EXPORT_ITEMS)).rejects.toThrow(/Retail sample\.wav has no region/);
    await expect(start(daw, null, [{ ...withRegions[1]!, title: '   ' }])).rejects.toThrow(/has no chapter title/);
    // No character a narrator can see is no title either, and the refusal names the file, not its whole path (qa on #2929).
    for (const title of ['\u200b', '\u202e', '\u00a0\u3000']) {
      const refusal = start(daw, null, [{ ...withRegions[1]!, title }]);
      await expect(refusal).rejects.toThrow('"Chapter 01.wav" has no chapter title');
      await expect(refusal).rejects.not.toThrow('C:/Users');
    }
    await expect(start(daw, null)).rejects.toThrow(/Your DAW's FX chain runs only after you approve this render/);
    await expect(start(daw, { provider: 'audacity', macro: 'Loud' })).rejects.toThrow(
      /you approved Audacity's effect macro, but this project now masters with Your DAW's FX chain/,
    );
    expect((await daw.exportState()).phase).toBe('idle');
    let job = await start(daw, { provider: 'daw', macro: '', chainDigest: plan.chainDigest });
    expectMatches(exportJobSchema, job, 'mock export, daw row approved');
    expect(job.provider).toBe('daw');
    while (job.phase === 'running') job = await daw.exportState();
    expect(job.files.every((file) => file.mastering === undefined)).toBe(true);
    // An approval of another chain: the first render refuses it, so the export stops there naming the file, nothing prepared.
    const other = createMockApi({}, { mastering: { choice: 'daw' } });
    await other.exportPickFiles();
    let stale = await start(other, { provider: 'daw', macro: '', chainDigest: `sha256:${'0'.repeat(64)}` });
    while (stale.phase === 'running') stale = await other.exportState();
    expectMatches(exportJobSchema, stale, 'mock export, daw row, chain changed since the approval');
    expect([stale.phase, stale.message]).toEqual([
      'error',
      'Stopped at 00 Opening credits.wav: the FX chain in your DAW changed after you approved it: approve the render again. 0 of 4 files were prepared.',
    ]);
    expect(stale.files.map((file) => file.status)).toEqual(['failed', 'cancelled', 'cancelled', 'cancelled']);

    const audacity = createMockApi({}, { mastering: { choice: 'audacity' } });
    await audacity.exportPickFiles();
    await expect(start(audacity, { provider: 'audacity', macro: '  ' })).rejects.toThrow(/choose the macro/);
    await expect(start(audacity, { provider: 'audacity', macro: 'ACX – Master' })).rejects.toThrow(/macro name/);
    expect((await start(audacity, { provider: 'audacity', macro: 'Loud' })).provider).toBe('audacity');

    const builtin = createMockApi();
    await builtin.exportPickFiles();
    expect((await start(builtin, null)).provider).toBe('builtin');
  });

  it("the package job assembles the profile's book checklist from an export's own encoded files, in the shape the host pins", async () => {
    const api = createMockApi();
    expectMatches(packageJobSchema, await api.packageState(), 'mock package, idle');
    const profile = await api.deliveryProfiles();
    const acx = profile.profiles.find((candidate) => candidate.id === 'acx')!;

    await expect(
      api.packageStart({ profileId: acx.id, profileVersion: acx.version, items: [{ kind: 'chapter', title: 'Chapter 01', path: 'C:/not-encoded.mp3' }] }),
    ).rejects.toThrow(/not encoded in this session/);

    await api.exportPickFiles();
    let job = await api.exportStart({ items: MOCK_EXPORT_ITEMS, master: false, format: 'mp3', approval: null });
    while (job.phase === 'running') job = await api.exportState();
    const items = job.files.map((file) => ({ kind: file.kind, title: file.title, path: file.encodedPath! }));

    const missingRetailSample = items.filter((item) => item.kind !== 'retail_sample');
    const refused = await api.packageStart({ profileId: acx.id, profileVersion: acx.version, items: missingRetailSample });
    expectMatches(packageJobSchema, refused, 'mock package, refused (missing retail sample)');
    expect(refused.phase).toBe('error');
    expect(refused.checklist.find((entry) => entry.ruleId === 'acx.retail_sample')?.status).toBe('missing');

    const built = await api.packageStart({ profileId: acx.id, profileVersion: acx.version, items });
    expectMatches(packageJobSchema, built, 'mock package, success');
    expect(built.phase).toBe('success');
    expect(built.files).toHaveLength(items.length);
    expect(built.checklist.every((entry) => entry.status !== 'missing')).toBe(true);
  });

  it('deliveryOpenPackageFolder answers the folder of the last built package in the shape the host pins, and refuses before a build', async () => {
    const api = createMockApi();
    await expect(api.deliveryOpenPackageFolder()).rejects.toThrow(/build a package first/);
    const profile = await api.deliveryProfiles();
    const acx = profile.profiles.find((candidate) => candidate.id === 'acx')!;
    await api.exportPickFiles();
    let job = await api.exportStart({ items: MOCK_EXPORT_ITEMS, master: false, format: 'mp3', approval: null });
    while (job.phase === 'running') job = await api.exportState();
    const items = job.files.map((file) => ({ kind: file.kind, title: file.title, path: file.encodedPath! }));
    const built = await api.packageStart({ profileId: acx.id, profileVersion: acx.version, items });
    const opened = await api.deliveryOpenPackageFolder();
    expectMatches(packageFolderResultSchema, opened, 'mock delivery open folder');
    expect(opened.folder).toBe(built.outputDir);
    expect(packageFolderResultSchema.safeParse({ folder: '' }).success).toBe(false);
    expect(packageFolderResultSchema.safeParse({ folder: 'C:/x', path: 'C:/x' }).success).toBe(false);
  });

  it(
    "packageStartMulti reuses one profile's encoded files for a matching format and re-encodes once for a " + 'differing one, in the shape the host pins',
    async () => {
      const api = createMockApi();
      expectMatches(multiPackageJobSchema, await api.packageMultiState(), 'mock multi-package, idle');
      const profilesState = await api.deliveryProfiles();
      const acx = profilesState.profiles.find((candidate) => candidate.id === 'acx')!;

      await expect(api.packageStartMulti({ selections: [], items: [] })).rejects.toThrow(/at least one platform/);
      await expect(api.packageStartMulti({ selections: [{ profileId: 'not-a-real-profile', profileVersion: '' }], items: [] })).rejects.toThrow(
        /no delivery profile/,
      );

      await api.exportPickFiles();
      let job = await api.exportStart({ items: MOCK_EXPORT_ITEMS, master: false, format: 'mp3', approval: null });
      while (job.phase === 'running') job = await api.exportState();
      const items = job.files.map((file) => ({ kind: file.kind, title: file.title, path: file.encodedPath! }));

      // Two selections of the same (mp3-requiring) built-in profile reuse one encoded file per format and bitrate.
      const built = await api.packageStartMulti({
        selections: [
          { profileId: acx.id, profileVersion: acx.version },
          { profileId: acx.id, profileVersion: acx.version },
        ],
        items,
      });
      expectMatches(multiPackageJobSchema, built, 'mock multi-package, success (matching format)');
      expect(built.phase).toBe('success');
      expect(built.results).toHaveLength(2);
      expect(built.results.every((result) => result.phase === 'success')).toBe(true);
      expect(built.results.every((result) => result.files.every((file) => file.name.endsWith('.mp3')))).toBe(true);

      const missingRetailSample = items.filter((item) => item.kind !== 'retail_sample');
      const refused = await api.packageStartMulti({ selections: [{ profileId: acx.id, profileVersion: acx.version }], items: missingRetailSample });
      expectMatches(multiPackageJobSchema, refused, 'mock multi-package, error');
      expect(refused.phase).toBe('error');
      expect(refused.results[0].phase).toBe('error');
    },
  );

  it(
    "the mock's own multi-package re-encode logic runs once per differing format, not once per selected profile: " +
      'a synthetic profile requiring M4B (no built-in profile asks for anything ' +
      'but MP3 today) turns credits and retail sample off so it can be judged from chapters alone',
    async () => {
      const m4b = structuredClone(MOCK_ACX);
      m4b.id = 'm4b-mock';
      m4b.builtIn = false;
      m4b.name = 'M4B Platform';
      m4b.platform = 'M4B Platform';
      for (const rule of m4b.rules) {
        if (rule.id === 'acx.format') rule.metric = 'm4b_format';
        if (rule.id === 'acx.credits' || rule.id === 'acx.retail_sample') rule.off = true;
      }
      const published: unknown[] = [];
      const api = createRenderEncodeMasterMock(
        (event) => published.push(event),
        undefined,
        () => MOCK_ACX,
        () => [MOCK_ACX, m4b],
      );
      await api.exportPickFiles();
      let job = await api.exportStart({ items: MOCK_EXPORT_ITEMS, master: false, format: 'mp3', approval: null });
      while (job.phase === 'running') job = await api.exportState();
      const items = job.files.map((file) => ({ kind: file.kind, title: file.title, path: file.encodedPath! }));

      const built = await api.packageStartMulti({
        selections: [
          { profileId: 'm4b-mock', profileVersion: '' },
          { profileId: MOCK_ACX.id, profileVersion: MOCK_ACX.version },
        ],
        items,
      });
      expectMatches(multiPackageJobSchema, built, 'mock multi-package, success (mixed reuse and re-encode)');
      expect(built.phase).toBe('success');
      const m4bResult = built.results.find((result) => result.profile === 'm4b-mock')!;
      const acxResult = built.results.find((result) => result.profile === MOCK_ACX.id)!;
      expect(m4bResult.files.every((file) => file.name.endsWith('.m4b'))).toBe(true);
      expect(acxResult.files.every((file) => file.name.endsWith('.mp3'))).toBe(true);
    },
  );

  it('an MP3 is judged on its container, and the mock judges it as the host pins', () => {
    const pinned = measureJobSchema.parse(readGolden('measure-mp3.json'));
    expect(pinned.profile).not.toBeNull();
    for (const file of pinned.files) {
      expect(file.report?.mp3).toBeDefined();
      const mock = evaluateMockFile(file.report!, file.path, pinned.profile!);
      expect(mock.rules).toEqual(file.rules);
      expect(mock.findings.map((finding) => deliveryQcEvidenceSchema.parse(finding.evidence))).toEqual(
        file.findings.map((finding) => deliveryQcEvidenceSchema.parse(finding.evidence)),
      );
    }
    expect(pinned.files.map((file) => file.rules.find((rule) => rule.ruleId === 'acx.format')?.violation)).toEqual([undefined, 'not_cbr']);
  });

  it("a measurement is judged by the host against the project's profile, rule by rule, in the shape the host pins", async () => {
    const pinned = measureJobSchema.parse(readGolden('measure-success.json'));
    const pinnedFindings = pinned.files.flatMap((file) => file.findings);
    expect(pinnedFindings.map((finding) => deliveryQcEvidenceSchema.parse(finding.evidence).rule)).toEqual([
      'acx.sample_rate',
      'acx.rms',
      'acx.peak',
      'acx.noise_floor',
      'acx.room_tone_head',
      'acx.room_tone_tail',
    ]);
    const api = createMockApi();
    const picked = await api.measurePickFiles();
    let job = await api.measureAnalyze(picked.paths);
    while (job.phase === 'running') job = await api.measureState();
    expectMatches(measureJobSchema, job, 'mock measurement, judged');
    const shape = (files: typeof job.files) =>
      files.map((file) => [
        file.rules.map((rule) => [rule.ruleId, rule.status, rule.violation]),
        file.findings.map((finding) => [
          finding.severity,
          deliveryQcEvidenceSchema.parse(finding.evidence).rule,
          deliveryQcEvidenceSchema.parse(finding.evidence).violation,
        ]),
      ]);
    expect(shape(job.files)).toEqual(shape(pinned.files));
    expect(job.bookRules).toEqual(pinned.bookRules);
    expect(job.profile).toEqual(pinned.profile);
    const copy = await api.deliveryDuplicateProfile('acx', '2026-09');
    await api.deliverySelectProfile('project', copy.id, '');
    expect((await api.measureState()).profile?.id).toBe(copy.id);
  });

  it('the delivery findings the Review page lists carry their rule, as the host pins them and the mock saves them', async () => {
    const pinned = findingsPageSchema.parse(readGolden('findings-list-delivery-qc.json'));
    const api = createMockApi();
    let job = await api.measureAnalyze((await api.measurePickFiles()).paths);
    while (job.phase === 'running') job = await api.measureState();
    const saved = await api.findingsList({ category: 'delivery_qc' });
    expectMatches(findingsPageSchema, saved, 'mock delivery findings on the Review page');
    expect(saved.total).toBeGreaterThan(0);
    // The same ids Master & QC gives them, so a decision on either page is one decision.
    const judged = new Set(job.files.flatMap((file) => file.findings.map((finding) => finding.id)));
    expect(saved.findings.every((finding) => judged.has(finding.id))).toBe(true);
    const shape = (finding: (typeof saved.findings)[number]) => {
      const evidence = deliveryQcEvidenceSchema.parse(finding.evidence);
      return [
        finding.analyzer,
        finding.category,
        Boolean(finding.evidence_version),
        Boolean(evidence.rule_label && evidence.requirement && evidence.profile_name),
        Boolean(finding.source.file),
      ];
    };
    for (const finding of [...pinned.findings, ...saved.findings]) expect(shape(finding)).toEqual(['measure', 'delivery_qc', true, true, true]);
  });

  it('the delivery profiles answer as the host pins them, and refuse the way the host does', async () => {
    const pinned = deliveryProfilesStateSchema.parse(readGolden('delivery-profiles.json'));
    expect(pinned.profiles[0]).toEqual(MOCK_ACX);
    const api = createMockApi();
    const state = await api.deliveryProfiles();
    expectMatches(deliveryProfilesStateSchema, state, 'mock delivery profiles');
    expect(state).toMatchObject({ globalDefault: pinned.globalDefault, projectProfile: 'acx@2026-09', projectChoice: null });
    expect(pinned.shippedDefault).toEqual({ id: 'acx', version: '2026-09' });
    expect(state.shippedDefault).toEqual(pinned.shippedDefault);
    expect((await api.deliverySelectProfile('global', 'acx', '2026-09')).shippedDefault).toEqual(pinned.shippedDefault);
    const copy = await api.deliveryDuplicateProfile('acx', '2026-09');
    expectMatches(deliveryProfileSchema, copy, 'mock duplicate');
    expect(copy).toMatchObject({ builtIn: false, revision: 1, basedOn: 'acx@2026-09', name: 'ACX (September 2026) copy' });
    const rules = copy.rules.map((rule) => ({
      id: rule.id,
      off: rule.id === 'acx.room_tone_head',
      min: rule.min,
      max: rule.id === 'acx.peak' ? -3.5 : rule.max,
    }));
    const saved = await api.deliverySaveProfile({ id: copy.id, name: 'My ACX, tighter peak', rules });
    expectMatches(deliveryProfileSchema, saved, 'mock saved profile');
    const pinnedSaved = deliveryProfileSchema.parse(readGolden('delivery-profile-saved.json'));
    expect({ ...saved, id: pinnedSaved.id }).toEqual({ ...pinnedSaved, revision: 2 });
    await expect(api.deliverySaveProfile({ id: 'acx', name: 'ACX', rules: [] })).rejects.toThrow(/built-in/);
    await expect(api.deliverySaveProfile({ id: copy.id, name: 'x', rules: rules.slice(1) })).rejects.toThrow(/cannot add or drop/);
    const chosen = await api.deliverySelectProfile('project', copy.id, '');
    expect(chosen.projectProfile).toBe(`${copy.id}@r2`);
    await expect(api.deliverySelectProfile('project', 'missing', '')).rejects.toThrow(/no delivery profile/);
    const deleted = await api.deliveryDeleteProfile(copy.id);
    expectMatches(deliveryProfilesStateSchema, deleted, 'mock after delete');
    expect(deleted.notice).toMatch(/no longer there/);
    await expect(api.deliveryDeleteProfile('acx')).rejects.toThrow(/built-in/);
    expect((await createMockApi({}, { deliveryProfile: 'custom' }).deliveryProfiles()).projectProfile).toBe(`${mockCustomProfile().id}@r3`);
  });

  it('the report export answers what it wrote, and refuses the way the host does', async () => {
    const pinned = deliveryReportExportSchema.parse(readGolden('delivery-report-export.json'));
    const api = createMockApi();
    await expect(api.deliveryExportReport(false)).rejects.toThrow(/nothing has been measured or checked/);
    const picked = await api.measurePickFiles();
    let job = await api.measureAnalyze(picked.paths);
    await expect(api.deliveryExportReport(false)).rejects.toThrow(/wait for the measurement/);
    while (job.phase === 'running') job = await api.measureState();
    const written = await api.deliveryExportReport(false);
    expectMatches(deliveryReportExportSchema, written, 'mock report export');
    expect(written).toMatchObject({ folder: pinned.folder, htmlFile: pinned.htmlFile, files: 3, findings: 6, openFindings: 6, pathsIncluded: false });
    const again = await api.deliveryExportReport(true);
    expect(again.htmlFile).toBe('delivery-report-20260923-140000Z-2.html');
    expect(again.pathsIncluded).toBe(true);
  });

  it('the diagnostics job answers over the picked files, with the findings and thresholds the host pins', async () => {
    const api = createMockApi();
    const idle = await api.diagnosticsState();
    expectMatches(diagnosticsJobSchema, idle, 'mock diagnostics, idle');
    const pinnedIdle = diagnosticsJobSchema.parse(readGolden('diagnostics-idle.json'));
    expect(idle.thresholds).toEqual(pinnedIdle.thresholds);
    await expect(api.diagnosticsAnalyze(MOCK_MEASURE_PATHS, 'processed_render')).rejects.toThrow(/not chosen in the file picker/);
    const picked = await api.measurePickFiles();
    await expect(api.diagnosticsAnalyze(picked.paths, 'master' as never)).rejects.toThrow(/raw recordings or processed renders/);
    await expect(api.diagnosticsAnalyze([], 'processed_render')).rejects.toThrow(/at least one file/);
    let job = await api.diagnosticsAnalyze(picked.paths, 'processed_render');
    expectMatches(diagnosticsJobSchema, job, 'mock diagnostics, started');
    await expect(api.diagnosticsAnalyze(picked.paths, 'processed_render')).rejects.toThrow(/already running/);
    let percent = job.percent;
    while (job.phase === 'running') {
      job = await api.diagnosticsState();
      expectMatches(diagnosticsJobSchema, job, `mock diagnostics, ${job.phase} at ${job.percent}%`);
      expect(job.percent).toBeGreaterThanOrEqual(percent);
      percent = job.percent;
    }
    const pinned = diagnosticsJobSchema.parse(readGolden('diagnostics-success.json'));
    expect(job.message).toBe(pinned.message);
    expect(job.files.map((file) => file.status)).toEqual(pinned.files.map((file) => file.status));
    expect(job.files[0].findings).toEqual(pinned.files[0].findings.map((finding) => ({ ...finding, source: { file: MOCK_MEASURE_PATHS[0] } })));
    expect(job.files[1].findings).toEqual([]);
    const raw = await api.diagnosticsAnalyze(picked.paths, 'raw_recording');
    expect(raw.sourceKind).toBe('raw_recording');
    const cancelled = await api.diagnosticsCancel();
    expectMatches(diagnosticsJobSchema, cancelled, 'mock diagnostics, cancelled');
    expect(cancelled.files.map((file) => file.status)).toEqual(['cancelled', 'cancelled', 'cancelled']);
  });

  // The retired take review and take comparison (#2765): what a project already holds is listed as plain findings, and the
  // page reads nothing from their evidence. The host pins both pages; the mock fixture is the same shape.
  it('the findings the retired take review and take comparison saved still list as plain findings', async () => {
    for (const file of ['findings-list-take-review.json', 'findings-list-take-comparison.json']) {
      expect(findingsPageSchema.parse(readGolden(file)).findings).toHaveLength(1);
    }
    const api = createMockApi({}, { findings: WIRE_TAKE_REVIEW_FINDINGS });
    const page = await api.findingsList({ analyzer: 'take-review' });
    expectMatches(findingsPageSchema, page, 'mock retired take-review findings');
    expect(page.findings.map((finding) => finding.id).sort()).toEqual(WIRE_TAKE_REVIEW_FINDINGS.map((finding) => finding.id).sort());
  });

  it('the review bindings answers', async () => {
    const api = createMockApi();
    const page = await api.findingsList({ includeNotInLatestRun: true });
    expectMatches(findingsPageSchema, page, 'mock findings list');
    expect(page.total).toBe(page.findings.length);
    expect(page.findings.length).toBeGreaterThan(0);
    const shown = page.findings[0];
    expectMatches(findingSchema, await api.findingsGet(shown.id), 'mock findings get');
    const reviewed = await api.findingsReview({ id: shown.id, evidenceVersion: shown.evidence_version ?? '', status: 'deferred', note: 'Check tomorrow.' });
    expectMatches(findingSchema, reviewed, 'mock findings review');
    const retyped = await api.findingsSetType(shown.id, shown.evidence_version ?? '', 'breath');
    expectMatches(findingSchema, retyped, 'mock findings retype');
    expect(retyped.review).toMatchObject({ status: 'deferred', type: 'breath' });
    const threaded = await api.findingsThread(shown.id, { op: 'add', who: 'proofer', text: 'The room: waive it.' });
    expectMatches(findingSchema, threaded, 'mock findings thread');
    expect(threaded.review).toMatchObject({ status: 'deferred', type: 'breath', thread: [{ who: 'proofer', text: 'The room: waive it.' }] });
    expectMatches(findingsSummarySchema, await api.findingsSummary(), 'mock findings summary');
    const empty = createMockApi({}, { findings: [] });
    expectMatches(findingsPageSchema, await empty.findingsList({}), 'mock findings list, empty queue');
    expectMatches(findingsSummarySchema, await empty.findingsSummary(), 'mock findings summary, empty queue');
  });

  it('the findings summary schema rejects a negative or fractional decided or cleared count', () => {
    const summary = {
      total: 1,
      unreviewed: 0,
      accepted: 0,
      dismissed: 1,
      deferred: 0,
      decided: 1,
      cleared: 1,
      notInLatestRun: 0,
      analyzers: [],
      categories: [],
      chapters: [],
    };
    expect(findingsSummarySchema.safeParse(summary).success).toBe(true);
    expect(findingsSummarySchema.safeParse({ ...summary, cleared: -1 }).success).toBe(false);
    expect(findingsSummarySchema.safeParse({ ...summary, decided: 0.5 }).success).toBe(false);
  });

  it('the review REAPER bindings answers, every outcome and refusal', async () => {
    const api = createMockApi();
    const { findings } = await api.findingsList({ includeNotInLatestRun: true });
    const placed = findings.find((finding) => finding.source.item_guid && finding.time_range?.source_start !== undefined);
    const older = findings.find((finding) => finding.analyzer === 'transcript-compare' && !finding.source.item_guid);
    if (!placed || !older) throw new Error('the mock findings lost the finding with an item or the one from an older comparison');
    const answers: Array<[string, Promise<unknown>]> = [
      ['go to', api.findingsGoTo(placed.id)],
      ['loop', api.findingsLoop(placed.id)],
      ['stop', api.findingsStopLoop()],
      ['no item', api.findingsGoTo(older.id)],
    ];
    for (const reaper of ['standalone', 'not-running', 'stale', 'recording', 'outdated'] as const) {
      const refusing = createMockApi({}, { reaper });
      answers.push([`${reaper} go to`, refusing.findingsGoTo(placed.id)]);
      answers.push([`${reaper} loop`, refusing.findingsLoop(placed.id)], [`${reaper} stop`, refusing.findingsStopLoop()]);
    }
    for (const [name, answer] of answers) {
      const value = await answer;
      expectMatches(findingNavigationSchema, value, `mock ${name}`);
    }
  });

  it('the approved marker answers, every outcome and refusal', async () => {
    const api = createMockApi();
    const { findings } = await api.findingsList({ includeNotInLatestRun: true });
    const placed = findings.find((finding) => finding.source.item_guid && finding.time_range?.source_start !== undefined);
    if (!placed) throw new Error('the mock findings lost the finding with an item');
    const accept = { id: placed.id, evidenceVersion: placed.evidence_version ?? '', status: 'accepted', note: '' } as const;
    const answers: Array<[string, unknown]> = [['not accepted', await api.findingsAddMarker(placed.id)]];
    await api.findingsReview(accept);
    answers.push(['added', await api.findingsAddMarker(placed.id)], ['existing', await api.findingsAddMarker(placed.id)]);
    for (const reaper of ['standalone', 'not-running', 'stale', 'recording', 'outdated'] as const) {
      const refusing = createMockApi({}, { reaper });
      await refusing.findingsReview(accept);
      answers.push([reaper, await refusing.findingsAddMarker(placed.id)]);
    }
    for (const [name, answer] of answers) expectMatches(findingMarkerSchema, answer, `mock add marker, ${name}`);
  });

  it('the recording coverage answers: a current, a never and a stale result, a check to its end, and every refusal', async () => {
    const api = createMockApi();
    const chapters = await ownChapters(api);
    const measured = chapters.find((chapter) => chapter.recordedFraction !== undefined);
    if (!measured) throw new Error('the mock chapters carry a measured recordedFraction');
    const current = await api.coverageResult(measured.id);
    expectMatches(coverageResultSchema, current, 'mock coverage result, current');
    expect(current.state).toBe('current');
    expect(current.recordedFraction).toBe(measured.recordedFraction);
    const unknown = await api.coverageResult('no-such-chapter');
    expectMatches(coverageResultSchema, unknown, 'mock coverage result, never');
    expect(unknown).toMatchObject({ state: 'never', reasons: ['chapter_not_found'] });
    expectMatches(coverageStateSchema, await api.coverageState(), 'mock coverage state, idle');

    const staleApi = createMockApi({}, { coverage: { stale: [measured.id] } });
    const stale = await staleApi.coverageResult(measured.id);
    expectMatches(coverageResultSchema, stale, 'mock coverage result, stale');
    expect(stale.state).toBe('stale');
    expect(stale.recordedFraction).toBeUndefined();
    const staleChapter = (await ownChapters(staleApi)).find((chapter) => chapter.id === measured.id);
    expect(staleChapter?.recordedFraction).toBeUndefined();

    vi.useFakeTimers();
    try {
      const states: unknown[] = [];
      const ended: string[] = [];
      api.subscribeCoverage((state) => states.push(state));
      api.subscribeJobEnded((event) => ended.push(`${event.kind}:${event.outcome}`));
      const started = await api.coverageStart(measured.id);
      expectMatches(coverageStartResultSchema, started, 'mock coverage start');
      expect(started.status).toBe('started');
      const busy = await api.coverageStart(measured.id);
      expectMatches(coverageStartResultSchema, busy, 'mock coverage start, busy');
      expect(busy).toMatchObject({ status: 'refused', reason: 'busy' });
      await vi.runAllTimersAsync();
      states.forEach((state, index) => expectMatches(coverageStateSchema, state, `mock coverage:state ${index}`));
      expect(await api.coverageState()).toMatchObject({ phase: 'complete', percent: 100 });
      expect(ended).toEqual(['recording_coverage:success']);
    } finally {
      vi.useRealTimers();
    }

    for (const reason of COVERAGE_REFUSAL_REASONS) {
      const refused = await createMockApi({}, { coverage: { refusal: reason } }).coverageStart(measured.id);
      expectMatches(coverageStartResultSchema, refused, `mock coverage start, refused ${reason}`);
      expect(refused).toMatchObject({ status: 'refused', reason });
    }
    const gated = await createMockApi({}, { assets: 'missing' }).coverageStart(measured.id);
    expectMatches(coverageStartResultSchema, gated, 'mock coverage start, model not installed');
    expect(gated.status).toBe('asset_required');
  });

  it('the model cascade names both models, gates on the re-check model, and "Check with tiny only" skips it', async () => {
    const api = createMockApi();
    const chapters = await ownChapters(api);
    const measured = chapters.find((chapter) => chapter.recordedFraction !== undefined);
    if (!measured) throw new Error('the mock chapters carry a measured recordedFraction');

    const cascadeApi = createMockApi({}, { coverage: { cascade: [measured.id] } });
    const result = await cascadeApi.coverageResult(measured.id);
    expectMatches(coverageResultSchema, result, 'mock coverage result, cascade');
    expect(result.result?.recheck).toMatchObject({ model: 'large-v3-turbo', wholeChapter: false, windows: 1 });

    const gate = await createMockApi({}, { coverage: { recheckAssetRequired: true } }).coverageStart(measured.id);
    expectMatches(coverageStartResultSchema, gate, 'mock coverage start, re-check model not installed');
    expect(gate).toMatchObject({ status: 'recheck_asset_required', model: { id: 'large-v3-turbo' } });

    vi.useFakeTimers();
    try {
      const skipApi = createMockApi({}, { coverage: { recheckAssetRequired: true } });
      const started = await skipApi.coverageStart(measured.id, { skipRecheck: true });
      expectMatches(coverageStartResultSchema, started, 'mock coverage start, tiny only');
      expect(started.status).toBe('started');
      await vi.runAllTimersAsync();
      expect(await skipApi.coverageState()).toMatchObject({ phase: 'complete' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('the workspace alignment shares the coverage result state and reads the chapter as tokens', async () => {
    const api = createMockApi();
    const chapters = await ownChapters(api);
    const measured = chapters.find((chapter) => chapter.recordedFraction !== undefined);
    if (!measured) throw new Error('the mock chapters carry a measured recordedFraction');

    const current = await api.workspaceAlignment(measured.id);
    expectMatches(workspaceAlignmentResultSchema, current, 'mock workspace alignment, current');
    expect(current.state).toBe('current');
    expect(current.needsAlignAgain).toBe(false);
    expect(current.paragraphs.length).toBeGreaterThan(0);
    expect(current.tokens.length).toBeGreaterThan(0);
    expect(current.tokens.every((token) => token.status === 'read')).toBe(true);

    const unknown = await api.workspaceAlignment('no-such-chapter');
    expectMatches(workspaceAlignmentResultSchema, unknown, 'mock workspace alignment, never');
    expect(unknown).toMatchObject({ state: 'never', paragraphs: [], tokens: [] });
  });

  it('an extra run that says the chapter text again names the tokens and its own words; an older run reads as no repeat', () => {
    const golden = z.looseObject({ extras: z.array(z.record(z.string(), z.unknown())) }).parse(readGolden('workspace-alignment-repeat.json'));
    const [extra] = workspaceAlignmentResultSchema.parse(golden).extras;
    expect(extra.repeatOf).toEqual({ start: 5, end: 7, first: 1, last: 3, text: 'very tired.' });
    const older = { ...golden, extras: golden.extras.map(({ repeatOf: _repeatOf, ...rest }) => rest) };
    expect(workspaceAlignmentResultSchema.parse(older).extras[0].repeatOf).toBeUndefined();
    const plain = workspaceAlignmentResultSchema.parse(readGolden('workspace-alignment-current.json'));
    expect(plain.extras.every((run) => run.repeatOf === undefined)).toBe(true);
    const bad = (repeatOf: Record<string, unknown>) => ({ ...golden, extras: [{ ...golden.extras[0], repeatOf }] });
    expect(workspaceAlignmentResultSchema.safeParse(bad({ start: 6, end: 5, first: 1, last: 3, text: 'x' })).success).toBe(false);
    expect(workspaceAlignmentResultSchema.safeParse(bad({ start: 5, end: 7, first: 2, last: 2, text: 'x' })).success).toBe(false);
  });

  it('the heard words: a score is null with a reason except a misread, only an extra run is added, and the mock carries both', async () => {
    const golden = JSON.parse(readFileSync(`${GOLDEN_DIR}workspace-alignment-added-words.json`, 'utf8'));
    const parsed = workspaceAlignmentResultSchema.parse(golden);
    expect(parsed.engine).toEqual({ id: 'whisper:small', name: 'small' });
    // A misread is scored by how alike the script's and the heard word sound (#2251 item 27); nothing else has a score.
    const unscored = (token: (typeof parsed.tokens)[number]): boolean => token.conf === null && token.confReason === 'no_word_scores';
    expect(parsed.tokens.every((token) => (token.status === 'misread' ? token.conf !== null && token.confReason === undefined : unscored(token)))).toBe(true);
    expect(parsed.tokens.some((token) => token.status === 'misread')).toBe(true);
    expect(parsed.extras.flatMap((extra) => extra.words ?? []).map((word) => word.timing)).toEqual(['spread', 'spread', 'unplaced', 'unplaced', 'spread']);

    const withToken = (patch: Record<string, unknown>) => ({ ...golden, tokens: [{ ...golden.tokens[0], ...patch }] });
    expect(workspaceAlignmentResultSchema.safeParse(withToken({ conf: 0.9, confReason: 'no_word_scores' })).success).toBe(false);
    expect(workspaceAlignmentResultSchema.safeParse(withToken({ conf: null, confReason: null })).success).toBe(false);
    expect(workspaceAlignmentResultSchema.safeParse(withToken({ added: true })).success).toBe(false);
    // A later score needs no wire change: a number beside no reason is accepted.
    expect(workspaceAlignmentResultSchema.safeParse(withToken({ conf: 0.9, confReason: null })).success).toBe(true);

    const measured = (await ownChapters(createMockApi())).find((chapter) => chapter.recordedFraction !== undefined);
    if (!measured) throw new Error('the mock chapters carry a measured recordedFraction');
    // A confirmed link to a live item, so the mock times its words (as the workspace peaks row below seeds it).
    const [linkedTrack] = WIRE_TRACKS_PROJECT.tracks;
    const link = {
      trackGuid: linkedTrack.guid,
      chapterId: measured.id,
      chapterTitle: measured.title,
      confirmedAt: '2026-09-24T09:00:00Z',
      origin: 'manual' as const,
      match: null,
    };
    const mock = await createMockApi({}, { chapterTrackMappings: [link] }).workspaceAlignment(measured.id);
    expectMatches(workspaceAlignmentResultSchema, mock, 'mock workspace alignment, heard words');
    expect(mock.engine).toBeDefined();
    expect(
      mock.tokens.every((token) => (token.status === 'misread' ? token.conf !== null : token.conf === null && token.confReason === 'no_word_scores')),
    ).toBe(true);
    expect(mock.tokens.some((token) => token.status === 'misread')).toBe(true);
    expect(mock.extras.flatMap((extra) => extra.words ?? []).every((word) => word.added && word.timing === 'spread')).toBe(true);
    expect(mock.extras.flatMap((extra) => extra.words ?? []).length).toBeGreaterThan(0);
  });

  it('the workspace snap moves a cut within 2 ms, the same for the same time, and the schema refuses what the host never sends', async () => {
    const api = createMockApi();
    for (const t of [0, 12.3456, 166.5, 200]) {
      const first = await api.workspaceSnap('chapter-1', '{MOCK-ITEM}', t);
      expectMatches(workspaceSnapResultSchema, first, 'mock workspace snap');
      expect(Math.abs(first.time - t)).toBeLessThanOrEqual(0.002 + 1e-9);
      expect(await api.workspaceSnap('chapter-1', '{MOCK-ITEM}', t)).toEqual(first);
    }
    const snapped = { chapterId: 'c', itemGuid: '{I}', sourceTime: 1, outcome: 'snapped', time: 1, moved: 0 };
    expect(workspaceSnapResultSchema.safeParse(snapped).success).toBe(true);
    expect(workspaceSnapResultSchema.safeParse({ ...snapped, sourceTime: -1 }).success).toBe(false);
    expect(workspaceSnapResultSchema.safeParse({ ...snapped, time: -0.001 }).success).toBe(false);
    expect(workspaceSnapResultSchema.safeParse({ ...snapped, moved: 0.01 }).success).toBe(false);
    expect(workspaceSnapResultSchema.safeParse({ ...snapped, path: '/x.wav' }).success).toBe(false);
    expect(workspaceSnapResultSchema.safeParse({ ...snapped, outcome: 'refused', reason: 'silent', message: 'x', moved: 0.001 }).success).toBe(false);
  });

  it("the workspace peaks answer the live item's waveform, deterministically", async () => {
    const chapters = await ownChapters(createMockApi());
    const measured = chapters.find((chapter) => chapter.recordedFraction !== undefined);
    if (!measured) throw new Error('the mock chapters carry a measured recordedFraction');
    // WIRE_TRACKS_PROJECT's own "Chapter 1" track is the only one with a supported, source-available item -
    // workspacePeaks needs a confirmed link to a live item, which the base mock fixtures don't seed by default.
    const [linkedTrack] = WIRE_TRACKS_PROJECT.tracks;
    const api = createMockApi(
      {},
      {
        chapterTrackMappings: [
          {
            trackGuid: linkedTrack.guid,
            chapterId: measured.id,
            chapterTitle: measured.title,
            confirmedAt: '2026-09-24T09:00:00Z',
            origin: 'manual',
            match: null,
          },
        ],
      },
    );

    const first = await api.workspacePeaks(measured.id);
    expectMatches(workspacePeaksResultSchema, first, 'mock workspace peaks');
    expect(first.chapterId).toBe(measured.id);
    expect(first.items.length).toBeGreaterThan(0);
    expect(first.items[0].peaks?.buckets).toBeGreaterThan(0);
    expect(first.items[0].reason).toBeUndefined();

    const second = await api.workspacePeaks(measured.id);
    expect(second).toEqual(first);

    const unknown = await api.workspacePeaks('no-such-chapter');
    expectMatches(workspacePeaksResultSchema, unknown, 'mock workspace peaks, no live item');
    expect(unknown.items).toEqual([]);
  });

  it('the workspace REAPER bindings answers, every outcome and refusal', async () => {
    const api = createMockApi();
    const chapters = await ownChapters(api);
    const measured = chapters.find((chapter) => chapter.recordedFraction !== undefined);
    if (!measured) throw new Error('the mock chapters carry a measured recordedFraction');
    const alignment = await api.workspaceAlignment(measured.id);
    if (alignment.tokens.length < 2) throw new Error('the mock chapter needs at least two heard tokens');

    const answers: Array<[string, Promise<unknown>]> = [['go to', api.workspaceGoTo(measured.id, 0)]];
    for (const reaper of ['standalone', 'not-running', 'stale', 'recording', 'outdated'] as const) {
      const refusing = createMockApi({}, { reaper });
      answers.push([`${reaper} go to`, refusing.workspaceGoTo(measured.id, 0)]);
    }
    for (const [name, answer] of answers) expectMatches(findingNavigationSchema, await answer, `mock workspace ${name}`);
  });

  it("workspaceListFXChains lists the narrator's FX chains, and rejects when REAPER is not connected", async () => {
    const chains = await createMockApi().workspaceListFXChains();
    expectMatches(workspaceFXChainsResultSchema, chains, 'mock workspace FX chains');
    expect(chains.names.length).toBeGreaterThan(0);
    expect(chains.truncated).toBe(false);

    await expect(createMockApi({}, { reaper: 'standalone' }).workspaceListFXChains()).rejects.toThrow();
  });

  it('workspaceProjectFx lists the FX on the DAW tracks and the master, and rejects when REAPER is not connected', async () => {
    const chain = await createMockApi().workspaceProjectFx();
    expectMatches(workspaceProjectFxResultSchema, chain, 'mock workspace project FX');
    expect(chain.tracks.length).toBeGreaterThan(0);
    expect(chain.total).toBe(chain.tracks.reduce((n, track) => n + track.fx.length, 0) + chain.master.length);

    await expect(createMockApi({}, { reaper: 'standalone' }).workspaceProjectFx()).rejects.toThrow();
  });

  it('the Takes panel bindings answer: the passage takes, their comparison and every outcome of using one', async () => {
    const chapters = await ownChapters(createMockApi());
    const measured = chapters.find((chapter) => chapter.recordedFraction !== undefined);
    if (!measured) throw new Error('the mock chapters carry a measured recordedFraction');
    const [linkedTrack] = WIRE_TRACKS_PROJECT.tracks;
    const linked = {
      chapterTrackMappings: [
        {
          trackGuid: linkedTrack.guid,
          chapterId: measured.id,
          chapterTitle: measured.title,
          confirmedAt: '2026-09-24T09:00:00Z',
          origin: 'manual' as const,
          match: null,
        },
      ],
    };
    const api = createMockApi({}, linked);

    const takes = await api.workspaceTakes(measured.id, 0, 1);
    expectMatches(workspaceTakesResultSchema, takes, 'mock workspace takes');
    expect(takes.candidates.map((candidate) => candidate.source)).toEqual(['item_take', 'item_take', 'lane_retake']);
    expect(takes.candidates.filter((candidate) => candidate.active)).toHaveLength(1);
    await expect(api.workspaceTakes(measured.id, 0, 99999)).rejects.toThrow(/not in this chapter's alignment/);

    // A passage nothing was heard on has no takes and says why (the mock chapter's unheard words are its skipped paragraph).
    const alignment = await api.workspaceAlignment(measured.id);
    const unheard = alignment.tokens.findIndex((token) => token.item === undefined);
    if (unheard >= 0) {
      const none = await api.workspaceTakes(measured.id, unheard, unheard);
      expectMatches(workspaceTakesResultSchema, none, 'mock workspace takes, none');
      expect(none.candidates).toEqual([]);
      expect(none.message).toMatch(/wasn't heard/);
    }

    // Using a take: another take is made active, an already-playing one changes nothing, a lane pick starts.
    const [first, second, lane] = takes.candidates;
    const changed = await api.workspaceUseTake(measured.id, 0, 1, second.id);
    expectMatches(workspaceUseTakeResultSchema, changed, 'mock use take, done');
    expect(changed).toMatchObject({ outcome: 'done', changed: true });
    expect((await api.workspaceTakes(measured.id, 0, 1)).candidates.find((candidate) => candidate.active)?.id).toBe(second.id);
    expect(await api.workspaceUseTake(measured.id, 0, 1, second.id)).toMatchObject({ outcome: 'done', changed: false });
    expect(await api.workspaceUseTake(measured.id, 0, 1, lane.id)).toMatchObject({ outcome: 'started' });
    expect(await api.workspaceUseTake(measured.id, 0, 1, first.id)).toMatchObject({ outcome: 'done', changed: true });
    // Hearing a take through the DAW's preview: an offered take answers a DawResult (the preview's sentence while file_preview is off),
    // and one the passage no longer offers is refused stale.
    expectMatches(dawResultSchema, await api.workspacePreviewTake(measured.id, 0, 1, first.id), 'mock preview take');
    const previewGone = await api.workspacePreviewTake(measured.id, 0, 1, 'take:{NOT-OFFERED}:{TAKE}');
    expectMatches(dawResultSchema, previewGone, 'mock preview take, not offered');
    expect(previewGone).toMatchObject({ ok: false, code: 'stale' });
    // daw_preview_position: a take preview the mock starts says where it is and, once, that it is over, as the script's stream does.
    const streaming = createMockApi({}, { ...linked, daw: {} });
    const [heardTake] = (await streaming.workspaceTakes(measured.id, 0, 1)).candidates;
    const heard: DawPreviewPosition[] = [];
    const stop = streaming.subscribeDawPreview((position) => heard.push(position));
    vi.useFakeTimers();
    try {
      expect((await streaming.workspacePreviewTake(measured.id, 0, 1, heardTake!.id)).ok).toBe(true);
      await vi.advanceTimersByTimeAsync(61_000);
    } finally {
      vi.useRealTimers();
      stop();
    }
    for (const position of heard) expectMatches(dawPreviewSchema, position, 'mock daw_preview_position');
    expect(heard.at(-1)).toMatchObject({ takeId: heardTake!.id, over: true });
    expect(heard.filter((position) => position.over)).toHaveLength(1);
    // The bridge refuses a preview while the DAW records, so the mock does (a take shown as playing during a recording hid the Retry path).
    const recordingApi = createMockApi({}, { ...linked, daw: { transport: { playing: false, recording: true } } });
    const whileRecording = await recordingApi.workspacePreviewTake(measured.id, 0, 1, first.id);
    expectMatches(dawResultSchema, whileRecording, 'mock preview take, recording');
    expect(whileRecording).toMatchObject({ ok: false, code: 'recording', refused: expect.stringMatching(/is recording\. Stop recording first\.$/) });
    const notOffered = await api.workspaceUseTake(measured.id, 0, 1, 'take:{NOT-OFFERED}:{TAKE}');
    expectMatches(workspaceUseTakeResultSchema, notOffered, 'mock use take, not offered');
    expect(notOffered).toMatchObject({ outcome: 'refused', reason: 'not_offered', changed: false });

    // REAPER's refusals: each one refuses in the host's words and changes nothing.
    const refusals = { standalone: 'standalone', 'not-running': 'not_running', stale: 'stale', recording: 'recording', outdated: 'script_outdated' } as const;
    for (const [reaper, reason] of Object.entries(refusals)) {
      const refusing = createMockApi({}, { ...linked, reaper: reaper as keyof typeof refusals });
      const answer = await refusing.workspaceUseTake(measured.id, 0, 1, second.id);
      expectMatches(workspaceUseTakeResultSchema, answer, `mock use take, ${reaper}`);
      expect(answer).toMatchObject({ outcome: 'refused', reason, changed: false });
    }
    await expect(createMockApi().workspaceTakes(measured.id, 0, 1)).resolves.toMatchObject({ itemGuid: '' });
  });

  it('workspaceHideTakes answers a dawResult: the host goldens parse, and the mock mutes, refuses and goes stale as the host does', async () => {
    for (const file of ['daw-hide-takes-done.json', 'daw-hide-takes-nothing.json', 'daw-hide-takes-refused.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    expect(readGolden('daw-hide-takes-done.json')).toMatchObject({ ok: true, changed: true, undoSteps: 1 });
    expect(readGolden('daw-hide-takes-nothing.json')).toMatchObject({ ok: true, changed: false, undoSteps: 0 });
    expect(readGolden('daw-hide-takes-refused.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0 });

    const chapters = await ownChapters(createMockApi());
    const measured = chapters.find((chapter) => chapter.recordedFraction !== undefined);
    if (!measured) throw new Error('the mock chapters carry a measured recordedFraction');
    const [linkedTrack] = WIRE_TRACKS_PROJECT.tracks;
    const linked = {
      chapterTrackMappings: [
        {
          trackGuid: linkedTrack.guid,
          chapterId: measured.id,
          chapterTitle: measured.title,
          confirmedAt: '2026-09-24T09:00:00Z',
          origin: 'manual' as const,
          match: null,
        },
      ],
    };
    const api = createMockApi({}, { ...linked, daw: {} });
    const [first, , lane] = (await api.workspaceTakes(measured.id, 0, 1)).candidates;

    const hidden = await api.workspaceHideTakes(measured.id, 0, 1, first.id);
    expectMatches(dawResultSchema, hidden, 'mock hide takes, done');
    expect(hidden).toEqual(readGolden('daw-hide-takes-done.json'));
    const stale = await api.workspaceHideTakes(measured.id, 0, 1, 'take:{NOT-OFFERED}:{TAKE}');
    expectMatches(dawResultSchema, stale, 'mock hide takes, not offered');
    expect(stale).toMatchObject({ ok: false, changed: false, code: 'stale' });
    expect(await api.workspaceHideTakes(measured.id, 0, 1, lane.id)).toMatchObject({ ok: false, changed: false });
    expect((await api.workspaceHideTakes(measured.id, 0, 1, lane.id)).code).toBeUndefined();

    const off = await createMockApi({}, linked).workspaceHideTakes(measured.id, 0, 1, first.id);
    expectMatches(dawResultSchema, off, 'mock hide takes, experimental off');
    expect(off.refused).toBe((await createMockApi({}, linked).dawCapabilities()).capabilities.takes.message);
  });

  it('dawRoll answers a dawResult: the host goldens parse, and the mock rolls, checks the time and refuses as the host does', async () => {
    for (const file of ['daw-roll-done.json', 'daw-roll-refused-confirm.json', 'daw-roll-refused-stale.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    expect(readGolden('daw-roll-done.json')).toMatchObject({ ok: true, changed: true, undoSteps: 0, message: rolledAnswer(40) });
    expect(readGolden('daw-roll-refused-confirm.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0, refused: DAW_ANSWERS.rollConfirm });
    expect(readGolden('daw-roll-refused-stale.json')).toMatchObject({ ok: false, changed: false, code: 'stale', refused: DAW_ANSWERS.rollStale });

    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    const rolled = await api.dawRoll(chapter.id, 40, false);
    expectMatches(dawResultSchema, rolled, 'mock roll, done');
    expect(rolled).toEqual(readGolden('daw-roll-done.json'));
    expect(await api.dawRoll(chapter.id, 40, true)).toEqual(readGolden('daw-roll-done.json'));
    for (const at of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const refused = await api.dawRoll(chapter.id, at, true);
      expectMatches(dawResultSchema, refused, `mock roll, at ${at}`);
      expect(refused.refused).toBe(DAW_ANSWERS.rollBadTime);
    }
    await expect(api.dawRoll('{11111111-1111-4111-8111-111111111111}', 40, true)).rejects.toThrow();

    const off = await createMockApi().dawRoll(chapter.id, 40, true);
    expectMatches(dawResultSchema, off, 'mock roll, experimental off');
    expect(off.refused).toBe((await createMockApi().dawCapabilities()).capabilities.punch.message);
  });

  it('dawDeleteRange answers a dawResult: the host goldens parse, and the mock cuts, checks the mode and fade and refuses as the host does', async () => {
    const goldens = [
      'daw-delete-range-done.json',
      'daw-delete-range-gap.json',
      'daw-delete-range-refused-stale.json',
      'daw-delete-range-refused-capability.json',
    ];
    for (const file of goldens) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    for (const file of ['daw-delete-range-done.json', 'daw-delete-range-gap.json']) {
      expect(readGolden(file)).toMatchObject({ ok: true, changed: true, undoSteps: 1, message: rangeCutAnswer(1, 'REAPER') });
    }
    expect(readGolden('daw-delete-range-refused-stale.json')).toMatchObject({ ok: false, changed: false, code: 'stale', refused: DAW_ANSWERS.rangeStale });
    expect(readGolden('daw-delete-range-refused-capability.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0 });

    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    for (const mode of ['close', 'gap'] as const) {
      const cut = await api.dawDeleteRange(chapter.id, 0, 0, mode, 12, 0, false, []);
      expectMatches(dawResultSchema, cut, `mock cut, ${mode}`);
      expect(cut).toEqual(readGolden(mode === 'close' ? 'daw-delete-range-done.json' : 'daw-delete-range-gap.json'));
    }
    expect((await api.dawDeleteRange(chapter.id, 0, 0, 'cut' as 'close', 0, 0, false, [])).refused).toBe(DAW_ANSWERS.cutBadMode);
    for (const fadeMs of [-1, 501, 2.5]) {
      expect((await api.dawDeleteRange(chapter.id, 0, 0, 'close', fadeMs, 0, false, [])).refused).toBe(DAW_ANSWERS.cutBadFade);
    }
    const stale = await api.dawDeleteRange('{11111111-1111-4111-8111-111111111111}', 0, 0, 'close', 0, 0, false, []);
    expectMatches(dawResultSchema, stale, 'mock cut, unknown chapter');
    expect(stale).toEqual(readGolden('daw-delete-range-refused-stale.json'));

    const off = await createMockApi().dawDeleteRange(chapter.id, 0, 0, 'close', 0, 0, false, []);
    expectMatches(dawResultSchema, off, 'mock cut, experimental off');
    expect(off.refused).toBe((await createMockApi().dawCapabilities()).capabilities.cut_range.message);
  });

  it('dawDeleteRange with a pad and room tone (SN-E97): the host goldens parse, and the mock cuts and refuses as the host does', async () => {
    for (const file of ['daw-delete-range-pad-room-tone.json', 'daw-delete-range-pad-refused-close.json', 'daw-delete-range-pad-refused-no-room-tone.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    expect(readGolden('daw-delete-range-pad-room-tone.json')).toMatchObject({ ok: true, changed: true, undoSteps: 1, message: rangeCutAnswer(1, 'REAPER') });
    expect(readGolden('daw-delete-range-pad-refused-close.json')).toMatchObject({ ok: false, changed: false, refused: DAW_ANSWERS.cutRoomToneNeedsGap });
    expect(readGolden('daw-delete-range-pad-refused-no-room-tone.json')).toMatchObject({ ok: false, changed: false, refused: DAW_ANSWERS.cutNoRoomTone });

    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    const cut = await api.dawDeleteRange(chapter.id, 0, 0, 'gap', 12, 100, true, []);
    expectMatches(dawResultSchema, cut, 'mock cut, pad and room tone');
    expect(cut).toEqual(readGolden('daw-delete-range-pad-room-tone.json'));
    const close = await api.dawDeleteRange(chapter.id, 0, 0, 'close', 12, 100, true, []);
    expectMatches(dawResultSchema, close, 'mock cut, room tone with close');
    expect(close).toEqual(readGolden('daw-delete-range-pad-refused-close.json'));
    for (const padMs of [-1, 501, 2.5]) {
      expect((await api.dawDeleteRange(chapter.id, 0, 0, 'gap', 0, padMs, false, [])).refused).toBe(DAW_ANSWERS.cutBadPad);
    }
  });

  it('dawApplyFxToRange and dawRemoveFxFromRange answer a dawResult: the host goldens parse, and the mock refuses as the host does', async () => {
    for (const file of ['daw-apply-fx-range-done.json', 'daw-apply-fx-range-refused.json', 'daw-remove-fx-range-done.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    const chain = 'Podcast Voice.RfxChain';
    expect(readGolden('daw-apply-fx-range-done.json')).toMatchObject({
      ok: true,
      changed: true,
      undoSteps: 1,
      message: fxChainAddedAnswer(chain, 1, 'REAPER'),
    });
    expect(readGolden('daw-remove-fx-range-done.json')).toMatchObject({
      ok: true,
      changed: true,
      undoSteps: 1,
      message: fxChainRemovedAnswer(chain, 'REAPER'),
    });
    expect(readGolden('daw-apply-fx-range-refused.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0 });

    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    const added = await api.dawApplyFxToRange(chapter.id, 0, 0, chain, 10);
    expectMatches(dawResultSchema, added, 'mock chain on a range');
    expect(added).toEqual(readGolden('daw-apply-fx-range-done.json'));
    const removed = await api.dawRemoveFxFromRange(chapter.id, 0, 0, chain);
    expectMatches(dawResultSchema, removed, 'mock chain off a range');
    expect(removed).toEqual(readGolden('daw-remove-fx-range-done.json'));
    for (const name of ['Not Listed.RfxChain', '../reaper.ini', 'C:\\FXChains\\x.RfxChain']) {
      expect((await api.dawApplyFxToRange(chapter.id, 0, 0, name, 0)).refused).toBe(DAW_ANSWERS.fxBadChain);
    }
    expect((await api.dawRemoveFxFromRange(chapter.id, 0, 0, '../x.RfxChain')).refused).toBe(DAW_ANSWERS.fxBadChain);
    for (const fadeMs of [-1, 501, 2.5]) {
      expect((await api.dawApplyFxToRange(chapter.id, 0, 0, chain, fadeMs)).refused).toBe(DAW_ANSWERS.cutBadFade);
    }
    const stale = await api.dawRemoveFxFromRange('{11111111-1111-4111-8111-111111111111}', 0, 0, chain);
    expectMatches(dawResultSchema, stale, 'mock chain off, unknown chapter');
    expect(stale).toMatchObject({ ok: false, code: 'stale', refused: DAW_ANSWERS.rangeStale });

    const off = await createMockApi({}, { daw: { reachable: false } }).dawApplyFxToRange(chapter.id, 0, 0, chain, 0);
    expectMatches(dawResultSchema, off, 'mock chain on a range, REAPER not answering');
    expect(off.refused).toBe((await createMockApi({}, { daw: { reachable: false } }).dawCapabilities()).capabilities.fx_range.message);
    expect(off).toMatchObject({ ok: false, changed: false, undoSteps: 0 });
  });

  it('dawFxRangeParams, dawSetFxRangeParam and dawBypassFxRange answer their schemas: the host goldens parse, and the mock answers as the host does', async () => {
    const chain = 'Podcast Voice.RfxChain';
    for (const file of ['daw-fx-range-params-done.json', 'daw-fx-range-params-refused.json']) {
      expectMatches(dawFxRangeSettingsSchema, readGolden(file), file);
    }
    for (const file of ['daw-fx-range-params-set-done.json', 'daw-fx-range-bypass-done.json', 'daw-fx-range-bypass-refused-stale.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    expect(readGolden('daw-fx-range-params-done.json')).toEqual({
      result: { ok: true, changed: false, undoSteps: 0, message: fxSettingsReadAnswer(chain, FX_RANGE_SETTINGS.length, 'REAPER') },
      settings: FX_RANGE_SETTINGS,
      truncated: false,
      bypassed: false,
    });
    expect(readGolden('daw-fx-range-params-refused.json')).toMatchObject({ result: { ok: false, changed: false, undoSteps: 0 }, settings: [] });
    expect(readGolden('daw-fx-range-params-set-done.json')).toMatchObject({
      ok: true,
      changed: true,
      undoSteps: 1,
      message: fxSettingSetAnswer(chain, '-3 dB', 'REAPER'),
    });
    expect(readGolden('daw-fx-range-bypass-done.json')).toMatchObject({
      ok: true,
      changed: true,
      undoSteps: 1,
      message: fxBypassAnswer(chain, true, 'REAPER'),
    });
    expect(readGolden('daw-fx-range-bypass-refused-stale.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0, code: 'stale' });

    // A setting outside its range, a refused read that carries settings and a step below 0 are not payloads the host sends.
    const done = readGolden('daw-fx-range-params-done.json') as { settings: Record<string, unknown>[] };
    expect(dawFxRangeSettingsSchema.safeParse({ ...done, settings: [{ ...done.settings[0], value: 25 }] }).success).toBe(false);
    expect(dawFxRangeSettingsSchema.safeParse({ ...done, settings: [{ ...done.settings[0], step: -1 }] }).success).toBe(false);
    const refused = readGolden('daw-fx-range-params-refused.json') as Record<string, unknown>;
    expect(dawFxRangeSettingsSchema.safeParse({ ...refused, settings: done.settings }).success).toBe(false);

    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    const settings = await api.dawFxRangeParams(chapter.id, 0, 0, chain);
    expectMatches(dawFxRangeSettingsSchema, settings, 'mock settings of a chain on a range');
    expect(settings).toEqual(readGolden('daw-fx-range-params-done.json'));
    const set = await api.dawSetFxRangeParam(chapter.id, 0, 0, chain, 0, 0, -3);
    expectMatches(dawResultSchema, set, 'mock setting of a chain on a range');
    expect(set).toEqual(readGolden('daw-fx-range-params-set-done.json'));
    const bypassed = await api.dawBypassFxRange(chapter.id, 0, 0, chain, true);
    expectMatches(dawResultSchema, bypassed, 'mock bypass of a chain on a range');
    expect(bypassed).toEqual(readGolden('daw-fx-range-bypass-done.json'));
    expect((await api.dawSetFxRangeParam(chapter.id, 0, 0, chain, 0, 9, 1)).refused).toBe(DAW_ANSWERS.fxNoSetting);
    expect((await api.dawSetFxRangeParam(chapter.id, 0, 0, chain, 0, 0, 99)).refused).toBe(DAW_ANSWERS.fxValueOutside);
    expect((await api.dawBypassFxRange(chapter.id, 0, 0, '../x.RfxChain', true)).refused).toBe(DAW_ANSWERS.fxBadChain);
    const stale = await api.dawFxRangeParams('{11111111-1111-4111-8111-111111111111}', 0, 0, chain);
    expectMatches(dawFxRangeSettingsSchema, stale, 'mock settings, unknown chapter');
    expect(stale).toMatchObject({ result: { ok: false, code: 'stale', refused: DAW_ANSWERS.rangeStale }, settings: [] });

    const off = await createMockApi({}, { daw: { reachable: false } }).dawFxRangeParams(chapter.id, 0, 0, chain);
    expectMatches(dawFxRangeSettingsSchema, off, 'mock settings, REAPER not answering');
    expect(off).toEqual(readGolden('daw-fx-range-params-refused.json'));
  });

  it('dawCompareFxRange and dawStopFxCompare answer their schemas: the host goldens parse, and the mock answers as the host does', async () => {
    const chain = 'Podcast Voice.RfxChain';
    for (const file of ['daw-fx-range-compare-done.json', 'daw-fx-range-compare-refused-stale.json']) {
      expectMatches(dawFxRangeCompareSchema, readGolden(file), file);
    }
    expectMatches(dawResultSchema, readGolden('daw-fx-range-compare-stopped.json'), 'daw-fx-range-compare-stopped.json');
    expect(readGolden('daw-fx-range-compare-done.json')).toEqual({
      result: { ok: true, changed: false, undoSteps: 0, message: fxCompareAnswer(chain, 'REAPER') },
      pass: FX_COMPARE_PASS,
    });
    expect(readGolden('daw-fx-range-compare-refused-stale.json')).toMatchObject({ result: { ok: false, code: 'stale', undoSteps: 0 }, pass: 0 });
    expect(readGolden('daw-fx-range-compare-stopped.json')).toMatchObject({ ok: true, changed: true, undoSteps: 0 });

    // A Compare that adds an undo step, a started one that plays for no time and a refused one that plays are not payloads the host sends.
    const done = readGolden('daw-fx-range-compare-done.json') as { result: Record<string, unknown>; pass: number };
    expect(dawFxRangeCompareSchema.safeParse({ ...done, result: { ...done.result, changed: true, undoSteps: 1 } }).success).toBe(false);
    expect(dawFxRangeCompareSchema.safeParse({ ...done, pass: 0 }).success).toBe(false);
    const stale = readGolden('daw-fx-range-compare-refused-stale.json') as Record<string, unknown>;
    expect(dawFxRangeCompareSchema.safeParse({ ...stale, pass: 1 }).success).toBe(false);

    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    const compare = await api.dawCompareFxRange(chapter.id, 0, 0, chain);
    expectMatches(dawFxRangeCompareSchema, compare, 'mock Compare of a chain on a range');
    expect(compare).toEqual(readGolden('daw-fx-range-compare-done.json'));
    expect((await api.dawCompareFxRange(chapter.id, 0, 0, '../x.RfxChain')).result.refused).toBe(DAW_ANSWERS.fxBadChain);
    const unknown = await api.dawCompareFxRange('{11111111-1111-4111-8111-111111111111}', 0, 0, chain);
    expectMatches(dawFxRangeCompareSchema, unknown, 'mock Compare, unknown chapter');
    expect(unknown).toMatchObject({ result: { ok: false, code: 'stale', refused: DAW_ANSWERS.rangeStale }, pass: 0 });
    const stopped = await api.dawStopFxCompare();
    expectMatches(dawResultSchema, stopped, 'mock stop of a Compare');
    expect(stopped).toMatchObject({ ok: true, changed: false, undoSteps: 0 });
    const off = createMockApi({}, { daw: { reachable: false } });
    const sentence = (await off.dawCapabilities()).capabilities.fx_range.message;
    expect((await off.dawCompareFxRange(chapter.id, 0, 0, chain)).result.refused).toBe(sentence);
    expect((await off.dawStopFxCompare()).refused).toBe(sentence);
  });

  it('dawChooseFxForRange and dawChosenFxForRange answer their schemas: the host goldens parse, and the mock answers as the host does', async () => {
    expectMatches(dawResultSchema, readGolden('daw-fx-choose-opened.json'), 'daw-fx-choose-opened.json');
    for (const file of ['daw-fx-chosen-done.json', 'daw-fx-chosen-none.json', 'daw-fx-chosen-refused.json']) {
      expectMatches(dawFxRangeChoiceSchema, readGolden(file), file);
    }
    expect(readGolden('daw-fx-choose-opened.json')).toEqual({ ok: true, changed: true, undoSteps: 1, message: fxChooseAnswer(1, 'REAPER') });
    expect(readGolden('daw-fx-chosen-done.json')).toEqual(FX_CHOSEN);
    expect(readGolden('daw-fx-chosen-none.json')).toMatchObject({ result: { ok: true, undoSteps: 0 }, fx: [], label: '', chainOpen: true });

    // A read that adds an undo step, a refusal that lists plug-ins, a label that could be a path or names nothing are not payloads the host sends.
    expect(dawFxRangeChoiceSchema.safeParse({ ...FX_CHOSEN, result: { ...FX_CHOSEN.result, undoSteps: 1 } }).success).toBe(false);
    expect(dawFxRangeChoiceSchema.safeParse({ ...FX_CHOSEN, result: { ok: false, changed: false, message: 'x', undoSteps: 0, refused: 'x' } }).success).toBe(
      false,
    );
    expect(dawFxRangeChoiceSchema.safeParse({ ...FX_CHOSEN, label: 'C:\\x' }).success).toBe(false);
    expect(dawFxRangeChoiceSchema.safeParse({ ...FX_CHOSEN, label: '' }).success).toBe(false);

    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    const opened = await api.dawChooseFxForRange(chapter.id, 0, 0, 10);
    expectMatches(dawResultSchema, opened, 'mock Choose');
    expect(opened).toEqual(readGolden('daw-fx-choose-opened.json'));
    expect((await api.dawChooseFxForRange(chapter.id, 0, 0, 501)).refused).toBe(DAW_ANSWERS.cutBadFade);
    const chosen = await api.dawChosenFxForRange(chapter.id, 0, 0);
    expectMatches(dawFxRangeChoiceSchema, chosen, 'mock choice');
    expect(chosen).toEqual(readGolden('daw-fx-chosen-done.json'));
    const removed = await api.dawRemoveFxFromRange(chapter.id, 0, 0, DAW_CHOSEN_CHAIN);
    expect(removed).toMatchObject({ ok: true, changed: true, undoSteps: 1 });
    const unknown = await api.dawChosenFxForRange('{11111111-1111-4111-8111-111111111111}', 0, 0);
    expect(unknown).toMatchObject({ result: { ok: false, code: 'stale' }, fx: [] });
    const off = createMockApi({}, { daw: { reachable: false } });
    const sentence = (await off.dawCapabilities()).capabilities.fx_range.message;
    expect((await off.dawChooseFxForRange(chapter.id, 0, 0, 10)).refused).toBe(sentence);
    expect(await off.dawChosenFxForRange(chapter.id, 0, 0)).toEqual(readGolden('daw-fx-chosen-refused.json'));
  });

  it('dawStackTakes and dawUnstackTakes answer a dawResult: the host goldens parse, and the mock refuses as the host does', async () => {
    for (const file of ['daw-stack-done.json', 'daw-stack-steps.json', 'daw-unstack-done.json', 'daw-stack-refused-stale.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    expect(readGolden('daw-stack-done.json')).toMatchObject({ ok: true, changed: true, undoSteps: 1, message: takesStackedAnswer(1, 'REAPER') });
    expect(readGolden('daw-unstack-done.json')).toMatchObject({ ok: true, changed: true, undoSteps: 1, message: takesUnstackedAnswer(1, 'REAPER') });
    expect(readGolden('daw-stack-steps.json')).toMatchObject({ ok: true, undoSteps: 5, steps: expect.any(Array) });
    expect(readGolden('daw-stack-refused-stale.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0, code: 'stale' });

    const [chapter] = await ownChapters(createMockApi());
    const passage = `pm-${chapter.id}-p-1`;
    const api = createMockApi({}, { daw: {} });
    const stacked = await api.dawStackTakes(chapter.id, [passage]);
    expectMatches(dawResultSchema, stacked, 'mock stack');
    expect(stacked).toEqual(readGolden('daw-stack-done.json'));
    const unstacked = await api.dawUnstackTakes(chapter.id, [passage]);
    expectMatches(dawResultSchema, unstacked, 'mock un-stack');
    expect(unstacked).toEqual(readGolden('daw-unstack-done.json'));
    for (const ids of [['{11111111-1111-4111-8111-111111111111}'], [passage, '16.0']]) {
      const stale = await api.dawStackTakes(chapter.id, ids);
      expectMatches(dawResultSchema, stale, 'mock stack, unknown passage');
      expect(stale).toMatchObject({ ok: false, code: 'stale', refused: DAW_ANSWERS.stackNotAPassage });
    }
    expect(await api.dawUnstackTakes('no-such-chapter', [passage])).toMatchObject({ ok: false, code: 'stale' });
    expect((await api.dawStackTakes(chapter.id, [])).refused).toBe(nothingToStackAnswer('REAPER'));

    const off = await createMockApi({}, { daw: { reachable: false } }).dawStackTakes(chapter.id, [passage]);
    expectMatches(dawResultSchema, off, 'mock stack, REAPER not answering');
    expect(off.refused).toBe((await createMockApi({}, { daw: { reachable: false } }).dawCapabilities()).capabilities.stack_takes.message);
  });

  it('dawSplitTake answers a dawResult: the host goldens parse, and the mock refuses as the host does', async () => {
    for (const file of ['daw-split-take-done.json', 'daw-split-take-refused-stale.json', 'daw-split-take-refused-capability.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    expect(readGolden('daw-split-take-done.json')).toMatchObject({ ok: true, changed: true, undoSteps: 1, message: takeSplitAnswer('REAPER') });
    expect(readGolden('daw-split-take-refused-stale.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0, code: 'stale' });
    expect(readGolden('daw-split-take-refused-capability.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0 });
    expect(readGolden('daw-split-take-refused-capability.json')).not.toHaveProperty('code');

    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    const split = await api.dawSplitTake(chapter.id, 'take-twice', 15.5);
    expectMatches(dawResultSchema, split, 'mock split');
    expect(split).toEqual(readGolden('daw-split-take-done.json'));
    for (const [chapterId, takeId, at] of [
      [chapter.id, '{11111111-1111-4111-8111-111111111111}', 15.5],
      ['no-such-chapter', 'take-twice', 15.5],
      [chapter.id, 'take-twice', 20],
    ] as const) {
      const stale = await api.dawSplitTake(chapterId, takeId, at);
      expectMatches(dawResultSchema, stale, 'mock split, stale');
      expect(stale).toMatchObject({ ok: false, code: 'stale' });
    }
    expect((await api.dawSplitTake(chapter.id, 'take-twice', -1)).refused).toBe(DAW_ANSWERS.splitBadTime);

    const off = await createMockApi({}, { daw: { reachable: false } }).dawSplitTake(chapter.id, 'take-twice', 15.5);
    expectMatches(dawResultSchema, off, 'mock split, REAPER not answering');
    expect(off.refused).toBe((await createMockApi({}, { daw: { reachable: false } }).dawCapabilities()).capabilities.takes.message);
  });

  it('dawReduceRangeGain answers a dawResult: the host goldens parse, and the mock refuses as the host does', async () => {
    for (const file of ['daw-reduce-range-gain-done.json', 'daw-reduce-range-gain-refused-stale.json', 'daw-reduce-range-gain-refused-capability.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    expect(readGolden('daw-reduce-range-gain-done.json')).toMatchObject({ ok: true, changed: true, undoSteps: 1, message: rangeGainAnswer('REAPER', 2, 9) });
    expect(readGolden('daw-reduce-range-gain-refused-stale.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0, code: 'stale' });
    expect(readGolden('daw-reduce-range-gain-refused-capability.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0 });
    expect(readGolden('daw-reduce-range-gain-refused-capability.json')).not.toHaveProperty('code');

    const stretches = [
      { start: 4, end: 5 },
      { start: 8, end: 8.5 },
    ];
    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    const lowered = await api.dawReduceRangeGain(chapter.id, 'take-twice', stretches, 9);
    expectMatches(dawResultSchema, lowered, 'mock reduce range gain');
    expect(lowered).toEqual(readGolden('daw-reduce-range-gain-done.json'));
    for (const [chapterId, takeId, within] of [
      [chapter.id, '{11111111-1111-4111-8111-111111111111}', stretches],
      ['no-such-chapter', 'take-twice', stretches],
      [chapter.id, 'take-twice', [{ start: 11, end: 12.5 }]],
    ] as const) {
      const stale = await api.dawReduceRangeGain(chapterId, takeId, [...within], 9);
      expectMatches(dawResultSchema, stale, 'mock reduce range gain, stale');
      expect(stale).toMatchObject({ ok: false, code: 'stale' });
    }
    expect((await api.dawReduceRangeGain(chapter.id, 'take-twice', stretches, 30)).refused).toBe(DAW_ANSWERS.gainBadDb);
    expect((await api.dawReduceRangeGain(chapter.id, 'take-twice', [], 9)).refused).toBe(DAW_ANSWERS.gainBadStretches);

    const off = await createMockApi({}, { daw: { reachable: false } }).dawReduceRangeGain(chapter.id, 'take-twice', stretches, 9);
    expectMatches(dawResultSchema, off, 'mock reduce range gain, REAPER not answering');
    expect(off.refused).toBe((await createMockApi({}, { daw: { reachable: false } }).dawCapabilities()).capabilities.range_gain.message);
  });

  it('dawTrimRange answers a dawResult: the host goldens parse, and the mock refuses as the host does', async () => {
    for (const file of ['daw-trim-range-done.json', 'daw-trim-range-refused-stale.json', 'daw-trim-range-refused-capability.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    expect(readGolden('daw-trim-range-done.json')).toMatchObject({ ok: true, changed: true, undoSteps: 1, message: trimmedAnswer('REAPER') });
    expect(readGolden('daw-trim-range-refused-stale.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0, code: 'stale' });
    expect(readGolden('daw-trim-range-refused-capability.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0 });
    expect(readGolden('daw-trim-range-refused-capability.json')).not.toHaveProperty('code');

    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    const trimmed = await api.dawTrimRange(chapter.id, 'item-twice', 12.5, 14, 6);
    expectMatches(dawResultSchema, trimmed, 'mock trim range');
    expect(trimmed).toEqual(readGolden('daw-trim-range-done.json'));
    for (const [chapterId, itemId, start, end] of [
      [chapter.id, '{11111111-1111-4111-8111-111111111111}', 12.5, 14],
      ['no-such-chapter', 'item-twice', 12.5, 14],
      [chapter.id, 'item-twice', 21, 22.5],
    ] as const) {
      const stale = await api.dawTrimRange(chapterId, itemId, start, end, 6);
      expectMatches(dawResultSchema, stale, 'mock trim range, stale');
      expect(stale).toMatchObject({ ok: false, code: 'stale' });
    }
    expect(await api.dawTrimRange(chapter.id, 'item-twice', 21, 22.5, 6)).toEqual(readGolden('daw-trim-range-refused-stale.json'));
    expect((await api.dawTrimRange(chapter.id, 'item-twice', 14, 12.5, 6)).refused).toBe(DAW_ANSWERS.trimBadRange);
    expect((await api.dawTrimRange(chapter.id, 'item-twice', 12.5, 14, 501)).refused).toBe(DAW_ANSWERS.cutBadFade);

    const off = await createMockApi({}, { daw: { reachable: false } }).dawTrimRange(chapter.id, 'item-twice', 12.5, 14, 6);
    expectMatches(dawResultSchema, off, 'mock trim range, REAPER not answering');
    expect(off.refused).toBe((await createMockApi({}, { daw: { reachable: false } }).dawCapabilities()).capabilities.cut_range.message);
  });

  it('dawRepairClick answers a dawResult: the host goldens parse, and the mock refuses as the host does', async () => {
    for (const file of ['daw-repair-click-done.json', 'daw-repair-click-refused-stale.json', 'daw-repair-click-refused-capability.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    expect(readGolden('daw-repair-click-done.json')).toMatchObject({ ok: true, changed: true, undoSteps: 1, message: repairClickAnswer('REAPER', 2) });
    expect(readGolden('daw-repair-click-refused-stale.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0, code: 'stale' });
    expect(readGolden('daw-repair-click-refused-capability.json')).toMatchObject({ ok: false, changed: false, undoSteps: 0 });
    expect(readGolden('daw-repair-click-refused-capability.json')).not.toHaveProperty('code');

    const clicks = [
      { start: 4, end: 4.003 },
      { start: 8.5, end: 8.502 },
    ];
    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    const repaired = await api.dawRepairClick(chapter.id, 'take-twice', clicks);
    expectMatches(dawResultSchema, repaired, 'mock repair click');
    expect(repaired).toEqual(readGolden('daw-repair-click-done.json'));
    for (const [chapterId, takeId, within] of [
      [chapter.id, '{11111111-1111-4111-8111-111111111111}', clicks],
      ['no-such-chapter', 'take-twice', clicks],
      [chapter.id, 'take-twice', [{ start: 11.999, end: 12.001 }]],
    ] as const) {
      const stale = await api.dawRepairClick(chapterId, takeId, [...within]);
      expectMatches(dawResultSchema, stale, 'mock repair click, stale');
      expect(stale).toMatchObject({ ok: false, code: 'stale' });
    }
    expect((await api.dawRepairClick(chapter.id, 'take-twice', [{ start: 4, end: 4.06 }])).refused).toBe(DAW_ANSWERS.clickBad);
    expect((await api.dawRepairClick(chapter.id, 'take-twice', [])).refused).toBe(DAW_ANSWERS.clickBad);

    const off = await createMockApi({}, { daw: { reachable: false } }).dawRepairClick(chapter.id, 'take-twice', clicks);
    expectMatches(dawResultSchema, off, 'mock repair click, REAPER not answering');
    expect(off.refused).toBe((await createMockApi({}, { daw: { reachable: false } }).dawCapabilities()).capabilities.click_repair.message);
  });

  it('dawPunchPreroll answers the DAW pre-roll or a refusal in a sentence: the host goldens parse, and the mock answers as the host does', async () => {
    expectMatches(dawPunchPrerollSchema, readGolden('daw-punch-preroll-held.json'), 'daw-punch-preroll-held.json');
    expectMatches(dawPunchPrerollSchema, readGolden('daw-punch-preroll-refused.json'), 'daw-punch-preroll-refused.json');
    expect(readGolden('daw-punch-preroll-held.json')).toEqual({ ok: true, onRecord: true, measures: 1.5, measureSeconds: 2, message: '' });
    expect(readGolden('daw-punch-preroll-refused.json')).toMatchObject({ ok: false, measures: 0 });
    // A refusal carries its sentence, an answer has none, and an answer has a measure of some length and no negative length.
    expect(dawPunchPrerollSchema.safeParse({ ok: false, onRecord: false, measures: 0, measureSeconds: 0, message: '' }).success).toBe(false);
    expect(dawPunchPrerollSchema.safeParse({ ok: true, onRecord: false, measures: 2, measureSeconds: 0, message: '' }).success).toBe(false);
    expect(dawPunchPrerollSchema.safeParse({ ok: true, onRecord: false, measures: -1, measureSeconds: 2, message: '' }).success).toBe(false);

    // Supported (the owner's decision on #2251): read with the narrator's settings untouched.
    const api = createMockApi();
    const held = await api.dawPunchPreroll();
    expectMatches(dawPunchPrerollSchema, held, 'mock punch pre-roll');
    expect(held).toEqual({ ok: true, onRecord: false, measures: 2, measureSeconds: 2, message: '' });

    const off = createMockApi({}, { daw: { reachable: false } });
    const refused = await off.dawPunchPreroll();
    expectMatches(dawPunchPrerollSchema, refused, 'mock punch pre-roll, REAPER not answering');
    expect(refused.message).toBe((await off.dawCapabilities()).capabilities.punch_preroll.message);
  });

  it('dawMonitorLevel and dawSetMonitorLevel answer a level or a refusal in a sentence: the host goldens parse, and the mock answers as the host does', async () => {
    expectMatches(dawMonitorLevelSchema, readGolden('daw-monitor-level-ok.json'), 'daw-monitor-level-ok.json');
    expectMatches(dawMonitorLevelSchema, readGolden('daw-monitor-level-refused.json'), 'daw-monitor-level-refused.json');
    expect(readGolden('daw-monitor-level-ok.json')).toMatchObject({ ok: true, message: '' });
    expect(readGolden('daw-monitor-level-refused.json')).toMatchObject({ ok: false, level: 0 });
    // A refusal carries its sentence, an answer has none, and a level outside the slider is not an answer.
    expect(dawMonitorLevelSchema.safeParse({ ok: false, level: 0, message: '' }).success).toBe(false);
    expect(dawMonitorLevelSchema.safeParse({ ok: true, level: 50, message: 'x' }).success).toBe(false);
    expect(dawMonitorLevelSchema.safeParse({ ok: true, level: 101, message: '' }).success).toBe(false);
    expect(dawMonitorLevelSchema.safeParse({ ok: true, level: 1.5, message: '' }).success).toBe(false);

    const api = createMockApi({}, { daw: {} });
    const held = await api.dawMonitorLevel();
    expectMatches(dawMonitorLevelSchema, held, 'mock monitor level');
    expect(held).toEqual({ ok: true, level: 60, message: '' });
    expect(await api.dawSetMonitorLevel(70)).toEqual(readGolden('daw-monitor-level-ok.json'));
    expect(await api.dawMonitorLevel()).toEqual({ ok: true, level: 70, message: '' });
    await expect(api.dawSetMonitorLevel(101)).rejects.toThrow();
    await expect(api.dawSetMonitorLevel(-1)).rejects.toThrow();
    await expect(api.dawSetMonitorLevel(1.5)).rejects.toThrow();

    const off = createMockApi({}, { daw: { reachable: false } });
    const refused = await off.dawMonitorLevel();
    expectMatches(dawMonitorLevelSchema, refused, 'mock monitor level, REAPER not answering');
    expect(refused).toEqual({ ok: false, level: 0, message: (await off.dawCapabilities()).capabilities.monitor_level.message });
    expect(await off.dawSetMonitorLevel(40)).toEqual(refused);
  });

  it("dawMeters answers the DAW's own meters: the host goldens parse, and the mock answers as the host does", async () => {
    for (const file of ['daw-meters-armed.json', 'daw-meters-unarmed.json', 'daw-meters-refused.json']) expectMatches(dawMetersSchema, readGolden(file), file);
    expect(dawMetersSchema.safeParse({ ok: true, output: -101, input: null, inputTrack: '', message: '', reason: '' }).success).toBe(false);
    expect(dawMetersSchema.safeParse({ ok: true, output: -20, input: null, inputTrack: '', message: 'x', reason: '' }).success).toBe(false);
    expect(dawMetersSchema.safeParse({ ok: false, output: 0, input: null, inputTrack: '', message: '', reason: '' }).success).toBe(false);
    expect(dawMetersSchema.safeParse({ ok: false, output: 0, input: -6, inputTrack: '', message: 'x', reason: '' }).success).toBe(false);

    // Supported (the owner's decision on #2251): read with the narrator's settings untouched.
    const armed = await createMockApi().dawMeters();
    expectMatches(dawMetersSchema, armed, 'mock meters, armed');
    expect(armed).toMatchObject({ ok: true, input: -48, output: -100 });
    const unarmed = await createMockApi({}, { daw: { meters: 'unarmed' } }).dawMeters();
    expectMatches(dawMetersSchema, unarmed, 'mock meters, no armed track');
    expect(unarmed).toMatchObject({ ok: true, input: null, inputTrack: '' });

    const off = createMockApi({}, { daw: { reachable: false } });
    const refused = await off.dawMeters();
    expectMatches(dawMetersSchema, refused, 'mock meters, REAPER not answering');
    const support = (await off.dawCapabilities()).capabilities.daw_meters;
    expect(refused).toEqual({ ok: false, output: 0, input: null, inputTrack: '', message: support.message, reason: 'not_running' });
  });

  it('dawPlace and dawGoToChapter answer where the narrator is and a move: the host goldens parse, and the mock answers as the host does', async () => {
    expectMatches(dawPlaceSchema, readGolden('daw-place-ok.json'), 'daw-place-ok.json');
    expectMatches(dawPlaceSchema, readGolden('daw-place-refused.json'), 'daw-place-refused.json');
    expectMatches(dawResultSchema, readGolden('daw-go-to-chapter-done.json'), 'daw-go-to-chapter-done.json');
    expectMatches(dawResultSchema, readGolden('daw-go-to-chapter-refused.json'), 'daw-go-to-chapter-refused.json');
    // A refusal carries its sentence and names no chapter; an answer has no sentence.
    expect(dawPlaceSchema.safeParse({ ok: false, message: '', chapterId: '', selected: 0, cursor: 0 }).success).toBe(false);
    expect(dawPlaceSchema.safeParse({ ok: true, message: 'x', chapterId: '', selected: 0, cursor: 0 }).success).toBe(false);
    expect(dawPlaceSchema.safeParse({ ok: false, message: 'x', chapterId: 'c-1', selected: 0, cursor: 0 }).success).toBe(false);
    expect(dawPlaceSchema.safeParse({ ok: true, message: '', chapterId: '', selected: -1, cursor: 0 }).success).toBe(false);
    expect(dawPlaceSchema.safeParse({ ok: true, message: '', chapterId: '', selected: 0, cursor: -1 }).success).toBe(false);

    const api = createMockApi({}, { daw: {} });
    expect(await api.dawPlace()).toEqual({ ok: true, message: '', chapterId: '', selected: 0, cursor: 0 });
    expect(await api.dawGoToChapter('c-0001', 'at', 17.25)).toEqual({ ok: true, changed: true, message: '', undoSteps: 0 });
    expect(await api.dawPlace()).toEqual({ ok: true, message: '', chapterId: 'c-0001', selected: 1, cursor: 17.25 });
    expect(await api.dawGoToChapter('c-0001', 'start', 0)).toEqual({ ok: true, changed: true, message: '', undoSteps: 0 });
    expect(await api.dawPlace()).toEqual({ ok: true, message: '', chapterId: 'c-0001', selected: 1, cursor: 0 });
    const bad = await api.dawGoToChapter('c-0001', 'at', -1);
    expect(bad.refused).toBe('The place to go to is not a usable number of seconds.');

    const off = createMockApi({}, { daw: { reachable: false } });
    const refused = await off.dawPlace();
    expectMatches(dawPlaceSchema, refused, 'mock place, REAPER not answering');
    expect(refused.ok).toBe(false);
    expect(refused.message).toBe((await off.dawCapabilities()).capabilities.follow_position.message);
    expect((await off.dawGoToChapter('c-0001', 'end', 0)).refused).toBe(refused.message);
  });

  it('dawArmBoothVoice and dawReleaseBoothMonitor answer the arm on entering the Booth and the release on leaving it: the host goldens parse, and the mock answers as the host does', async () => {
    expectMatches(dawResultSchema, readGolden('daw-arm-booth-voice-done.json'), 'daw-arm-booth-voice-done.json');
    expectMatches(dawResultSchema, readGolden('daw-arm-booth-voice-refused.json'), 'daw-arm-booth-voice-refused.json');
    expectMatches(dawResultSchema, readGolden('daw-release-booth-monitor-done.json'), 'daw-release-booth-monitor-done.json');

    const api = createMockApi({}, { daw: {} });
    expect(await api.dawArmBoothVoice('c-0001')).toEqual({ ok: true, changed: true, message: '', undoSteps: 0 });
    expect(await api.dawReleaseBoothMonitor()).toEqual({ ok: true, changed: true, message: '', undoSteps: 0 });

    // A DAW with no record capability (Audacity has no arm or monitoring to change, nothing built in answers) is left alone without a word.
    const off = createMockApi({}, { daw: { reachable: false } });
    expect(await off.dawArmBoothVoice('c-0001')).toEqual({ ok: true, changed: false, message: '', undoSteps: 0 });
  });

  it('dawSoloChapter and dawSoloRestore: the host goldens parse, and the mock solos one chapter, refuses as the host does and restores without the switch', async () => {
    for (const name of ['daw-solo-chapter-done.json', 'daw-solo-chapter-refused.json', 'daw-solo-restore-done.json', 'daw-solo-restore-refused.json'])
      expectMatches(dawResultSchema, readGolden(name), name);
    const api = createMockApi({}, { daw: {} });
    expect(await api.dawSoloChapter('c-0001')).toEqual({ ok: true, changed: true, message: '', undoSteps: 0 });
    expect(await api.dawSoloChapter('c-0001')).toEqual({ ok: true, changed: false, message: '', undoSteps: 0 });
    expect(await api.dawSoloChapter('c-0002')).toEqual({ ok: true, changed: true, message: '', undoSteps: 0 });
    expect(await api.dawSoloRestore()).toEqual({ ok: true, changed: true, message: '', undoSteps: 0 });
    expect(await api.dawSoloRestore()).toEqual({ ok: true, changed: false, message: '', undoSteps: 0 });

    expect(readGolden('daw-solo-restore-refused.json')).toEqual({
      ok: false,
      changed: false,
      message: SOLO_LEFT_SENTENCE,
      undoSteps: 0,
      refused: SOLO_LEFT_SENTENCE,
    });
    const off = createMockApi({}, { daw: { reachable: false } });
    const refused = await off.dawSoloChapter('c-0001');
    expect(refused.ok).toBe(false);
    expect(refused.refused).toBe((await off.dawCapabilities()).capabilities.follow_position.message);
  });

  it('daw_preview_position: the host goldens parse and every key is required (the mock’s stream is checked with its takes, below)', () => {
    for (const name of ['daw-preview-position-playing.json', 'daw-preview-position-over.json']) expectMatches(dawPreviewSchema, readGolden(name), name);
    const whole = readGolden('daw-preview-position-playing.json') as Record<string, unknown>;
    for (const key of Object.keys(whole))
      expect(dawPreviewSchema.safeParse(Object.fromEntries(Object.entries(whole).filter(([k]) => k !== key))).success, key).toBe(false);
    expect(dawPreviewSchema.safeParse({ ...whole, elapsed: -1 }).success).toBe(false);
  });

  it('dawTransportSync and daw_position_changed: the host goldens parse, every key is required, and the mock answers and streams as the host does', async () => {
    for (const name of ['daw-position-playing.json', 'daw-position-recording.json', 'daw-position-stopped-other-project.json'])
      expectMatches(dawPositionSchema, readGolden(name), name);
    expectMatches(dawResultSchema, readGolden('daw-transport-sync-ok.json'), 'daw-transport-sync-ok.json');
    expectMatches(dawResultSchema, readGolden('daw-transport-sync-refused.json'), 'daw-transport-sync-refused.json');
    const whole = { playing: true, recording: false, playPosition: 1, editCursor: 2, sameProject: true };
    expect(dawPositionSchema.safeParse(whole).success).toBe(true);
    for (const key of Object.keys(whole))
      expect(dawPositionSchema.safeParse(Object.fromEntries(Object.entries(whole).filter(([k]) => k !== key))).success, key).toBe(false);
    expect(dawPositionSchema.safeParse({ ...whole, playPosition: -1 }).success).toBe(false);
    expect(dawPositionSchema.safeParse({ ...whole, extra: 1 }).success).toBe(false);

    const api = createMockApi({}, { daw: {} });
    const heard: unknown[] = [];
    const stop = api.subscribeDawPosition((position) => heard.push(position));
    expect(await api.dawTransportSync('watch', 0)).toEqual({ ok: true, changed: false, message: '', undoSteps: 0 });
    expect(await api.dawTransportSync('play', 12.5)).toEqual({ ok: true, changed: true, message: '', undoSteps: 0 });
    expect(heard.at(-1)).toEqual({ playing: true, recording: false, playPosition: 12.5, editCursor: 12.5, sameProject: true });
    for (const position of heard) expectMatches(dawPositionSchema, position, 'mock daw_position_changed');
    expect((await api.dawTransportSync('cursor', -1)).refused).toBe('That place is not a usable number of seconds.');
    // playRange: the host answers as for a play, refuses an empty or backwards stretch, and the DAW stops itself at the end (the mock's head passing it).
    expect(await api.dawTransportSync('playRange', 20, 24)).toEqual({ ok: true, changed: true, message: '', undoSteps: 0 });
    expect((await api.dawTransportSync('playRange', 20, 20)).refused).toBe('That stretch is not a usable pair of times.');
    expect((await api.dawTransportSync('playRange', 24, 20)).refused).toBe('That stretch is not a usable pair of times.');
    expect((await api.dawTransportSync('playRange', -1, 3)).refused).toBe('That place is not a usable number of seconds.');
    stop();

    // workspaceWordTimes and daw_project_edited: the host goldens parse, every key is required, and the mock answers unavailable until the DAW has a table.
    expectMatches(wordTimesSchema, readGolden('workspace-word-times.json'), 'workspace-word-times.json');
    expectMatches(wordTimesSchema, readGolden('workspace-word-times-unavailable.json'), 'workspace-word-times-unavailable.json');
    expectMatches(dawProjectEditedSchema, readGolden('daw-project-edited.json'), 'daw-project-edited.json');
    const row = { i: 0, state: 'placed', start: 1, end: 2, item: 0, clipped: false, misread: false };
    const wholeTimes = { available: true, version: 'r@1', changeCount: 1, items: ['{A}'], words: [row] };
    expect(wordTimesSchema.safeParse(wholeTimes).success).toBe(true);
    for (const key of Object.keys(wholeTimes))
      expect(wordTimesSchema.safeParse(Object.fromEntries(Object.entries(wholeTimes).filter(([k]) => k !== key))).success, key).toBe(false);
    for (const key of Object.keys(row))
      expect(wordTimesSchema.safeParse({ ...wholeTimes, words: [Object.fromEntries(Object.entries(row).filter(([k]) => k !== key))] }).success, key).toBe(
        false,
      );
    expect(wordTimesSchema.safeParse({ ...wholeTimes, words: [{ ...row, state: 'guessed' }] }).success).toBe(false);
    expect(wordTimesSchema.safeParse({ ...wholeTimes, words: null }).success).toBe(false);
    expect(dawProjectEditedSchema.safeParse({}).success).toBe(false);
    expect(dawProjectEditedSchema.safeParse({ changeCount: 1 }).success).toBe(false);
    expect(await api.workspaceWordTimes('c1')).toEqual({ available: false, version: '', changeCount: 0, items: [], words: [] });

    // chapterNewerTake: the host golden parses, the key is required, and the mock says a take is unsaved only until the DAW saves (#3307).
    expectMatches(chapterNewerTakeSchema, readGolden('chapter-newer-take.json'), 'chapter-newer-take.json');
    expect(chapterNewerTakeSchema.safeParse({}).success).toBe(false);
    const unsavedTake = createMockApi({}, { daw: { newerTake: true } });
    expect(await unsavedTake.chapterNewerTake('c1')).toEqual({ newer: true });
    await unsavedTake.dawSaveProject();
    expect(await unsavedTake.chapterNewerTake('c1')).toEqual({ newer: false });

    const off = createMockApi({}, { daw: { reachable: false } });
    const refused = await off.dawTransportSync('play', 3);
    expectMatches(dawResultSchema, refused, 'mock transport sync, REAPER not answering');
    expect(refused.ok).toBe(false);
    expect(refused.refused).toBe((await off.dawCapabilities()).capabilities.transport_sync.message);
  });

  it('a stopped take is record_take: its undo point is reported, it is the last action, and the mock undoes it as the host answers', async () => {
    expectMatches(dawResultSchema, readGolden('daw-undo-last-take-done.json'), 'daw-undo-last-take-done.json');
    expect(readGolden('daw-undo-last-take-done.json')).toMatchObject({
      ok: true,
      changed: true,
      message: undoneAnswer('REAPER', 'record_take', 1, 1),
      undoSteps: 0,
    });
    expect(undoneAnswer('REAPER', 'record_take', 2, 2)).toBe('Undid the take in REAPER.');
    const api = createMockApi({}, { daw: {} });
    expect(await api.dawLastAction('record_take')).toBe('other');
    const stopped = await api.readAloudRecordStop();
    expectMatches(readAloudRecordingSchema, stopped, 'mock record stop');
    expect(stopped).toMatchObject({ outcome: 'stopped', undoPoints: 1 });
    expect(await api.dawLastAction('record_take')).toBe('this');
    expect(await api.dawUndoLast('record_take', 1)).toEqual(readGolden('daw-undo-last-take-done.json'));
    expect(await api.dawLastAction('record_take')).toBe('other');
  });

  // #2945: Keep Take's Undo needs a kind for "use take" (narration_workspace.lua's set_active_take closes its block with it).
  it('a used take is use_take: it is the last action until the DAW changes again, and the mock undoes it as the host answers', async () => {
    const client = createMockDawClient(DAW_SETUPS.reaper, { chapterIds: ['5'], candidateIds: ['t-7', 't-8'], findingIds: [] });
    expect(await client.lastAction('use_take')).toBe('other');
    expect((await client.useTake('5', 1, 2, 't-8')).undoSteps).toBe(1);
    expect(await client.lastAction('use_take')).toBe('this');
    const undone = await client.undoLast('use_take', 1);
    expectMatches(dawResultSchema, undone, 'mock undo of use_take');
    expect(undone).toMatchObject({ ok: true, changed: true, message: 'Undid the choice of take in REAPER.' });
    expect(await client.lastAction('use_take')).toBe('other');
    // Any later point of the DAW's own makes it refuse with the DAW's sentence, and changes nothing.
    await client.useTake('5', 1, 2, 't-8');
    await client.hideTakes('5', 1, 2, 't-8');
    expect(await client.lastAction('use_take')).toBe('other');
    expect(await client.undoLast('use_take', 1)).toMatchObject({
      ok: false,
      refused: "REAPER's last action is not this one, so it was left alone. Use Edit > Undo in REAPER.",
    });
  });

  // #3016: the chain edits of Editing's effects are kinds of their own, each the label its REAPER command closes its undo block with.
  it('the chain edits are add_range_fx, remove_range_fx, set_fx_param, bypass_fx and enable_fx: each is the last action until the DAW changes again', async () => {
    const client = createMockDawClient(withFxRange(DAW_SETUPS.reaper, 'native'), {
      chapterIds: ['5'],
      candidateIds: [],
      findingIds: [],
      fxChains: ['Voice.RfxChain'],
    });
    const target = { chapterId: '5', firstToken: 1, lastToken: 2, chainName: 'Voice.RfxChain' };
    const kinds = ['add_range_fx', 'remove_range_fx', 'set_fx_param', 'bypass_fx', 'enable_fx'] as const;
    const onlyThis = async (expected: (typeof kinds)[number]) => {
      for (const kind of kinds) expect(await client.lastAction(kind), `${expected} is on top, so ${kind}`).toBe(kind === expected ? 'this' : 'other');
    };
    const first = await client.applyFxToRange({ ...target, fadeMs: 10 });
    expect(first, JSON.stringify(first)).toMatchObject({ ok: true, undoSteps: 1 });
    await onlyThis('add_range_fx');
    await client.setFxRangeParam({ ...target, fx: 0, index: 0, value: 1 });
    await onlyThis('set_fx_param');
    await client.bypassFxRange(target, true);
    await onlyThis('bypass_fx');
    await client.bypassFxRange(target, false);
    await onlyThis('enable_fx');
    expect(await client.undoLast('bypass_fx', 1)).toMatchObject({ ok: false });
    expect(await client.undoLast('enable_fx', 1)).toMatchObject({ ok: true, message: 'Undid the turning an effect back on in REAPER.' });
    await client.removeFxFromRange(target);
    await onlyThis('remove_range_fx');
  });

  it('dawLastAction and dawUndoLast answer a dawLastAction and a dawResult: the host goldens parse, and the mock answers as the host does', async () => {
    expect(dawLastActionSchema.parse(readGolden('daw-last-action-this.json'))).toBe('this');
    expect(dawLastActionSchema.parse(readGolden('daw-last-action-unknown.json'))).toBe('unknown');
    expect(dawLastActionSchema.safeParse('maybe').success).toBe(false);
    for (const file of [
      'daw-undo-last-done.json',
      'daw-undo-last-partial.json',
      'daw-undo-last-refused-not-last.json',
      'daw-undo-last-refused-capability.json',
    ]) {
      expectMatches(dawResultSchema, readGolden(file), file);
      expect(readGolden(file), file).toMatchObject({ undoSteps: 0 });
    }
    expect(readGolden('daw-undo-last-done.json')).toMatchObject({ ok: true, changed: true, message: undoneAnswer('REAPER', 'cut_range', 1, 1) });
    expect(readGolden('daw-undo-last-partial.json')).toMatchObject({ ok: true, changed: true, message: undoneAnswer('REAPER', 'cut_range', 2, 3) });
    expect(readGolden('daw-undo-last-refused-not-last.json')).toMatchObject({ ok: false, changed: false, refused: notLastAnswer('REAPER') });
    expect(readGolden('daw-undo-last-refused-capability.json')).not.toHaveProperty('code');

    const [chapter] = await ownChapters(createMockApi());
    const api = createMockApi({}, { daw: {} });
    expect(await api.dawLastAction('cut_range')).toBe('other');
    expect(await api.dawUndoLast('cut_range', 1)).toEqual(readGolden('daw-undo-last-refused-not-last.json'));
    expect((await api.dawDeleteRange(chapter.id, 0, 0, 'close', 12, 0, false, [])).ok).toBe(true);
    const last = await api.dawLastAction('cut_range');
    expectMatches(dawLastActionSchema, last, 'mock last action');
    expect(last).toBe('this');
    const undone = await api.dawUndoLast('cut_range', 1);
    expectMatches(dawResultSchema, undone, 'mock undo last');
    expect(undone).toEqual(readGolden('daw-undo-last-done.json'));
    expect(await api.dawLastAction('cut_range')).toBe('other');
    await api.dawDeleteRange(chapter.id, 0, 0, 'close', 12, 0, false, []);
    await api.dawDeleteRange(chapter.id, 0, 0, 'close', 12, 0, false, []);
    expect(await api.dawUndoLast('cut_range', 3)).toEqual(readGolden('daw-undo-last-partial.json'));
    expect((await api.dawUndoLast('cut_range', 13)).ok).toBe(false);
    await expect(api.dawLastAction('fx_range' as never)).rejects.toThrow();

    const off = createMockApi({}, { daw: { reachable: false } });
    expect(await off.dawLastAction('cut_range')).toBe('unknown');
    const refused = await off.dawUndoLast('cut_range', 1);
    expectMatches(dawResultSchema, refused, 'mock undo last, REAPER not answering');
    expect(refused.refused).toBe((await off.dawCapabilities()).capabilities.undo_last.message);
  });

  it('dawOpenProject answers a dawResult: the host goldens parse, and the mock answers as the host does', async () => {
    for (const file of ['daw-open-project-done.json', 'daw-open-project-file-missing.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
      expect(readGolden(file), file).toMatchObject({ changed: false, undoSteps: 0 });
    }
    expect(readGolden('daw-open-project-done.json')).toMatchObject({ ok: true, message: DAW_ANSWERS.projectOpened });
    expect(readGolden('daw-open-project-file-missing.json')).toMatchObject({ ok: false, code: 'file_missing' });
    const opened = await createMockApi().dawOpenProject();
    expectMatches(dawResultSchema, opened, 'mock open project');
    expect(opened).toEqual(readGolden('daw-open-project-done.json'));
    const off = createMockApi({}, { daw: { reachable: false } });
    const refused = await off.dawOpenProject();
    expectMatches(dawResultSchema, refused, 'mock open project, REAPER not answering');
    expect(refused).toMatchObject({ ok: false, refused: (await off.dawCapabilities()).capabilities.open_project.message });
  });

  it('dawSaveProject answers a dawResult: the host goldens parse, and the mock answers as the host does', async () => {
    for (const file of ['daw-save-project-done.json', 'daw-save-project-refused-never.json', 'daw-save-project-refused-capability.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
      expect(readGolden(file), file).toMatchObject({ changed: false, undoSteps: 0 });
    }
    expect(readGolden('daw-save-project-done.json')).toMatchObject({ ok: true, message: DAW_ANSWERS.projectSaved });
    expect(readGolden('daw-save-project-refused-never.json')).toMatchObject({ ok: false, refused: DAW_ANSWERS.projectNeverSaved });
    const saved = await createMockApi().dawSaveProject();
    expectMatches(dawResultSchema, saved, 'mock save project');
    expect(saved).toEqual(readGolden('daw-save-project-done.json'));
    const off = createMockApi({}, { daw: { reachable: false } });
    const refused = await off.dawSaveProject();
    expectMatches(dawResultSchema, refused, 'mock save project, REAPER not answering');
    expect(refused).toMatchObject({ ok: false, refused: (await off.dawCapabilities()).capabilities.save_project.message });
  });

  it('backups.json (the Audacity backups table the host reads back) parses from the Go goldens, and the schema refuses what the host refuses', () => {
    expectMatches(dawBackupsFileSchema, readGolden('daw-backups-empty.json'), 'daw-backups-empty.json');
    expectMatches(dawBackupsFileSchema, readGolden('daw-backups-two.json'), 'daw-backups-two.json');
    const two = dawBackupsFileSchema.parse(readGolden('daw-backups-two.json'));
    const [row] = two.backups;
    const withRow = (change: Record<string, unknown>) => ({ ...two, backups: [{ ...row, ...change }] });
    expect(dawBackupsFileSchema.safeParse(withRow({ start: -1 })).success).toBe(false);
    expect(dawBackupsFileSchema.safeParse(withRow({ start: 300, end: 20 })).success).toBe(false);
    expect(dawBackupsFileSchema.safeParse(withRow({ path: 'C:/x.wav' })).success).toBe(false);
    expect(dawBackupsFileSchema.safeParse({ ...two, extra: true }).success).toBe(false);
    expect(dawBackupsFileSchema.safeParse(withRow({ id: '../../x' })).success).toBe(false);
    expect(dawBackupsFileSchema.safeParse(withRow({ guid: 'Chapter\u00071' })).success).toBe(false);
    expect(dawBackupsFileSchema.safeParse({ ...two, backups: [row, row] }).success).toBe(false);
    expect(dawBackupsFileSchema.safeParse({ ...two, schemaVersion: 2 }).success).toBe(false);
  });

  it('dawBackupAround, dawRestoreBackup and dawBackups: the host goldens parse, and the mock answers as the host does', async () => {
    for (const file of ['daw-backup-done.json', 'daw-backup-restored.json', 'daw-backup-refused.json']) {
      expectMatches(dawResultSchema, readGolden(file), file);
    }
    expectMatches(dawBackupsFileSchema, readGolden('daw-backups-list.json'), 'daw-backups-list.json');
    expect(readGolden('daw-backup-done.json')).toMatchObject({ ok: true, changed: false, undoSteps: 0, message: backedUpAnswer(260, 'Audacity') });
    expect(readGolden('daw-backup-restored.json')).toMatchObject({ ok: true, changed: true, undoSteps: 1, message: backupRestoredAnswer(260, 'Audacity') });
    const list = dawBackupsFileSchema.parse(readGolden('daw-backups-list.json'));
    expect(list.backups.map((row) => row.label)).toEqual(['Trim white space', 'Roll at ¶ 3']);
    expect(list.backups[1].restored).toBe('2026-10-12T11:00:00Z');
    const [row] = list.backups;
    expect(dawBackupsFileSchema.safeParse({ ...list, backups: [{ ...row, label: '' }] }).success).toBe(false);
    expect(dawBackupsFileSchema.safeParse({ ...list, backups: [{ ...row, label: 'Roll\u0007' }] }).success).toBe(false);
    expect(dawBackupsFileSchema.safeParse({ ...list, backups: [{ ...row, restored: 'yesterday' }] }).success).toBe(false);

    const [chapter] = await ownChapters(createMockApi());
    const reaper = await createMockApi().dawBackupAround(chapter.id, 140, 159, 'Roll at ¶ 3', []);
    expect(reaper).toEqual(readGolden('daw-backup-refused.json'));
    expect(await createMockApi().dawRestoreBackup('{0F8E2A5C-1B3D-4E6F-8A9B-0C1D2E3F4A5B}')).toEqual(readGolden('daw-backup-refused.json'));

    // An Audacity launch: the host opens no pipe from a page yet, so the mock host refuses with the capability's sentence too, and the
    // list is the (empty) table. The DawClient mock's audacity setup covers a backup and a restore (daw.contract.test.ts).
    const audacity = createMockApi({}, { daw: { daw: 'Audacity' } });
    const support = (await audacity.dawCapabilities()).capabilities.backups;
    expect(support.available).toBe(false);
    expect((await audacity.dawBackupAround(chapter.id, 140, 159, 'Roll at ¶ 3', [])).refused).toBe(support.message);
    expect((await audacity.dawRestoreBackup('{11111111-1111-4111-8111-111111111111}')).refused).toBe(support.message);
    const listed = await audacity.dawBackups();
    expectMatches(dawBackupsFileSchema, listed, 'mock backups list');
    expect(listed).toEqual({ schemaVersion: 1, backups: [] });
    expect(noBackupAnswer('Audacity')).toBe('Audacity has no backup with that id.');
  });

  it('dawStopFilePreview and the file-action answers: the host goldens parse, and the mock answers as the host does', async () => {
    const files = [
      'daw-file-preview-playing.json',
      'daw-file-preview-stopped.json',
      'daw-file-revealed.json',
      'daw-file-refused-not-picked.json',
      'daw-file-refused-bad-stretch.json',
    ];
    for (const file of files) expectMatches(dawResultSchema, readGolden(file), file);
    expect(readGolden('daw-file-preview-playing.json')).toEqual({
      ok: true,
      changed: false,
      undoSteps: 0,
      message: filePreviewAnswer('C:/Renders/Chapter 01.wav', 12.5, 5),
    });
    expect(readGolden('daw-file-preview-stopped.json')).toMatchObject({ ok: true, changed: false, undoSteps: 0, message: DAW_ANSWERS.fileStopped });
    expect(readGolden('daw-file-revealed.json')).toMatchObject({
      ok: true,
      changed: false,
      undoSteps: 0,
      message: fileRevealAnswer('Chapter 01.wav', 'REAPER'),
    });
    expect(readGolden('daw-file-refused-not-picked.json')).toMatchObject({ ok: false, changed: false, refused: DAW_ANSWERS.fileNotPicked });
    expect(readGolden('daw-file-refused-bad-stretch.json')).toMatchObject({ ok: false, changed: false, refused: DAW_ANSWERS.fileBadStretch });

    // Off by default (Experimental): the capability's sentence, as the host answers it.
    const off = createMockApi({}, { daw: { reachable: false } });
    const offSupport = (await off.dawCapabilities()).capabilities.file_preview;
    expect(offSupport.available).toBe(false);
    expect((await off.dawStopFilePreview()).refused).toBe(offSupport.message);

    // Stop answers whether a preview the app started (here Play the quietest 5 s) was still playing.
    const api = createMockApi({}, { measure: 'spread', daw: {} });
    expect((await api.dawStopFilePreview()).message).toBe(DAW_ANSWERS.fileNothingPlaying);
    const [file] = (await api.measureState()).files;
    expect((await api.masterPlayQuietest(file.path)).ok).toBe(true);
    expect(await api.dawStopFilePreview()).toEqual(readGolden('daw-file-preview-stopped.json'));
    expect((await api.dawStopFilePreview()).message).toBe(DAW_ANSWERS.fileNothingPlaying);
  });

  it('masterPlayQuietest and masterOpenInDaw: the host goldens parse, and the mock answers as the host does', async () => {
    const files = [
      'master-file-play-quietest.json',
      'master-file-opened.json',
      'master-file-refused-not-in-run.json',
      'master-file-refused-no-quiet-stretch.json',
    ];
    for (const file of files) expectMatches(dawResultSchema, readGolden(file), file);
    // The Go test's file is 600 s long with its quietest window at 12 s, and one with no window.
    const quietest = quietestOf({ path: 'C:/Renders/Chapter 01.wav', report: { duration_seconds: 600, noise_floor_start_seconds: 12 } });
    if ('refused' in quietest) throw new Error(quietest.refused);
    expect(readGolden('master-file-play-quietest.json')).toEqual({ ok: true, changed: false, undoSteps: 0, message: quietest.message });
    expect(readGolden('master-file-opened.json')).toEqual({ ok: true, changed: false, undoSteps: 0, message: fileRevealAnswer('Chapter 01.wav', 'REAPER') });
    expect(readGolden('master-file-refused-not-in-run.json')).toMatchObject({ ok: false, refused: DAW_ANSWERS.masterNotInRun, code: 'stale' });
    const none = quietestOf({ path: 'C:/Renders/Chapter 01.wav', report: { duration_seconds: 600, noise_floor_start_seconds: null } });
    expect(readGolden('master-file-refused-no-quiet-stretch.json')).toMatchObject({ ok: false, refused: 'refused' in none ? none.refused : '' });

    // REAPER not answering: the capability's sentence, as the host answers it, before the file id.
    const off = createMockApi({}, { measure: 'spread', daw: { reachable: false } });
    const offSupport = (await off.dawCapabilities()).capabilities.file_preview;
    expect((await off.masterPlayQuietest('C:/elsewhere/Other.wav')).refused).toBe(offSupport.message);

    const api = createMockApi({}, { measure: 'spread', daw: {} });
    const [file] = (await api.measureState()).files;
    const playing = await api.masterPlayQuietest(file.path);
    expectMatches(dawResultSchema, playing, 'mock play quietest');
    const stretch = quietestOf(file);
    expect(playing).toEqual({ ok: true, changed: false, undoSteps: 0, message: 'message' in stretch ? stretch.message : '' });
    const shown = await api.masterOpenInDaw(file.path);
    expectMatches(dawResultSchema, shown, 'mock open in the DAW');
    expect(shown.message).toBe(fileRevealAnswer(file.path, 'REAPER'));
    for (const call of [api.masterPlayQuietest, api.masterOpenInDaw]) {
      expect(await call('C:/elsewhere/Other.wav')).toEqual(readGolden('master-file-refused-not-in-run.json'));
    }
  });

  it("the mock's stale refusal of a take says what the host says (tests/fixtures/contracts/workspace-use-take-refused.json)", () => {
    const golden = workspaceUseTakeResultSchema.parse(readGolden('workspace-use-take-refused.json'));
    expect(golden).toMatchObject({ outcome: 'refused', reason: 'stale', message: USE_TAKE_MESSAGES.stale });
  });

  it('the preview candidates: ok with candidates, no manuscript, and nothing eligible', async () => {
    const withCandidates = await createMockApi().previewCandidates();
    expectMatches(previewResultSchema, withCandidates, 'mock preview candidates, ok');
    expect(withCandidates.outcome).toBe('ok');
    expect(withCandidates.candidates.length).toBeGreaterThan(0);
    expect(withCandidates.candidates.every((candidate) => candidate.reasons.length > 0)).toBe(true);

    const noManuscript = await createMockApi({}, { preview: { outcome: 'no_manuscript' } }).previewCandidates();
    expectMatches(previewResultSchema, noManuscript, 'mock preview candidates, no manuscript');
    expect(noManuscript).toEqual({ outcome: 'no_manuscript', candidates: [] });

    const nothingEligible = await createMockApi({}, { preview: { outcome: 'nothing_eligible' } }).previewCandidates();
    expectMatches(previewResultSchema, nothingEligible, 'mock preview candidates, nothing eligible');
    expect(nothingEligible).toEqual({ outcome: 'nothing_eligible', candidates: [] });
  });

  it('the preview pin: not present, set, adjust and clear', async () => {
    const api = createMockApi();
    const notPinned = await api.previewPin();
    expectMatches(pinnedPreviewSchema, notPinned, 'mock preview pin, none');
    expect(notPinned).toEqual({ present: false, stale: false, canExtendStart: false, canShrinkStart: false, canExtendEnd: false, canShrinkEnd: false });

    const { candidates } = await api.previewCandidates();
    const [firstCandidate, secondCandidate] = candidates;
    expect(firstCandidate.paragraphIds.length).toBeGreaterThan(0);

    const set = await api.previewPinSet(firstCandidate.chapterId, firstCandidate.paragraphIds);
    expectMatches(pinnedPreviewSchema, set, 'mock preview pin, set');
    expect(set.present).toBe(true);
    expect(set.stale).toBe(false);
    expect(set.candidate?.chapterId).toBe(firstCandidate.chapterId);
    expect(set.candidate?.paragraphIds).toEqual(firstCandidate.paragraphIds);

    const read = await api.previewPin();
    expectMatches(pinnedPreviewSchema, read, 'mock preview pin, read back');
    expect(read).toEqual(set);

    if (secondCandidate) {
      const replaced = await api.previewPinSet(secondCandidate.chapterId, secondCandidate.paragraphIds);
      expect(replaced.candidate?.chapterId).toBe(secondCandidate.chapterId);
    } else {
      const cleared = await api.previewPinClear();
      expectMatches(pinnedPreviewSchema, cleared, 'mock preview pin, cleared');
      expect(cleared.present).toBe(false);
      await expect(api.previewPinAdjust('end', true)).rejects.toThrow();
    }
  });

  it('the preview pin is stale when its text changes or a paragraph disappears', async () => {
    const chapters = await ownChapters(createMockApi());
    const chapter = chapters[0];
    const paragraphs = await createMockApi().manuscriptParagraphs(chapter.id);
    const paragraphId = paragraphs[0].id;

    const textChanged = await createMockApi(
      {},
      { preview: { pin: { chapterId: chapter.id, paragraphIds: [paragraphId], stale: 'text_changed' } } },
    ).previewPin();
    expectMatches(pinnedPreviewSchema, textChanged, 'mock preview pin, stale text_changed');
    expect(textChanged).toMatchObject({ present: true, stale: true, staleReason: 'text_changed' });
    expect(textChanged.candidate).toBeDefined();

    const paragraphMissing = await createMockApi(
      {},
      { preview: { pin: { chapterId: chapter.id, paragraphIds: [paragraphId], stale: 'paragraph_missing' } } },
    ).previewPin();
    expectMatches(pinnedPreviewSchema, paragraphMissing, 'mock preview pin, stale paragraph_missing');
    expect(paragraphMissing).toMatchObject({ present: true, stale: true, staleReason: 'paragraph_missing' });
    expect(paragraphMissing.candidate).toBeUndefined();
  });

  it('the stage recommendations: every verdict, every unknown cause, a confirmation, the notice, and every refusal', async () => {
    const api = createMockApi(
      {},
      {
        stages: {
          recording: { 'chapter-4': 'met', 'chapter-5': 'met', 'chapter-7': 'not_met' },
          dismissed: ['chapter-5'],
          confirmed: ['chapter-7', 'chapter-8'],
        },
      },
    );
    await api.manuscriptSetChapterStatus('chapter-11', 'recording');
    const chapters = await ownChapters(api);
    const answer = await api.stageRecommendations();
    expectMatches(stageRecommendationsSchema, answer, 'mock stage recommendations');
    expect(answer.chapters.map((chapter) => chapter.chapterId)).toEqual(chapters.map((chapter) => chapter.id));
    const byId = new Map(answer.chapters.map((chapter) => [chapter.chapterId, chapter]));
    expect(new Set(answer.chapters.map((chapter) => chapter.verdict))).toEqual(new Set(['recommended', 'not_ready', 'unknown', 'dismissed', 'none']));
    expect(byId.get('chapter-1')).toMatchObject({ verdict: 'none', noneReason: 'stage_not_evaluated' });
    // chapter-7 is in Editing, unseeded in `editing`: the mock keeps its pre-existing no-required-signal shape (stagesMock.ts).
    expect(byId.get('chapter-7')).toMatchObject({ verdict: 'none', noneReason: 'no_required_signals' });
    // chapter-9 is in Proofing, unseeded in `proofing`: unlike editing, the mock always evaluates the real pickups
    // signal for a proofing chapter, so it reads unknown, not none.
    expect(byId.get('chapter-9')).toMatchObject({ verdict: 'unknown', causes: ['never_analyzed'] });
    expect(byId.get('chapter-6')).toMatchObject({ verdict: 'not_ready' });
    expect(byId.get('chapter-11')).toMatchObject({ verdict: 'unknown', causes: ['never_analyzed'] });
    for (const cause of STAGE_UNKNOWN_CAUSES) {
      const unknown = await createMockApi({}, { stages: { recording: { 'chapter-4': { unknown: cause } } } }).stageRecommendations();
      expectMatches(stageRecommendationsSchema, unknown, `mock stage recommendations, ${cause}`);
      expect(unknown.chapters.find((chapter) => chapter.chapterId === 'chapter-4')).toMatchObject({ verdict: 'unknown', causes: [cause] });
    }
    expect(byId.get('chapter-7')).toMatchObject({ confirmation: { from: 'recording', evidenceChanged: true }, contradiction: { revertTo: 'recording' } });
    expect(byId.get('chapter-8')?.confirmation?.evidenceChanged).toBe(true);
    expect(byId.get('chapter-8')?.contradiction).toBeUndefined();

    const recommended = byId.get('chapter-4');
    if (!recommended?.target || !recommended.basisKey) throw new Error('chapter-4 is recommended');
    const changed = await api.stageConfirm('chapter-4', recommended.target, 'not-the-key');
    expectMatches(stageDecisionResultSchema, changed, 'mock stage confirm, basis changed');
    expect(changed).toMatchObject({ status: 'refused', reason: 'basis_changed' });
    const notRecommended = await api.stageConfirm('chapter-6', 'editing', byId.get('chapter-6')?.basisKey ?? '');
    expect(notRecommended).toMatchObject({ status: 'refused', reason: 'not_recommended' });
    const confirmed = await api.stageConfirm('chapter-4', recommended.target, recommended.basisKey);
    expectMatches(stageDecisionResultSchema, confirmed, 'mock stage confirm');
    expect(confirmed).toMatchObject({ status: 'ok', chapter: { from: 'editing', confirmation: { from: 'recording', evidenceChanged: false } } });
    expect((await ownChapters(api)).find((chapter) => chapter.id === 'chapter-4')?.status).toBe('editing');
    const reverted = await api.stageRevert('chapter-4');
    expectMatches(stageDecisionResultSchema, reverted, 'mock stage revert');
    expect(reverted).toMatchObject({ status: 'ok', chapter: { from: 'recording', verdict: 'recommended' } });
    const nothing = await api.stageRevert('chapter-4');
    expectMatches(stageDecisionResultSchema, nothing, 'mock stage revert, nothing to revert');
    expect(nothing).toMatchObject({ status: 'refused', reason: 'nothing_to_revert' });
    const dismissed = await api.stageDismiss('chapter-4', recommended.target, recommended.basisKey);
    expectMatches(stageDecisionResultSchema, dismissed, 'mock stage dismiss');
    expect(dismissed).toMatchObject({ status: 'ok', chapter: { verdict: 'dismissed' } });
    await expect(api.stageRevert('no-such-chapter')).rejects.toThrow('not a narration chapter');
  });

  it('the proofing render association: none, choosing, a re-read, staleness, a measurement and clearing', async () => {
    const api = createMockApi({}, { proofingRender: { 'chapter-2': { state: 'stale' }, 'chapter-3': { state: 'current', measured: true } } });

    const none = await api.proofingRenderState('chapter-1');
    expectMatches(proofingRenderSchema, none, 'mock proofing render, none');
    expect(none).toMatchObject({ state: 'none', cause: 'never_analyzed' });

    const stale = await api.proofingRenderState('chapter-2');
    expectMatches(proofingRenderSchema, stale, 'mock proofing render, stale');
    expect(stale).toMatchObject({ state: 'stale', cause: 'stale' });

    const measured = await api.proofingRenderState('chapter-3');
    expectMatches(proofingRenderSchema, measured, 'mock proofing render, already measured');
    expect(measured).toMatchObject({ state: 'current', measurementFailed: false });
    expect(measured.measurement?.integrated_lufs).toBeTypeOf('number');

    const chosen = await api.proofingChooseRender('chapter-1');
    expectMatches(proofingChooseRenderResultSchema, chosen, 'mock proofing choose render');
    if (chosen.status !== 'ok') throw new Error('choosing a render must succeed in the mock');
    expect(chosen.render).toMatchObject({ state: 'current', measurementFailed: false });
    expect(chosen.render.path).toBeTruthy();
    expect(chosen.render.measurement).toBeUndefined();

    const reread = await api.proofingRenderState('chapter-1');
    expect(reread).toEqual(chosen.render);

    // Measuring the chosen render (DX-1's job) records the result against this chapter, the same as
    // src/studio/desktop/internal/proofing/renders.go's RecordRenderMeasurements.
    let job = await api.measureAnalyze([chosen.render.path!]);
    while (job.phase === 'running') job = await api.measureState();
    const afterMeasuring = await api.proofingRenderState('chapter-1');
    expectMatches(proofingRenderSchema, afterMeasuring, 'mock proofing render, measured');
    expect(afterMeasuring.measurement?.sample_rate).toBeTypeOf('number');
    expect(afterMeasuring.measuredAt).toBeTruthy();

    const cleared = await api.proofingClearRender('chapter-1');
    expectMatches(proofingRenderSchema, cleared, 'mock proofing render, cleared');
    expect(cleared).toMatchObject({ state: 'none' });

    // The two ProofingChooseRender branches the mock never produces (the dialog is not simulated): pinned directly
    // against the schema, the same convention as ProjectLinkDawFile's untested cancel-or-refused shapes.
    expectMatches(proofingChooseRenderResultSchema, { status: 'cancelled' }, 'proofing choose render, cancelled');
    expectMatches(
      proofingChooseRenderResultSchema,
      { status: 'refused', message: 'Link this chapter to the REAPER track it is recorded on.' },
      'proofing choose render, refused',
    );
  });

  it('the LevelMatchPreview and LevelMatchApply answers', async () => {
    const chapterId = 'chapter-1';
    const api = createMockApi();

    const levelPreview = await api.levelMatchPreview(chapterId, 'rms_dbfs', -6, 1);
    expectMatches(levelMatchPreviewResultSchema, levelPreview, 'mock level match preview');
    expect(levelPreview.candidates.length).toBeGreaterThan(0);

    const levelApplied = await api.levelMatchApply(chapterId, 'rms_dbfs', -6, 1);
    expectMatches(levelMatchApplyResultSchema, levelApplied, 'mock level match apply');
    expect(levelApplied.changed.length).toBe(levelPreview.candidates.length);

    // Matched: nothing left to change.
    await expect(api.levelMatchPreview(chapterId, 'rms_dbfs', -6, 1)).resolves.toEqual({ candidates: [] });
  });

  it('the editing source choice defaults to items and round-trips through Set', async () => {
    const api = createMockApi();
    const chapterId = 'chapter-7'; // WIRE_CHAPTERS[6] is the fixture's one Editing-status chapter.

    const initial = await api.editingSourceChoice(chapterId);
    expectMatches(editingSourceChoiceSchema, initial, 'mock editing source choice');
    expect(initial).toBe('items');

    const set = await api.editingSetSourceChoice(chapterId, 'render');
    expectMatches(editingSourceChoiceSchema, set, 'mock editing set source choice');
    expect(set).toBe('render');

    expect(await api.editingSourceChoice(chapterId)).toBe('render');
    // A different chapter is unaffected.
    expect(await api.editingSourceChoice('chapter-1')).toBe('items');
  });

  it('the production plan: empty, a deadline and amount set and cleared, milestones saved, and every refusal', async () => {
    const api = createMockApi();
    const empty = await api.productionPlan();
    expectMatches(productionPlanSchema, empty, 'mock production plan, empty');
    expect(empty).toEqual({ deadline: null, contractedAmount: null, payment: 'none', milestones: [] });

    const set = await api.setProductionDeadline(' 2026-12-01 ', 2400);
    expectMatches(productionPlanSchema, set, 'mock production plan, deadline set');
    expect(set).toMatchObject({ deadline: '2026-12-01', contractedAmount: 2400 });

    const withMilestones = await api.saveProductionMilestones([
      { name: ' ACX 15-minute checkpoint ', dueDate: '2026-10-15', note: 'The rights holder approves the first 15 minutes.' },
      { name: 'Final delivery', dueDate: '2026-12-01', note: ' ' },
    ]);
    expectMatches(productionPlanSchema, withMilestones, 'mock production plan, milestones');
    expect(withMilestones.milestones).toEqual([
      { name: 'ACX 15-minute checkpoint', dueDate: '2026-10-15', note: 'The rights holder approves the first 15 minutes.' },
      { name: 'Final delivery', dueDate: '2026-12-01' },
    ]);

    await expect(api.setProductionDeadline('2026-02-30', null)).rejects.toThrow('YYYY-MM-DD');
    await expect(api.setProductionDeadline('2026-12-01', -1)).rejects.toThrow('zero or more');
    await expect(api.saveProductionMilestones([{ name: '', dueDate: '2026-10-15' }])).rejects.toThrow('needs a name');
    expect(await api.productionPlan()).toEqual(withMilestones);

    const cleared = await api.setProductionDeadline('', null);
    expectMatches(productionPlanSchema, cleared, 'mock production plan, cleared');
    expect(cleared).toMatchObject({ deadline: null, contractedAmount: null });
  });

  it('the production plan payment type: royalty share and none clear the amount and refuse one; an unknown type saves nothing', async () => {
    const api = createMockApi();
    const set = await api.setProductionDeadline('2026-12-01', 2400);
    expect(set.payment).toBe('per_finished_hour');
    for (const payment of ['royalty_share', 'none'] as const) {
      const chosen = await api.setProductionPayment(payment);
      expectMatches(productionPlanSchema, chosen, `mock production plan, ${payment}`);
      expect(chosen).toMatchObject({ deadline: '2026-12-01', contractedAmount: null, payment });
      await expect(api.setProductionDeadline('2026-12-01', 2400)).rejects.toThrow('per finished hour');
      expect((await api.productionOverview()).totals).toMatchObject({ contractedAmount: null, effectiveRate: null });
    }
    const before = await api.productionPlan();
    await expect(api.setProductionPayment('royalty' as never)).rejects.toThrow('not a payment type');
    expect(await api.productionPlan()).toEqual(before);
    const back = await api.setProductionPayment('per_finished_hour');
    expectMatches(productionPlanSchema, back, 'mock production plan, per finished hour');
    expect(await api.setProductionDeadline('2026-12-01', 2400)).toMatchObject({ payment: 'per_finished_hour', contractedAmount: 2400 });
  });

  it('the production milestones keep a measure, an estimate, done and a template, and a bad one refuses the whole list', async () => {
    const api = createMockApi();
    const saved = await api.saveProductionMilestones([
      { name: 'ACX 15-minute checkpoint', dueDate: '2026-10-15', measure: ' checkpoint ', estimate: '2026-10-12', template: 'checkpoint15' },
      { name: 'First 4 chapters', dueDate: '2026-10-20', measure: 'ch4', done: true },
      { name: 'Cover art', dueDate: '2026-11-01', measure: 'custom', done: false },
    ]);
    expectMatches(productionPlanSchema, saved, 'mock production plan, measured milestones');
    expect(saved.milestones).toEqual([
      { name: 'ACX 15-minute checkpoint', dueDate: '2026-10-15', measure: 'checkpoint', estimate: '2026-10-12', template: 'checkpoint15' },
      { name: 'First 4 chapters', dueDate: '2026-10-20', measure: 'ch4', done: true },
      { name: 'Cover art', dueDate: '2026-11-01', measure: 'custom' },
    ]);
    const refused = [
      { name: 'M', dueDate: '2026-10-15', measure: 'everything' },
      { name: 'M', dueDate: '2026-10-15', measure: 'custom', estimate: '2026-10-10' },
      { name: 'M', dueDate: '2026-10-15', measure: 'rec', estimate: 'soon' },
      { name: 'M', dueDate: '2026-10-15', template: 'has spaces' },
    ];
    for (const bad of refused) {
      await expect(api.saveProductionMilestones([{ name: 'Fine', dueDate: '2026-10-01' }, bad])).rejects.toThrow('milestone 2');
    }
    expect(await api.productionPlan()).toEqual(saved);
  });

  it('the production plan schema reads an older host without the new fields and refuses an unknown payment type', () => {
    const older = { deadline: '2026-12-01', contractedAmount: 2400, milestones: [{ name: 'Final delivery', dueDate: '2026-12-01', note: 'n' }] };
    expectMatches(productionPlanSchema, older, 'production plan from an older host');
    expect(productionPlanSchema.safeParse({ ...older, payment: 'royalty' }).success).toBe(false);
    expect(productionPlanSchema.safeParse({ ...older, milestones: [{ name: 'M', dueDate: '2026-10-15', done: 'yes' }] }).success).toBe(false);
  });

  it('the production plan schedule basis: own is stored, standard is the absent field, an unknown basis saves nothing', async () => {
    const api = createMockApi();
    expect(await api.productionPlan()).not.toHaveProperty('rateBasis');
    const own = await api.setProductionRateBasis('own');
    expectMatches(productionPlanSchema, own, 'mock production plan, own pace');
    expect(own.rateBasis).toBe('own');
    expect((await api.productionPlan()).rateBasis).toBe('own');
    await expect(api.setProductionRateBasis('fast' as never)).rejects.toThrow('not a schedule basis');
    expect((await api.productionPlan()).rateBasis).toBe('own');
    expect(await api.setProductionRateBasis('standard')).not.toHaveProperty('rateBasis');
    expect(productionPlanSchema.safeParse({ deadline: null, contractedAmount: null, milestones: [], rateBasis: 'fast' }).success).toBe(false);
  });

  it('the pickup list: the host goldens parse, and the mock answers the same shape with the same refusals', async () => {
    for (const name of ['pickups-list-empty.json', 'pickups-list-merged.json']) expectMatches(pickupListSchema, readGolden(name), `host ${name}`);
    const merged = readGolden('pickups-list-merged.json') as { pickups: Array<Record<string, unknown>>; leftOut: unknown[] };
    expect(new Set(merged.pickups.map((pickup) => pickup.source))).toEqual(new Set(['speech', 'proof', 'audio', 'you']));
    const api = createMockApi();
    const listed = await api.pickupsList();
    expectMatches(pickupListSchema, listed, 'mock pickups list');
    // The open count is the list's own count: the golden's against the merged golden, the mock's against its list.
    const hostCount = pickupsOpenCountSchema.parse(readGolden('pickups-open-count.json'));
    expect(hostCount.open).toBe(merged.pickups.filter((pickup) => pickup.done !== true).length);
    const counted = await api.pickupsOpenCount();
    expectMatches(pickupsOpenCountSchema, counted, 'mock pickups open count');
    expect(counted.open).toBe(listed.pickups.filter((pickup) => !pickup.done).length);
    expect(listed.pickups.map((pickup) => pickup.source)).toEqual(['speech', 'speech', 'audio']);
    const added = await api.pickupsAdd('chapter-1', 12, '  A line read again  ');
    expectMatches(pickupListSchema, added, 'mock pickups add');
    const mine = added.pickups.find((pickup) => pickup.source === 'you');
    expect(mine).toMatchObject({ script: 'A line read again', confidence: null, confReason: 'added_by_hand', time: 12 });
    expect((await api.pickupsAdd('chapter-1', 12, 'a line read again')).pickups.filter((pickup) => pickup.source === 'you')).toHaveLength(1);
    expectMatches(pickupListSchema, await api.pickupsSetIncluded(mine!.id, false), 'mock pickups set included');
    const done = await api.pickupsSetDone(listed.pickups[0].id, true);
    expectMatches(pickupListSchema, done, 'mock pickups set done');
    expect(done.pickups[0]).toMatchObject({ done: true, waiting: true });
    expect((await api.pickupsRemove(mine!.id)).pickups.some((pickup) => pickup.id === mine!.id)).toBe(false);
    for (const bad of ['', '   ', 'two\nlines', 'x'.repeat(501)]) await expect(api.pickupsAdd('chapter-1', 1, bad)).rejects.toThrow();
    await expect(api.pickupsAdd('chapter-404', 1, 'a line')).rejects.toThrow('not in the manuscript');
    await expect(api.pickupsAdd('chapter-1', -1, 'a line')).rejects.toThrow('outside');
    for (const id of ['/etc/passwd', '../x', 'finding:nope']) {
      await expect(api.pickupsSetDone(id, true)).rejects.toThrow('not in the list');
      await expect(api.pickupsSetIncluded(id, true)).rejects.toThrow('not in the list');
    }
  });

  it('the pickup list schema refuses an unknown source, an unknown key, and a null confidence with no reason', () => {
    const merged = readGolden('pickups-list-merged.json') as { pickups: Array<Record<string, unknown>>; leftOut: unknown[] };
    const first = merged.pickups[0];
    const oracle = pickupListSchema.safeParse({ ...merged, pickups: [{ ...first, source: 'oracle' }] });
    expect(oracle.success ? [] : oracle.error.issues.map((issue) => issue.path.join('.'))).toEqual(['pickups.0.source']);
    expect(pickupListSchema.safeParse({ ...merged, pickups: [{ ...first, extra: 1 }] }).success).toBe(false);
    expect(pickupListSchema.safeParse({ ...merged, surprise: [] }).success).toBe(false);
    expect(pickupListSchema.safeParse({ ...merged, pickups: [{ ...first, confidence: null, confReason: '' }] }).success).toBe(false);
  });

  it('every method of the API is either checked in this file, void, or not a request', () => {
    // A new binding fails this until it has a schema and a row above. The list of what is checked is kept by hand.
    const CHECKED = [
      'audacityLink',
      'audacityLinkCheck',
      'audacityEnableModule',
      'audacityLinkFile',
      'audacityLinkOpenProject',
      'audacityUnlink',
      'dawChoice',
      'dawChoose',
      'dawLinkFound',
      'coverageEngines',
      'coverageWorkerPlan',
      'coverageGapAccept',
      'coverageGapIgnore',
      'coverageGapReviews',
      'exportPickFiles',
      'exportPlan',
      'exportStart',
      'exportState',
      'exportCancel',
      'packageStart',
      'packageState',
      'packageCancel',
      'deliveryOpenPackageFolder',
      'packageStartMulti',
      'packageMultiState',
      'packageMultiCancel',
      'ready',
      'bootstrap',
      'systemLookup',
      'systemDiagnosticsPreview',
      'systemSaveDiagnostics',
      'systemTraceBatch',
      'windowZoom',
      'windowSetZoom',
      'saveSettings',
      'settingsForScope',
      'selectManuscript',
      'manuscriptBeginImport',
      'manuscriptImportState',
      'manuscriptImportPreview',
      'manuscriptImportCommit',
      'manuscriptChapters',
      'manuscriptParagraphIds',
      'manuscriptParagraphs',
      'manuscriptSearch',
      'manuscriptSetChapterStatus',
      'manuscriptSetChapterKind',
      'noteList',
      'bookmarksList',
      'bookmarksAdd',
      'bookmarksSetStop',
      'bookmarksUpdate',
      'bookmarksRemove',
      'voiceTracksGet',
      'voiceTracksSetLayout',
      'voiceTracksSetCharacters',
      'voiceTracksSetNarrator',
      'voiceTracksSetNotAVoice',
      'boothVoiceSet',
      'boothVoiceGet',
      'boothVoiceAdd',
      'boothPunchTarget',
      'voiceSamplesList',
      'voiceSampleMark',
      'voiceSampleUpdate',
      'voiceSampleSetPrimary',
      'voiceSampleRemove',
      'voiceSamplesRemoveAll',
      'passageMapRecordRun',
      'passageMapList',
      'editingAcceptedList',
      'editingAccept',
      'editingUnaccept',
      'editingCutsList',
      'editingCutCheck',
      'editingCutRecord',
      'editingCutRemove',
      'editingWordFxList',
      'editingWordFxRecord',
      'editingWordFxRemove',
      'editingWordFxBypass',
      'editingStacksList',
      'editingStackRecord',
      'editingStackRemove',
      'editingRetryModeGet',
      'editingRetryModeSet',
      'replaceNarrators',
      'replaceNarratorAdd',
      'replaceNarratorRemove',
      'replaceAddFile',
      'replacePlan',
      'dawReplaceRange',
      'dawRestoreReplacement',
      'editingReplacementsList',
      'editingReplacementRemove',
      'replaceFilePeaks',
      'retakePlan',
      'dawUseRetake',
      'dawRestoreRetake',
      'retakeForget',
      'marksList',
      'marksTypesChanged',
      'marksAdd',
      'marksRemove',
      'marksSaveTypes',
      'marksReply',
      'marksEditMessage',
      'marksDeleteMessage',
      'marksRestoreMessage',
      'marksChange',
      'marksRestore',
      'marksRestoreType',
      'marksSetStatus',
      'scriptPrepList',
      'scriptPrepSetChapter',
      'extractionList',
      'extractionAccept',
      'extractionReject',
      'extractionReview',
      'extractionReopen',
      'extractionSources',
      'extractionScan',
      'extractionScanState',
      'extractionScanCancel',
      'extractionImportPreview',
      'extractionImportCommit',
      'extractionImportUndo',
      'extractionImportPrompt',
      'pronunciationSources',
      'pronunciationCandidate',
      'pronunciationCandidates',
      'pronunciationPreview',
      'userDictionarySave',
      'userDictionaryRemove',
      'readerState',
      'guideEntities',
      'guideCreate',
      'guideAliasRemove',
      'guideMerge',
      'guideDeleteAll',
      'guidePreview',
      'guideDialogueCues',
      'guideDialogueCuesIn',
      'guideAttributeSpeakers',
      'guideRestoreSpeakers',
      'guidePronunciationRestore',
      'guideTypes',
      'guideTypesChanged',
      'characterListRegions',
      'characterApprove',
      'characterReferences',
      'assetsList',
      'assetsInstall',
      'assetsInstallState',
      'assetsInstallCancel',
      'assetsVerify',
      'assetsFolderPick',
      'assetsMoveStart',
      'assetsMoveState',
      'assetsMoveCancel',
      'ttsInstall',
      'ttsInstallState',
      'ttsInstallCancel',
      'whisperInstall',
      'whisperInstallState',
      'whisperInstallCancel',
      'transcriptStart',
      'transcriptLastCompleted',
      'transcriptAddEquivalence',
      'transcriptAddEquivalenceWords',
      'transcriptEquivalences',
      'transcriptRemoveEquivalence',
      'transcriptSuggestHints',
      'transcriptHints',
      'projectDefaultLocation',
      'projectRecents',
      'selectProjectFolder',
      'switchProject',
      'createProject',
      'removeRecentProject',
      'setProjectPinned',
      'projectRunningDaw',
      'linkDawFile',
      'launchDaw',
      'dawCapabilities',
      'dawProjectState',
      'providerCapabilities',
      'masteringProviders',
      'masteringChooseProvider',
      'recorderState',
      'recorderDevices',
      'recorderMeterStart',
      'recorderMeterStop',
      'recorderSetTakeLine',
      'recorderSetTakeKeeper',
      'dawCatalogList',
      'tracksDiscover',
      'tracksSelect',
      'tracksList',
      'tracksLive',
      'tracksStamp',
      'chapterTrackMapList',
      'chapterTrackSet',
      'chapterTrackCreate',
      'chapterCreateOptions',
      'chapterCreateDefaultSet',
      'chapterFoldersCheck',
      'chapterFoldersRepair',
      'chapterTrackUnlink',
      'chapterSyncState',
      'chapterSyncPreview',
      'chapterSyncSetEnabled',
      'chapterSyncUndo',
      'chapterTrackLinks',
      'trackSelectInReaper',
      'chapterRegionsPreview',
      'chapterRegionsCreate',
      'chapterTrackMatch',
      'lineIdentityStamp',
      'lineIdentityRead',
      'lineIdentityState',
      'pickupsImport',
      'pickupsExport',
      'pickupsResolve',
      'pickupsReopen',
      'pickupsListMarkers',
      'pickupsCount',
      'pickupsState',
      'pickupsList',
      'pickupsOpenCount',
      'pickupsAdd',
      'pickupsRemove',
      'pickupsSetIncluded',
      'pickupsSetDone',
      'renderConfigConfigure',
      'renderConfigSuggestFolder',
      'renderConfigState',
      'cleanupToolsLaunch',
      'cleanupToolsState',
      'projectStateCheck',
      'projectStateChangedSince',
      'chapterTagsPreview',
      'chapterTagsEmbed',
      'coverageStart',
      'coverageState',
      'coverageResult',
      'workspaceAlignment',
      'workspaceGoTo',
      'workspaceListFXChains',
      'workspaceTakes',
      'workspaceTakeEvidence',
      'workspaceUseTake',
      'workspacePreviewTake',
      'workspaceProjectFx',
      'workspaceHideTakes',
      'dawRoll',
      'dawDeleteRange',
      'dawApplyFxToRange',
      'dawRemoveFxFromRange',
      'dawFxRangeParams',
      'dawSetFxRangeParam',
      'dawBypassFxRange',
      'dawCompareFxRange',
      'dawStopFxCompare',
      'dawChooseFxForRange',
      'dawChosenFxForRange',
      'dawStackTakes',
      'dawUnstackTakes',
      'dawSplitTake',
      'dawTrimRange',
      'dawLocateGaps',
      'dawReduceRangeGain',
      'dawRepairClick',
      'dawLastAction',
      'dawUndoLast',
      'dawSaveProject',
      'chapterNewerTake',
      'dawOpenProject',
      'dawMonitorLevel',
      'dawMeters',
      'dawSetMonitorLevel',
      'dawPunchPreroll',
      'dawPlace',
      'dawGoToChapter',
      'dawArmBoothVoice',
      'dawReleaseBoothMonitor',
      'dawSoloChapter',
      'dawSoloRestore',
      'dawTransportSync',
      'workspaceWordTimes',
      'subscribeDawProjectEdited',
      'subscribeTracksChanged',
      'subscribeDawRecordEnded',
      'dawBackupAround',
      'dawRestoreBackup',
      'dawBackups',
      'dawStopFilePreview',
      'masterPlayQuietest',
      'masterOpenInDaw',
      'workspacePeaks',
      'workspaceSnap',
      'previewCandidates',
      'previewPin',
      'previewPinSet',
      'previewPinAdjust',
      'previewPinClear',
      'productionPlan',
      'setProductionDeadline',
      'setProductionPayment',
      'setProductionRateBasis',
      'saveProductionMilestones',
      'stageRecommendations',
      'stageConfirm',
      'stageDismiss',
      'stageRevert',
      'proofingRenderState',
      'proofingChooseRender',
      'proofingClearRender',
      'productionOverview',
      'productionStartTimer',
      'productionStopTimer',
      'productionStatusReport',
      'productionOpenReportsFolder',
      'productionStatusReportPreview',
      'measurePickFiles',
      'measureAnalyze',
      'measureState',
      'measureCancel',
      'deliveryExportReport',
      'deliveryProfiles',
      'deliverySelectProfile',
      'deliveryDuplicateProfile',
      'deliverySaveProfile',
      'deliveryDeleteProfile',
      'diagnosticsAnalyze',
      'diagnosticsState',
      'diagnosticsCancel',
      'editingStart',
      'editingState',
      'editingCandidates',
      'editingSourceChoice',
      'editingSetSourceChoice',
      'levelMatchPreview',
      'levelMatchApply',
      'findingsList',
      'findingsGet',
      'findingsReview',
      'findingsSetType',
      'findingsThread',
      'findingsSummary',
      'findingsGoTo',
      'findingsLoop',
      'findingsStopLoop',
      'findingsAddMarker',
      'teleprompterStart',
      'teleprompterState',
      'teleprompterDevices',
      'teleprompterRoomTone',
      'teleprompterLocate',
      'teleprompterResumeFollow',
      'teleprompterResumeUnfollow',
      'teleprompterSaveFlags',
      'readAloudReaperState',
      'readAloudRecordStart',
      'readAloudRecordStartAt',
      'readAloudRecordStartAtEnd',
      'readAloudRecordStop',
      'readAloudRecordStopDawTake',
      'teleprompterReaperInput',
      'updateStatus',
      'updateCheck',
      'updateDownload',
      'updateJobState',
      'updateJobCancel',
      'updateInstall',
      'creditsTemplates',
      'creditsChanged',
      'saveCreditsTemplate',
      'duplicateCreditsTemplate',
      'creditsProjectValues',
      'saveCreditsProjectValues',
      'creditsSetupState',
      'creditsSetupDismiss',
      'creditsSetupSave',
      'creditsPreview',
      'creditsChapterAnnouncements',
      'creditsRetailSample',
      'saveCreditsRetailSample',
      'creditsStatuses',
      'setCreditsStatus',
      'creditsRecordedLengths',
      'pronunciationOnlineKeyStatus',
      'pronunciationOnlineKeySet',
      'pronunciationOnlineKeyClear',
      'pronunciationOnlineLookup',
    ];
    const VOID = [
      'manuscriptImportCancel',
      'clearProjectData',
      'guideEdit',
      'guideSetLocked',
      'guideRescan',
      'guidePronounce',
      'guidePronounceUser',
      'guidePronunciationUseAlternate',
      'guideUnmerge',
      'guideAliasRestore',
      'guideDelete',
      'guideRelate',
      'guideUnrelate',
      'guideCorrectCue',
      'guideRestoreCue',
      'guideMarkReviewed',
      'guideFlagReview',
      'guideSetSpeakerColor',
      'guideTypeAdd',
      'guideTypeRename',
      'guideTypeSetColour',
      'guideTypeSetSpeaks',
      'guideTypeRemove',
      'guideTypeRestore',
      'characterRevoke',
      'characterRemoveVoiceData',
      'assetsOpenFolder',
      'assetsMoveDeleteOld',
      'assetsMoveKeepOld',
      'assetsRemove',
      'transcriptCancel',
      'coverageCancel',
      'editingCancel',
      'transcriptReset',
      'transcriptExportMarkers',
      'transcriptSaveHints',
      'transcriptUndoEquivalence',
      'teleprompterStop',
      'teleprompterMeterStart',
      'teleprompterMeterStop',
      'teleprompterPause',
      'dawCatalogOpenDownloadPage',
      'pronunciationLookupOpen',
      'pronunciationCommonsAudioOpen',
      'pronunciationOnlineSignUpOpen',
      'teleprompterSeek',
      'reportClientDiagnostic',
      'systemNotify',
      'systemOpenLogFolder',
      'updateOpenNotes',
      'updateShowDownload',
      'deleteCreditsTemplate',
      'companionModeEnter',
      'companionModeExit',
      'windowSaveZoom',
      'windowCloseGuard',
      'windowCloseAsked',
      'windowCloseAnswer',
    ];
    const NOT_A_REQUEST = [
      'mediaUrl',
      'voiceSampleMediaUrl',
      'subscribeProjectAttach',
      'subscribeLiveUpdateHealth',
      'subscribeNotices',
      'subscribeJobEnded',
      'subscribeManuscriptDropped',
      'subscribeWindowCloseRequested',
      'subscribeVoiceSamples',
      'subscribeTranscript',
      'subscribeCoverage',
      'subscribeTeleprompterEvent',
      'subscribeTeleprompterState',
      'subscribeTeleprompterResumeFollow',
      'subscribeUpdate',
      'subscribeLineIdentity',
      'subscribePickups',
      'subscribeChapterSync',
      'subscribeRenderConfig',
      'subscribeCleanupTools',
      'subscribeProjectState',
      'subscribeDawCapabilities',
      'subscribeDawTransport',
      'subscribeDawPosition',
      'subscribeDawPreview',
      'subscribeAudacityLink',
      'subscribeRecorderState',
      'subscribeRecorderLevel',
    ];
    expect([...CHECKED, ...VOID, ...NOT_A_REQUEST].sort()).toEqual(Object.keys(createMockApi()).sort());
  });
});

describe('one deliberately broken sample per boundary fails with a specific message', () => {
  const failure = (schema: z.ZodType, value: unknown, payload: string): WireError => {
    try {
      parseWire(schema, value, ctx(payload));
    } catch (error) {
      if (error instanceof WireError) return error;
    }
    throw new Error(`${payload} was accepted`);
  };

  it('a binding result (Bootstrap with a numeric project name)', () => {
    const broken = { ...(readGolden('bootstrap-manuscript.json') as object), projectName: 42 };
    expect(failure(bootstrapSchema, broken, 'Bootstrap').details()).toMatch(
      /Bootstrap did not match its schema: projectName: Invalid input: expected string, received number/,
    );
  });

  it('a live event (a position with a text read index)', () => {
    const position = (readGolden('teleprompter-events.json') as Array<{ type: string }>).find((event) => event.type === 'position');
    expect(failure(teleprompterEventSchema, { ...position, read: 'four' }, 'teleprompter:event').issues.map((issue) => issue.path)).toEqual(['read']);
  });

  it('a live event (the confirmation pass settling a flag): the golden parses and a state the UI does not know does not', () => {
    const events = readGolden('teleprompter-flag-check.json') as Array<{ type: string }>;
    for (const event of events) expectMatches(teleprompterEventSchema, event, 'teleprompter flag and flag_check golden');
    const check = events.find((event) => event.type === 'flag_check');
    expect(new Set(events.filter((event) => event.type === 'flag_check').map((event) => (event as { state?: string }).state))).toEqual(
      new Set(['confirmed', 'cleared']),
    );
    expect(failure(teleprompterEventSchema, { ...check, state: 'maybe' }, 'teleprompter:event').issues.map((issue) => issue.path)).toEqual(['state']);
  });

  it('a live event (a flag of a kind the UI does not know)', () => {
    const flags = (readGolden('teleprompter-events.json') as Array<{ type: string; kind?: string }>).filter((event) => event.type === 'flag');
    expect(new Set(flags.map((flag) => flag.kind))).toEqual(new Set(['misread', 'extra', 'skipped', 'restart']));
    expect(failure(teleprompterEventSchema, { ...flags[0], kind: 'mumbled' }, 'teleprompter:event').issues.map((issue) => issue.path)).toEqual(['kind']);
  });

  it('a state snapshot (a pickup marker state the UI does not know)', () => {
    const listed = readGolden('pickups-markers-listed.json') as { markers: object[] };
    const broken = { ...listed, markers: [{ ...listed.markers[0], state: 'maybe' }] };
    expect(failure(pickupsStateSchema, broken, 'pickups:state').issues.map((issue) => issue.path)).toEqual(['markers[0].state']);
    const withoutMarkers: Record<string, unknown> = { ...listed };
    delete withoutMarkers.markers;
    expect(failure(pickupsStateSchema, withoutMarkers, 'pickups:state').issues.map((issue) => issue.path)).toEqual(['markers']);
  });

  it('a state snapshot (a transcript phase the UI does not know)', () => {
    const broken = { ...(readGolden('transcript-idle.json') as object), phase: 'paused' };
    expect(failure(transcriptStateSchema, broken, 'transcript:state').issues[0]?.path).toBe('phase');
  });
});

// The sidecar's credits script (chapter_script.text_script) and the reader's `creditsRows` split the same text the
// same way: every span of the golden lands on a line of the text the Python test built it from, with every word tracked.
describe('the credits script the sidecar sends', () => {
  it('lays over the reader rows of the same text with no drift', () => {
    const text = 'You have been listening to Alice, written by Lewis Carroll,\nnarrated by Ada Finch.\n\nThe End.';
    const script = parseWire(teleprompterEventSchema, readGolden('teleprompter-credits-script.json'), ctx('teleprompter:event'));
    if (script.type !== 'script') throw new Error('the golden is not a script event');

    const rows = creditsRows('closing', text, script);

    expect(rows.map((row) => [row.key, row.start, row.words?.length])).toEqual(script.spans.map((span) => [span.id, span.start, span.count]));
  });
});

describe('the production tracking mock', () => {
  it('answers every production binding with a payload its schema accepts, with nothing logged before a seed', async () => {
    const api = createMockApi();
    const empty = await api.productionOverview();
    expectMatches(productionOverviewSchema, empty, 'mock production overview, nothing logged');
    expect(empty.totals).toMatchObject({ hoursLogged: 0, bookPfh: null, effectiveRate: null, contractedAmount: null });
    expect([empty.deadline, empty.running]).toEqual([null, null]);

    const started = await api.productionStartTimer('chapter-4', 'recording');
    expectMatches(productionStartResultSchema, started, 'mock production timer started');
    expect(started.status).toBe('started');
    const refused = await api.productionStartTimer('chapter-5', 'recording');
    expectMatches(productionStartResultSchema, refused, 'mock production timer refused');
    expect(refused).toMatchObject({ status: 'refused', reason: 'timer_running' });
    expect((await api.productionOverview()).running?.chapterId).toBe('chapter-4');
    expectMatches(productionStopResultSchema, await api.productionStopTimer(), 'mock production timer stopped');
    expectMatches(productionStopResultSchema, await api.productionStopTimer(), 'mock production timer, nothing to stop');
    await expect(api.productionStartTimer('chapter-99', 'recording')).rejects.toThrow(/no chapter/);
  });

  it('the status report export follows the ticked sections, leaves out the money unless asked, and never repeats a file name', async () => {
    const pinned = productionReportExportSchema.parse(readGolden('production-status-report.json'));
    const folder = reportsFolderResultSchema.parse(readGolden('production-open-reports-folder.json'));
    const fresh = createMockApi();
    await expect(fresh.productionOpenReportsFolder()).rejects.toThrow(/export a report first/);
    await fresh.productionStatusReport(pinned.include);
    expect(await fresh.productionOpenReportsFolder()).toEqual(folder);
    expect(reportsFolderResultSchema.safeParse({ folder: '' }).success).toBe(false);
    expect(reportsFolderResultSchema.safeParse({ folder: 'a', path: 'b' }).success).toBe(false);
    expect(() => productionReportExportSchema.parse({ ...pinned, include: { ...pinned.include, extra: true } })).toThrow();
    const api = createMockApi();
    const left = await api.productionStatusReport(pinned.include);
    expectMatches(productionReportExportSchema, left, 'mock production status report, default');
    expect(left).toMatchObject({ folder: pinned.folder, contractedAmountIncluded: false, include: pinned.include });
    const included = await api.productionStatusReport({ ...pinned.include, money: true, stages: false });
    expectMatches(productionReportExportSchema, included, 'mock production status report, opted in');
    expect(included.contractedAmountIncluded).toBe(true);
    expect(included.include).toMatchObject({ money: true, stages: false });
    expect(included.jsonFile).not.toBe(left.jsonFile);
  });

  it('the status report preview parses the golden, rejects an unknown key, and the mock gives a document that follows the sections', async () => {
    const pinned = productionReportPreviewSchema.parse(readGolden('production-status-report-preview.json'));
    expect(() => productionReportPreviewSchema.parse({ ...pinned, extra: 1 })).toThrow();
    const api = createMockApi();
    const left = await api.productionStatusReportPreview(pinned.include);
    expectMatches(productionReportPreviewSchema, left, 'mock production status report preview, default');
    expect(left).toMatchObject({ folder: pinned.folder, contractedAmountIncluded: false, include: pinned.include });
    expect(left.html).not.toMatch(/<script/i);
    // Styled like the host's page, in both themes, not browser defaults (XPR2-46).
    expect(left.html).toMatch(/<style>[^<]*prefers-color-scheme: dark/);
    expect(left.json).toContain('Not available');
    expect(left.json).not.toContain('Contracted amount');
    const included = await api.productionStatusReportPreview({ ...pinned.include, money: true, stages: false });
    expectMatches(productionReportPreviewSchema, included, 'mock production status report preview, opted in');
    expect(included.contractedAmountIncluded).toBe(true);
    expect(included.json).toContain('Contracted amount');
    expect(included.json).not.toContain('Hours logged');
  });

  it.each(['on-pace', 'at-risk'] as const)('seeds a %s book whose figures come from its log and measured audio only', async (seed) => {
    const overview = await createMockApi({}, { production: PRODUCTION_SCENARIOS[seed] }).productionOverview();
    expectMatches(productionOverviewSchema, overview, `mock production overview, ${seed}`);
    expect(overview.deadline).not.toBeNull();
    const { totals } = overview;
    expect(totals.bookPfh).toBeCloseTo(totals.hoursLogged / (totals.recordedSeconds / 3600));
    expect(totals.effectiveRate).toBeCloseTo((totals.contractedAmount ?? 0) / totals.hoursLogged);
    // An unmeasured chapter (the shared list's `recordedSeconds`, joined by id) has no PFH, whatever was logged on it.
    const { chapters: list } = await createMockApi({}, { production: PRODUCTION_SCENARIOS[seed] }).manuscriptChapters();
    const unmeasured = new Set(list.filter((row) => (row.recordedSeconds ?? null) === null).map((row) => row.id));
    expect(unmeasured.size).toBeGreaterThan(0);
    for (const chapter of overview.chapters.filter((row) => unmeasured.has(row.id))) expect(chapter.pfh).toBeNull();
  });
});

// The pronunciation sources and candidate (SNB-2b): the mock answers through the same schemas as the host's goldens.
describe('the pronunciation sources bindings', () => {
  it('the mock lists the sources and answers a candidate from fixture data, offline, through the schemas', async () => {
    const api = createMockApi();
    const list = await api.pronunciationSources();
    expectMatches(pronunciationSourcesSchema, list, 'mock pronunciation sources');
    expect(list.sources.at(-1)?.id).toBe('manual');
    expect(list.sources.find((source) => source.id === list.default)?.available).toBe(true);
    const hit = await api.pronunciationCandidate('Croquet', list.default);
    expectMatches(pronunciationCandidateSchema, hit, 'mock candidate');
    expect(hit.ok).toBe(true);
    for (const [word, source] of [
      ['croquet', 'manual'],
      ['croquet', 'forvo'],
      ['zzzz', 'cmu'],
      ['  ', 'cmu'],
      ['a'.repeat(81), 'cmu'],
    ] as const) {
      const miss = await api.pronunciationCandidate(word, source);
      expectMatches(pronunciationCandidateSchema, miss, `mock candidate miss for ${source}`);
      expect(miss.ok).toBe(false);
    }
  });

  it('the schemas parse the host goldens and refuse an unknown kind, an unknown key and ok:true without say', () => {
    const list = parseWire(pronunciationSourcesSchema, readGolden('pronunciation-sources.json'), ctx('pronunciation sources'));
    expect(list.sources.map((source) => source.id)).toContain('manual');
    const source = list.sources[0];
    expect(pronunciationSourceSchema.safeParse({ ...source, kind: 'scraped' }).success).toBe(false);
    expect(pronunciationSourceSchema.safeParse({ ...source, icon: 'globe' }).success).toBe(false);
    expect(pronunciationSourcesSchema.safeParse({ ...list, path: '/etc' }).success).toBe(false);
    const ok = parseWire(pronunciationCandidateSchema, readGolden('pronunciation-candidate-ok.json'), ctx('pronunciation candidate ok'));
    const miss = parseWire(pronunciationCandidateSchema, readGolden('pronunciation-candidate-miss.json'), ctx('pronunciation candidate miss'));
    expect(ok.ok).toBe(true);
    expect(miss.ok).toBe(false);
    expect(pronunciationCandidateSchema.safeParse({ ok: true }).success).toBe(false);
    expect(pronunciationCandidateSchema.safeParse({ ok: false }).success).toBe(false);
    expect(pronunciationCandidateSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });

  it('the story bible pronunciation takes source manual and still takes the older user, status, note and alternate', () => {
    const entity = (source: string) => ({
      ipa: 'x',
      source,
      confidence: 'narrator',
      status: 'author_confirmed',
      note: 'n',
      alternate: { ipa: 'y', source: 'user', confidence: '' },
    });
    for (const source of ['manual', 'user', 'cmu']) {
      expect(guidePronunciationSchema.parse(entity(source))).toMatchObject({ source, status: 'author_confirmed', note: 'n', alternate: { source: 'user' } });
    }
  });
});

// The evidence of a passage's takes (SNE-5a): the host's goldens parse, a figure is a value or a reason and never
// both, the answer names no file or GUID field, and the mock answers through the same schema.
describe('the take evidence binding', () => {
  it('the schema parses the host goldens and refuses a figure that is both or neither, and a field the host never sends', () => {
    const full = parseWire(takeEvidenceResultSchema, readGolden('workspace-take-evidence-full.json'), ctx('take evidence full'));
    const partial = parseWire(takeEvidenceResultSchema, readGolden('workspace-take-evidence-partial.json'), ctx('take evidence partial'));
    const none = parseWire(takeEvidenceResultSchema, readGolden('workspace-take-evidence-none.json'), ctx('take evidence none'));
    expect(full.takes.every((take) => take.measure.rms.ok && take.measure.nf.ok && take.matched.ok)).toBe(true);
    expect(partial.takes.some((take) => !take.measure.rms.ok)).toBe(true);
    expect(none.takes).toEqual([]);
    expect(none.message).toMatch(/wasn't heard/);
    for (const take of [...full.takes, ...partial.takes]) {
      expect(take.measure.clarity).toEqual({ ok: false, reason: 'Not measured' });
      expect(take.via).toBe('aligned');
    }
    expect(takeFigureSchema.safeParse({ ok: true, value: 1, reason: 'x' }).success).toBe(false);
    expect(takeFigureSchema.safeParse({ ok: false, value: 1, reason: 'x' }).success).toBe(false);
    expect(takeFigureSchema.safeParse({ ok: true }).success).toBe(false);
    expect(takeEvidenceResultSchema.safeParse({ ...full, takes: [{ ...full.takes[0], sourceFile: 'a.wav' }] }).success).toBe(false);
    expect(takeEvidenceResultSchema.safeParse({ ...full, takes: [{ ...full.takes[0], via: 'guessed' }] }).success).toBe(false);
  });

  it('the mock answers one entry per offered take through the schema, and refuses what workspaceTakes refuses', async () => {
    const [chapter] = WIRE_CHAPTERS;
    const [track] = WIRE_TRACKS_PROJECT.tracks;
    const api = createMockApi(
      {},
      {
        chapterTrackMappings: [
          { trackGuid: track.guid, chapterId: chapter.id, chapterTitle: chapter.title, confirmedAt: '2026-10-11T09:00:00Z', origin: 'manual', match: null },
        ],
      },
    );
    const evidence = await api.workspaceTakeEvidence(chapter.id, 0, 1);
    expectMatches(takeEvidenceResultSchema, evidence, 'mock take evidence');
    expect(evidence.takes.map((take) => take.id)).toEqual((await api.workspaceTakes(chapter.id, 0, 1)).candidates.map((candidate) => candidate.id));
    await expect(api.workspaceTakeEvidence(chapter.id, 0, 99999)).rejects.toThrow(/not in this chapter's alignment/);
  });

  // TK-1 part 2: a take the Booth's passage map stamped over the passage is placed `map`; one recorded elsewhere stays `aligned`.
  it('a take the Booth mapped is placed from the map, in the host golden and the mock', async () => {
    const mapped = parseWire(takeEvidenceResultSchema, readGolden('workspace-take-evidence-map.json'), ctx('take evidence map'));
    expect(mapped.takes.length).toBeGreaterThan(0);
    expect(mapped.takes.every((take) => take.via === 'map')).toBe(true);

    const [chapter] = WIRE_CHAPTERS;
    const [track] = WIRE_TRACKS_PROJECT.tracks;
    const seed = {
      chapterTrackMappings: [
        {
          trackGuid: track.guid,
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          confirmedAt: '2026-10-11T09:00:00Z',
          origin: 'manual' as const,
          match: null,
        },
      ],
    };
    const offered = (await createMockApi({}, seed).workspaceTakes(chapter.id, 0, 1)).candidates;
    const [first] = offered;
    const [paragraph] = await createMockApi({}, seed).manuscriptParagraphs(chapter.id);
    const words = paragraph.text.split(/\s+/).filter(Boolean).length;
    const mark = { run: `${chapter.id}.1`, chapterId: chapter.id, pid: paragraph.id, itemGuid: first.itemGuid, takeGuid: first.takeGuid, stale: false };
    const api = createMockApi(
      {
        passageMapList: async () => [
          { ...mark, id: `${chapter.id}.1.0`, word: 0, sec: 0, kind: 'start' as const },
          { ...mark, id: `${chapter.id}.1.1`, word: words, sec: 9, kind: 'stop' as const, prev: { pid: paragraph.id, word: words } },
        ],
      },
      seed,
    );
    const evidence = await api.workspaceTakeEvidence(chapter.id, 0, 1);
    expectMatches(takeEvidenceResultSchema, evidence, 'mock take evidence, mapped');
    expect(evidence.takes.map((take) => take.via)).toEqual(offered.map((candidate) => (candidate.id === first.id ? 'map' : 'aligned')));
  });
});

// The narrator's bookmarks: the mock answers through the same schemas as the host's goldens, and the schemas refuse
// what the host never sends.
describe('the bookmarks bindings', () => {
  it('the mock answers BookmarksList, Add, Update and Remove through their schemas, in reading order', async () => {
    const api = createMockApi();
    const [first, second] = await ownChapters(api);
    const firstLine = (await api.manuscriptParagraphs(first?.id ?? ''))[1];
    const secondLine = (await api.manuscriptParagraphs(second?.id ?? ''))[0];
    expectMatches(bookmarksSchema, await api.bookmarksList(), 'mock bookmarks list (empty)');
    const later = await api.bookmarksAdd(second?.id ?? '', secondLine?.id ?? '', 0);
    const added = await api.bookmarksAdd(first?.id ?? '', firstLine?.id ?? '', 3);
    expectMatches(spotBookmarkSchema, added, 'mock bookmark add');
    expect(added).toMatchObject({ label: '', note: '', offset: 3, stale: false, paragraph: firstLine?.index });
    expect((await api.bookmarksAdd(first?.id ?? '', firstLine?.id ?? '', 3)).id).toBe(added.id);
    const updated = await api.bookmarksUpdate(added.id, '  The Queen ', 'Shout.\r\nThen breathe.');
    expectMatches(spotBookmarkSchema, updated, 'mock bookmark update');
    expect(updated).toMatchObject({ label: 'The Queen', note: 'Shout.\nThen breathe.' });
    const listed = await api.bookmarksList();
    expectMatches(bookmarksSchema, listed, 'mock bookmarks list');
    expect(listed.map((bookmark) => bookmark.id)).toEqual([added.id, later.id]);
    const remaining = await api.bookmarksRemove(added.id);
    expectMatches(bookmarksSchema, remaining, 'mock bookmarks remove');
    expect(remaining.map((bookmark) => bookmark.id)).toEqual([later.id]);
  });

  it('the mock keeps one stopping place per chapter, beside the plain bookmarks, as BookmarksSetStop does', async () => {
    const api = createMockApi();
    const [first, second] = await ownChapters(api);
    const [line, nextLine] = await api.manuscriptParagraphs(first?.id ?? '');
    const otherLine = (await api.manuscriptParagraphs(second?.id ?? ''))[0];
    const plain = await api.bookmarksAdd(first?.id ?? '', line?.id ?? '', 0);
    expect(plain.kind).toBe('spot');
    const once = await api.bookmarksSetStop(first?.id ?? '', line?.id ?? '', 0);
    expectMatches(bookmarksSchema, once, 'mock bookmarks set stop');
    const firstStop = once.find((bookmark) => bookmark.kind === 'stop');
    expect(once).toHaveLength(2);
    await api.bookmarksSetStop(second?.id ?? '', otherLine?.id ?? '', 0);
    const moved = await api.bookmarksSetStop(first?.id ?? '', nextLine?.id ?? '', 0);
    const stops = moved.filter((bookmark) => bookmark.kind === 'stop');
    expect(stops.map((stop) => [stop.chapterId, stop.paragraphId])).toEqual([
      [first?.id, nextLine?.id],
      [second?.id, otherLine?.id],
    ]);
    expect(stops[0]?.id).not.toBe(firstStop?.id);
    expect((await api.bookmarksAdd(first?.id ?? '', nextLine?.id ?? '', 0)).kind).toBe('spot');
    const again = await api.bookmarksSetStop(first?.id ?? '', nextLine?.id ?? '', 0);
    expect(again.find((bookmark) => bookmark.kind === 'stop' && bookmark.chapterId === first?.id)?.id).toBe(stops[0]?.id);
    await expect(api.bookmarksSetStop(first?.id ?? '', 'no-such-line', 0)).rejects.toThrow('not in this chapter');
  });

  it('the mock refuses what the host refuses', async () => {
    const api = createMockApi();
    const [chapter] = await ownChapters(api);
    const line = (await api.manuscriptParagraphs(chapter?.id ?? ''))[1];
    await expect(api.bookmarksAdd('no-such-chapter', line?.id ?? '', 0)).rejects.toThrow('not in the manuscript');
    await expect(api.bookmarksAdd(chapter?.id ?? '', 'no-such-line', 0)).rejects.toThrow('not in this chapter');
    await expect(api.bookmarksAdd(chapter?.id ?? '', line?.id ?? '', (line?.text.length ?? 0) + 1)).rejects.toThrow('not in the line');
    await expect(api.bookmarksAdd(chapter?.id ?? '', line?.id ?? '', -1)).rejects.toThrow('not in the line');
    const added = await api.bookmarksAdd(chapter?.id ?? '', line?.id ?? '', 0);
    await expect(api.bookmarksUpdate(added.id, 'a'.repeat(61), '')).rejects.toThrow('at most 60');
    await expect(api.bookmarksUpdate(added.id, '', 'a'.repeat(501))).rejects.toThrow('at most 500');
    await expect(api.bookmarksUpdate(added.id, 'one\ntwo', '')).rejects.toThrow('one line');
    await expect(api.bookmarksUpdate(added.id, '', 'bell\u0007')).rejects.toThrow('only text');
    await expect(api.bookmarksUpdate('gone', '', '')).rejects.toThrow('no longer there');
    expect(await api.bookmarksRemove('gone')).toHaveLength(1);
  });

  it('the schemas read a stale bookmark and refuse a negative offset, an unknown key or a label over the limit', () => {
    const golden = parseWire(bookmarksSchema, readGolden('bookmarks-list.json'), ctx('bookmarks list'));
    expect(golden.at(-1)?.paragraph).toBeNull();
    expect(golden.filter((bookmark) => bookmark.stale).map((bookmark) => bookmark.staleReason)).toEqual(['offset_out_of_range', 'paragraph_missing']);
    const bookmark = parseWire(spotBookmarkSchema, readGolden('bookmarks-add.json'), ctx('bookmarks add'));
    expect(spotBookmarkSchema.safeParse({ ...bookmark, offset: -1 }).success).toBe(false);
    expect(spotBookmarkSchema.safeParse({ ...bookmark, path: '/etc/passwd' }).success).toBe(false);
    expect(spotBookmarkSchema.safeParse({ ...bookmark, label: 'a'.repeat(61) }).success).toBe(false);
    expect(spotBookmarkSchema.safeParse({ ...bookmark, staleReason: 'moved' }).success).toBe(false);
    expect(bookmarksSchema.safeParse([{ ...bookmark, offset: 1.5 }]).success).toBe(false);
  });
});

// The narrator's voice samples (src/studio/desktop/internal/voicesample): the mock answers through the same schemas as the host's goldens,
// refuses what the host refuses for want of nothing but the request, and the schemas refuse what the host never sends.
describe('the voice samples bindings', () => {
  const requestFor = async (api: ReturnType<typeof createMockApi>, characterId: string, from = 0, to = 1): Promise<VoiceSampleMarkRequest> => {
    const [chapter] = await ownChapters(api);
    const [line] = await api.manuscriptParagraphs(chapter?.id ?? '');
    return {
      chapterId: chapter?.id ?? '',
      itemGuid: '{ITEM}',
      takeGuid: '{TAKE}',
      sourceStart: 10,
      sourceEnd: 12,
      startKey: `${line?.id}:${from}`,
      endKey: `${line?.id}:${to}`,
      characterId,
      label: 'Angry, to the Duke',
      note: '',
      makePrimary: false,
      alignmentRecordId: 'record-1',
    };
  };

  it('the mock keeps a sample as the storage setting says, and marking its stretch again under another setting adds what it lacked', async () => {
    const api = createMockApi();
    const request = await requestFor(api, 'hatter');
    await api.saveSettings('VoiceSamples', 'project', { storage: 'daw' });
    const first = await api.voiceSampleMark(request);
    expectMatches(voiceSampleAnswerSchema, first, 'mock voice sample mark (daw)');
    if (first.status !== 'saved') throw new Error(`refused: ${first.message}`);
    expect(first.sample).toMatchObject({ storage: 'daw', daw: { state: 'ok' } });

    await api.saveSettings('VoiceSamples', 'project', { storage: 'project' });
    const again = await api.voiceSampleMark(request);
    expectMatches(voiceSampleAnswerSchema, again, 'mock voice sample mark (upgraded)');
    if (again.status !== 'saved') throw new Error(`refused: ${again.message}`);
    expect(again.sample.id).toBe(first.sample.id);
    expect(again.sample).toMatchObject({ storage: 'both', daw: { state: 'ok' } });

    // Already kept in both: another storage changes nothing and makes no second sample.
    await api.saveSettings('VoiceSamples', 'project', { storage: 'daw' });
    const third = await api.voiceSampleMark(request);
    if (third.status !== 'saved') throw new Error(`refused: ${third.message}`);
    expect(third.sample).toMatchObject({ id: first.sample.id, storage: 'both' });
    expect((await api.voiceSamplesList()).samples).toHaveLength(1);
  });

  it('the mock answers every binding through its schema, and sorts primary first then newest', async () => {
    const api = createMockApi();
    const seen: number[] = [];
    const stop = api.subscribeVoiceSamples((event) => seen.push(parseWire(voiceSamplesChangedSchema, event, ctx('mock voice_samples_changed')).revision));
    const empty = await api.voiceSamplesList();
    expectMatches(voiceSamplesSchema, empty, 'mock voice samples (empty)');
    expect(empty.samples).toEqual([]);

    const first = await api.voiceSampleMark(await requestFor(api, 'hatter'));
    expectMatches(voiceSampleAnswerSchema, first, 'mock voice sample mark');
    if (first.status !== 'saved') throw new Error(`refused: ${first.message}`);
    // 2 s asked and 150 ms of handle each side.
    expect(first.sample).toMatchObject({ primary: true, durationMs: 2300, clipState: 'ok', source: { state: 'ok' } });
    const second = await api.voiceSampleMark({ ...(await requestFor(api, 'hatter')), sourceStart: 20, sourceEnd: 22 });
    if (second.status !== 'saved') throw new Error(`refused: ${second.message}`);
    expect(second.sample.primary).toBe(false);
    const moved = await api.voiceSampleSetPrimary(second.sample.id);
    expectMatches(voiceSamplesSchema, moved, 'mock voice sample primary');
    expect(moved.samples.map((sample) => [sample.id, sample.primary])).toEqual([
      [second.sample.id, true],
      [first.sample.id, false],
    ]);
    const updated = await api.voiceSampleUpdate(first.sample.id, { characterId: 'hatter', label: '  Whispered ', note: 'Late.\r\nVery late.' });
    expectMatches(voiceSampleAnswerSchema, updated, 'mock voice sample update');
    expect(updated).toMatchObject({ status: 'saved', sample: { label: 'Whispered', note: 'Late.\nVery late.' } });

    const removed = await api.voiceSampleRemove(second.sample.id);
    expectMatches(voiceSamplesRemovedSchema, removed, 'mock voice sample remove');
    expect(removed).toEqual({ removed: 1, bytes: second.sample.bytes });
    // The primary went, so the character's remaining sample is promoted.
    expect((await api.voiceSamplesList()).samples.map((sample) => [sample.id, sample.primary])).toEqual([[first.sample.id, true]]);
    expect(await api.voiceSampleRemove(second.sample.id)).toEqual({ removed: 0, bytes: 0 });
    const all = await api.voiceSamplesRemoveAll();
    expectMatches(voiceSamplesRemovedSchema, all, 'mock voice samples remove all');
    expect(all.removed).toBe(1);
    expect(await api.voiceSamplesRemoveAll()).toEqual({ removed: 0, bytes: 0 });
    // One event for each change, and none for a read or a remove of nothing.
    expect(seen).toEqual([1, 2, 3, 4, 5, 6]);
    stop();
    await api.voiceSampleMark(await requestFor(api, 'hatter'));
    expect(seen).toHaveLength(6);
  });

  it("the mock refuses what the host refuses, with the host's sentences", async () => {
    const api = createMockApi();
    const refused = async (request: VoiceSampleMarkRequest) => {
      const answer = await api.voiceSampleMark(request);
      expectMatches(voiceSampleAnswerSchema, answer, 'mock refused mark');
      return answer;
    };
    const base = await requestFor(api, 'hatter');
    expect(await refused({ ...base, alignmentRecordId: '' })).toMatchObject({ status: 'refused', reason: 'stale_alignment' });
    expect(await refused({ ...base, startKey: 'no-such-line:0', endKey: 'no-such-line:1' })).toMatchObject({ status: 'refused', reason: 'stale_alignment' });
    expect(await refused({ ...base, chapterId: 'no-such-chapter' })).toMatchObject({ status: 'refused', reason: 'stale_alignment' });
    expect(await refused({ ...base, sourceEnd: 41 })).toMatchObject({ status: 'refused', reason: 'too_long', message: 'A sample is at most 30 seconds.' });
    expect(await refused({ ...base, sourceStart: 10, sourceEnd: 10.1 })).toMatchObject({ status: 'refused', reason: 'too_short' });
    // Exactly 30 s with the handles is the longest allowed.
    expect(await refused({ ...base, sourceStart: 10, sourceEnd: 39.7 })).toMatchObject({ status: 'saved', sample: { durationMs: 30000 } });
    expect(await api.voiceSamplesList()).toMatchObject({ totals: { count: 1 } });

    for (const [name, change] of Object.entries({
      'no chapter': { chapterId: '' },
      'no item': { itemGuid: ' ' },
      'no character': { characterId: '' },
      'a range that ends first': { sourceEnd: 5 },
      'a negative start': { sourceStart: -1 },
      'a label over the limit': { label: 'a'.repeat(61) },
      'a note over the limit': { note: 'a'.repeat(501) },
      'a label with a break': { label: 'one\ntwo' },
      'a bell in the note': { note: 'ding\u0007' },
      'words backwards': { startKey: base.endKey, endKey: base.startKey },
    })) {
      await expect(api.voiceSampleMark({ ...base, ...change }), name).rejects.toThrow();
    }
  });

  it('the mock keeps one sample for one stretch, twenty a character and a primary for each character', async () => {
    const api = createMockApi();
    const base = await requestFor(api, 'hatter');
    const once = await api.voiceSampleMark(base);
    const again = await api.voiceSampleMark(base);
    if (once.status !== 'saved' || again.status !== 'saved') throw new Error('refused');
    expect(again.sample.id).toBe(once.sample.id);
    for (let i = 1; i < 20; i += 1) {
      const answer = await api.voiceSampleMark({ ...base, sourceStart: 20 + i * 3, sourceEnd: 22 + i * 3 });
      expect(answer.status).toBe('saved');
    }
    expect(await api.voiceSampleMark({ ...base, sourceStart: 200, sourceEnd: 202 })).toMatchObject({ status: 'refused', reason: 'character_limit' });
    // Another character is not held back, and its first sample is its primary.
    const queen = await api.voiceSampleMark({ ...base, characterId: 'queen' });
    expect(queen).toMatchObject({ status: 'saved', sample: { primary: true } });
    if (queen.status !== 'saved') return;
    // Moving into a character who has twenty is refused; a sample that is gone is refused too.
    expect(await api.voiceSampleUpdate(queen.sample.id, { characterId: 'hatter', label: '', note: '' })).toMatchObject({
      status: 'refused',
      reason: 'character_limit',
    });
    expect(await api.voiceSampleUpdate('gone', { characterId: 'hatter', label: '', note: '' })).toMatchObject({ status: 'refused', reason: 'not_found' });
    await expect(api.voiceSampleSetPrimary('gone')).rejects.toThrow('no longer there');
    const primaries = (await api.voiceSamplesList()).samples.filter((sample) => sample.primary).map((sample) => sample.characterId);
    expect(primaries.sort()).toEqual(['hatter', 'queen']);
  });

  it('the mock reads each sample against the manuscript as it is now and never sends a path or a GUID', async () => {
    const api = createMockApi();
    const base = await requestFor(api, 'hatter');
    await api.voiceSampleMark(base);
    const [sample] = (await api.voiceSamplesList()).samples;
    expect(JSON.stringify(sample)).not.toMatch(/\{ITEM\}|\{TAKE\}|sourceFile|itemGuid|takeGuid/);
    expect(sample?.source).toMatchObject({ state: 'ok', chapterTitle: expect.any(String) });
  });

  it('the seeded mock lists (?mockVoiceSamples=) pass the schema, with a clip and a passage in each damaged state, and send no path or GUID', async () => {
    const bible = await createMockApi({}, { voiceSamples: 'bible' }).voiceSamplesList();
    expectMatches(voiceSamplesSchema, bible, 'mock voice samples (bible seed)');
    expect(bible.samples.map((sample) => sample.clipState)).toContain('missing');
    expect(bible.samples.map((sample) => sample.source.state)).toContain('text_changed');
    expect(JSON.stringify(bible)).not.toMatch(/\{5EED|sourceFile|itemGuid|takeGuid/);
    const full = await createMockApi({}, { voiceSamples: 'full' }).voiceSamplesList();
    expectMatches(voiceSamplesSchema, full, 'mock voice samples (full seed)');
    expect(full.samples).toHaveLength(full.limits.perCharacter);
    expect(full.samples.filter((sample) => sample.primary)).toHaveLength(1);
  });

  it('the schemas read the host goldens and refuse what the host never sends', () => {
    const list = parseWire(voiceSamplesSchema, readGolden('voice-samples-list.json'), ctx('voice samples list'));
    expect(list.samples.map((sample) => [sample.characterId, sample.primary])).toEqual([
      ['entity-ab12cd34ef56', true],
      ['entity-ab12cd34ef56', false],
      ['narration', true],
    ]);
    expect(list.limits).toEqual({ minSeconds: 0.5, maxSeconds: 30, perCharacter: 20, projectBytes: 209715200, labelUnits: 60, noteUnits: 500 });
    const [sample] = list.samples;
    expect(sample).toBeDefined();
    if (!sample) return;
    expect(voiceSamplesSchema.safeParse({ ...list, samples: [{ ...sample, sourceFile: 'C:/audio/take.wav' }] }).success).toBe(false);
    expect(voiceSamplesSchema.safeParse({ ...list, samples: [{ ...sample, source: { ...sample.source, itemGuid: '{ITEM}' } }] }).success).toBe(false);
    expect(voiceSamplesSchema.safeParse({ ...list, samples: [{ ...sample, clipState: 'gone' }] }).success).toBe(false);
    expect(voiceSamplesSchema.safeParse({ ...list, samples: [{ ...sample, source: { ...sample.source, state: 'moved' } }] }).success).toBe(false);
    expect(voiceSamplesSchema.safeParse({ ...list, samples: [{ ...sample, label: 'a'.repeat(61) }] }).success).toBe(false);
    expect(voiceSamplesSchema.safeParse({ ...list, samples: [{ ...sample, durationMs: 0 }] }).success).toBe(false);
    const refused = parseWire(voiceSampleAnswerSchema, readGolden('voice-sample-mark-refused.json'), ctx('voice sample refused'));
    expect(refused).toMatchObject({ status: 'refused', reason: 'stale_alignment' });
    // The page refuses some reasons before it asks and says the host's words for the rest: the two tables are one table.
    expect(VOICE_SAMPLE_SENTENCES).toEqual(readGolden('voice-sample-refusal-sentences.json'));
    expect(voiceSampleAnswerSchema.safeParse({ status: 'refused', reason: 'because', message: 'no' }).success).toBe(false);
    expect(voiceSampleAnswerSchema.safeParse({ status: 'refused', reason: 'too_long', message: '' }).success).toBe(false);
    expect(voiceSampleAnswerSchema.safeParse({ status: 'saved' }).success).toBe(false);
    expect(voiceSamplesRemovedSchema.safeParse({ removed: -1, bytes: 0 }).success).toBe(false);
    expect(voiceSamplesChangedSchema.safeParse({ revision: 0 }).success).toBe(false);
  });
});

// The Booth's passage map (docs/architecture/manuscript-teleprompter.md#the-passage-map): the mock answers through the same
// schema as the host's goldens, refuses what the host refuses, and the schema refuses what the host never sends.
describe('the passage map bindings', () => {
  const runOn = (pid: string, words: number) => [
    { pid, word: 0, sec: 0, kind: 'start' as const },
    { pid, word: 1, sec: 2.5, kind: 'roll' as const, prev: { pid, word: 2 } },
    { pid, word: words, sec: 6, kind: 'stop' as const, prev: { pid, word: words } },
  ];

  it('the mock answers PassageMapRecordRun and PassageMapList through their schema, recordings in order', async () => {
    const api = createMockApi();
    const [chapter] = await ownChapters(api);
    const line = (await api.manuscriptParagraphs(chapter?.id ?? ''))[1];
    const words = (line?.text.match(/\S+/g) ?? []).length;
    expectMatches(passageMapSchema, await api.passageMapList(chapter?.id ?? ''), 'mock passage map list (empty)');
    const first = await api.passageMapRecordRun(chapter?.id ?? '', runOn(line?.id ?? '', words));
    expectMatches(passageMapSchema, first, 'mock passage map record');
    expect(first.map((mark) => mark.kind)).toEqual(['start', 'roll', 'stop']);
    expect(first.every((mark) => mark.itemGuid !== '' && mark.takeGuid === mark.itemGuid && !mark.stale)).toBe(true);
    const second = await api.passageMapRecordRun(chapter?.id ?? '', runOn(line?.id ?? '', words));
    const listed = await api.passageMapList(chapter?.id ?? '');
    expectMatches(passageMapSchema, listed, 'mock passage map list');
    expect(listed.map((mark) => mark.run)).toEqual([...first, ...second].map((mark) => mark.run));
    expect(new Set(listed.map((mark) => mark.run)).size).toBe(2);
  });

  it('the mock refuses what the host refuses, and keeps nothing of a refused run', async () => {
    const api = createMockApi();
    const [chapter, other] = await ownChapters(api);
    const line = (await api.manuscriptParagraphs(chapter?.id ?? ''))[1];
    const otherLine = (await api.manuscriptParagraphs(other?.id ?? ''))[0];
    const words = (line?.text.match(/\S+/g) ?? []).length;
    const id = chapter?.id ?? '';
    const pid = line?.id ?? '';
    const run = () => runOn(pid, words);
    await expect(api.passageMapRecordRun('no-such-chapter', run())).rejects.toThrow('not in the manuscript');
    await expect(api.passageMapRecordRun(id, runOn(otherLine?.id ?? '', 0))).rejects.toThrow('not in this chapter');
    await expect(api.passageMapRecordRun(id, runOn(pid, words + 1))).rejects.toThrow('not in the paragraph');
    await expect(
      api.passageMapRecordRun(
        id,
        run().map((mark, i) => (i === 1 ? { ...mark, sec: -1 } : mark)),
      ),
    ).rejects.toThrow('seconds');
    await expect(
      api.passageMapRecordRun(
        id,
        run().map((mark, i) => (i === 1 ? { ...mark, sec: Number.NaN } : mark)),
      ),
    ).rejects.toThrow('seconds');
    await expect(
      api.passageMapRecordRun(
        id,
        run().map((mark, i) => (i === 1 ? { ...mark, sec: 9 } : mark)),
      ),
    ).rejects.toThrow('time order');
    await expect(
      api.passageMapRecordRun(
        id,
        run().map((mark, i) => (i === 2 ? { pid, word: 0, sec: 6, kind: 'stop' as const } : mark)),
      ),
    ).rejects.toThrow('where the take before');
    await expect(api.passageMapRecordRun(id, run().slice(1))).rejects.toThrow('begins with a start');
    await expect(api.passageMapRecordRun(id, run().slice(0, 1))).rejects.toThrow('a start and a stop');
    await expect(api.passageMapRecordRun('c'.repeat(65), run())).rejects.toThrow('chapter id');
    await expect(api.passageMapRecordRun(id, runOn('p\u0007', 0))).rejects.toThrow('paragraph id');
    expect(await api.passageMapList(id)).toEqual([]);
  });

  it('the schema reads the goldens, a stale mark among them, and refuses a negative word, an unknown kind or key', () => {
    const listed = parseWire(passageMapSchema, readGolden('passagemap-list.json'), ctx('passage map list'));
    expect(listed.map((mark) => mark.staleReason ?? null)).toEqual(['paragraph_missing', 'paragraph_missing', null]);
    const [mark] = parseWire(passageMapSchema, readGolden('passagemap-record.json'), ctx('passage map record'));
    expect(passageMarkSchema.safeParse(mark).success).toBe(true);
    expect(passageMarkSchema.safeParse({ ...mark, word: -1 }).success).toBe(false);
    expect(passageMarkSchema.safeParse({ ...mark, word: 1.5 }).success).toBe(false);
    expect(passageMarkSchema.safeParse({ ...mark, kind: 'pause' }).success).toBe(false);
    expect(passageMarkSchema.safeParse({ ...mark, path: '/etc/passwd' }).success).toBe(false);
    expect(passageMarkSchema.safeParse({ ...mark, staleReason: 'moved' }).success).toBe(false);
    expect(passageMarkSchema.safeParse({ ...mark, prev: { pid: 'p', word: 0, extra: 1 } }).success).toBe(false);
  });
});

// The narrator's accepted words: the mock answers through the same schemas as the host's goldens, refuses what the
// host refuses, and the schemas refuse what the host never sends.
describe('the accepted words bindings', () => {
  const firstWords = async () => {
    const api = createMockApi();
    const [chapter, other] = await ownChapters(api);
    const lines = await api.manuscriptParagraphs(chapter?.id ?? '');
    const line = lines.find((paragraph) => paragraph.text.split(/\s+/).filter(Boolean).length >= 3);
    return { api, chapterId: chapter?.id ?? '', otherId: other?.id ?? '', line: line ?? { id: '', text: '', index: 0 } };
  };

  it('the mock answers EditingAcceptedList, Accept and Unaccept through their schemas, in reading order', async () => {
    const { api, chapterId, line } = await firstWords();
    expectMatches(acceptedWordsSchema, await api.editingAcceptedList(chapterId), 'mock accepted list (empty)');
    const accepted = await api.editingAccept(chapterId, [`${line.id}:2`, `${line.id}:0`], []);
    expectMatches(acceptedWordsChangeSchema, accepted, 'mock accept');
    expect(accepted.changed).toEqual([`${line.id}:2`, `${line.id}:0`]);
    expect(accepted.words.map((word) => word.key)).toEqual([`${line.id}:0`, `${line.id}:2`]);
    expect(accepted.words[0]).toMatchObject({ text: line.text.split(/\s+/).filter(Boolean)[0], paragraph: line.index, stale: false });
    expect((await api.editingAccept(chapterId, [`${line.id}:0`], [])).changed).toEqual([]);
    const listed = await api.editingAcceptedList(chapterId);
    expectMatches(acceptedWordsSchema, listed, 'mock accepted list');
    expect(listed.words).toHaveLength(2);
    const removed = await api.editingUnaccept(chapterId, [`${line.id}:0`, `${line.id}:1`]);
    expectMatches(acceptedWordsChangeSchema, removed, 'mock unaccept');
    expect(removed.changed).toEqual([`${line.id}:0`]);
    expect(removed.words.map((word) => word.key)).toEqual([`${line.id}:2`]);
  });

  it('the mock refuses what the host refuses and saves nothing', async () => {
    const { api, chapterId, otherId, line } = await firstWords();
    const count = line.text.split(/\s+/).filter(Boolean).length;
    await expect(api.editingAccept('no-such-chapter', [`${line.id}:0`], [])).rejects.toThrow('not in the manuscript');
    await expect(api.editingAccept(otherId, [`${line.id}:0`], [])).rejects.toThrow('not in this chapter');
    await expect(api.editingAccept(chapterId, [`${line.id}:0`, `${line.id}:${count}`], [])).rejects.toThrow('past the end of its line');
    await expect(api.editingAccept(chapterId, [`${line.id}:-1`], [])).rejects.toThrow('not a word of the script');
    await expect(api.editingAccept(chapterId, [`${line.id}:01`], [])).rejects.toThrow('not a word of the script');
    await expect(api.editingAccept(chapterId, ['../../etc/passwd:0'], [])).rejects.toThrow('not in this chapter');
    await expect(api.editingAccept(chapterId, [], [])).rejects.toThrow('choose a word');
    expect((await api.editingAcceptedList(chapterId)).words).toEqual([]);
  });

  it('the schemas read stale words and refuse a negative ordinal, an unknown key or a stale reason the host never sends', () => {
    const list = parseWire(acceptedWordsSchema, readGolden('edit-accepted-list.json'), ctx('accepted list'));
    expect(list.words.filter((word) => word.stale).map((word) => word.staleReason)).toEqual(['text_changed', 'word_missing']);
    const empty = parseWire(acceptedWordsSchema, readGolden('edit-accepted-list-empty.json'), ctx('accepted list empty'));
    expect(empty.words).toEqual([]);
    const change = parseWire(acceptedWordsChangeSchema, readGolden('edit-accepted-accept.json'), ctx('accept'));
    expect(change.changed).toEqual(['p-000001:4', 'p-000001:5']);
    expect(parseWire(acceptedWordsChangeSchema, readGolden('edit-accepted-unaccept.json'), ctx('unaccept')).changed).toEqual(['p-000002:1', 'p-000002:3']);
    const word = change.words[0];
    expect(acceptedWordSchema.safeParse({ ...word, ordinal: -1 }).success).toBe(false);
    expect(acceptedWordSchema.safeParse({ ...word, ordinal: 1.5 }).success).toBe(false);
    expect(acceptedWordSchema.safeParse({ ...word, path: '/etc/passwd' }).success).toBe(false);
    expect(acceptedWordSchema.safeParse({ ...word, key: '../x' }).success).toBe(false);
    expect(acceptedWordSchema.safeParse({ ...word, staleReason: 'moved' }).success).toBe(false);
    expect(acceptedWordsChangeSchema.safeParse({ ...change, extra: true }).success).toBe(false);
  });
});

// The narrator's cuts: the mock answers through the same schemas as the host's goldens, refuses what the host
// refuses, and the schemas refuse what the host never sends.
describe('the cuts bindings', () => {
  const firstLine = async () => {
    const api = createMockApi();
    const [chapter, other] = await ownChapters(api);
    const lines = await api.manuscriptParagraphs(chapter?.id ?? '');
    const line = lines.find((paragraph) => paragraph.text.split(/\s+/).filter(Boolean).length >= 3);
    return { api, chapterId: chapter?.id ?? '', otherId: other?.id ?? '', line: line ?? { id: '', text: '', index: 0 } };
  };
  const request = (pid: string, a: number, b: number): EditCutRequest => ({
    pid,
    takeId: 't-1',
    keys: [`${pid}:1`, `${pid}:0`],
    text: 'two words',
    a,
    b,
    off0: 0,
    off1: b - a,
    mode: 'close',
    fadeMs: 12,
    daw: 'reaper',
    guid: '{CUT}',
    undoSteps: 1,
  });

  it('the mock answers EditingCutsList, Record and Remove through their schemas, in time order', async () => {
    const { api, chapterId, line } = await firstLine();
    expectMatches(editCutsSchema, await api.editingCutsList(chapterId), 'mock cuts list (empty)');
    expectMatches(editCutsChangeSchema, await api.editingCutRecord(chapterId, { ...request(line.id, 20, 21), keys: [`${line.id}:2`] }), 'mock record');
    expectMatches(editCutsSchema, await api.editingCutCheck(chapterId, request(line.id, 12, 13.5)), 'mock check');
    const recorded = await api.editingCutRecord(chapterId, request(line.id, 12, 13.5));
    expectMatches(editCutsChangeSchema, recorded, 'mock record');
    expect(recorded.changed).toEqual(['cut2']);
    expect(recorded.cuts.map((cut) => cut.id)).toEqual(['cut2', 'cut1']);
    expect(recorded.cuts[0]).toMatchObject({
      keys: [`${line.id}:0`, `${line.id}:1`],
      words: line.text.split(/\s+/).filter(Boolean).slice(0, 2),
      a: 12,
      stale: false,
    });
    const removed = await api.editingCutRemove(chapterId, 'cut2');
    expectMatches(editCutsChangeSchema, removed, 'mock remove');
    expect(removed.changed).toEqual(['cut2']);
    expect((await api.editingCutRemove(chapterId, 'cut2')).changed).toEqual([]);
  });

  it('the mock refuses what the host refuses and saves nothing', async () => {
    const { api, chapterId, otherId, line } = await firstLine();
    const good = request(line.id, 12, 13);
    await expect(api.editingCutRecord('no-such-chapter', good)).rejects.toThrow('not in the manuscript');
    await expect(api.editingCutRecord(otherId, good)).rejects.toThrow('not in this chapter');
    await expect(api.editingCutRecord(chapterId, { ...good, keys: ['../../etc/passwd:0'] })).rejects.toThrow('all be in its paragraph');
    await expect(api.editingCutRecord(chapterId, { ...good, b: 12 })).rejects.toThrow('end after it starts');
    await expect(api.editingCutRecord(chapterId, { ...good, a: -1 })).rejects.toThrow('seconds from the start');
    await expect(api.editingCutRecord(chapterId, { ...good, mode: 'erase' as 'close' })).rejects.toThrow('closes the gap or leaves it');
    await expect(api.editingCutRecord(chapterId, { ...good, fadeMs: 13 })).rejects.toThrow('crossfade');
    await expect(api.editingCutRecord(chapterId, { ...good, guid: '' })).rejects.toThrow('after the DAW made it');
    expect((await api.editingCutsList(chapterId)).cuts).toEqual([]);
    await api.editingCutRecord(chapterId, good);
    await expect(api.editingCutRecord(chapterId, { ...good, a: 12.5, b: 14 })).rejects.toThrow('overlaps a cut made earlier');
  });

  it('the schemas read the goldens and refuse a negative time, an unknown key or a fade the host never sends', () => {
    const list = parseWire(editCutsSchema, readGolden('edit-cuts-list.json'), ctx('cuts list'));
    expect(list.cuts.map((cut) => [cut.id, cut.stale, cut.staleReason])).toEqual([
      ['cut2', false, undefined],
      ['cut1', true, 'text_changed'],
    ]);
    const change = parseWire(editCutsChangeSchema, readGolden('edit-cuts-record.json'), ctx('cut record'));
    expect(change.changed).toEqual(['cut2']);
    expect(parseWire(editCutsChangeSchema, readGolden('edit-cuts-remove.json'), ctx('cut remove')).changed).toEqual(['cut2']);
    const cut = change.cuts[0];
    expect(editCutSchema.safeParse({ ...cut, a: -1 }).success).toBe(false);
    expect(editCutSchema.safeParse({ ...cut, b: cut.a }).success).toBe(false);
    expect(editCutSchema.safeParse({ ...cut, fadeMs: 13 }).success).toBe(false);
    expect(editCutSchema.safeParse({ ...cut, path: '/etc/passwd' }).success).toBe(false);
    expect(editCutSchema.safeParse({ ...cut, words: ['one'] }).success).toBe(false);
    expect(editCutsChangeSchema.safeParse({ ...change, extra: true }).success).toBe(false);
  });

  it('a cut of words said and not in the script answers their keys and texts: the golden parses', () => {
    const said = parseWire(editCutsChangeSchema, readGolden('edit-cuts-record-said.json'), ctx('said cut record'));
    expect(said.cuts.find((c) => c.id === said.changed[0])).toMatchObject({ keys: ['p-000001:x0', 'p-000001:x1'], words: ['the', 'the'], stale: false });
  });

  it('a wordless cut (a gap Clean up shortened) has no paragraph or words: the golden parses, and the mock records it as the host does', async () => {
    const wordless = parseWire(editCutsChangeSchema, readGolden('edit-cuts-record-wordless.json'), ctx('wordless cut record'));
    expect(wordless.changed).toEqual(['cut2']);
    const gap = wordless.cuts[1];
    expect(gap).toMatchObject({ pid: '', keys: [], words: [], paragraph: null, stale: false, mode: 'close', fadeMs: 6 });
    expect(editCutSchema.safeParse({ ...gap, pid: 'p-000001' }).success).toBe(false);
    expect(editCutSchema.safeParse({ ...gap, keys: ['p-000001:0'], words: ['One'] }).success).toBe(false);

    const { api, chapterId, line } = await firstLine();
    const request = {
      pid: '',
      keys: [],
      text: 'A gap of 1.5 s',
      a: 30,
      b: 31.5,
      off0: 30,
      off1: 31.5,
      mode: 'close' as const,
      fadeMs: 6,
      daw: 'REAPER',
      guid: 'g',
      undoSteps: 1,
    };
    const recorded = await api.editingCutRecord(chapterId, request);
    expectMatches(editCutsChangeSchema, recorded, 'mock wordless record');
    expect(recorded.cuts[0]).toMatchObject({ pid: '', keys: [], words: [], paragraph: null, stale: false });
    await expect(api.editingCutRecord(chapterId, { ...request, a: 31, b: 32 })).rejects.toThrow('overlaps a cut made earlier');
    await expect(api.editingCutRecord(chapterId, { ...request, a: 40, b: 41, pid: line.id })).rejects.toThrow('choose a word first');
    await expect(api.editingCutRecord(chapterId, { ...request, a: 40, b: 41, keys: [`${line.id}:0`] })).rejects.toThrow('not in this chapter');
  });
});

// The Script page's marks: the mock answers through the same schemas as the host's goldens, refuses what the host refuses, and
// the schemas refuse what the host never sends.
describe('the marks bindings', () => {
  const firstLine = async () => {
    const api = createMockApi();
    const [chapter, other] = await ownChapters(api);
    const lines = await api.manuscriptParagraphs(chapter?.id ?? '');
    const line = lines.find((paragraph) => paragraph.text.length >= 12) ?? { id: '', text: '', index: 0 };
    return { api, chapterId: chapter?.id ?? '', otherId: other?.id ?? '', line };
  };

  it('the mock answers MarksList, Add, Remove and SaveTypes through their schemas, in reading order', async () => {
    const { api, chapterId, line } = await firstLine();
    const empty = await api.marksList();
    expectMatches(marksSchema, empty, 'mock marks list (empty)');
    expect(empty.types.map((type) => type.key)).toEqual(['stress', 'breath', 'pace', 'emo', 'note', 'ask']);
    expect(await api.marksTypesChanged()).toBe(false);
    expect(marksTypesChangedSchema.parse(readGolden('marks-types-changed-default.json'))).toBe(false);
    const later = await api.marksAdd(chapterId, line.id, 6, 10, 'stress', '');
    const question = await api.marksAdd(chapterId, line.id, 0, 4, 'ask', '  Is this right?  ');
    expectMatches(markSchema, question, 'mock marks add');
    expect(question).toMatchObject({ quote: line.text.slice(0, 4), text: 'Is this right?', status: 'open', thread: [], stale: false, paragraph: line.index });
    const listed = await api.marksList();
    expectMatches(marksSchema, listed, 'mock marks list');
    expect(listed.marks.map((mark) => mark.id)).toEqual([question.id, later.id]);
    const removed = await api.marksRemove(question.id);
    expectMatches(marksSchema, removed, 'mock marks remove');
    expect(removed.marks.map((mark) => mark.id)).toEqual([later.id]);
    const withoutStress = removed.types.filter((type) => type.key !== 'stress');
    await expect(api.marksSaveTypes(withoutStress, false)).rejects.toThrow('1 mark uses');
    const saved = await api.marksSaveTypes([...withoutStress, { key: '', name: 'Accent', colour: 'info', style: 'box', asks: false }], true);
    expectMatches(marksSchema, saved, 'mock marks types');
    expect(saved.marks).toEqual([]);
    expect(saved.types.at(-1)?.key).not.toBe('');
    expect(await api.marksTypesChanged()).toBe(true);
    expect(marksTypesChangedSchema.parse(readGolden('marks-types-changed.json'))).toBe(true);
  });

  it('the mock refuses what the host refuses and saves nothing', async () => {
    const { api, chapterId, otherId, line } = await firstLine();
    await expect(api.marksAdd('no-such-chapter', line.id, 0, 3, 'stress', '')).rejects.toThrow('not in the manuscript');
    await expect(api.marksAdd(otherId, line.id, 0, 3, 'stress', '')).rejects.toThrow('not in this chapter');
    await expect(api.marksAdd(chapterId, line.id, 3, 3, 'stress', '')).rejects.toThrow('choose some words');
    await expect(api.marksAdd(chapterId, line.id, 0, line.text.length + 1, 'stress', '')).rejects.toThrow('not in the line');
    await expect(api.marksAdd(chapterId, line.id, 0, 3, 'ask', ' ')).rejects.toThrow('write the question');
    await expect(api.marksAdd(chapterId, line.id, 0, 3, 'nope', '')).rejects.toThrow('no longer there');
    await expect(api.marksAdd(chapterId, line.id, 0, 3, 'note', 'bell\u0007')).rejects.toThrow('only text');
    await expect(api.marksAdd(chapterId, line.id, 0, 3, 'note', 'x'.repeat(2001))).rejects.toThrow('at most 2000');
    await expect(api.marksSaveTypes([], true)).rejects.toThrow('at least one');
    expect((await api.marksList()).marks).toEqual([]);
  });

  it('the schemas read stale marks and refuse an unknown colour, style, key or stale reason', () => {
    const list = parseWire(marksSchema, readGolden('marks-list.json'), ctx('marks list'));
    expect(list.marks.map((mark) => mark.staleReason ?? null)).toEqual([null, 'text_changed', 'paragraph_missing']);
    const added = parseWire(markSchema, readGolden('marks-add.json'), ctx('marks add'));
    expect(added).toMatchObject({ status: 'open', thread: [] });
    expect(parseWire(marksSchema, readGolden('marks-remove.json'), ctx('marks remove')).marks).toHaveLength(2);
    expect(parseWire(marksSchema, readGolden('marks-types.json'), ctx('marks types')).types.at(-1)?.key).toBe('accent');
    expect(parseWire(marksSchema, readGolden('marks-restore-type.json'), ctx('marks restore type')).types).toHaveLength(6);
    const type = list.types[0];
    expect(markTypeSchema.safeParse({ ...type, colour: 'pink' }).success).toBe(false);
    expect(markTypeSchema.safeParse({ ...type, style: 'zigzag' }).success).toBe(false);
    expect(markTypeSchema.safeParse({ ...type, key: '../x' }).success).toBe(false);
    expect(markTypeSchema.safeParse({ ...type, extra: true }).success).toBe(false);
    expect(markSchema.safeParse({ ...added, path: '/etc/passwd' }).success).toBe(false);
    expect(markSchema.safeParse({ ...added, staleReason: 'moved' }).success).toBe(false);
    expect(markSchema.safeParse({ ...added, start: 9, end: 2 }).success).toBe(false);
    expect(markSchema.safeParse({ ...added, status: 'closed' }).success).toBe(false);
    expect(marksSchema.safeParse({ ...list, types: [] }).success).toBe(false);
  });

  it('the thread goldens parse, and the schemas refuse an unknown author, an empty message or an unknown key', () => {
    const threaded = parseWire(markSchema, readGolden('marks-thread.json'), ctx('marks thread'));
    expect(threaded.thread.map((message) => message.who)).toEqual(['author', 'proofer']);
    const deleted = parseWire(markThreadDeletedSchema, readGolden('marks-thread-deleted.json'), ctx('marks thread deleted'));
    expect(deleted.mark.thread).toHaveLength(1);
    expect(deleted.message.who).toBe('proofer');
    const message = threaded.thread[0];
    expect(threadMessageSchema.safeParse(message).success).toBe(true);
    expect(threadMessageSchema.safeParse({ ...message, who: 'editor' }).success).toBe(false);
    expect(threadMessageSchema.safeParse({ ...message, text: '' }).success).toBe(false);
    expect(threadMessageSchema.safeParse({ ...message, text: 'x'.repeat(2001) }).success).toBe(false);
    expect(threadMessageSchema.safeParse({ ...message, html: '<b>' }).success).toBe(false);
    expect(markSchema.safeParse({ ...threaded, thread: [{ ...message, who: 'narrator' }] }).success).toBe(false);
    expect(markThreadDeletedSchema.safeParse({ ...deleted, index: 1 }).success).toBe(false);
  });

  it('the mock keeps a thread: reply, edit, delete and restore, resolve and reopen, through the schemas', async () => {
    const { api, chapterId, line } = await firstLine();
    const question = await api.marksAdd(chapterId, line.id, 0, 4, 'ask', 'Is this right?');
    await api.marksReply(question.id, 'author', ' Yes. ');
    const replied = await api.marksReply(question.id, 'proofer', 'Clipped at 2:14.');
    expectMatches(markSchema, replied, 'mock marks reply');
    expect(replied.thread.map((message) => [message.who, message.text])).toEqual([
      ['author', 'Yes.'],
      ['proofer', 'Clipped at 2:14.'],
    ]);
    expect(replied.thread[0]?.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    const edited = await api.marksEditMessage(question.id, 0, 'Yes, the live ones.');
    expectMatches(markSchema, edited, 'mock marks edit message');
    expect(edited.thread.map((message) => message.text)).toEqual(['Yes, the live ones.', 'Clipped at 2:14.']);
    const deleted = await api.marksDeleteMessage(question.id, 0);
    expectMatches(markThreadDeletedSchema, deleted, 'mock marks delete message');
    expect(deleted.message.text).toBe('Yes, the live ones.');
    expect(deleted.mark.thread).toHaveLength(1);
    const restored = await api.marksRestoreMessage(question.id, 0, deleted.message);
    expectMatches(markSchema, restored, 'mock marks restore message');
    expect(restored.thread).toEqual(edited.thread);
    expect((await api.marksSetStatus(question.id, 'resolved')).status).toBe('resolved');
    expect((await api.marksSetStatus(question.id, 'open')).status).toBe('open');
  });

  it('the mock changes a mark in place and puts a deleted one back whole, through the schema', async () => {
    const { api, chapterId, line } = await firstLine();
    const mark = await api.marksAdd(chapterId, line.id, 0, 4, 'stress', '');
    const replied = await api.marksReply(mark.id, 'you', 'Hard.');
    const asked = await api.marksChange(mark.id, 'ask', 'Is this right?');
    expectMatches(markSchema, asked, 'mock marks change');
    expect([asked.id, asked.status, asked.thread]).toEqual([mark.id, 'open', replied.thread]);
    await expect(api.marksChange(mark.id, 'ask', ' ')).rejects.toThrow('write the question first');
    await expect(api.marksChange(mark.id, 'nope', '')).rejects.toThrow('that kind of mark');
    await api.marksRemove(mark.id);
    const back = await api.marksRestore(asked);
    expectMatches(markSchema, back, 'mock marks restore');
    expect(back).toEqual(asked);
    await expect(api.marksRestore(asked)).rejects.toThrow('already there');
  });

  it('the mock refuses in a thread what the host refuses and changes nothing', async () => {
    const { api, chapterId, line } = await firstLine();
    const question = await api.marksAdd(chapterId, line.id, 0, 4, 'ask', 'Is this right?');
    const stress = await api.marksAdd(chapterId, line.id, 6, 10, 'stress', '');
    await api.marksReply(question.id, 'author', 'Yes.');
    await expect(api.marksReply(question.id, 'you', '  ')).rejects.toThrow('write the reply or note first');
    await expect(api.marksReply('missing', 'you', 'Hi')).rejects.toThrow('no longer there');
    await expect(api.marksReply(question.id, 'you', 'x'.repeat(2001))).rejects.toThrow('at most 2000');
    await expect(api.marksReply(question.id, 'you', 'bell\u0007')).rejects.toThrow('only text');
    await expect(api.marksEditMessage(question.id, 1, 'x')).rejects.toThrow('no longer there');
    await expect(api.marksEditMessage(question.id, 0, ' ')).rejects.toThrow('write the message first');
    await expect(api.marksDeleteMessage(question.id, -1)).rejects.toThrow('no longer there');
    const message = { who: 'you', text: 'Hi', at: '2026-10-11T10:00:00Z' } as const;
    await expect(api.marksRestoreMessage(question.id, 2, message)).rejects.toThrow('no longer there');
    await expect(api.marksRestoreMessage(question.id, 0, { ...message, text: '' })).rejects.toThrow('needs its text');
    await expect(api.marksSetStatus(stress.id, 'resolved')).rejects.toThrow('only a question');
    const after = (await api.marksList()).marks.find((mark) => mark.id === question.id);
    expect(after?.thread.map((entry) => entry.text)).toEqual(['Yes.']);
    expect(after?.status).toBe('open');
  });
});

// The Story Bible's import: the host's goldens parse, the schemas refuse what the host never sends, and the mock reads a small file in
// memory under the same caps, plans it and adds it through the same schemas (src/studio/desktop/bindings_extraction_import.go).
describe('the extraction import bindings', () => {
  it('parses the host goldens', () => {
    const plan = parseWire(extractionImportPlanSchema, readGolden('extraction-import-preview.json'), ctx('extraction import preview'));
    expect(new Set(plan.lines.map((line) => line.action))).toEqual(new Set(['add', 'merge', 'skip']));
    expect(plan.errors.length).toBeGreaterThan(0);
    const errors = parseWire(extractionImportPlanSchema, readGolden('extraction-import-preview-errors.json'), ctx('extraction import errors'));
    expect(errors).toMatchObject({ format: 'csv', lines: [], offered: 0 });
    const result = parseWire(extractionImportResultSchema, readGolden('extraction-import-commit.json'), ctx('extraction import commit'));
    expect(result.suggestions.every((s) => s.source === 'imported')).toBe(true);
    const undone = parseWire(extractionImportUndoneSchema, readGolden('extraction-import-undo.json'), ctx('extraction import undo'));
    expect(undone.removed.length).toBeGreaterThan(0);
    expect(undone.settled).toEqual([expect.objectContaining({ entryId: null, status: 'needs-verification' })]);
    const prompt = parseWire(extractionImportPromptSchema, readGolden('extraction-import-prompt.json'), ctx('extraction import prompt'));
    expect(prompt).toMatchObject({ format: 'json', maxBytes: 2097152 });
  });

  it('refuses what the host never sends', () => {
    const plan = readGolden('extraction-import-preview.json') as { lines: Array<Record<string, unknown>> } & Record<string, unknown>;
    expect(extractionImportPlanSchema.safeParse({ ...plan, path: 'C:/book.csv' }).success).toBe(false);
    expect(extractionImportPlanSchema.safeParse({ ...plan, offered: 99 }).success).toBe(false);
    expect(extractionImportPlanSchema.safeParse({ ...plan, format: 'xlsx' }).success).toBe(false);
    const [line] = plan.lines;
    expect(extractionImportPlanSchema.safeParse({ ...plan, lines: [{ ...line, action: 'delete' }] }).success).toBe(false);
    expect(extractionImportPlanSchema.safeParse({ ...plan, lines: [{ ...line, status: undefined }] }).success).toBe(false);
    const result = readGolden('extraction-import-commit.json') as { suggestions: Array<Record<string, unknown>> } & Record<string, unknown>;
    expect(extractionImportResultSchema.safeParse({ ...result, plan: [] }).success).toBe(false);
    expect(extractionImportResultSchema.safeParse({ ...result, suggestions: [{ ...result.suggestions[0], source: 'rules' }] }).success).toBe(false);
    const undone = readGolden('extraction-import-undo.json') as Record<string, unknown>;
    expect(extractionImportUndoneSchema.safeParse({ ...undone, removed: [''] }).success).toBe(false);
    expect(extractionImportUndoneSchema.safeParse({ ...undone, suggestions: [] }).success).toBe(false);
    expect(extractionImportUndoneSchema.safeParse({ ...undone, entryIds: undefined }).success).toBe(false);
    const prompt = readGolden('extraction-import-prompt.json') as Record<string, unknown>;
    expect(extractionImportPromptSchema.safeParse({ ...prompt, maxBytes: 0 }).success).toBe(false);
    expect(extractionImportPromptSchema.safeParse({ ...prompt, url: 'https://example.com' }).success).toBe(false);
  });

  it('the mock previews, commits and refuses through the same schemas', async () => {
    const api = createExtractionMock();
    const file = JSON.stringify({
      entries: [
        {
          name: 'The Mock Turtle',
          type: 'Character',
          confidence: 0.9,
          claims: [{ kind: 'act', text: 'Sobs', evidence: 'smiling at everything that was said', confidence: 0.8 }],
        },
        { name: 'Caterpillar', aliases: ['Blue Caterpillar'], confidence: 0.9 },
        { name: 'Alice', confidence: 0.9 },
        { name: 'Duchess', aliases: ['The Duchess'], confidence: 0.9 },
        { name: 'Bill', relationships: [{ to: 'Nobody', relation: 'knows' }] },
      ],
    });
    const before = await api.extractionList();
    const plan = await api.extractionImportPreview(file);
    expectMatches(extractionImportPlanSchema, plan, 'mock extraction import preview');
    expect(plan.lines.map((line) => [line.label, line.action])).toEqual([
      ['The Mock Turtle · Character', 'add'],
      ['The Mock Turtle does: Sobs', 'add'],
      ['Caterpillar', 'merge'],
      ['Alice', 'skip'],
      ['Duchess', 'skip'],
      ['Bill', 'add'],
    ]);
    expect(plan.errors).toEqual([expect.objectContaining({ reason: 'No entry “Nobody” in the Story Bible or in this file.' })]);
    expect(await api.extractionList()).toEqual(before);

    const result = await api.extractionImportCommit(file);
    expectMatches(extractionImportResultSchema, result, 'mock extraction import commit');
    expect(result.suggestions).toHaveLength(plan.offered);
    expect(result.entryIds).toContain('caterpillar');
    expect(await api.extractionList()).toHaveLength(before.length + plan.offered);
    const again = await api.extractionImportPreview(file);
    expect(again.offered).toBe(0);
    expect((await api.extractionImportCommit(file)).suggestions).toEqual([]);
    const undone = await api.extractionImportUndo(result.suggestions.map((s) => s.id));
    expectMatches(extractionImportUndoneSchema, undone, 'mock extraction import undo');
    expect([...undone.removed].sort()).toEqual(result.suggestions.map((s) => s.id).sort());
    expect(undone.entryIds).toEqual(expect.arrayContaining(['caterpillar']));
    expect(await api.extractionList()).toEqual(before);
    expect((await api.extractionImportPreview(file)).offered).toBe(plan.offered);
    await expect(api.extractionImportUndo([before.find((s) => s.source !== 'imported')!.id])).rejects.toThrow('That suggestion was not imported.');

    const nul = await api.extractionImportPreview('record,name\nentry,Bill\0');
    expectMatches(extractionImportPlanSchema, nul, 'mock extraction import refused');
    expect(nul).toMatchObject({ lines: [], errors: [{ row: 0, reason: 'The file contains a NUL byte, so it is not a text file.' }] });
    await expect(api.extractionImportCommit('x'.repeat(2097153))).rejects.toThrow('the limit is 2048 KB.');
    const prompt = await api.extractionImportPrompt('csv');
    expectMatches(extractionImportPromptSchema, prompt, 'mock extraction import prompt');
    expect(prompt.maxBytes).toBe(2097152);
  });
});

// The Story Bible's extraction suggestions: the host's goldens parse, the schemas refuse what the host never sends, and the mock decides
// through the same schemas, refusing what the host refuses with nothing changed.
// The Story Bible's scan: the host's goldens parse, the schemas refuse what the host never sends, and the mock paces a scan from fixture
// data, offline, through the same schemas (src/studio/desktop/bindings_extraction_scan.go).
describe('the extraction scan bindings', () => {
  it('the sources and scan goldens parse', () => {
    const sources = parseWire(extractionSourcesSchema, readGolden('extraction-sources.json'), ctx('extraction sources'));
    expect(sources.map((s) => s.id)).toEqual(['rules', 'imported', 'local-model', 'gliner', 'booknlp']);
    expect(sources.filter((s) => !s.available).every((s) => s.reason)).toBe(true);
    const job = parseWire(extractionScanJobSchema, readGolden('extraction-scan-job.json'), ctx('extraction scan job'));
    expect(job).toMatchObject({ kind: 'extraction_scan', phase: 'success', percent: 100, sources: ['rules', 'local-model'] });
  });

  it('the schemas refuse what the host never sends', () => {
    const [rules] = readGolden('extraction-sources.json') as Array<Record<string, unknown>>;
    expect(extractionSourceSchema.safeParse(rules).success).toBe(true);
    expect(extractionSourceSchema.safeParse({ ...rules, path: '/usr/bin/python' }).success).toBe(false);
    expect(extractionSourceSchema.safeParse({ ...rules, id: 'web' }).success).toBe(false);
    expect(extractionSourceSchema.safeParse({ ...rules, available: false }).success).toBe(false);
    const job = readGolden('extraction-scan-job.json') as Record<string, unknown>;
    expect(extractionScanJobSchema.safeParse({ ...job, extra: 1 }).success).toBe(false);
    expect(extractionScanJobSchema.safeParse({ ...job, kind: 'story_bible' }).success).toBe(false);
    expect(extractionScanJobSchema.safeParse({ ...job, phase: 'running' }).success).toBe(false);
    expect(extractionScanJobSchema.safeParse({ ...job, sources: ['web'] }).success).toBe(false);
    expect(extractionScanJobSchema.safeParse({ ...job, added: -1 }).success).toBe(false);
  });

  it('the mock paces a scan one source per poll, ends once, and scanning again adds nothing', async () => {
    const ended: JobEnded[] = [];
    const api = createExtractionMock((event) => ended.push(event));
    expectMatches(extractionSourcesSchema, await api.extractionSources(), 'mock extraction sources');
    expectMatches(extractionScanJobSchema, await api.extractionScanState(), 'mock extraction scan idle');
    await expect(api.extractionScan(['imported'])).rejects.toThrow('is not a source a scan can run.');

    const before = (await api.extractionList()).length;
    const started = await api.extractionScan(['booknlp']);
    expectMatches(extractionScanJobSchema, started, 'mock extraction scan started');
    expect(started).toMatchObject({ phase: 'running', percent: 0, sources: ['rules', 'booknlp'] });
    expect((await api.extractionScan([])).id).toBe(started.id);
    const half = await api.extractionScanState();
    expect(half).toMatchObject({ percent: 50, added: 2, skipped: 1 });
    const skipped = await api.extractionScanState();
    expect(skipped.percent).toBe(99);
    expect(skipped.logs).toContain('Skipped BookNLP: BookNLP is not downloaded.');
    const done = await api.extractionScanState();
    expectMatches(extractionScanJobSchema, done, 'mock extraction scan done');
    expect(done).toMatchObject({ phase: 'success', percent: 100, message: '2 suggestions added; 1 already offered or rejected before.' });
    expect(ended).toEqual([expect.objectContaining({ id: started.id, kind: 'extraction_scan', outcome: 'success' })]);
    const list = await api.extractionList();
    expect(list).toHaveLength(before + 2);
    expect(list.find((s) => JSON.stringify(s.payload).includes('The Mock Turtle'))).toMatchObject({ status: 'accepted-auto', applied: { created: true } });

    await api.extractionScan([]);
    await api.extractionScanState();
    expect((await api.extractionScanState()).added).toBe(0);
    expect(await api.extractionList()).toHaveLength(before + 2);

    await api.extractionScan([]);
    const cancelled = await api.extractionScanCancel();
    expectMatches(extractionScanJobSchema, cancelled, 'mock extraction scan cancelled');
    expect(cancelled).toMatchObject({ phase: 'cancelled', added: 0 });
    expect(ended).toHaveLength(3);
  });
});

describe('the extraction bindings', () => {
  it('the schemas read the goldens: one of each kind and status, the empty list and an accept', () => {
    const list = parseWire(extractionSuggestionsSchema, readGolden('extraction-list.json'), ctx('extraction list'));
    expect(new Set(list.map((s) => s.kind))).toEqual(new Set(['entry', 'alias', 'property', 'relationship', 'claim', 'speaker']));
    expect(new Set(list.map((s) => s.status))).toEqual(new Set(['accepted-auto', 'needs-verification', 'accepted', 'rejected']));
    expect(list[0]?.kind).toBe('entry');
    expect(list.some((s) => s.confidence === null)).toBe(true);
    expect(parseWire(extractionSuggestionsSchema, readGolden('extraction-list-empty.json'), ctx('extraction list empty'))).toEqual([]);
    const accepted = parseWire(extractionDecisionSchema, readGolden('extraction-accept.json'), ctx('extraction accept'));
    expect(accepted.suggestion.status).toBe('accepted');
    expect(accepted.entryIds).toEqual(['white-rabbit']);
    const edited = parseWire(extractionDecisionSchema, readGolden('extraction-accept-edited.json'), ctx('extraction accept edited'));
    expect(edited.suggestion.suggested).toBeDefined();
    const described = parseWire(extractionDecisionSchema, readGolden('extraction-accept-described.json'), ctx('extraction accept described'));
    expect(described.suggestion.applied?.description).toBeTruthy();
  });

  it('the schema refuses an unknown kind, status or source, a confidence outside 0..1, a mismatched payload and an unknown key', () => {
    const [first] = parseWire(extractionSuggestionsSchema, readGolden('extraction-list.json'), ctx('extraction list'));
    const good = readGolden('extraction-list.json') as Array<Record<string, unknown>>;
    const raw = good[0] ?? {};
    expect(first).toBeDefined();
    expect(extractionSuggestionSchema.safeParse(raw).success).toBe(true);
    expect(extractionSuggestionSchema.safeParse({ ...raw, kind: 'rumour' }).success).toBe(false);
    expect(extractionSuggestionSchema.safeParse({ ...raw, status: 'maybe' }).success).toBe(false);
    expect(extractionSuggestionSchema.safeParse({ ...raw, source: 'web' }).success).toBe(false);
    expect(extractionSuggestionSchema.safeParse({ ...raw, confidence: 1.2 }).success).toBe(false);
    expect(extractionSuggestionSchema.safeParse({ ...raw, confidence: -0.1 }).success).toBe(false);
    expect(extractionSuggestionSchema.safeParse({ ...raw, kind: 'alias' }).success).toBe(false);
    expect(extractionSuggestionSchema.safeParse({ ...raw, path: '/etc/passwd' }).success).toBe(false);
    expect(extractionSuggestionSchema.safeParse({ ...raw, payload: { kind: 'entry', name: 'X', extra: true } }).success).toBe(false);
    expect(extractionSuggestionSchema.safeParse({ ...raw, evidence: [{ paragraphId: 'p', start: 4, end: 2, text: 'ab' }] }).success).toBe(false);
  });

  it('the mock answers the five methods through their schemas and decides as the host does', async () => {
    const api = createMockApi();
    const list = await api.extractionList();
    expectMatches(extractionSuggestionsSchema, list, 'mock extraction list');
    expect(new Set(list.map((s) => s.kind)).size).toBe(6);
    expect(new Set(list.map((s) => s.status)).size).toBe(4);
    const byText = (text: string) => {
      const found = list.find((s) => JSON.stringify(s.payload).includes(text));
      if (!found) throw new Error(text);
      return found;
    };

    const rabbit = byText('"alias":"Rabbit"');
    const accepted = await api.extractionAccept(rabbit.id);
    expectMatches(extractionDecisionSchema, accepted, 'mock extraction accept');
    expect(accepted).toMatchObject({ suggestion: { status: 'accepted' }, entryIds: ['white-rabbit'] });
    const reopened = await api.extractionReopen(rabbit.id);
    expectMatches(extractionDecisionSchema, reopened, 'mock extraction reopen');
    expect(reopened.suggestion.status).toBe('needs-verification');
    expect(reopened.suggestion.applied).toBeUndefined();

    const habit = byText('Smokes a hookah');
    const edited = await api.extractionAccept(habit.id, '  Smokes a long hookah  ');
    expect(edited.suggestion.payload).toMatchObject({ value: 'Smokes a long hookah' });

    const dodo = byText('The Dodo');
    const rejected = await api.extractionReject(dodo.id);
    expectMatches(extractionDecisionSchema, rejected, 'mock extraction reject');
    expect(rejected.suggestion).toMatchObject({ status: 'rejected' });
    expect((await api.extractionReopen(dodo.id)).suggestion.status).toBe('accepted-auto');
    const reviewed = await api.extractionReview(dodo.id);
    expectMatches(extractionDecisionSchema, reviewed, 'mock extraction review');
    expect(reviewed.suggestion.status).toBe('accepted');
  });

  it('the mock refuses what the host refuses and changes nothing', async () => {
    const api = createMockApi();
    const before = await api.extractionList();
    const id = (text: string) => before.find((s) => JSON.stringify(s.payload).includes(text))?.id ?? '';
    await expect(api.extractionAccept('s999')).rejects.toThrow('That suggestion is gone.');
    await expect(api.extractionAccept(id('"alias":"the Queen"'))).rejects.toThrow('is already a name of Queen of Hearts');
    await expect(api.extractionAccept(id('Pleasant in this chapter'))).rejects.toThrow('The entry is locked.');
    await expect(api.extractionAccept(id('Smokes a hookah'), '   ')).rejects.toThrow('The text is empty.');
    await expect(api.extractionAccept(id('Smokes a hookah'), 'x'.repeat(8193))).rejects.toThrow('The text is too long.');
    await expect(api.extractionReview(id('"alias":"Rabbit"'))).rejects.toThrow('Nothing to review.');
    await expect(api.extractionReopen(id('"alias":"Rabbit"'))).rejects.toThrow('not decided');
    expect(await api.extractionList()).toEqual(before);
  });
});

// The narrator's word effects: the mock answers through the same schemas as the host's goldens, refuses what the
// host refuses, and the schemas refuse what the host never sends, a chain named by a path among them.
describe('the word effects bindings', () => {
  const firstLine = async () => {
    const api = createMockApi();
    const [chapter, other] = await ownChapters(api);
    const lines = await api.manuscriptParagraphs(chapter?.id ?? '');
    const line = lines.find((paragraph) => paragraph.text.split(/\s+/).filter(Boolean).length >= 3);
    return { api, chapterId: chapter?.id ?? '', otherId: other?.id ?? '', line: line ?? { id: '', text: '', index: 0 } };
  };
  const request = (pid: string, a: number, b: number): WordFxRequest => ({
    pid,
    takeId: 't-1',
    keys: [`${pid}:1`, `${pid}:0`],
    text: 'two words',
    a,
    b,
    off0: 0,
    off1: b - a,
    chainId: 'Voice/Polish.RfxChain',
    chainName: 'Voice polish (EQ, compressor, de-esser)',
    source: 'Your REAPER FX chains',
    fadeMs: 8,
    daw: 'reaper',
    guid: '{FX}',
  });

  it('the mock answers EditingWordFxList, Record, Bypass and Remove through their schemas, in time order, and says what an effect is over', async () => {
    const { api, chapterId, line } = await firstLine();
    expectMatches(wordFxListSchema, await api.editingWordFxList(chapterId), 'mock word effects list (empty)');
    expectMatches(wordFxChangeSchema, await api.editingWordFxRecord(chapterId, { ...request(line.id, 20, 21), keys: [`${line.id}:2`] }), 'mock record');
    const recorded = await api.editingWordFxRecord(chapterId, request(line.id, 12, 13.5));
    expectMatches(wordFxChangeSchema, recorded, 'mock record');
    expect(recorded.changed).toEqual(['fx2']);
    expect(recorded.over).toEqual([]);
    expect(recorded.effects.map((fx) => fx.id)).toEqual(['fx2', 'fx1']);
    expect(recorded.effects[0]).toMatchObject({
      keys: [`${line.id}:0`, `${line.id}:1`],
      words: line.text.split(/\s+/).filter(Boolean).slice(0, 2),
      a: 12,
      chainId: 'Voice/Polish.RfxChain',
      stale: false,
    });
    const onTop = await api.editingWordFxRecord(chapterId, { ...request(line.id, 13, 13.5), keys: [`${line.id}:1`], chainId: 'Deesser.RfxChain' });
    expect(onTop.changed).toEqual(['fx3']);
    expect(onTop.over).toEqual(['fx2']);
    const bypassed = await api.editingWordFxBypass(chapterId, 'fx3', true);
    expectMatches(wordFxChangeSchema, bypassed, 'mock bypass');
    expect(bypassed.changed).toEqual(['fx3']);
    expect(bypassed.effects.map((fx) => fx.bypassed)).toEqual([false, true, false]);
    expect((await api.editingWordFxBypass(chapterId, 'fx3', true)).changed).toEqual([]);
    expect(readGolden('edit-wordfx-bypass.json')).toMatchObject({ changed: ['fx2'] });
    const removed = await api.editingWordFxRemove(chapterId, 'fx3');
    expectMatches(wordFxChangeSchema, removed, 'mock remove');
    expect(removed.changed).toEqual(['fx3']);
    expect((await api.editingWordFxRemove(chapterId, 'fx3')).changed).toEqual([]);
  });

  it('the mock refuses what the host refuses and saves nothing', async () => {
    const { api, chapterId, otherId, line } = await firstLine();
    const good = request(line.id, 12, 13);
    await expect(api.editingWordFxRecord('no-such-chapter', good)).rejects.toThrow('not in the manuscript');
    await expect(api.editingWordFxRecord(otherId, good)).rejects.toThrow('not in this chapter');
    await expect(api.editingWordFxRecord(chapterId, { ...good, keys: ['../../etc/passwd:0'] })).rejects.toThrow('more than one take');
    await expect(api.editingWordFxRecord(chapterId, { ...good, b: 12 })).rejects.toThrow('end after it starts');
    await expect(api.editingWordFxRecord(chapterId, { ...good, a: -1 })).rejects.toThrow('seconds from the start');
    await expect(api.editingWordFxRecord(chapterId, { ...good, guid: '' })).rejects.toThrow('after the DAW added it');
    for (const name of ['C:\\FXChains\\Polish.RfxChain', '/etc/passwd', '../Polish.RfxChain', 'Voice/../../x', ''])
      await expect(api.editingWordFxRecord(chapterId, { ...good, chainId: name })).rejects.toThrow('not the name of an effect chain');
    expect((await api.editingWordFxList(chapterId)).effects).toEqual([]);
  });

  it('the schemas read the goldens and refuse a negative time, an unknown key or a chain named by a path', () => {
    const list = parseWire(wordFxListSchema, readGolden('edit-wordfx-list.json'), ctx('word effects list'));
    expect(list.effects.map((fx) => [fx.id, fx.stale, fx.staleReason])).toEqual([
      ['fx2', false, undefined],
      ['fx3', false, undefined],
      ['fx1', true, 'text_changed'],
    ]);
    const change = parseWire(wordFxChangeSchema, readGolden('edit-wordfx-record.json'), ctx('word effect record'));
    expect(change.changed).toEqual(['fx3']);
    expect(change.over).toEqual(['fx2']);
    expect(parseWire(wordFxChangeSchema, readGolden('edit-wordfx-remove.json'), ctx('word effect remove')).changed).toEqual(['fx3']);
    const fx = change.effects[0];
    expect(wordFxSchema.safeParse({ ...fx, a: -1 }).success).toBe(false);
    expect(wordFxSchema.safeParse({ ...fx, b: fx.a }).success).toBe(false);
    expect(wordFxSchema.safeParse({ ...fx, chainId: 'C:\\FX\\Polish.RfxChain' }).success).toBe(false);
    expect(wordFxSchema.safeParse({ ...fx, chainName: '../Polish' }).success).toBe(false);
    expect(wordFxSchema.safeParse({ ...fx, path: '/etc/passwd' }).success).toBe(false);
    expect(wordFxSchema.safeParse({ ...fx, words: [] }).success).toBe(false);
    expect(wordFxChangeSchema.safeParse({ ...change, extra: true }).success).toBe(false);
    expect(wordFxChangeSchema.safeParse({ chapterId: change.chapterId, effects: change.effects, changed: change.changed }).success).toBe(false);
  });
});

// The stack record and the retry choice: the mock answers through the same schemas as the host's goldens, refuses
// what the host refuses, and the schemas refuse what the host never sends, a path for an id among them.
describe('the stack record and retry mode bindings', () => {
  const stack = (): EditStackRecordRequest => ({
    passageId: 'passage-1',
    base: 'take:{ITEM-1}:{TAKE-1}',
    takes: ['take:{ITEM-1}:{TAKE-1}', 'take:{ITEM-1}:{TAKE-2}', 'take:{ITEM-1}:{TAKE-3}'],
    moves: [
      { takeId: 'take:{ITEM-1}:{TAKE-3}', offset: 14.2 },
      { takeId: 'take:{ITEM-1}:{TAKE-2}', offset: 6.7 },
    ],
    mode: 'native',
    undoSteps: 1,
  });
  const chapterOf = async () => {
    const api = createMockApi();
    const [chapter] = await ownChapters(api);
    return { api, chapterId: chapter?.id ?? '' };
  };

  it('the mock answers EditingStacksList, Record and Remove through their schemas, and a partial un-stack keeps the rest', async () => {
    const { api, chapterId } = await chapterOf();
    expectMatches(stackListSchema, await api.editingStacksList(chapterId), 'mock stacks list (empty)');
    const recorded = await api.editingStackRecord(chapterId, stack());
    expectMatches(stackChangeSchema, recorded, 'mock stack record');
    expect(recorded.changed).toEqual(['take:{ITEM-1}:{TAKE-2}', 'take:{ITEM-1}:{TAKE-3}']);
    expect(recorded.stacks[0]).toMatchObject({ id: 'stk-passage-1', base: 'take:{ITEM-1}:{TAKE-1}', offsets: { 'take:{ITEM-1}:{TAKE-2}': 6.7 } });
    await expect(api.editingStackRecord(chapterId, { ...stack(), moves: [{ takeId: 'take:{ITEM-1}:{TAKE-2}', offset: 1 }] })).rejects.toThrow(
      'already stacked',
    );
    const partial = await api.editingStackRemove(chapterId, 'passage-1', ['take:{ITEM-1}:{TAKE-3}']);
    expectMatches(stackChangeSchema, partial, 'mock stack remove');
    expect(Object.keys(partial.stacks[0]?.offsets ?? {})).toEqual(['take:{ITEM-1}:{TAKE-2}']);
    expect((await api.editingStackRemove(chapterId, 'passage-1', ['take:{ITEM-1}:{TAKE-2}'])).stacks).toEqual([]);
  });

  it('the mock refuses what the host refuses and saves nothing', async () => {
    const { api, chapterId } = await chapterOf();
    await expect(api.editingStackRecord('no-such-chapter', stack())).rejects.toThrow('not in the manuscript');
    await expect(api.editingStackRecord(chapterId, { ...stack(), moves: [{ takeId: 'take:{X}:{Y}', offset: 1 }] })).rejects.toThrow(
      'not a take of this passage',
    );
    await expect(api.editingStackRecord(chapterId, { ...stack(), moves: [{ takeId: 'take:{ITEM-1}:{TAKE-2}', offset: -1 }] })).rejects.toThrow('offset');
    await expect(api.editingStackRecord(chapterId, { ...stack(), moves: [] })).rejects.toThrow('no takes to stack');
    await expect(api.editingStackRecord(chapterId, { ...stack(), mode: 'steps', steps: ['Moved'] })).rejects.toThrow('backup');
    await expect(api.editingStackRecord(chapterId, { ...stack(), passageId: '../../etc/passwd' })).rejects.toThrow('Takes panel');
    expect((await api.editingStacksList(chapterId)).stacks).toEqual([]);
  });

  it('the mock resolves the retry mode passage over chapter over project, leave by default', async () => {
    const { api, chapterId } = await chapterOf();
    expectMatches(retryModeAnswerSchema, await api.editingRetryModeGet('passage', chapterId, 'passage-1'), 'mock retry default');
    expect(await api.editingRetryModeGet('project', '', '')).toEqual({ level: 'project', mode: 'leave', from: 'default' });
    await api.editingRetryModeSet('project', '', '', 'stack');
    await api.editingRetryModeSet('chapter', chapterId, '', 'leave');
    const set = await api.editingRetryModeSet('passage', chapterId, 'passage-1', 'stack');
    expectMatches(retryModeAnswerSchema, set, 'mock retry set');
    expect(set).toMatchObject({ mode: 'stack', from: 'passage', set: 'stack' });
    expect(await api.editingRetryModeGet('passage', chapterId, 'passage-2')).toMatchObject({ mode: 'leave', from: 'chapter' });
    await expect(api.editingRetryModeSet('book' as 'project', '', '', 'stack')).rejects.toThrow('project, a chapter or a passage');
    await expect(api.editingRetryModeSet('project', '', '', 'always' as 'stack')).rejects.toThrow('stacked or left');
  });

  it('the schemas read the goldens and refuse a negative offset, a path for an id or an unknown key', () => {
    const list = parseWire(stackListSchema, readGolden('edit-stacks-list.json'), ctx('stacks list'));
    expect(list.stacks.map((each) => [each.passageId, each.mode, Object.keys(each.offsets).length])).toEqual([
      ['passage-1', 'steps', 2],
      ['passage-2', 'native', 2],
    ]);
    const change = parseWire(stackChangeSchema, readGolden('edit-stacks-record.json'), ctx('stack record'));
    expect(change.changed).toEqual(['take:{ITEM-1}:{TAKE-3}']);
    expect(parseWire(stackChangeSchema, readGolden('edit-stacks-remove.json'), ctx('stack remove')).changed).toEqual(['take:{ITEM-1}:{TAKE-2}']);
    expect(parseWire(retryModeAnswerSchema, readGolden('edit-stacks-retry-mode.json'), ctx('retry mode'))).toMatchObject({ mode: 'stack', from: 'passage' });
    const [steps, native] = change.stacks;
    if (!steps || !native) throw new Error('the record golden has two stacks');
    expect(passageStackSchema.safeParse({ ...native, offsets: { 'take:{ITEM-1}:{TAKE-2}': -1 } }).success).toBe(false);
    expect(passageStackSchema.safeParse({ ...native, offsets: { 'C:\\take.wav': 1 } }).success).toBe(false);
    expect(passageStackSchema.safeParse({ ...native, offsets: {} }).success).toBe(false);
    expect(passageStackSchema.safeParse({ ...native, base: '/etc/passwd' }).success).toBe(false);
    expect(passageStackSchema.safeParse({ ...native, path: '/etc/passwd' }).success).toBe(false);
    expect(passageStackSchema.safeParse({ ...steps, backupId: undefined }).success).toBe(false);
    expect(stackChangeSchema.safeParse({ ...change, extra: true }).success).toBe(false);
    expect(retryModeAnswerSchema.safeParse({ level: 'project', mode: 'stack', from: 'project', chapterId: 'c-0001' }).success).toBe(false);
  });
});

// The Script page's prep states and flagged words: the mock answers through the same schemas as the host's goldens, refuses
// what the host refuses, and the schemas refuse what the host never sends.
describe('the script prep bindings', () => {
  const firstLines = async () => {
    const api = createMockApi();
    const [chapter, other] = await ownChapters(api);
    const lines = await api.manuscriptParagraphs(chapter?.id ?? '');
    const wordy = lines.filter((paragraph) => /^\S{3,}\s/.test(paragraph.text));
    return {
      api,
      chapterId: chapter?.id ?? '',
      otherId: other?.id ?? '',
      first: wordy[0] ?? { id: '', text: '', index: 0 },
      second: wordy[1] ?? { id: '', text: '', index: 0 },
    };
  };

  it('the mock answers the prep list and a chapter state through their schemas', async () => {
    const { api, chapterId } = await firstLines();
    const empty = await api.scriptPrepList();
    expectMatches(scriptPrepSchema, empty, 'mock script prep list (empty)');
    expect(empty.chapters.every((chapter) => chapter.state === 'none')).toBe(true);
    const chapter = await api.scriptPrepSetChapter(chapterId, 'prepped');
    expectMatches(scriptPrepChapterSchema, chapter, 'mock script prep chapter');
    const listed = await api.scriptPrepList();
    expectMatches(scriptPrepSchema, listed, 'mock script prep list');
    expect(listed.chapters.find((entry) => entry.chapterId === chapterId)?.state).toBe('prepped');
  });

  it('the mock refuses what the host refuses and saves nothing', async () => {
    const { api } = await firstLines();
    await expect(api.scriptPrepSetChapter('no-such-chapter', 'prepped')).rejects.toThrow('not in the manuscript');
    const listed = await api.scriptPrepList();
    expect(listed.chapters.every((chapter) => chapter.state === 'none')).toBe(true);
  });

  it('the schemas read the goldens and refuse an unknown state, a key, or words beside the chapters (#2595)', () => {
    const list = parseWire(scriptPrepSchema, readGolden('script-prep-list.json'), ctx('script prep list'));
    expect(list.chapters.map((chapter) => [chapter.chapterId, chapter.state])).toEqual([
      ['c-0001', 'progress'],
      ['c-0002', 'none'],
      ['credits:opening', 'prepped'],
    ]);
    const chapter = parseWire(scriptPrepChapterSchema, readGolden('script-prep-chapter.json'), ctx('script prep chapter'));
    expect(scriptPrepChapterSchema.safeParse({ ...chapter, state: 'done' }).success).toBe(false);
    expect(scriptPrepChapterSchema.safeParse({ ...chapter, extra: true }).success).toBe(false);
    expect(scriptPrepSchema.safeParse({ ...list, extra: [] }).success).toBe(false);
    expect(scriptPrepSchema.safeParse({ ...list, words: [] }).success).toBe(false);
  });
});

describe('Use the new read (bindings_retake.go): the mock answers through the schemas the host goldens pass', () => {
  it('plans, uses, puts back and forgets a retake, refusing what is not there to do', async () => {
    const api = createMockApi();
    const chapterId = 'chapter-1';
    expectMatches(retakePlanSchema, await api.retakePlan(chapterId, 'f1'), 'mock retake plan');
    expectMatches(retakeAnswerSchema, await api.dawUseRetake(chapterId, 'f1'), 'mock use');
    expect((await api.dawUseRetake(chapterId, 'f1')).result.ok).toBe(false);
    expectMatches(retakePlanSchema, await api.retakePlan(chapterId, 'f1'), 'mock plan of a used retake');
    expectMatches(retakeAnswerSchema, await api.dawRestoreRetake(chapterId, 'f1'), 'mock put back');
    expect((await api.dawRestoreRetake(chapterId, 'f1')).result.ok).toBe(false);
    await api.dawUseRetake(chapterId, 'f1');
    expectMatches(retakeAnswerSchema, await api.retakeForget(chapterId, 'f1'), 'mock forget');
    expect((await api.retakePlan(chapterId, 'f1')).result.ok).toBe(true);
  });
});

describe('Replace audio (bindings_replace.go): the mock answers through the schemas the host goldens pass', () => {
  async function linkedMock() {
    const measured = (await ownChapters(createMockApi())).find((chapter) => chapter.recordedFraction !== undefined);
    if (!measured) throw new Error('the mock chapters carry a measured recordedFraction');
    const [linkedTrack] = WIRE_TRACKS_PROJECT.tracks;
    const link = {
      trackGuid: linkedTrack.guid,
      chapterId: measured.id,
      chapterTitle: measured.title,
      confirmedAt: '2026-09-24T09:00:00Z',
      origin: 'manual' as const,
      match: null,
    };
    const api = createMockApi({}, { chapterTrackMappings: [link], daw: {} });
    const alignment = await api.workspaceAlignment(measured.id);
    const heard = alignment.tokens.filter((token) => token.item !== undefined && token.p);
    const first = heard[0];
    if (!first) throw new Error('the linked mock chapter has heard words');
    return { api, chapterId: measured.id, first: first.i, last: first.i + 2 };
  }

  it('names a narrator once, adds their file, plans, replaces, lists, puts back and forgets', async () => {
    const { api, chapterId, first, last } = await linkedMock();
    expectMatches(narratorsSchema, await api.replaceNarrators(), 'mock narrators (none)');
    const added = await api.replaceNarratorAdd('  Eric Leach ');
    expectMatches(narratorsChangeSchema, added, 'mock narrator add');
    expect(added.changed).toEqual(['n-1']);
    expect((await api.replaceNarratorAdd('eric leach')).changed).toEqual([]);
    const file = await api.replaceAddFile('n-1');
    expectMatches(replaceFileAnswerSchema, file, 'mock add file');
    expect(file.fileId).toBe('f-1');
    const again = await api.replaceAddFile('n-1');
    expectMatches(replaceFileAnswerSchema, again, 'mock add the same file again');
    expect(again.result.refused).toContain('already in the project');
    expectMatches(replaceFilePeaksSchema, await api.replaceFilePeaks('f-1'), 'mock peaks');

    const plan = await api.replacePlan(chapterId, first, last, 'f-1', 164.2, 167.2);
    expectMatches(replacePlanSchema, plan, 'mock plan');
    expect(plan).toMatchObject({ narrator: 'Eric Leach', words: 3, measuredLufs: -23.4, targetLufs: -20, gainDb: 3.4, clamped: false });
    expect(plan.shift).toBeCloseTo(3 - (plan.end - plan.start), 6);

    const replaced = await api.dawReplaceRange(chapterId, first, last, 'f-1', 164.2, 167.2, 10, plan.gainDb);
    expectMatches(replaceAnswerSchema, replaced, 'mock replace');
    expect(replaced.result.ok).toBe(true);
    expect(replaced.result.message).toBe("Replaced 3 words with Eric Leach's audio in REAPER.");
    expect(replaced.replacements.replacements[0]).toMatchObject({ id: replaced.replacementId, narratorName: 'Eric Leach', active: true, stale: false });
    const twice = await api.dawReplaceRange(chapterId, first, last, 'f-1', 164.2, 167.2, 10, 0);
    expect(twice.result.refused).toBe('Some of these words are already replaced. Put your audio back first.');
    await expect(api.replaceNarratorRemove('n-1')).rejects.toThrow("Eric Leach's audio is in the project");

    expectMatches(replacementsSchema, await api.editingReplacementsList(chapterId), 'mock replacements list');
    const restored = await api.dawRestoreReplacement(chapterId, replaced.replacementId);
    expectMatches(replaceAnswerSchema, restored, 'mock put back');
    expect(restored.replacements.replacements[0]?.active).toBe(false);
    expect((await api.dawRestoreReplacement(chapterId, replaced.replacementId)).result.refused).toBe(
      'That replacement is not in this chapter any more, so nothing changed.',
    );
    const removed = await api.editingReplacementRemove(chapterId, replaced.replacementId);
    expectMatches(replacementsChangeSchema, removed, 'mock forget');
    expect(removed.changed).toEqual([replaced.replacementId]);
  });

  it('refuses what the host refuses, in its words, and changes nothing', async () => {
    const { api, chapterId, first, last } = await linkedMock();
    await expect(api.replaceNarratorAdd('Eric | Leach')).rejects.toThrow('no bar or control character');
    await expect(api.replaceNarratorAdd('   ')).rejects.toThrow('1 to 80 characters');
    const off = createMockApi({}, { daw: { reachable: false } });
    expect((await off.replaceAddFile('n-1')).result.refused).toBe((await off.dawCapabilities()).capabilities.replace_range.message);
    expect((await api.replaceAddFile('n-9')).result.refused).toBe("That narrator is not on this project's list. Add them first.");
    expect((await api.replacePlan(chapterId, first, last, 'f-9', 1, 2)).result.refused).toBe('That file of theirs is not in this project. Add it first.');
    await api.replaceNarratorAdd('Eric Leach');
    await api.replaceAddFile('n-1');
    for (const [start, end] of [
      [2, 1],
      [0, 0.01],
      [0, 301],
      [796, 800],
      [Number.NaN, 2],
    ]) {
      const plan = await api.replacePlan(chapterId, first, last, 'f-1', start, end);
      expectMatches(replacePlanSchema, plan, `mock plan ${start}-${end}`);
      expect(plan.result.refused).toBe('Choose a stretch of their audio inside their file, from 0.05 to 300 seconds long.');
    }
    expect((await api.dawReplaceRange(chapterId, first, last, 'f-1', 1, 2, 501, 0)).result.refused).toBe(
      'The fade must be a whole number of milliseconds from 0 to 500.',
    );
    expect((await api.dawReplaceRange(chapterId, first, last, 'f-1', 1, 2, 10, 24.5)).result.refused).toBe('The level change must be from -24 to 24 dB.');
    expect((await api.editingReplacementsList(chapterId)).replacements).toEqual([]);
  });
});

// A project's voice setup: the mock answers through the schema the host's goldens are checked against, and keeps the host's rules.
describe('the voice tracks bindings', () => {
  it('the mock starts flat, saves the layout, assignments by track name and the narrator, each through the schema', async () => {
    const api = createVoiceTracksMock();
    expectMatches(voiceTracksStateSchema, await api.voiceTracksGet(), 'mock voice tracks (empty)');
    expectMatches(voiceTracksStateSchema, await api.voiceTracksSetLayout('folders'), 'mock voice tracks layout');
    await api.voiceTracksSetCharacters('Queen', ['queen-of-hearts']);
    const shared = await api.voiceTracksSetCharacters(' Gardeners ', ['two', 'five', 'two']);
    expectMatches(voiceTracksStateSchema, shared, 'mock voice tracks characters');
    expect(shared.tracks).toEqual([
      { track: 'Gardeners', characters: ['two', 'five'], guids: [] },
      { track: 'Queen', characters: ['queen-of-hearts'], guids: [] },
    ]);
    const narrator = await api.voiceTracksSetNarrator('alice');
    expectMatches(voiceTracksStateSchema, narrator, 'mock voice tracks narrator');
    const marked = await api.voiceTracksSetNotAVoice('{AAAAAAAA-0000-4000-8000-000000000010}', true);
    expectMatches(voiceTracksStateSchema, marked, 'mock voice tracks not a voice');
    expect(marked.notVoiceGuids).toEqual(['{aaaaaaaa-0000-4000-8000-000000000010}']);
    expect((await api.voiceTracksSetNotAVoice('{AAAAAAAA-0000-4000-8000-000000000010}', false)).notVoiceGuids).toEqual([]);
    expect((await api.voiceTracksSetCharacters('Queen', [])).tracks.map((entry) => entry.track)).toEqual(['Gardeners']);
  });

  it("the mock's punch target is a passage nobody recorded, through the schema", async () => {
    const answer = await createMockApi().boothPunchTarget(WIRE_CHAPTERS[0].id, 'p1', 0, 3);
    expectMatches(boothPunchSchema, answer, 'mock booth punch target');
    expect(answer.outcome).toBe('never_recorded');
  });

  it('the mock refuses what the host refuses, and keeps nothing of it', async () => {
    const api = createVoiceTracksMock();
    await expect(api.voiceTracksSetLayout('nested' as 'flat')).rejects.toThrow();
    await expect(api.voiceTracksSetCharacters('a\nb', ['two'])).rejects.toThrow();
    await expect(api.voiceTracksSetCharacters('Queen', [''])).rejects.toThrow();
    expect(await api.voiceTracksGet()).toEqual({ layout: 'flat', narratorCharacter: '', tracks: [], narratorGuids: [], notVoiceGuids: [] });
  });

  it("the Booth's voice choice: an unlinked chapter refuses, a voice folder chooses a child and a take switches it, each through the schema", async () => {
    const chapterId = WIRE_CHAPTERS[0].id;
    const unlinked = await createMockApi().boothVoiceSet(chapterId, '{V01CE-RABB1T}');
    expectMatches(boothVoiceSchema, unlinked, 'mock booth voice (unlinked)');
    expect(unlinked.reason).toBe('unlinked');

    const api = createMockApi({}, { voiceFolders: true });
    await api.voiceTracksSetLayout('flat');
    // The linked folder's own children decide, not the layout toggle (#3269): a folder with voices chooses a child under Flat too.
    const flat = await api.boothVoiceSet(chapterId, '{V01CE-RABB1T}');
    expectMatches(boothVoiceSchema, flat, 'mock booth voice (flat toggle, folder with voices)');
    expect(flat.outcome).toBe('selected');
    await api.voiceTracksSetLayout('folders');
    expect((await api.boothVoiceSet(chapterId, '{F0LD-V01CE}')).reason).toBe('not_a_voice');
    const selected = await api.boothVoiceSet(chapterId, '{v01ce-rabb1t}');
    expectMatches(boothVoiceSchema, selected, 'mock booth voice (selected)');
    expect(selected).toEqual({ outcome: 'selected', trackGuid: '{V01CE-RABB1T}', armed: true });
    const started = await api.readAloudRecordStart(chapterId);
    expect(started.trackGuid).toBe('{V01CE-RABB1T}');
    const switched = await api.boothVoiceSet(chapterId, '{V01CE-EXTRAS}');
    expectMatches(boothVoiceSchema, switched, 'mock booth voice (switched)');
    expect(switched.outcome).toBe('switched');
  });

  it("the Booth's voice read: the Narrator voice until one is chosen, then the choice, per chapter, each through the schema", async () => {
    const [first, second] = WIRE_CHAPTERS.map((chapter) => chapter.id);
    const flat = await createMockApi().boothVoiceGet(first);
    expectMatches(boothVoiceSchema, flat, 'mock booth voice read (unlinked)');
    expect(flat.outcome).toBe('refused');
    const api = createMockApi({}, { voiceFolders: true });
    const before = await api.boothVoiceGet(first);
    expectMatches(boothVoiceSchema, before, 'mock booth voice read');
    expect(before.trackGuid).not.toBe('{V01CE-EXTRAS}');
    await api.boothVoiceSet(first, '{V01CE-EXTRAS}');
    expect(await api.boothVoiceGet(first)).toEqual({ outcome: 'selected', trackGuid: '{V01CE-EXTRAS}' });
    expect((await api.boothVoiceGet(second)).trackGuid).not.toBe('{V01CE-EXTRAS}');
  });

  it('a child marked as not a voice is refused in the mock Booth, and the chapter rows say so, through the schemas', async () => {
    const [first] = WIRE_CHAPTERS.map((chapter) => chapter.id);
    const api = createMockApi({}, { voiceFolders: true });
    await api.boothVoiceSet(first, '{V01CE-EXTRAS}');
    await api.voiceTracksSetNotAVoice('{V01CE-EXTRAS}', true);
    const refused = await api.boothVoiceSet(first, '{V01CE-EXTRAS}');
    expectMatches(boothVoiceSchema, refused, 'mock booth voice (marked child)');
    expect(refused.reason).toBe('not_a_voice');
    expect((await api.boothVoiceGet(first)).trackGuid).not.toBe('{V01CE-EXTRAS}');
    const members = (await api.chapterTrackLinks()).chapters.find((row) => row.chapterId === first)?.members ?? [];
    expect(members.find((member) => member.guid === '{V01CE-EXTRAS}')).toMatchObject({ isVoice: false, notAVoice: true });
    await api.voiceTracksSetNotAVoice('{V01CE-EXTRAS}', false);
    expect((await api.boothVoiceSet(first, '{V01CE-EXTRAS}')).outcome).not.toBe('refused');
    const unmarked = (await api.chapterTrackLinks()).chapters.find((row) => row.chapterId === first)?.members ?? [];
    expect(unmarked.find((member) => member.guid === '{V01CE-EXTRAS}')?.notAVoice).toBe(false);
  });

  it("the Booth's voice add: a child of the chapter's folder, listed as added until saved, chosen, refused as the host refuses, each through the schema", async () => {
    const [first] = WIRE_CHAPTERS.map((chapter) => chapter.id);
    const unlinked = await createMockApi().boothVoiceAdd(first, 'Extras', []);
    expectMatches(boothVoiceAddedSchema, unlinked, 'mock booth voice add (unlinked)');
    expect(unlinked.reason).toBe('unlinked');
    const api = createMockApi({}, { voiceFolders: true });
    expect((await api.boothVoiceAdd(first, ' \n ', [])).reason).toBe('no_name');
    expect((await api.boothVoiceAdd(first, ' extras ', [])).reason).toBe('name_taken');
    expect((await api.boothVoiceAdd(first, 'x'.repeat(121), [])).reason).toBe('invalid');
    const added = await api.boothVoiceAdd(first, '  King  of Hearts ', ['king-of-hearts']);
    expectMatches(boothVoiceAddedSchema, added, 'mock booth voice add');
    expect(added).toMatchObject({ outcome: 'added', name: 'King of Hearts' });
    const read = await api.boothVoiceGet(first);
    expectMatches(boothVoiceSchema, read, 'mock booth voice read (added)');
    expect(read).toEqual({ outcome: 'selected', trackGuid: added.trackGuid, added: [{ guid: added.trackGuid, name: 'King of Hearts' }] });
    expect((await api.voiceTracksGet()).tracks.find((entry) => entry.track === 'King of Hearts')?.characters).toEqual(['king-of-hearts']);
    await api.readAloudRecordStart(first);
    expect((await api.boothVoiceAdd(first, 'Crowd', [])).reason).toBe('recording');
  });

  it('the schema refuses an unknown layout and an empty assignment', () => {
    expect(voiceTracksStateSchema.safeParse({ layout: 'nested', narratorCharacter: '', tracks: [] }).success).toBe(false);
    expect(voiceTracksStateSchema.safeParse({ layout: 'flat', narratorCharacter: '', tracks: [{ track: 'A', characters: [] }] }).success).toBe(false);
  });
});
