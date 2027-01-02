import type { ChapterWithOptionalLines, ManuscriptChapter, ParagraphIds } from './contracts/manuscript';
// Browser/mock API. It deliberately uses the same literal fixture data
// everywhere so visual review never silently exercises placeholder
// content instead of the screen we are trying to match.
//
// Each feature area's bindings live in their own file under mockHost/ (the state they share is mockHost/state.ts);
// this file only puts them together, with the per-feature mocks beside it (teleprompterMock.ts, coverageMock.ts, ...).
import type { GuideDialogueCue } from './contracts/storyBible';
import type { Finding, ManuscriptParagraph, MeasureFileResult, NarrationApi } from '../types';
import { WIRE_FINDINGS, WIRE_TELEPROMPTER_DEVICES, WIRE_TRACKS_PROJECT, wireClone } from './mockFixtures';
import { mockChapterTrackMatch } from './chapterTrackMatchMock';
import { createTeleprompterMock } from './teleprompterMock';
import { createCoverageMock } from './coverageMock';
import { createWorkspaceMock, mockMisreadFindingSource } from './workspaceMock';
import { createPreviewMock } from './previewMock';
import { createProductionMock, seededChapter } from './productionMock';
import { createStagesMock } from './stagesMock';
import { createProofingRenderMock } from './proofingRenderMock';
import { createAudacityLinkMock } from './audacityLinkMock';
import { createDawChoiceMock } from './dawChoiceMock';
import { createDawMock } from './dawMock';
import { createProvidersMock } from './providersMock';
import { createMasteringMock, mockMasterChain } from './masteringMock';
import { createBuiltinBoothRecordMock } from './builtinBoothMock';
import { createRecordingMock, type RecorderMockControl } from './recordingMock';
import { createFindingsMock } from './findingsMock';
import { createWorkspaceTakesMock } from './workspaceTakesMock';
import { createTakeEvidenceMock } from './takeEvidenceMock';
import { createMeasureMock } from './measureMock';
import { MOCK_EXPORT_LONG_PATHS, MOCK_EXPORT_MANY_PATHS, MOCK_EXPORT_PATHS, createRenderEncodeMasterMock } from './renderEncodeMasterMock';
import { DELIVERY_REVIEW_ANALYZER, mockDeliveryReviewFindings, resavingAfterProfileChange } from './deliveryReviewMock';
import { createDeliveryProfilesMock } from './deliveryProfilesMock';
import { createDiagnosticsMock } from './diagnosticsMock';
import { createEditingMock, type EditingChoices } from './editingMock';
import { createCleanupActionMock } from './cleanupActionMock';
import { createBookmarksMock } from './bookmarksMock';
import { createVoiceTracksMock } from './voiceTracksMock';
import { createBoothVoiceMock } from './boothVoiceMock';
import { createVoiceSamplesMock } from './voiceSamplesMock';
import { createPassageMapMock } from './passageMapMock';
import { takesPerParagraph } from './passageMapSpans';
import { createEditLogMock } from './editLogMock';
import { createMarksMock } from './marksMock';
import { createScriptPrepMock } from './scriptPrepMock';
import { createExtractionMock } from './extractionMock';
import { createEditCutsMock } from './editCutsMock';
import { createReplaceAudioMock } from './replaceAudioMock';
import { createWordFxMock } from './wordFxMock';
import { createEditStacksMock } from './editStacksMock';
import { createMockState, type MockApiSeed, type MockBibleRead } from './mockHost/state';
import { createUpdateMock } from './mockHost/update';
import { createProjectMock } from './mockHost/project';
import { createSettingsMock } from './mockHost/settings';
import { createManuscriptMock } from './mockHost/manuscript';
import { createCreditsMock } from './mockHost/credits';
import { createAssetsMock } from './mockHost/assets';
import { createProofingMock } from './mockHost/proofing';
import { createEquivalenceMock } from './mockHost/equivalences';
import { createReaperActionsMock } from './mockHost/reaperActions';
import { createChapterTracksMock } from './mockHost/chapterTracks';
import { createMergeEvents } from './mockHost/mergeEvents';
import { createStoryBibleMock } from './mockHost/storyBible';
import { createCharacterMock } from './mockHost/character';
import { createSystemMock, invalidPayloadOverrides } from './mockHost/system';
import { createPronunciationLookupMock } from './mockHost/pronunciationLookup';
import { createPronunciationCommonsAudioMock } from './mockHost/wiktextractCommonsAudio';
import { createPronunciationOnlineMock } from './mockHost/pronunciationOnline';
import { createWorkspaceSnapMock } from './workspaceSnapMock';
import { createPronunciationSourcesMock } from './pronunciationSourcesMock';
import type {
  DawBackupsApi,
  DawCapabilitiesApi,
  DawDeleteRangeApi,
  DawFxRangeApi,
  DawHideTakesApi,
  DawResult,
  DawRollApi,
  DawFilesApi,
  DawPreviewPosition,
  DawStackTakesApi,
  MasterFilesApi,
  DawSplitTakeApi,
  DawReduceRangeGainApi,
  DawRepairClickApi,
  DawUndoLastApi,
  DawSaveProjectApi,
  DawOpenProjectApi,
} from './contracts/daw';
import { DAW_CHOSEN_CHAIN, dawOffCode } from './contracts/daw';
import type { WorkspaceApi } from './contracts/workspace';
import type { TakeEvidenceApi } from './contracts/takeEvidence';
import type { PassageMark } from './contracts/passageMap';
import {
  backupLabelOk,
  DAW_ANSWERS,
  filePreviewAnswer,
  fileRevealAnswer,
  quietestOf,
  fxRangeOf,
  fxRangeRemovedOf,
  fxRangeBypassAnswerOf,
  fxRangeCompareAnswerOf,
  fxCompareStopAnswerOf,
  fxRangeParamsAnswerOf,
  fxRangeSetAnswerOf,
  nothingToStackAnswer,
  plainChainName,
  fxChooseAnswerOf,
  fxChosenAnswerOf,
  fxChosenRemovedOf,
  noRange,
  rangeCutOf,
  MockBackupTable,
  rolledOf,
  stackOf,
  takesHiddenOf,
  DAW_PROJECT,
  splitOutsideAnswer,
  splitTakeStaleAnswer,
  takeSplitOf,
  rangeGainAnswerOf,
  trimRangeAnswerOf,
  repairClickAnswerOf,
} from '../fixtures/daw';
import { withNoProjectAnswers } from './mockHost/noProject';
import { knownActionKind, MOCK_DAW_UNDO_LABELS, MockUndoHistory } from '../fixtures/dawUndo';

export { applyMixedManuscriptMock } from './mockHost/manuscript';
export type { MockUpdateSeed } from './mockHost/update';

// `?mockEngine=builtin` seeds the mock recorder's engine choice: the host answers the
// project's engine in RecorderState, and the mock answers it from this flag, so the story, the visual rows and the demo
// reach the "Built-in recorder" chip and the Booth's recorder without a click. No window (a node test) is REAPER.
function mockEngineFromLocation(): 'daw' | 'builtin' {
  if (typeof window === 'undefined') return 'daw';
  return new URLSearchParams(window.location.search).get('mockEngine') === 'builtin' ? 'builtin' : 'daw';
}

/** A chapter as the host lists it: without its lines, which `manuscriptParagraphIds` answers (#3811). */
function listedChapter<C extends ChapterWithOptionalLines>(chapter: C): ManuscriptChapter {
  const listed = { ...chapter };
  delete listed.paragraphIds;
  return listed;
}

export function createMockApi(
  overrides: Partial<NarrationApi> = {},
  // manuscriptCandidate boots a project with no imported manuscript but a
  // manuscript file waiting in its folder (Home offers to import it).
  // teleprompter boots with a session already part-way through the first chapter.
  initial: MockApiSeed = {},
): NarrationApi {
  const s = createMockState(initial);
  const { endJob } = s;
  const update = createUpdateMock(initial);
  // The mock DAW is stateful (dawMock.ts): the project's launch, the saved settings, the engine choice and the Booth's take all move it.
  // A project that records in the app is a project whose engine is the built-in recorder, as the host reports it (`?mockEngine=builtin`).
  const dawSeed = mockEngineFromLocation() === 'builtin' && !initial.daw?.daw ? { ...initial.daw, daw: 'Built-in' as const } : initial.daw;
  const dawMock = createDawMock(dawSeed, initial.dawScript);
  const { control: dawControl, ...daw } = dawMock;
  // Audacity's link state (audacityLinkMock.ts): Start Audacity moves it, REAPER's launch is the DAW mock's.
  // `chosen` follows the project's "Record with" choice (the DAW choice mock below), as the host's does from the project's kind (bindings_audacity_link.go), not the capability report's `daw`.
  const { launched: audacityLaunched, ...audacityLink } = createAudacityLinkMock(initial.audacityLink ?? {}, {
    // Whatever `hasProject` says: the host's `Chosen` is the project kind's, so a launch with `--daw Audacity` and no project open answers chosen too.
    chosenDaw: async () => (await dawChoice.dawChoice()).daw,
    hasProject: () => project.projectFolder() !== '',
  });
  const project = createProjectMock(initial, {
    launch: async () => {
      if ((await daw.dawCapabilities()).daw === 'Audacity') {
        audacityLaunched();
        return 'started';
      }
      return dawControl.launch();
    },
    relinked: () => dawControl.linkedOpenProject(),
    linked: initial.dawChoice ? (initial.dawChoice.linkedFile === undefined ? true : initial.dawChoice.linkedFile !== null) : undefined,
  });
  const settings = createSettingsMock(
    () => base.bootstrap(),
    (tool, _scope, values) => {
      // The host layers a project override over Global; the loop reads the effective value, whichever scope was just written.
      const layered = { ...values };
      if ('background_checks' in values && tool === 'RecordingCoverage') {
        const field = (scope: 'project' | 'global') => settings.settings[scope][tool]?.find((item) => item.key === 'background_checks');
        const project = field('project');
        layered.background_checks = project?.isSet ? project.value : field('global')?.isSet ? field('global')!.value : null;
      }
      chapterTracks.backgroundSettingsSaved(tool, layered);
    },
    initial.settings,
  );
  const manuscript = createManuscriptMock(s, initial, { withMeasurement: (chapter) => withMeasurement(chapter), projectFolder: () => project.projectFolder() });
  const { manuscriptReady: textReady, hasImported: manuscriptImported } = manuscript;
  // A Voice folders project's Chapter 1 also has a line Alice speaks, and no voice records her: the Booth's voice list row for her and the
  // speaker "Who is in Num N?" ticks (#2839). The cue is placed in the loaded text, so the manuscript is ready only once it is in.
  const manuscriptReady = textReady.then(() => {
    s.dialogueCues = placedInText(s.dialogueCues, s.paragraphs);
    if (initial.voiceFolders) s.dialogueCues = [...s.dialogueCues, ...aliceSpeaks(s.paragraphs)];
  });
  const credits = createCreditsMock(s, initial, { settings: settings.settings, saveSettings: settings.bindings.saveSettings, manuscriptReady });
  // Every read of the chapter list holds the credits (a credits file is a chapter): the Production overview, the pages and the host agree.
  const listWithCredits = async () => {
    const list = await manuscript.bindings.manuscriptChapters();
    // The host lists the credits from the template library and none when that cannot be read (creditschapters.go), so a refused read of it drops them here too.
    return { project: list.project, chapters: initial.creditsRead === 'fails' ? list.chapters : credits.withCreditsChapters(list.chapters) };
  };
  const chaptersWithCredits = async () => (await listWithCredits()).chapters;
  const assets = createAssetsMock(initial);
  const proofing = createProofingMock(s, assets);
  // The findings mock is built further down; the pickup list reads its accepted notes through this once it exists.
  const proofNotes = { read: (): Finding[] => [] };
  const reaperActions = createReaperActionsMock(initial, project.projectFolder, {
    ready: manuscriptReady,
    paragraphs: () => s.paragraphs,
    proofNotes: () => proofNotes.read(),
  });
  const voiceMarks = { markNotVoice: (_guid: string) => {} };
  const notVoiceMarks: { current: string[] } = { current: [] };
  const voiceTracks = createVoiceTracksMock(
    initial.voiceFolders ? { layout: 'folders', tracks: [{ track: 'Extras', characters: ['mad-hatter', 'cheshire-cat'], guids: [] }] } : undefined,
    notVoiceMarks,
    voiceMarks,
  );
  const chapterTracks = createChapterTracksMock(s, initial, {
    manuscriptReady,
    voiceLayout: async () => (await voiceTracks.voiceTracksGet()).layout,
    markNotVoice: (guid) => voiceMarks.markNotVoice(guid),
    knownVoices: async () => (await voiceTracks.voiceTracksGet()).tracks.map((assignment) => assignment.track),
    notVoiceGuids: () => notVoiceMarks.current,
    chaptersWithCredits: () => credits.withCreditsChapters(s.chapters),
    dawFileLinked: project.dawFileLinked,
    peekCoverage: (chapterId) => peekCoverage(chapterId),
    dawRecording: () => dawControl.recording(),
    dawLive: () => dawControl.state().reachable && dawControl.state().openProject === 'linked',
  });
  dawControl.addTrackInDaw = chapterTracks.addTrackInDaw;
  dawControl.changeQuietly = chapterTracks.changeQuietly;
  // Another project opened in the DAW is a change of its track list as the host tells it (the epoch moves): daw_tracks_changed, with the list as it is.
  const openProjectInDaw = dawControl.openProject;
  dawControl.openProject = (which) => {
    openProjectInDaw(which);
    chapterTracks.announceTracksChanged();
  };
  const linkedOpenProjectInDaw = dawControl.linkedOpenProject;
  dawControl.linkedOpenProject = () => {
    linkedOpenProjectInDaw();
    chapterTracks.announceTracksChanged();
  };
  const merges = createMergeEvents();
  // The local model's settings as the host reads them: this computer's value only, never a project's.
  const guideSetting = (key: string) => settings.settings.global.ManuscriptGuide?.find((item) => item.key === key)?.effectiveValue ?? '';
  const storyBible = createStoryBibleMock(s, initial, manuscriptReady, assets, merges, () => {
    const lines = Number(guideSetting('speaker_fallback_max_quotes'));
    return {
      on: initial.localModel !== 'none' && guideSetting('speaker_fallback') === 'true',
      maxLines: Number.isInteger(lines) && lines >= 1 && lines <= 200 ? lines : 20,
    };
  });
  const { clearSuggestions, ...extraction } = createExtractionMock(endJob, initial.localModel === 'none' ? 'none' : 'installed');
  const character = createCharacterMock(s);
  const mockStartedAt = Date.now();
  const teleprompter = createTeleprompterMock({
    ready: manuscriptReady,
    chapters: () => s.chapters,
    paragraphs: () => s.paragraphs,
    creditsText: credits.mockCreditsText,
    assetRequired: assets.teleprompterAssetRequired,
    trackMatch: (chapterId) => mockChapterTrackMatch(chapterId, credits.withCreditsChapters(s.chapters), WIRE_TRACKS_PROJECT, s.chapterTrackMappings),
    tracksProject: WIRE_TRACKS_PROJECT,
    seed: initial.teleprompter,
    devices: initial.teleprompterDevices ?? WIRE_TELEPROMPTER_DEVICES,
    ...(initial.teleprompterLevel === undefined ? {} : { level: initial.teleprompterLevel }),
    ...(initial.teleprompterRoomTone === undefined ? {} : { roomTone: initial.teleprompterRoomTone }),
    ...(initial.reaperState ? { reaper: initial.reaperState } : {}),
    ...(initial.reaperInput ? { reaperInput: initial.reaperInput } : {}),
    resume: initial.resume,
    keepFlagFinding: async (finding, dismissed) => {
      saveFinding(finding);
      if (dismissed) await findings.findingsReview({ id: finding.id, evidenceVersion: finding.evidence_version ?? '', status: 'dismissed', note: '' });
      return (await findings.findingsGet(finding.id)).review;
    },
    dawRecord: (kind) => dawControl.record(kind),
    dawRecording: () => dawControl.recording(),
    // Only a link made during this session: the seeded project already links its chapters, which `?mockReaperState=no_link` overrides.
    linked: (chapterId) => s.chapterTrackMappings.some((link) => link.chapterId === chapterId && Date.parse(link.confirmedAt) >= mockStartedAt),
  });
  const {
    withMeasurement,
    peekResult: peekCoverage,
    ...coverage
  } = createCoverageMock({
    chapters: () => s.chapters,
    assetRequired: assets.whisperAssetRequired,
    // The dialog starts from the narrator's Settings, as the host's does (#3231), not from the shipped defaults.
    engines: () => {
      const engines = assets.coverageEngines();
      const effective = (key: string) => Number(settings.settings.global.RecordingCoverage?.find((field) => field.key === key)?.effectiveValue);
      const from = (key: string, fallback: number) => (Number.isFinite(effective(key)) ? effective(key) : fallback);
      const { defaults } = engines;
      return {
        ...engines,
        defaults: {
          ...defaults,
          chunkSeconds: from('chunk_seconds', defaults.chunkSeconds),
          overlapSeconds: from('chunk_overlap_seconds', defaults.overlapSeconds),
          workers: from('parallel_workers', defaults.workers),
          chapters: from('parallel_chapters', defaults.chapters),
        },
      };
    },
    saveFinding: (finding) => saveFinding(finding),
    paragraphText: (id) => s.paragraphs.find((paragraph) => paragraph.id === id)?.text,
    // A finished check changes its chapter's status row, so chaptersync:state goes out again.
    endJob: (event) => {
      endJob(event);
      chapterTracks.publishChapterSync(chapterTracks.mockChapterSyncState(null));
    },
    seed: initial.backgroundChecks === 'running' ? { ...initial.coverage, backgroundRun: true } : initial.coverage,
  });
  // A credits file is a chapter of the list with one paragraph, its rendered template (`<id>-p0`, as the host's alignment answers).
  const creditsParagraphs = (): ManuscriptParagraph[] =>
    credits.withCreditsChapters([]).flatMap((chapter) => {
      const text = credits.mockCreditsText(chapter.id === 'credits-opening' ? 'opening' : 'closing');
      return text ? [{ id: `${chapter.id}-p0`, chapterId: chapter.id, chapter: chapter.title, index: 0, text, entityIds: [] }] : [];
    });
  const workspaceDeps = {
    chapters: () => credits.withCreditsChapters(s.chapters),
    paragraphs: () => [...s.paragraphs, ...creditsParagraphs()],
    coverageResult: peekCoverage,
    project: WIRE_TRACKS_PROJECT,
    mappings: () => s.chapterTrackMappings,
    reaper: initial.reaper,
    recording: dawControl.recording,
  };
  const workspace = createWorkspaceMock(workspaceDeps);
  // `?mockChapterRead=fails`: the read of one chapter's check state (Editing's chapter, Proof's chapter view) fails.
  if (initial.chapterRead === 'fails')
    workspace.workspaceAlignment = async () => {
      throw new Error('This chapter could not be read from the project.');
    };
  const preview = createPreviewMock({ chapters: () => s.chapters, paragraphs: () => s.paragraphs }, initial.preview);
  const providers = createProvidersMock(initial.providers);
  const mastering = createMasteringMock(initial.mastering);
  // The engine chip's `?mockEngine=builtin` flag seeds the recorder's engine, so the chip and the Booth agree.
  // The recorder's own operations (choose, start and stop a take) are not bindings: DawChoose and the Booth's Record drive them below.
  const { chooseEngine, startTake, stopTake, ...recording } = createRecordingMock({ engine: mockEngineFromLocation(), ...initial.recording });
  const recorderControl: RecorderMockControl = {
    // Choosing the built-in recorder or a DAW moves the DAW port too, as the host's Recording.engine does.
    chooseEngine: async (engine) => {
      const state = await chooseEngine(engine);
      dawControl.engineChosen(engine);
      return state;
    },
    startTake,
    stopTake,
  };
  const dawChoice = createDawChoiceMock(initial.dawChoice ?? {}, {
    capabilities: () => daw.dawCapabilities(),
    recording: { recorderState: recording.recorderState, chooseEngine: recorderControl.chooseEngine },
    link: { linked: () => project.dawFileLinked(), set: (linked) => project.setDawFileLinked(linked) },
    bridge: () => dawControl.facts().bridge,
  });
  // The per-chapter editing source choice: shared between the stages mock (which signal a chapter's editing
  // check reads) and the editing mock (editingSourceChoice/editingSetSourceChoice below), so switching a chapter's
  // source there is visible on its editing signals here, the same live wiring a real host has through the same
  // project sidecar.
  const editingChoices: EditingChoices = new Map();
  const stages = createStagesMock({
    ready: manuscriptReady,
    chapters: () => s.chapters.map(withMeasurement),
    setStatus: (chapterId, status) => {
      s.chapters = s.chapters.map((chapter) => (chapter.id === chapterId ? { ...chapter, status } : chapter));
    },
    editingSourceChoice: (chapterId) => editingChoices.get(chapterId) ?? 'items',
    seed: initial.stages,
  });
  // A transcript_discrepancy finding for chapter-1's own deterministic mock misread: built from the same position workspaceMock.ts already timed it at, so this finding and the workspace's
  // check-derived misread flag are the same event, merged by overlayFindings into one reviewable flag. Computed fresh on every findings read
  // (FindingsMockOptions.lazySeed), not once at boot: chapter-1 usually has no track link yet when this mock is
  // built (the narrator, or the visual suite's own driver, confirms one in the audio engine panel after the app has already
  // started), so a one-off boot-time computation would see no live item and never find this finding a home.
  const workspaceOverlayFinding = (): Finding[] => {
    const source = mockMisreadFindingSource(workspaceDeps, 'chapter-1');
    if (!source) return [];
    return [
      {
        schema_version: 1,
        id: 'workspace-overlay-chapter-1',
        analyzer: 'transcript-compare',
        project: { path: WIRE_TRACKS_PROJECT.path },
        source: { file: WIRE_TRACKS_PROJECT.tracks[0]?.items[0]?.sourceFile, item_guid: source.itemGuid },
        time_range: { start: source.start, end: source.end, source_start: source.start, source_end: source.end },
        manuscript: { chapter_id: 'chapter-1', chapter_title: s.chapters.find((candidate) => candidate.id === 'chapter-1')?.title, recorded: source.heard },
        category: 'transcript_discrepancy',
        severity: 'warning',
        confidence: 0.82,
        confidence_reason: 'compare.py measured a clear pause at this discrepancy’s audio boundary — stronger secondary evidence, not proof of a misread.',
        evidence_version: 'sha256:workspace-overlay-chapter-1',
        review: { status: 'unreviewed' },
      },
    ];
  };
  const { applyProfileDefaultPayment, ...production } = createProductionMock({
    chapters: chaptersWithCredits,
    recommendations: stages.stageRecommendations,
    seed: initial.production,
  });
  // `?mockPlan=loading|fails`: the Schedule's read of the plan never answers, or fails.
  // `?mockHold=overview,entities`: those reads never answer, so Production and the Story Bible stay on their loading skeleton.
  // `?mockHold=tracks:12s`: the track and link reads answer that long late, as a host busy at launch answers (#4303); bare `tracks` never answers.
  const held = new Set(initial.held ?? []);
  // The real host opens the file manager, which the page cannot show, so the mock records each ask (window.__NARRATION_MOCK_REPORTS__) and
  // can refuse it (`?mockOpenFolder=fail`).
  const openReportsFolder = production.productionOpenReportsFolder;
  const reportFolder = { folderOpens: 0 };
  if (typeof window !== 'undefined') window.__NARRATION_MOCK_REPORTS__ = reportFolder;
  production.productionOpenReportsFolder = async () => {
    reportFolder.folderOpens += 1;
    const answer = await openReportsFolder();
    if (initial.openFolder === 'fail') throw new Error('the file manager could not open the reports folder');
    return answer;
  };
  const never = <T>() => new Promise<T>(() => {});
  if (held.has('overview')) production.productionOverview = never;
  if (held.has('entities')) storyBible.bindings.guideEntities = never;
  // `?mockCuesRead=fails`: the read of the dialogue cues of the chapters a reader draws fails, so Script says so and offers Retry.
  if (initial.cuesRead === 'fails')
    storyBible.bindings.guideDialogueCuesIn = async () => {
      throw new Error('The dialogue cues could not be read from this project.');
    };
  const refuse = <A extends unknown[], T>(read: MockBibleRead, reason: string, call: (...args: A) => Promise<T>, first = 0) => {
    let asked = 0;
    return async (...args: A): Promise<T> => {
      if (++asked > first && initial.bibleReads?.includes(read)) throw new Error(reason);
      return call(...args);
    };
  };
  storyBible.bindings.guideEntities = refuse('entries', 'the Story Bible is unavailable', storyBible.bindings.guideEntities, 1);
  const NO_FILE = 'The suggestions file could not be opened.';
  extraction.extractionList = refuse('suggestions', NO_FILE, extraction.extractionList);
  extraction.extractionAccept = refuse('suggestions', NO_FILE, extraction.extractionAccept);
  extraction.extractionReject = refuse('suggestions', NO_FILE, extraction.extractionReject);
  extraction.extractionReview = refuse('suggestions', NO_FILE, extraction.extractionReview);
  extraction.extractionReopen = refuse('suggestions', NO_FILE, extraction.extractionReopen);
  extraction.extractionImportPreview = refuse('suggestions', NO_FILE, extraction.extractionImportPreview);
  extraction.extractionImportCommit = refuse('suggestions', NO_FILE, extraction.extractionImportCommit);
  extraction.extractionImportUndo = refuse('suggestions', NO_FILE, extraction.extractionImportUndo);
  // These three read no file in the host, so only a lost answer fails them.
  extraction.extractionSources = refuse('sources', 'The app did not answer.', extraction.extractionSources);
  extraction.extractionScanState = refuse('scan', 'The app did not answer.', extraction.extractionScanState);
  extraction.extractionImportPrompt = refuse('prompts', 'The app did not answer.', extraction.extractionImportPrompt);
  if (initial.guideSave === 'fails')
    storyBible.bindings.guideEdit = async () => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      throw new Error('The file is in use by another program.');
    };
  if (initial.planRead === 'loading') production.productionPlan = () => new Promise<never>(() => {});
  if (initial.planRead === 'fails') production.productionPlan = async () => Promise.reject(new Error('The schedule could not be read from this project.'));
  const { saveFinding, saveFileFindings, acceptedFindings, ...findings } = createFindingsMock(initial.findings ?? WIRE_FINDINGS, {
    rerunAfterFirstList: initial.findingsRerun,
    reaper: initial.reaper,
    recording: dawControl.recording,
    // Only the default seed demonstrates the overlay; a caller supplying its own findings (most tests) opts out, as
    // it already does for WIRE_FINDINGS itself.
    ...(initial.findings ? {} : { lazySeed: workspaceOverlayFinding }),
  });
  proofNotes.read = acceptedFindings;
  const workspaceTakes = createWorkspaceTakesMock({
    alignment: workspace.workspaceAlignment,
    paragraphs: () => s.paragraphs,
    reaper: initial.reaper,
  });
  const measurePicked = new Set<string>();
  const filePreview: FilePreviewState = { playing: false, listeners: new Set() };
  const { recordMeasurement: recordRenderMeasurement, ...proofingRender } = createProofingRenderMock({
    ready: manuscriptReady,
    chapters: () => s.chapters,
    picked: measurePicked,
    seed: initial.proofingRender,
  });
  const { current: deliveryProfile, all: deliveryProfilesAll, ...deliveryProfiles } = createDeliveryProfilesMock(initial.deliveryProfile);
  // `?mockProfileRead=fails`: the read of the delivery profiles fails, so Master & QC says so and offers Retry.
  if (initial.profileRead === 'fails')
    deliveryProfiles.deliveryProfiles = async () => {
      throw new Error('The delivery profiles could not be read from this project.');
    };
  const { peekDiagnostics, ...diagnostics } = createDiagnosticsMock(endJob, measurePicked, initial.diagnostics);
  const editing = createEditingMock(initial.editing, editingChoices);
  const cleanupAction = createCleanupActionMock(initial.cleanupAction);
  const { resaveReview, lastRunFiles, ...measurement } = createMeasureMock(endJob, initial.measure, measurePicked, deliveryProfile, peekDiagnostics, (job) => {
    const review = mockDeliveryReviewFindings(job);
    saveFileFindings(DELIVERY_REVIEW_ANALYZER, review.files, review.findings);
    recordRenderMeasurement(job.files);
  });
  // `?mockProfileRead=unreadable`: the narrator's own profiles cannot be read, so the host judges by the default and says why with both answers.
  if (initial.profileRead === 'unreadable') {
    const why = 'Your custom delivery profiles could not be read (the file is damaged).';
    const { deliveryProfiles: profiles } = deliveryProfiles;
    deliveryProfiles.deliveryProfiles = async () => ({ ...(await profiles()), projectChoice: { id: 'custom-1' }, notice: why });
  }
  // The host says with the measurement, too, why the project's own profile is not the one used (judgeMeasureJob).
  const { measureState } = measurement;
  measurement.measureState = async () => {
    const [job, { notice }] = [await measureState(), await deliveryProfiles.deliveryProfiles().catch(() => ({ notice: undefined }))];
    return notice ? { ...job, profileNotice: notice } : job;
  };
  const renderEncodeMaster = createRenderEncodeMasterMock(
    endJob,
    initial.renderExport,
    deliveryProfile,
    deliveryProfilesAll,
    initial.renderPackageMulti,
    mastering.masteringProviders,
    initial.renderExportPick === 'many' ? MOCK_EXPORT_MANY_PATHS : initial.renderExportPick === 'long' ? MOCK_EXPORT_LONG_PATHS : MOCK_EXPORT_PATHS,
    () => mockMasterChain(initial.mastering?.chain),
  );
  const system = createSystemMock(s, initial, {
    version: update.version,
    project,
    transcript: proofing.transcript,
    dictionaryState: assets.dictionaryState,
    dawFacts: () => dawControl.facts(),
    manuscriptReady,
    manuscriptImported,
  });
  // The mock DAW's undo history: the edits below leave their labels on it (recordingUndo), and DawLastAction and DawUndoLast read it.
  const undoHistory = new MockUndoHistory();
  // Built over the finished api below (it reads the links, tracks and voice setup through it); base forwards to it.
  const late: { boothVoices?: ReturnType<typeof createBoothVoiceMock> } = {};
  const base: NarrationApi = {
    boothVoiceSet: (chapterId, trackGuid) => {
      if (!late.boothVoices) throw new Error('the mock is still being built');
      return late.boothVoices.boothVoiceSet(chapterId, trackGuid);
    },
    boothVoiceGet: (chapterId) => {
      if (!late.boothVoices) throw new Error('the mock is still being built');
      return late.boothVoices.boothVoiceGet(chapterId);
    },
    boothPunchTarget: (chapterId, paragraphId, fromWord, toWord) => {
      if (!late.boothVoices) throw new Error('the mock is still being built');
      return late.boothVoices.boothPunchTarget(chapterId, paragraphId, fromWord, toWord);
    },
    boothVoiceAdd: (chapterId, name, characterIds) => {
      if (!late.boothVoices) throw new Error('the mock is still being built');
      return late.boothVoices.boothVoiceAdd(chapterId, name, characterIds);
    },
    ...system.bindings,
    ...manuscript.bindings,
    manuscriptChapters: async () => {
      const list = await listWithCredits();
      return { project: list.project, chapters: list.chapters.map((chapter) => listedChapter(seededChapter(initial.production, chapter))) };
    },
    // From the paragraphs, as the host reads them: a seeded book's chapters carry no ids of their own.
    manuscriptParagraphIds: async () => {
      const listed = new Set((await chaptersWithCredits()).map((chapter) => chapter.id));
      const byChapter: ParagraphIds = {};
      for (const { id, index, chapterId } of s.paragraphs) if (listed.has(chapterId)) (byChapter[chapterId] ??= []).push({ id, index });
      return wireClone(byChapter);
    },
    // The host's ManuscriptSetChapterKind sends chaptersync:state after a successful change (bindings.go, via linksChanged), so the mock does too.
    manuscriptSetChapterKind: async (chapterId, kind) => {
      const result = await manuscript.bindings.manuscriptSetChapterKind(chapterId, kind);
      chapterTracks.publishLinksChanged();
      return { ...result, chapter: listedChapter(result.chapter) };
    },
    // A credits entry's status lives on the project manifest, not in the manuscript's notes (host: Service.SetChapterStatus).
    manuscriptSetChapterStatus: async (chapter, status) => {
      if (chapter !== 'credits-opening' && chapter !== 'credits-closing')
        return listedChapter(await manuscript.bindings.manuscriptSetChapterStatus(chapter, status));
      await credits.bindings.setCreditsStatus(chapter === 'credits-opening' ? 'opening' : 'closing', status);
      const found = (await chaptersWithCredits()).find((item) => item.id === chapter);
      if (!found) throw new Error(`Unknown chapter: ${chapter}`);
      return listedChapter(found);
    },
    ...settings.bindings,
    ...storyBible.bindings,
    ...character.bindings,
    ...assets.bindings,
    ...proofing.bindings,
    ...createEquivalenceMock(findings.findingsGet),
    ...reaperActions.bindings,
    ...project.bindings,
    ...credits.bindings,
    ...chapterTracks.bindings,
    ...measurement,
    ...renderEncodeMaster,
    ...resavingAfterProfileChange(
      {
        ...deliveryProfiles,
        // The host gives a contract with no payment yet the project's chosen profile's default (SN-P92).
        deliverySelectProfile: async (scope, id, version) => {
          const answer = await deliveryProfiles.deliverySelectProfile(scope, id, version);
          if (scope === 'project' && id !== '') applyProfileDefaultPayment(id);
          return answer;
        },
      },
      resaveReview,
    ),
    ...diagnostics,
    ...editing,
    // Reads the same findings store FindingsReview decides against (src/studio/desktop/internal/editing/scan.go's
    // Candidates), not editingMock's own state: a candidate is seeded like any other finding (`initial.findings`,
    // editingCandidateFor in mockFixtures.ts), so Accept/Dismiss/Defer on it go through the real review binding.
    editingCandidates: async (chapterId) => (await findings.findingsList({ analyzer: 'editing', chapterId })).findings,
    ...cleanupAction,
    ...voiceTracks,
    ...createBookmarksMock(
      manuscriptReady,
      () => s.chapters,
      () => s.paragraphs,
    ),
    ...createVoiceSamplesMock(
      manuscriptReady,
      () => s.chapters,
      () => s.paragraphs,
      initial.voiceSamples,
      merges,
      async () => {
        const kept = (await settings.bindings.settingsForScope('project')).VoiceSamples?.find((field) => field.key === 'storage')?.effectiveValue;
        return kept === 'daw' || kept === 'both' ? kept : 'project';
      },
    ),
    ...createEditLogMock(
      manuscriptReady,
      () => s.chapters,
      () => s.paragraphs,
      (chapterId) => workspace.workspaceAlignment(chapterId),
    ),
    ...createMarksMock(
      manuscriptReady,
      () => s.chapters,
      () => s.paragraphs,
    ),
    ...createScriptPrepMock(manuscriptReady, () => s.chapters),
    ...extraction,
    // The host refuses the whole entry while a suggestion about it still needs verification (GuideMarkReviewed); one name is not refused.
    guideMarkReviewed: async (id, aliasIndex) => {
      if (aliasIndex == null) {
        const waiting = (await extraction.extractionList()).some((suggestion) => suggestion.status === 'needs-verification' && suggestion.entryId === id);
        if (waiting) throw new Error('Verify or reject its suggestions first.');
      }
      return storyBible.bindings.guideMarkReviewed(id, aliasIndex);
    },
    // As the host's GuideDeleteAll: the suggestions first (refused while a scan runs), then the Story Bible.
    guideDeleteAll: async () => {
      const suggestions = clearSuggestions();
      const deleted = await storyBible.bindings.guideDeleteAll();
      return { ...deleted, suggestions };
    },
    ...createEditCutsMock(
      manuscriptReady,
      () => s.chapters,
      () => s.paragraphs,
    ),
    ...createWordFxMock(
      manuscriptReady,
      () => s.chapters,
      () => s.paragraphs,
    ),
    ...createEditStacksMock(manuscriptReady, () => s.chapters),
    ...createReplaceAudioMock({
      ready: manuscriptReady,
      available: async () => {
        const support = (await daw.dawCapabilities()).capabilities.replace_range;
        return support?.available ? null : refusedSupport(support, 'Replacing words with audio is not available here.');
      },
      alignment: workspace.workspaceAlignment,
      paragraphText: (chapterId, paragraphId) => s.paragraphs.find((paragraph) => paragraph.id === paragraphId && paragraph.chapterId === chapterId)?.text,
    }),
    ...createPassageMapMock(
      manuscriptReady,
      () => s.chapters,
      () => s.paragraphs,
    ),
    ...update.bindings,
    ...teleprompter,
    ...coverage,
    ...workspace,
    ...workspaceTakes,
    ...withMapPlacement(
      createTakeEvidenceMock(workspaceTakes),
      workspaceTakes,
      (chapterId) => final.passageMapList(chapterId),
      (chapterId) => s.paragraphs.filter((paragraph) => paragraph.chapterId === chapterId),
    ),
    ...preview,
    ...stages,
    ...proofingRender,
    ...production,
    ...findings,
    ...daw,
    ...dawChoice,
    ...audacityLink,
    ...createHideTakesMock(daw, workspaceTakes),
    // The credits are recorded like a chapter and the host's DawRoll finds their track as it does a chapter's (readaloudreaper.go).
    ...createRollMock(
      daw,
      (chapterId) => manuscriptReady.then(() => /^credits-(opening|closing)$/.test(chapterId) || s.chapters.some((chapter) => chapter.id === chapterId)),
      () => dawControl.recording() && !dawControl.ownTake(),
    ),
    ...createDeleteRangeMock(daw, (chapterId) => manuscriptReady.then(() => s.chapters.some((chapter) => chapter.id === chapterId))),
    ...createFxRangeMock(
      daw,
      (chapterId) => manuscriptReady.then(() => s.chapters.some((chapter) => chapter.id === chapterId)),
      () => workspace.workspaceListFXChains(),
    ),
    ...createStackTakesMock(daw, (chapterId) => manuscriptReady.then(() => s.chapters.some((chapter) => chapter.id === chapterId))),
    ...createSplitTakeMock(daw, (chapterId) => manuscriptReady.then(() => s.chapters.some((chapter) => chapter.id === chapterId))),
    ...createReduceRangeGainMock(daw, (chapterId) => manuscriptReady.then(() => s.chapters.some((chapter) => chapter.id === chapterId))),
    ...createRepairClickMock(daw, (chapterId) => manuscriptReady.then(() => s.chapters.some((chapter) => chapter.id === chapterId))),
    ...createUndoLastMock(daw, undoHistory),
    ...createSaveProjectMock(daw, initial.daw?.neverSaved, initial.daw?.newerTake),
    ...createOpenProjectMock(daw, () => dawControl.openProject('linked')),
    ...createFilesMock(daw, filePreview),
    workspacePreviewTake: previewTakeMock(daw, workspaceTakes.workspaceTakes, filePreview, () => dawControl.recording()),
    ...createMasterFilesMock(daw, lastRunFiles, filePreview),
    ...createBackupsMock(daw, (chapterId) => manuscriptReady.then(() => s.chapters.some((chapter) => chapter.id === chapterId))),
    ...providers,
    ...mastering,
    ...recording,
    // The Booth's Record with the built-in recorder: the recorder and the DAW's transport answer together (bindings_booth_record.go).
    ...createBuiltinBoothRecordMock({
      delegate: teleprompter,
      capabilities: () => daw.dawCapabilities(),
      control: dawControl,
      recorder: { ...recording, ...recorderControl },
      chosenMicrophone: async () => {
        const fields = (await settings.bindings.settingsForScope('global')).Teleprompter ?? [];
        const device = fields.find((field) => field.key === 'input_device');
        return device?.isSet ? device.value : '';
      },
    }),
    ...createPronunciationLookupMock(),
    ...createPronunciationCommonsAudioMock(),
    ...createPronunciationOnlineMock(),
    ...createWorkspaceSnapMock(),
    ...createPronunciationSourcesMock(),
  };
  // An Audacity project's three DAW facts are the Audacity link's, as the host's Bootstrap makes them (bindings_audacity_link.go).
  const withAudacityFacts: NarrationApi = {
    ...base,
    bootstrap: async () => {
      const [boot, link] = await Promise.all([base.bootstrap(), audacityLink.audacityLink()]);
      return link.chosen
        ? { ...boot, dawFileLinked: link.linked, dawReachable: link.state === 'answering', dawProjectMatches: link.openProject === 'linked' }
        : boot;
    },
  };
  // The take the mock's host holds, as its Bootstrap says it (#4769).
  let takeChapterId: string | undefined;
  const withTake: NarrationApi = {
    ...withAudacityFacts,
    // As the host, which lets the chapter go when the take ends in the DAW: only while the DAW's take is still this app's.
    bootstrap: async () => ({ ...(await withAudacityFacts.bootstrap()), ...(takeChapterId && dawControl.ownTake() ? { takeChapterId } : {}) }),
    readAloudRecordStart: async (chapterId) => {
      const answer = await withAudacityFacts.readAloudRecordStart(chapterId);
      if (answer.outcome === 'started') takeChapterId = chapterId;
      return answer;
    },
    readAloudRecordStartAtEnd: async (chapterId) => {
      const answer = await withAudacityFacts.readAloudRecordStartAtEnd(chapterId);
      if (answer.outcome === 'started') takeChapterId = chapterId;
      return answer;
    },
    readAloudRecordStop: async () => {
      takeChapterId = undefined;
      return withAudacityFacts.readAloudRecordStop();
    },
    readAloudRecordStopDawTake: async () => {
      takeChapterId = undefined;
      return withAudacityFacts.readAloudRecordStopDawTake();
    },
  };
  const undone: NarrationApi = { ...withTake, ...recordingUndo(withTake, undoHistory) };
  // The Booth's voice choice over the mock's own voice setup, links and tracks; a record start in a voice folder answers its voice.
  late.boothVoices = createBoothVoiceMock(
    undone,
    // The heading the Booth draws first (`HEADING_TITLE_ID`), or the chapter's first paragraph.
    (chapterId, paragraphId) =>
      paragraphId === 'chapter-heading-title' || s.paragraphs.find((paragraph) => paragraph.chapterId === chapterId)?.id === paragraphId,
  );
  const recorded: NarrationApi = withNoProjectAnswers({ ...undone, ...late.boothVoices }, project.projectFolder);
  const api = initial.invalidPayload ? { ...recorded, ...invalidPayloadOverrides(initial.invalidPayload, recorded) } : recorded;
  const final: NarrationApi = { ...api, ...overrides };
  // A driver (Playwright, a console) plays REAPER's side of the mock DAW from here: kill it, restart it, open another project.
  // A take the narrator stops inside the DAW is over in the recorder too when the app's own recorder is the engine (its device failed).
  const control = {
    ...dawControl,
    stopInDaw: () => {
      const builtinTake = dawControl.state().daw === 'Built-in';
      dawControl.stopInDaw();
      if (builtinTake) void recorderControl.stopTake();
    },
  };
  if (typeof window !== 'undefined') {
    window.__NARRATION_MOCK_DAW__ = control;
    window.__NARRATION_MOCK_BASE__ = api;
  }
  const tracked = initial.heldTracksMs === undefined ? final : withHeldHostReads(final, initial.heldTracksMs);
  return initial.slowReads ? withSlowReads(tracked, initial.slowReads) : tracked;
}

/** `api` with the reads of `slow` (`?mockHold=overview:6s`, `overview:fails`) answering that late, or failing. */
function withSlowReads(api: NarrationApi, slow: NonNullable<MockApiSeed['slowReads']>): NarrationApi {
  const as =
    <A extends unknown[], T>(how: number | 'fails' | undefined, read: (...args: A) => Promise<T>) =>
    (...args: A): Promise<T> => {
      if (how === undefined) return read(...args);
      if (how === 'fails') return Promise.reject(new Error('the mock was told this read fails'));
      return new Promise<T>((resolve, reject) => setTimeout(() => read(...args).then(resolve, reject), how));
    };
  return {
    ...api,
    productionOverview: as(slow.overview, api.productionOverview),
    productionPlan: as(slow.plan, api.productionPlan),
    manuscriptChapters: as(slow.chapters, api.manuscriptChapters),
    pickupsList: as(slow.pickups, api.pickupsList),
    chapterSyncState: as(slow.checks, api.chapterSyncState),
    measureState: as(slow.delivery, api.measureState),
    findingsSummary: as(slow.notes, api.findingsSummary),
    scriptPrepList: as(slow.prep, api.scriptPrepList),
  };
}

/**
 * `api` with the host calls a busy host answers late at launch (#4303: the track list and the chapter links, which parse the saved project) answering `ms` late
 * (`?mockHold=tracks:12s`), or never (`Infinity`). `?mockDawLatency=` models REAPER's slowness behind the host; this models the host's own.
 */
function withHeldHostReads(api: NarrationApi, ms: number): NarrationApi {
  const late =
    <A extends unknown[], T>(read: (...args: A) => Promise<T>) =>
    (...args: A): Promise<T> =>
      Number.isFinite(ms) ? new Promise<T>((resolve, reject) => setTimeout(() => read(...args).then(resolve, reject), ms)) : new Promise<T>(() => {});
  return { ...api, tracksLive: late(api.tracksLive), chapterTrackLinks: late(api.chapterTrackLinks), chapterTrackMapList: late(api.chapterTrackMapList) };
}

/**
 * The mock's take evidence placed as passagetakes/evidence.go places it: `map` for a take whose item and take ids one of the passage map's
 * takes over the passage carries (TK-1 part 2), `aligned` for the rest. The map is read through the api as it was finally built, so a
 * `passageMapList` override places takes too.
 */
function withMapPlacement(
  evidence: TakeEvidenceApi,
  takes: Pick<WorkspaceApi, 'workspaceTakes'>,
  marks: (chapterId: string) => Promise<PassageMark[]>,
  paragraphs: (chapterId: string) => Array<{ id: string; text: string }>,
): TakeEvidenceApi {
  return {
    workspaceTakeEvidence: async (chapterId, firstToken, lastToken) => {
      const answer = await evidence.workspaceTakeEvidence(chapterId, firstToken, lastToken);
      const [view, map] = await Promise.all([takes.workspaceTakes(chapterId, firstToken, lastToken), marks(chapterId).catch((): PassageMark[] => [])]);
      const chapter = paragraphs(chapterId);
      const read = takesPerParagraph(map, chapter);
      const over = chapter.slice(answer.firstParagraph, answer.lastParagraph + 1).flatMap((paragraph) => read.get(paragraph.id) ?? []);
      const mapped = (id: string) => {
        const candidate = view.candidates.find((c) => c.id === id);
        return (
          !!candidate &&
          over.some((span) => span.itemGuid !== '' && span.takeGuid !== '' && span.itemGuid === candidate.itemGuid && span.takeGuid === candidate.takeGuid)
        );
      };
      return { ...answer, takes: answer.takes.map((take) => ({ ...take, via: mapped(take.id) ? 'map' : 'aligned' })) };
    },
  };
}

/** WorkspaceHideTakes as bindings_workspace_hide.go answers it: the takes capability's sentence first, then the passage's candidates
 * as `workspaceTakes` offers them; an id it does not offer is stale, and only a take of the passage's own item can be kept. */
function createHideTakesMock(daw: DawCapabilitiesApi, takes: Pick<WorkspaceApi, 'workspaceTakes'>): DawHideTakesApi {
  const refused = (sentence: string, stale = false): DawResult => ({
    ok: false,
    changed: false,
    message: sentence,
    undoSteps: 0,
    refused: sentence,
    ...(stale ? { code: 'stale' as const } : {}),
  });
  return {
    workspaceHideTakes: async (chapterId, firstToken, lastToken, keepCandidateId) => {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.takes;
      if (!support?.available) return refusedSupport(support);
      const { candidates } = await takes.workspaceTakes(chapterId, firstToken, lastToken);
      const keep = candidates.find((candidate) => candidate.id === keepCandidateId);
      if (!keep) return refused(DAW_ANSWERS.staleHide, true);
      if (keep.source !== 'item_take') return refused(DAW_ANSWERS.hideNotOnItem);
      if (!keep.usable) return refused(keep.reason ?? DAW_ANSWERS.hideNotOnItem);
      const hidden = takesHiddenOf(setup, candidates.filter((candidate) => candidate.source === 'item_take' && candidate.id !== keep.id).length);
      return { ok: true, changed: hidden.changed, message: hidden.message, undoSteps: hidden.changed ? 1 : 0 };
    },
  };
}

const refusedResult = (sentence: string): DawResult => ({ ok: false, changed: false, message: sentence, undoSteps: 0, refused: sentence });

/** A capability's own refusal, with `daw_off` where the DAW is off (`dawport.RefusedSupport`). */
const refusedSupport = (support: { message?: string; reason?: string } | undefined, otherwise = ''): DawResult => {
  const result = refusedResult(support?.message || otherwise);
  const code = dawOffCode(support?.reason);
  return code ? { ...result, code } : result;
};

/** DawRoll as bindings_daw_roll.go answers it: the punch capability's sentence first, then the time, the chapter (one the manuscript
 * does not have rejects), and the confirmation where punch is destructive; then what the launch's DAW answers a roll. */
function createRollMock(daw: DawCapabilitiesApi, hasChapter: (chapterId: string) => Promise<boolean>, recordingNotOurs: () => boolean): DawRollApi {
  return {
    dawRoll: async (chapterId, at, confirmed) => {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.punch;
      if (!support?.available) return refusedSupport(support);
      if (!Number.isFinite(at) || at < 0) return refusedResult(DAW_ANSWERS.rollBadTime);
      if (!(await hasChapter(chapterId))) throw new Error('that chapter is not part of the current manuscript');
      if (support.destructive && !confirmed) return refusedResult(DAW_ANSWERS.rollConfirm);
      // The bridge rolls only a take it started.
      if (recordingNotOurs()) return refusedResult('REAPER is not recording anything this app started, so nothing was rolled.');
      const rolled = rolledOf(setup, at);
      return { ok: true, changed: true, message: rolled.message, undoSteps: rolled.undoSteps };
    },
  };
}

/** The mock's longest file preview, bridge.MaxPreviewSeconds. */
const MAX_PREVIEW_SECONDS = 60;

/** Whether a file preview the mock started (Play the quietest 5 s, a take's audition) is still playing, for DawStopFilePreview's answer. */
type FilePreviewState = {
  playing: boolean;
  /** Who hears where a take's preview is (subscribeDawPreview). */
  listeners: Set<(position: DawPreviewPosition) => void>;
  timer?: ReturnType<typeof setInterval>;
};

/** How often the mock's take preview says where it is, as the script does (narration_media_file.lua, at most five times a second). */
const PREVIEW_HEAD_MS = 250;

function endPreview(preview: FilePreviewState): void {
  if (preview.timer !== undefined) clearInterval(preview.timer);
  preview.timer = undefined;
}

/** A take's preview as the script streams it: where it is while it plays, then once that it is over. */
function streamPreview(preview: FilePreviewState, takeId: string, length: number): void {
  endPreview(preview);
  const started = Date.now();
  preview.timer = setInterval(() => {
    const elapsed = Math.min((Date.now() - started) / 1000, length);
    const over = elapsed >= length;
    if (over) {
      endPreview(preview);
      preview.playing = false;
    }
    for (const listener of preview.listeners) listener({ takeId, elapsed, length, over });
  }, PREVIEW_HEAD_MS);
}

/** DawStopFilePreview as bindings_daw_files.go answers it: the capability's sentence first, then whether a preview was playing. */
function createFilesMock(daw: DawCapabilitiesApi, preview: FilePreviewState): DawFilesApi {
  const ok = (message: string): DawResult => ({ ok: true, changed: false, message, undoSteps: 0 });
  return {
    dawStopFilePreview: async () => {
      const support = (await daw.dawCapabilities()).capabilities.file_preview;
      if (!support?.available) return refusedSupport(support);
      const was = preview.playing;
      preview.playing = false;
      endPreview(preview);
      return ok(was ? DAW_ANSWERS.fileStopped : DAW_ANSWERS.fileNothingPlaying);
    },
    subscribeDawPreview: (onUpdate) => {
      preview.listeners.add(onUpdate);
      return () => void preview.listeners.delete(onUpdate);
    },
  };
}

/** WorkspacePreviewTake as bindings_workspace_take_preview.go answers it: a take the passage no longer offers is refused stale, an
 * unusable or empty one with its sentence, then the file_preview capability's sentence, then a recording DAW's; else the take's own first minute plays. */
function previewTakeMock(
  daw: DawCapabilitiesApi,
  takes: WorkspaceApi['workspaceTakes'],
  playing: FilePreviewState,
  recording: () => boolean,
): WorkspaceApi['workspacePreviewTake'] {
  return async (chapterId, firstToken, lastToken, candidateId) => {
    const take = (await takes(chapterId, firstToken, lastToken)).candidates.find((candidate) => candidate.id === candidateId);
    if (!take) return { ...refusedResult(DAW_ANSWERS.takePreviewNotOffered), code: 'stale' };
    if (!take.usable) return refusedResult(take.reason ?? '');
    if (take.sourceLength <= 0 || !take.sourceFile) return refusedResult(DAW_ANSWERS.takePreviewEmpty);
    const setup = await daw.dawCapabilities();
    const preview = setup.capabilities.file_preview;
    if (!preview?.available) return refusedSupport(preview);
    // The bridge refuses a preview while the DAW records (narration_media_file.lua, bindings_daw_files.go).
    if (recording()) return { ...refusedResult(`${setup.daw} is recording. Stop recording first.`), code: 'recording' };
    const message = filePreviewAnswer(take.sourceFile, take.sourceStart, Math.min(take.sourceLength, MAX_PREVIEW_SECONDS));
    playing.playing = true;
    streamPreview(playing, candidateId, Math.min(take.sourceLength, MAX_PREVIEW_SECONDS));
    return { ok: true, changed: false, message, undoSteps: 0 };
  };
}

/** MasterPlayQuietest and MasterOpenInDaw as bindings_master_files.go answers them: the capability's sentence first, then a file that
 * is not in the mock's last measurement (code stale), then a file with no quietest window; the mock's files are always there. */
function createMasterFilesMock(daw: DawCapabilitiesApi, lastRun: () => readonly MeasureFileResult[], playing: FilePreviewState): MasterFilesApi {
  const ok = (message: string): DawResult => ({ ok: true, changed: false, message, undoSteps: 0 });
  const stale = (): DawResult => ({ ...refusedResult(DAW_ANSWERS.masterNotInRun), code: 'stale' });
  return {
    masterPlayQuietest: async (fileId) => {
      const preview = (await daw.dawCapabilities()).capabilities.file_preview;
      if (!preview?.available) return refusedSupport(preview);
      const file = lastRun().find((candidate) => candidate.path === fileId);
      if (!file) return stale();
      const stretch = quietestOf(file);
      if ('refused' in stretch) return refusedResult(stretch.refused);
      playing.playing = true;
      return ok(stretch.message);
    },
    masterOpenInDaw: async (fileId) => {
      const setup = await daw.dawCapabilities();
      const reveal = setup.capabilities.file_reveal;
      if (!reveal?.available) return refusedSupport(reveal);
      if (!lastRun().some((candidate) => candidate.path === fileId)) return stale();
      return ok(fileRevealAnswer(fileId, setup.daw));
    },
  };
}

/** DawDeleteRange as bindings_daw_range.go answers it: the cut_range capability's sentence first, then the mode, the fade, the pad and
 * room tone with `close`, then a chapter the manuscript does not have or a range read backwards (code stale); then what the launch's DAW
 * answers a cut. The mock's chapters have room tone marked. */
function createDeleteRangeMock(daw: DawCapabilitiesApi, hasChapter: (chapterId: string) => Promise<boolean>): DawDeleteRangeApi {
  return {
    dawDeleteRange: async (chapterId, firstToken, lastToken, mode, fadeMs, padMs, roomTone, said) => {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.cut_range;
      if (!support?.available) return refusedSupport(support);
      if (mode !== 'close' && mode !== 'gap') return refusedResult(DAW_ANSWERS.cutBadMode);
      if (!Number.isInteger(fadeMs) || fadeMs < 0 || fadeMs > 500) return refusedResult(DAW_ANSWERS.cutBadFade);
      if (!Number.isInteger(padMs) || padMs < 0 || padMs > 500) return refusedResult(DAW_ANSWERS.cutBadPad);
      if (roomTone && mode !== 'gap') return refusedResult(DAW_ANSWERS.cutRoomToneNeedsGap);
      if (!(await hasChapter(chapterId)) || noRange(firstToken, lastToken, said.length)) return { ...refusedResult(DAW_ANSWERS.rangeStale), code: 'stale' };
      const cut = rangeCutOf(setup, (firstToken < 0 ? 0 : lastToken - firstToken + 1) + said.length);
      return { ok: true, changed: true, message: cut.message, undoSteps: cut.undoSteps, ...(cut.steps ? { steps: cut.steps } : {}) };
    },
    /** DawTrimRange: the same capability first, then the host's checks; the mock reads no track, so the items are DAW_PROJECT.trimItems. */
    dawTrimRange: async (chapterId, itemId, start, end, fadeMs) => {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.cut_range;
      if (!support?.available) return refusedSupport(support);
      const project = { ...DAW_PROJECT, chapterIds: (await hasChapter(chapterId)) ? [chapterId] : [] };
      const answer = trimRangeAnswerOf(setup, project, chapterId, itemId, start, end, fadeMs);
      return 'refused' in answer ? { ...refusedResult(answer.refused), ...(answer.stale ? { code: 'stale' as const } : {}) } : answer.result;
    },
    /** DawLocateGaps: the mock reads no track, so each gap is where it was asked. */
    dawLocateGaps: async (_chapterId, gaps) => ({ places: gaps.map((gap) => ({ ...gap })) }),
  };
}

/** DawApplyFxToRange and DawRemoveFxFromRange as bindings_daw_fx_range.go answers them: the fx_range capability's sentence first, then an
 * apply's fade, then a chapter the manuscript does not have or a range read backwards (code stale), then the chain (an apply's must be one
 * the workspace's chain list names, a removal's a plain chain name); then what the launch's DAW answers. */
function createFxRangeMock(
  daw: DawCapabilitiesApi,
  hasChapter: (chapterId: string) => Promise<boolean>,
  listChains: () => Promise<{ names: string[] }>,
): DawFxRangeApi {
  const stale = { ...refusedResult(DAW_ANSWERS.rangeStale), code: 'stale' as const };
  return {
    dawApplyFxToRange: async (chapterId, firstToken, lastToken, chainName, fadeMs) => {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.fx_range;
      if (!support?.available) return refusedSupport(support);
      if (!Number.isInteger(fadeMs) || fadeMs < 0 || fadeMs > 500) return refusedResult(DAW_ANSWERS.cutBadFade);
      if (!(await hasChapter(chapterId)) || firstToken < 0 || lastToken < firstToken) return stale;
      let names: string[];
      try {
        names = (await listChains()).names;
      } catch (error) {
        return refusedResult(error instanceof Error ? error.message : String(error));
      }
      if (!names.includes(chainName)) return refusedResult(DAW_ANSWERS.fxBadChain);
      const fx = fxRangeOf(setup, chainName, lastToken - firstToken + 1);
      return { ok: true, changed: true, message: fx.message, undoSteps: fx.undoSteps, ...(fx.steps ? { steps: fx.steps } : {}) };
    },
    dawRemoveFxFromRange: async (chapterId, firstToken, lastToken, chainName) => {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.fx_range;
      if (!support?.available) return refusedSupport(support);
      if (!(await hasChapter(chapterId)) || firstToken < 0 || lastToken < firstToken) return stale;
      if (chainName === DAW_CHOSEN_CHAIN) {
        const off = fxChosenRemovedOf(setup);
        return 'refused' in off ? refusedResult(off.refused) : off.result;
      }
      if (!plainChainName(chainName)) return refusedResult(DAW_ANSWERS.fxBadChain);
      const fx = fxRangeRemovedOf(setup, chainName);
      return { ok: true, changed: true, message: fx.message, undoSteps: fx.undoSteps, ...(fx.steps ? { steps: fx.steps } : {}) };
    },
    dawFxRangeParams: async (chapterId, firstToken, lastToken, chainName) => {
      const none = (result: DawResult) => ({ result, settings: [], truncated: false, bypassed: false });
      const checked = await checkTarget(chapterId, firstToken, lastToken, chainName);
      if ('refused' in checked) return none(checked.refused);
      const answer = fxRangeParamsAnswerOf(checked.setup, chainName);
      return 'refused' in answer ? none(refusedResult(answer.refused)) : answer.settings;
    },
    dawSetFxRangeParam: async (chapterId, firstToken, lastToken, chainName, fx, index, value) => {
      const checked = await checkTarget(chapterId, firstToken, lastToken, chainName);
      if ('refused' in checked) return checked.refused;
      const answer = fxRangeSetAnswerOf(checked.setup, chainName, fx, index, value);
      return 'refused' in answer ? refusedResult(answer.refused) : answer.result;
    },
    dawBypassFxRange: async (chapterId, firstToken, lastToken, chainName, bypass) => {
      const checked = await checkTarget(chapterId, firstToken, lastToken, chainName);
      if ('refused' in checked) return checked.refused;
      const answer = fxRangeBypassAnswerOf(checked.setup, chainName, bypass);
      return 'refused' in answer ? refusedResult(answer.refused) : answer.result;
    },
    dawCompareFxRange: async (chapterId, firstToken, lastToken, chainName) => {
      const checked = await checkTarget(chapterId, firstToken, lastToken, chainName);
      if ('refused' in checked) return { result: checked.refused, pass: 0 };
      const answer = fxRangeCompareAnswerOf(checked.setup, chainName);
      return 'refused' in answer ? { result: refusedResult(answer.refused), pass: 0 } : answer.compare;
    },
    dawChooseFxForRange: async (chapterId, firstToken, lastToken, fadeMs) => {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.fx_range;
      if (!support?.available) return refusedSupport(support);
      if (!Number.isInteger(fadeMs) || fadeMs < 0 || fadeMs > 500) return refusedResult(DAW_ANSWERS.cutBadFade);
      if (!(await hasChapter(chapterId)) || firstToken < 0 || lastToken < firstToken) return stale;
      const opened = fxChooseAnswerOf(setup, lastToken - firstToken + 1);
      return 'refused' in opened ? refusedResult(opened.refused) : opened.result;
    },
    dawChosenFxForRange: async (chapterId, firstToken, lastToken) => {
      const none = (result: DawResult) => ({ result, fx: [], label: '', chainOpen: false, truncated: false });
      const checked = await checkTarget(chapterId, firstToken, lastToken, DAW_CHOSEN_CHAIN);
      if ('refused' in checked) return none(checked.refused);
      const answer = fxChosenAnswerOf(checked.setup);
      return 'refused' in answer ? none(refusedResult(answer.refused)) : answer.choice;
    },
    dawStopFxCompare: async () => {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.fx_range;
      if (!support?.available) return refusedSupport(support);
      return fxCompareStopAnswerOf(setup);
    },
  };

  /** The checks DawFxRangeParams, DawSetFxRangeParam, DawBypassFxRange and DawCompareFxRange share with a removal, in the host's order. */
  async function checkTarget(
    chapterId: string,
    firstToken: number,
    lastToken: number,
    chainName: string,
  ): Promise<{ refused: DawResult } | { setup: Awaited<ReturnType<DawCapabilitiesApi['dawCapabilities']>> }> {
    const setup = await daw.dawCapabilities();
    const support = setup.capabilities.fx_range;
    if (!support?.available) return { refused: refusedSupport(support) };
    if (!(await hasChapter(chapterId)) || firstToken < 0 || lastToken < firstToken) return { refused: stale };
    if (!plainChainName(chainName) && chainName !== DAW_CHOSEN_CHAIN) return { refused: refusedResult(DAW_ANSWERS.fxBadChain) };
    return { setup };
  }
}

/** DawSplitTake as bindings_daw_split.go answers it: the takes capability's sentence first, then a time that is not one, then a chapter the
 * manuscript does not have or a take the sample project's track does not hold, and a cut outside it (code stale); then what the launch's
 * DAW answers. The mock reads no track, so the takes are the fixtures' DAW_PROJECT.splitTakes. */
function createSplitTakeMock(daw: DawCapabilitiesApi, hasChapter: (chapterId: string) => Promise<boolean>): DawSplitTakeApi {
  return {
    async dawSplitTake(chapterId, takeId, at) {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.takes;
      if (!support?.available) return refusedSupport(support);
      if (!Number.isFinite(at) || at < 0) return refusedResult(DAW_ANSWERS.splitBadTime);
      const take = (await hasChapter(chapterId)) ? DAW_PROJECT.splitTakes?.[takeId] : undefined;
      if (!take) return { ...refusedResult(splitTakeStaleAnswer(setup.daw)), code: 'stale' };
      if (at <= take.start || at >= take.start + take.length) return { ...refusedResult(splitOutsideAnswer(setup.daw)), code: 'stale' };
      const split = takeSplitOf(setup);
      return 'refused' in split ? refusedResult(split.refused) : { ok: true, changed: true, message: split.message, undoSteps: 1 };
    },
  };
}

/** DawReduceRangeGain as bindings_daw_reduce_range_gain.go answers it: the range_gain capability's sentence first, then the dB and the
 * stretches' shape, then a chapter the manuscript does not have or a take the sample project's track does not hold, and a stretch outside
 * the part of the file it plays (code stale); then what the launch's DAW answers. The mock reads no track, so the takes are the
 * fixtures' DAW_PROJECT.gainTakes. */
function createReduceRangeGainMock(daw: DawCapabilitiesApi, hasChapter: (chapterId: string) => Promise<boolean>): DawReduceRangeGainApi {
  return {
    async dawReduceRangeGain(chapterId, takeId, stretches, reduceDb) {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.range_gain;
      if (!support?.available) return refusedSupport(support);
      const project = { ...DAW_PROJECT, chapterIds: (await hasChapter(chapterId)) ? [chapterId] : [] };
      const answer = rangeGainAnswerOf(setup, project, chapterId, takeId, stretches, reduceDb);
      if ('result' in answer) return answer.result;
      return answer.stale ? { ...refusedResult(answer.refused), code: 'stale' } : refusedResult(answer.refused);
    },
  };
}

/** DawRepairClick as bindings_daw_repair_click.go answers it: the click_repair capability's sentence first, then the clicks' shape, then a
 * chapter the manuscript does not have or a take the sample project's track does not hold, and a click outside the part of the file it
 * plays (code stale); then what the launch's DAW answers. The mock reads no track, so the takes are the fixtures' DAW_PROJECT.clickTakes. */
function createRepairClickMock(daw: DawCapabilitiesApi, hasChapter: (chapterId: string) => Promise<boolean>): DawRepairClickApi {
  return {
    async dawRepairClick(chapterId, takeId, clicks) {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.click_repair;
      if (!support?.available) return refusedSupport(support);
      const project = { ...DAW_PROJECT, chapterIds: (await hasChapter(chapterId)) ? [chapterId] : [] };
      const answer = repairClickAnswerOf(setup, project, chapterId, takeId, clicks);
      if ('result' in answer) return answer.result;
      return answer.stale ? { ...refusedResult(answer.refused), code: 'stale' } : refusedResult(answer.refused);
    },
  };
}

/** The DAW edits that add an undo point, each answering as `api` does and leaving the label REAPER's script closes its block with on
 * `history` when it added one (MOCK_DAW_UNDO_LABELS). */
function recordingUndo(
  api: NarrationApi,
  history: MockUndoHistory,
): Pick<
  NarrationApi,
  | 'workspaceHideTakes'
  | 'dawDeleteRange'
  | 'dawTrimRange'
  | 'dawApplyFxToRange'
  | 'dawRemoveFxFromRange'
  | 'dawSetFxRangeParam'
  | 'dawBypassFxRange'
  | 'dawStackTakes'
  | 'dawUnstackTakes'
  | 'dawSplitTake'
  | 'dawReduceRangeGain'
  | 'dawRepairClick'
  | 'levelMatchApply'
  | 'readAloudRecordStop'
  | 'readAloudRecordStopDawTake'
  | 'dawReplaceRange'
  | 'dawRestoreReplacement'
  | 'dawUseRetake'
  | 'dawRestoreRetake'
> {
  const labels = MOCK_DAW_UNDO_LABELS;
  const record =
    <A extends unknown[]>(label: string | ((...args: NoInfer<A>) => string), call: (...args: A) => Promise<DawResult>) =>
    async (...args: A) =>
      history.record(typeof label === 'string' ? label : label(...args), await call(...args));
  return {
    workspaceHideTakes: record(labels.hideTakes, api.workspaceHideTakes),
    dawDeleteRange: record(labels.cut, api.dawDeleteRange),
    dawTrimRange: record(labels.cut, api.dawTrimRange),
    dawApplyFxToRange: record(labels.addChain, api.dawApplyFxToRange),
    dawRemoveFxFromRange: record(labels.removeChain, api.dawRemoveFxFromRange),
    dawSetFxRangeParam: record(labels.setParam, api.dawSetFxRangeParam),
    dawBypassFxRange: record((...args: Parameters<NarrationApi['dawBypassFxRange']>) => (args[4] ? labels.bypass : labels.enable), api.dawBypassFxRange),
    dawStackTakes: record(labels.stack, api.dawStackTakes),
    dawUnstackTakes: record(labels.unstack, api.dawUnstackTakes),
    dawSplitTake: record(labels.split, api.dawSplitTake),
    dawReduceRangeGain: record(labels.reduceGain, api.dawReduceRangeGain),
    dawRepairClick: record(labels.repairClicks, api.dawRepairClick),
    levelMatchApply: async (...args) => {
      const result = await api.levelMatchApply(...args);
      if (result.changed.length) history.push(labels.levelMatch, 1);
      return result;
    },
    // A replacement and a put-back each leave one point (narration_replace.lua), which replace_range and restore_replacement undo.
    dawReplaceRange: async (...args) => {
      const answer = await api.dawReplaceRange(...args);
      history.record(labels.replace, answer.result);
      return answer;
    },
    dawRestoreReplacement: async (...args) => {
      const answer = await api.dawRestoreReplacement(...args);
      history.record(labels.restoreReplacement, answer.result);
      return answer;
    },
    dawUseRetake: async (...args) => {
      const answer = await api.dawUseRetake(...args);
      history.record(labels.useRetake, answer.result);
      return answer;
    },
    dawRestoreRetake: async (...args) => {
      const answer = await api.dawRestoreRetake(...args);
      history.record(labels.restoreRetake, answer.result);
      return answer;
    },
    // A stopped take leaves REAPER's own points (one per stop), which record_take undoes.
    readAloudRecordStop: async () => {
      const result = await api.readAloudRecordStop();
      if (result.outcome === 'stopped') history.push(labels.recordedMedia, result.undoPoints ?? 0);
      return result;
    },
    readAloudRecordStopDawTake: async () => {
      const result = await api.readAloudRecordStopDawTake();
      if (result.outcome === 'stopped') history.push(labels.recordedMedia, result.undoPoints ?? 0);
      return result;
    },
  };
}

/** DawSaveProject as bindings_daw_save_project.go answers it on a setup whose DAW can save: the save_project capability's refusal, or the
 * save with what the mock project holds. */
function createSaveProjectMock(daw: DawCapabilitiesApi, neverSaved = false, newerTake = false): DawSaveProjectApi {
  // A take recorded since the last save (`seed.newerTake`) is in the saved project once the DAW saves it.
  let unsaved = newerTake;
  return {
    async dawSaveProject() {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.save_project;
      if (!support?.available) return refusedSupport(support);
      if (neverSaved) return refusedResult(DAW_ANSWERS.projectNeverSaved);
      unsaved = false;
      return { ok: true, changed: false, message: DAW_ANSWERS.projectSaved, undoSteps: 0 };
    },
    async chapterNewerTake() {
      const setup = await daw.dawCapabilities();
      return { newer: unsaved && setup.capabilities.track_state?.available === true };
    },
  };
}

/** DawOpenProject as bindings_daw_open_project.go answers it: the open_project capability's refusal, or the linked project brought in front (`bringLinked`). */
function createOpenProjectMock(daw: DawCapabilitiesApi, bringLinked: () => void): DawOpenProjectApi {
  return {
    async dawOpenProject() {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.open_project;
      if (!support?.available) return refusedSupport(support);
      bringLinked();
      return { ok: true, changed: false, message: DAW_ANSWERS.projectOpened, undoSteps: 0 };
    },
  };
}

/** DawLastAction and DawUndoLast as bindings_daw_undo_last.go answers them over the mock's undo history: a kind the host does not know
 * rejects; the undo_last capability's refusal is `unknown` for a read and its sentence for an undo; then what REAPER answers. */
function createUndoLastMock(daw: DawCapabilitiesApi, history: MockUndoHistory): DawUndoLastApi {
  const unknownKind = (kind: string) => new Error(`${kind} is not a kind of action the app can read or undo in the DAW`);
  return {
    async dawLastAction(kind) {
      if (!knownActionKind(kind)) throw unknownKind(kind);
      const setup = await daw.dawCapabilities();
      return setup.capabilities.undo_last?.available ? history.lastAction(kind) : 'unknown';
    },
    async dawUndoLast(kind, steps) {
      if (!knownActionKind(kind)) throw unknownKind(kind);
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.undo_last;
      if (!support?.available) return refusedSupport(support);
      return history.undoLast(setup, kind, steps);
    },
  };
}

/** DawStackTakes and DawUnstackTakes as bindings_daw_stack.go answers them: the stack_takes capability's sentence first, then no passage
 * named, then a chapter the manuscript does not have or a passage id that is not the host's `pm-<chapter>-<paragraph>` for it (code
 * stale); then what the launch's DAW answers, each named passage standing for one retry, since the mock records no passage map. */
function createStackTakesMock(daw: DawCapabilitiesApi, hasChapter: (chapterId: string) => Promise<boolean>): DawStackTakesApi {
  const restack = async (chapterId: string, passageIds: string[], unstack: boolean): Promise<DawResult> => {
    const setup = await daw.dawCapabilities();
    const support = setup.capabilities.stack_takes;
    if (!support?.available) return refusedSupport(support);
    if (passageIds.length === 0) return refusedResult(nothingToStackAnswer(setup.daw));
    if (!(await hasChapter(chapterId)) || passageIds.some((id) => !id.startsWith(`pm-${chapterId}-`))) {
      return { ...refusedResult(DAW_ANSWERS.stackNotAPassage), code: 'stale' };
    }
    const stack = stackOf(setup, new Set(passageIds).size, unstack);
    return { ok: true, changed: true, message: stack.message, undoSteps: stack.undoSteps, ...(stack.steps ? { steps: stack.steps } : {}) };
  };
  return {
    dawStackTakes: (chapterId, passageIds) => restack(chapterId, passageIds, false),
    dawUnstackTakes: (chapterId, passageIds) => restack(chapterId, passageIds, true),
  };
}

/** DawBackupAround, DawRestoreBackup and DawBackups as bindings_daw_backups.go answers them: the backups capability's sentence first, then
 * a label the host would not keep, then a chapter the manuscript does not have or tokens that are no range (code stale); then the
 * Audacity adapter's answers over a table the mock keeps (MockBackupTable). DawBackups reads the table on any launch. */
function createBackupsMock(daw: DawCapabilitiesApi, hasChapter: (chapterId: string) => Promise<boolean>): DawBackupsApi {
  const table = new MockBackupTable();
  return {
    async dawBackupAround(chapterId, firstToken, lastToken, label, said) {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.backups;
      if (!support?.available) return refusedSupport(support);
      if (!backupLabelOk(label)) return refusedResult(DAW_ANSWERS.backupLabel);
      if (!(await hasChapter(chapterId)) || noRange(firstToken, lastToken, said.length)) return { ...refusedResult(DAW_ANSWERS.rangeStale), code: 'stale' };
      return table.backup(setup, chapterId, firstToken, lastToken, label);
    },
    async dawRestoreBackup(backupId) {
      const setup = await daw.dawCapabilities();
      const support = setup.capabilities.backups;
      if (!support?.available) return refusedSupport(support);
      return table.restore(setup, backupId);
    },
    dawBackups: () => Promise.resolve({ schemaVersion: 1, backups: table.list() }),
  };
}

/** Alice's "and even if my head would go through," in Chapter 1, attributed to her, as a cue the Booth reads as one line. */
/**
 * The fixture cues, each on a paragraph of the loaded text. A cue whose paragraph the loaded book does not have in its chapter (the
 * demo book numbers its paragraphs differently from the fixture) moves to the paragraph that holds its words, so the line the rules
 * leave unknown is a line the reader draws. One whose words the book does not have stays as it was.
 */
function placedInText(cues: readonly GuideDialogueCue[], paragraphs: readonly ManuscriptParagraph[]): GuideDialogueCue[] {
  return cues.map((cue) => {
    if (paragraphs.some((each) => each.id === cue.paragraphId && each.chapterId === cue.chapterId)) return cue;
    const words = cue.quote_text.replace(/[.,!?]+$/, '');
    const paragraph = paragraphs.find((each) => each.text.includes(words));
    if (!paragraph) return cue;
    const start = paragraph.text.indexOf(words);
    return {
      ...cue,
      chapterId: paragraph.chapterId,
      paragraphId: paragraph.id,
      quote_start: start,
      quote_end: start + words.length,
      quote_text: words,
      evidence: { ...cue.evidence, chapterId: paragraph.chapterId, paragraphId: paragraph.id, excerpt: words },
    };
  });
}

function aliceSpeaks(paragraphs: readonly ManuscriptParagraph[]): GuideDialogueCue[] {
  const words = 'and even if my head would go through,';
  const paragraph = paragraphs.find((each) => each.chapterId === 'chapter-1' && each.text.includes(words));
  if (!paragraph) return [];
  // The quotation marks around the words, whichever the text uses.
  const start = paragraph.text.indexOf(words) - 1;
  return [
    {
      id: 'cue-voices-alice',
      chapterId: 'chapter-1',
      paragraphId: paragraph.id,
      quote_start: start,
      quote_end: start + words.length + 2,
      // As the host: the offsets take in the marks, the words do not.
      quote_text: words,
      speaker_entity_id: 'alice',
      speaker_source: 'tag',
      evidence: { chapterId: 'chapter-1', paragraphId: paragraph.id, excerpt: words, tag: 'thought poor Alice' },
      corrected: false,
    },
  ];
}
