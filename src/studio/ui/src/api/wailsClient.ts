import { parseWire, parseWireJson, type WireContext } from './wire/parseWire';
import { isWireError, WireError } from './wire/WireError';
import { createLiveHealth } from './wire/liveHealth';
import type { InferOutput, StandardSchemaV1 } from './wire/standardSchema';
import { voidResult } from './schemas/base';
import {
  chapterListSchema,
  fileSelectionSchema,
  manuscriptDroppedSchema,
  notesSchema,
  chapterKindResultSchema,
  chapterSchema,
  paragraphIdsSchema,
  paragraphsSchema,
  readerStateSchema,
  manuscriptSearchResultSchema,
  workJobSchema,
} from './schemas/manuscript';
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
  creditsProjectValuesResultSchema,
  creditsRecordedLengthsSchema,
  creditsSetupStateSchema,
  creditsRenderResultSchema,
  creditsStatusesSchema,
  creditTemplateSchema,
  creditsChangedSchema,
  creditTemplatesSchema,
  retailSampleAnswerSchema,
} from './schemas/credits';
import { dawCatalogListSchema } from './schemas/dawCatalog';
import {
  dawBackupsFileSchema,
  dawCapabilitiesSchema,
  audacityLinkSchema,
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
  dawProjectStateSchema,
  chapterNewerTakeSchema,
  dawGapPlacesSchema,
  dawResultSchema,
  dawProjectEditedSchema,
  wordTimesSchema,
  dawTransportSchema,
  dawRecordEndedSchema,
} from './schemas/daw';
import { providerCapabilitiesSchema } from './schemas/providers';
import {
  pronunciationCandidateSchema,
  pronunciationCandidatesSchema,
  pronunciationSourcesSchema,
  userDictionaryWordSchema,
} from './schemas/pronunciationSources';
import { takeEvidenceResultSchema } from './schemas/takeEvidence';
import { pronunciationOnlineKeyStatusSchema, pronunciationOnlineResultSchema } from './schemas/pronunciationOnline';
import { masteringProvidersSchema } from './schemas/mastering';
import { recorderDevicesResultSchema, recorderLevelSchema, recorderStateSchema } from './schemas/recording';
import { chapterSyncPreviewSchema, chapterSyncStateSchema } from './schemas/chapterSync';
import {
  guideCreatedSchema,
  guideDeletedSchema,
  guideDialogueCuesSchema,
  restoredSpeakersSchema,
  speakerAttributionSchema,
  guideEntitiesSchema,
  guideAliasRemoveResultSchema,
  guideMergeResultSchema,
  guidePreviewSchema,
  guidePronunciationSchema,
  guideTypesChangedSchema,
  guideTypesSchema,
} from './schemas/storyBible';
import { approvedCharacterReferencesSchema, characterRegionsSchema, characterReferenceSchema } from './schemas/character';
import { settingsForScopeSchema } from './schemas/settings';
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
  trackSelectResultSchema,
} from './schemas/chapterTrackMap';
import { deliveryReportExportSchema, measureJobSchema, measurePickResultSchema } from './schemas/measure';
import { deliveryProfileSchema, deliveryProfilesStateSchema } from './schemas/deliveryProfiles';
import { diagnosticsJobSchema } from './schemas/diagnostics';
import { coverageStartOptions } from './coverageOptions';
import {
  coverageEnginesSchema,
  coverageGapReviewsSchema,
  coverageResultSchema,
  coverageStartResultSchema,
  coverageStateSchema,
  coverageWorkerPlanSchema,
} from './schemas/coverage';
import { editingCandidatesSchema, editingSourceChoiceSchema, editingStartResultSchema, editingStateSchema } from './schemas/editing';
import {
  workspaceAlignmentResultSchema,
  workspaceFXChainsResultSchema,
  workspacePeaksResultSchema,
  workspaceTakesResultSchema,
  workspaceUseTakeResultSchema,
  workspaceProjectFxResultSchema,
} from './schemas/workspace';
import { pinnedPreviewSchema, previewResultSchema } from './schemas/preview';
import { stageDecisionResultSchema, stageRecommendationsSchema } from './schemas/stages';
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
import { workspaceSnapResultSchema } from './schemas/workspaceSnap';
import { findingMarkerSchema, findingNavigationSchema, findingSchema, findingsPageSchema, findingsSummarySchema } from './schemas/findings';
import { assetCatalogSchema, assetFolderPickSchema, assetInstallJobSchema, assetMoveStateSchema, assetVerifyResultSchema } from './schemas/assets';
import { ttsInstallJobSchema } from './schemas/tts';
import { updateJobSchema, updateStatusSchema } from './schemas/update';
import { startResultSchema, whisperInstallJobSchema } from './schemas/whisper';
import {
  bootstrapSchema,
  diagnosticsPreviewSchema,
  saveDiagnosticsResultSchema,
  traceBatchResultSchema,
  jobEndedSchema,
  noticeSchema,
  projectAttachStateSchema,
  readySchema,
  windowCloseRequestedSchema,
  windowZoomSchema,
} from './schemas/system';
import {
  TELEPROMPTER_EVENT_TYPES,
  readAloudReaperStateSchema,
  readAloudRecordingSchema,
  teleprompterReaperInputSchema,
  teleprompterDevicesResultSchema,
  teleprompterRoomToneSchema,
  teleprompterEventSchema,
  teleprompterFlagFindingsSchema,
  teleprompterLocateResultSchema,
  teleprompterResumeFollowEventSchema,
  teleprompterResumeFollowSchema,
  teleprompterStartResultSchema,
  teleprompterStateSchema,
} from './schemas/teleprompter';
import type { TeleprompterStartOptions } from './contracts/teleprompter';
import type { ExportRequest } from './contracts/renderEncodeMaster';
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
import { chapterTagsEmbedResultSchema, chapterTagsPreviewSchema } from './schemas/chaptertags';
import { cleanupToolsStartResultSchema, cleanupToolsStateSchema } from './schemas/cleanuptools';
import { bookmarkSchema as spotBookmarkSchema, bookmarksSchema } from './schemas/bookmarks';
import { boothPunchSchema, boothVoiceAddedSchema, boothVoiceSchema, voiceTracksStateSchema } from './schemas/voiceTracks';
import { voiceSampleAnswerSchema, voiceSamplesChangedSchema, voiceSamplesRemovedSchema, voiceSamplesSchema } from './schemas/voiceSamples';
import { passageMapSchema } from './schemas/passageMap';
import { acceptedWordsChangeSchema, acceptedWordsSchema } from './schemas/editLog';
import { markSchema, markThreadDeletedSchema, marksSchema, marksTypesChangedSchema } from './schemas/marks';
import { scriptPrepChapterSchema, scriptPrepSchema } from './schemas/scriptPrep';
import {
  extractionDecisionSchema,
  extractionImportPlanSchema,
  extractionImportPromptSchema,
  extractionImportResultSchema,
  extractionImportUndoneSchema,
  extractionScanJobSchema,
  extractionSourcesSchema,
  extractionSuggestionsSchema,
} from './schemas/extraction';
import { editCutsChangeSchema, editCutsSchema } from './schemas/editCuts';
import { wordFxChangeSchema, wordFxListSchema } from './schemas/wordFx';
import { retryModeAnswerSchema, stackChangeSchema, stackListSchema } from './schemas/editStacks';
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
import { levelMatchApplyResultSchema, levelMatchPreviewResultSchema } from './schemas/cleanup';
import { projectStateChangedSchema, projectStateStartResultSchema, projectStateStateSchema } from './schemas/projectstate';
import { dictionaryLookupResultSchema } from './schemas/dictionary';
import { exportJobSchema, exportPlanSchema, multiPackageJobSchema, packageFolderResultSchema, packageJobSchema } from './schemas/renderEncodeMaster';
import type { NarrationApi } from '../types';
import * as host from '../../wailsjs/desktop/host';
import { Events } from '@wailsio/runtime';
import { logUi } from './uiLog';
import { traceHostEvent } from './tracing';

/**
 * A Go method that returns an error rejected with the error's text on Wails v2. Wails v3 rejects with a `RuntimeError` whose `message`
 * is that text, and pages show a rejection with `String(reason)`, which would then read "RuntimeError: ...". `decode` and
 * `decodeObject`, which every binding call goes through, keep v2's contract: the text alone. Any other rejection (an unknown method,
 * a wrong argument, a lost transport) passes through as it is.
 */
function hostErrorText(reason: unknown): unknown {
  return reason instanceof Error && reason.name === 'RuntimeError' ? reason.message : reason;
}

async function hostResult<T>(request: Promise<T>, binding = ''): Promise<T> {
  const started = performance.now();
  try {
    const result = await request;
    if (binding) logUi('ui.call.ok', `${binding} ${Math.round(performance.now() - started)}ms`);
    return result;
  } catch (reason) {
    const text = hostErrorText(reason);
    if (binding) logUi('ui.call.fail', `${binding} ${Math.round(performance.now() - started)}ms: ${String(text)}`);
    throw text;
  }
}

// Matches src/studio/desktop/media.go's mediaRoute constant.
const mediaRoute = '/media';

// A payload that fails its schema is reported to the host log (kind `wire_invalid`: boundary, payload and failing paths,
// never values) before it is rethrown to whoever asked, so a bad payload leaves a trace even when the caller swallows
// the rejection. Best effort: a missing binding or a failed write must not hide the error being reported.
function reportDiagnostic(kind: string, message: string): void {
  try {
    void host.SystemReportDiagnostic(kind, message).catch(() => {});
  } catch {
    // The host is not there to report to.
  }
}

function reportWireError(error: WireError, prefix = ''): void {
  reportDiagnostic('wire_invalid', `${prefix}${error.details()}`);
}

function checked<T>(check: () => T): T {
  try {
    return check();
  } catch (error) {
    if (isWireError(error)) reportWireError(error);
    throw error;
  }
}

const bindingContext = (payload: string): WireContext => ({ boundary: 'host.binding', payload });

// Live events (failure class "live event"): one counter for the whole client. An event that does not match is dropped
// and counted, and the host log hears about the first few and then one in fifty; a run of them tells the app (`subscribeLiveUpdateHealth`).
const liveHealth = createLiveHealth({
  onDropped: (error, count) => reportWireError(error, `live update ${count} dropped: `),
  onIgnored: (type) => reportDiagnostic('wire_unknown_event', `host.event: ignoring events of the type "${type.slice(0, 40)}", which this UI does not know`),
});

/** Checks one event against its schema; a bad one is dropped and counted, never thrown inside the event callback. */
function liveEvent<S extends StandardSchemaV1>(schema: S, payload: string, value: unknown, onValid: (event: InferOutput<S>) => void): void {
  try {
    onValid(parseWire(schema, value, { boundary: 'host.event', payload }));
  } catch (error) {
    if (!isWireError(error)) throw error;
    liveHealth.dropped(error);
  }
}

function subscribeChecked<S extends StandardSchemaV1>(event: string, schema: S, onValid: (value: InferOutput<S>) => void): () => void {
  return onHostEvent(event, (value) => liveEvent(schema, event, value, onValid));
}

// Wails v3 delivers each event as a WailsEvent; what the host emitted is its `data` (src/studio/desktop/wailsapp.go emitEvent), which is
// what every subscriber below checks. The name is the host's; the sender (a window name) is not used.
function onHostEvent(event: string, onPayload: (payload: unknown) => void): () => void {
  return Events.On(event, (wailsEvent) => {
    traceHostEvent(event);
    onPayload(wailsEvent.data);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// The host relays each sidecar line as a JSON value; tolerate the string form too so a transport change cannot silently drop the
// whole stream. A type the UI does not know is a newer sidecar: ignored and named once, not counted as a failure.
function subscribeTeleprompterEvents(onEvent: (event: InferOutput<typeof teleprompterEventSchema>) => void): () => void {
  return onHostEvent('teleprompter:event', (payload) => {
    let value: unknown = payload;
    if (typeof payload === 'string') {
      try {
        value = JSON.parse(payload);
      } catch {
        liveHealth.dropped(new WireError('host.event', 'teleprompter:event', [{ path: '(root)', message: 'not valid JSON' }]));
        return;
      }
    }
    if (isRecord(value) && typeof value.type === 'string' && !TELEPROMPTER_EVENT_TYPES.has(value.type)) {
      liveHealth.ignored(value.type);
      return;
    }
    liveEvent(teleprompterEventSchema, 'teleprompter:event', value, onEvent);
  });
}

/** A Wails string binding: the host sends JSON text, and it is checked against `schema` before anything reads it. */
async function decode<S extends StandardSchemaV1>(schema: S, payload: string, request: Promise<string>): Promise<InferOutput<S>> {
  const text = await hostResult(request, payload);
  return checked(() => parseWireJson(schema, text, bindingContext(payload)));
}

/** `TeleprompterStart` goes to the host as `Record<string, string>` (options.go-style flat map); `startWord` is the one non-string field. */
function toStartOptions({ startWord, coldRead, ...rest }: TeleprompterStartOptions): Record<string, string> {
  // Either `chapter` or `credits` is set; the other is absent, so dropping undefined keeps the map flat strings.
  const flat = Object.fromEntries(Object.entries(rest).filter((entry): entry is [string, string] => entry[1] !== undefined));
  return { ...flat, ...(startWord === undefined ? {} : { startWord: String(startWord) }), ...(coldRead ? { coldRead: 'true' } : {}) };
}

/** Ready and Bootstrap are the two bindings that return an object, not JSON text. */
async function decodeObject<S extends StandardSchemaV1>(schema: S, payload: string, request: Promise<unknown>): Promise<InferOutput<S>> {
  const value = await hostResult(request, payload);
  return checked(() => parseWire(schema, value, bindingContext(payload)));
}

// This is intentionally an adapter, not a second component-facing API. The
// TypeScript contracts and mock client remain stable while transport moves
// from REST/SSE to Wails' generated Go binding and runtime events.
/** The host's MasteringApproval always carries chainDigest (Go's zero value, "", for a row with no DAW chain); the page's type may omit it. */
const hostExportRequest = (req: ExportRequest) => ({ ...req, approval: req.approval && { ...req.approval, chainDigest: req.approval.chainDigest ?? '' } });

export const wailsClient: NarrationApi = {
  ready: () => decodeObject(readySchema, 'Ready', host.Ready()),
  bootstrap: () => decodeObject(bootstrapSchema, 'Bootstrap', host.Bootstrap()),
  selectManuscript: () => decode(fileSelectionSchema, 'ManuscriptSelectFile', host.ManuscriptSelectFile()),
  subscribeManuscriptDropped: (onDropped) => subscribeChecked('manuscript:dropped', manuscriptDroppedSchema, onDropped),
  manuscriptBeginImport: (path) => decode(fileSelectionSchema, 'ManuscriptBeginImport', host.ManuscriptBeginImport(path)),
  manuscriptImportState: (jobId) => decode(workJobSchema, 'ManuscriptImportState', host.ManuscriptImportState(jobId)),
  manuscriptImportPreview: (jobId, options) =>
    decode(workJobSchema, 'ManuscriptImportPreview', host.ManuscriptImportPreview(jobId, options.markdownHeadingLevel)),
  manuscriptImportCommit: (jobId, options) =>
    decode(
      workJobSchema,
      'ManuscriptImportCommit',
      host.ManuscriptImportCommit(
        jobId,
        options.confirmedReset,
        options.selection?.sectionKinds ?? {},
        options.selection?.characterCandidateIds ?? [],
        options.selection?.subtitleOverrides ?? {},
      ),
    ),
  manuscriptImportCancel: (jobId) => decode(voidResult, 'ManuscriptImportCancel', host.ManuscriptImportCancel(jobId)),
  saveSettings: (tool, scope, values) => decode(bootstrapSchema, 'SystemSaveSettings', host.SystemSaveSettings(tool, scope, values)),
  settingsForScope: (scope) => decode(settingsForScopeSchema, 'SystemSettingsForScope', host.SystemSettingsForScope(scope)),
  clearProjectData: () => decode(voidResult, 'ManuscriptClearProjectData', host.ManuscriptClearProjectData(true)),
  guideEntities: () => decode(guideEntitiesSchema, 'GuideEntities', host.GuideEntities()),
  guideEdit: (id, values) => decode(voidResult, 'GuideEdit', host.GuideEdit(id, values)),
  guideSetLocked: (id, locked) => decode(voidResult, 'GuideSetLocked', host.GuideSetLocked(id, locked)),
  guideRescan: (id) => decode(voidResult, 'GuideRescan', host.GuideRescan(id)),
  guideCreate: (name, category, aliases) => decode(guideCreatedSchema, 'GuideCreate', host.GuideCreate(name, category, aliases)).then((value) => value.id),
  guideMerge: (sourceId, targetId) => decode(guideMergeResultSchema, 'GuideMerge', host.GuideMerge(sourceId, targetId)),
  guideUnmerge: (undoId) => decode(voidResult, 'GuideUnmerge', host.GuideUnmerge(undoId)),
  guideAliasRemove: (id, text) => decode(guideAliasRemoveResultSchema, 'GuideAliasRemove', host.GuideAliasRemove(id, text)),
  guideAliasRestore: (id, undoId) => decode(voidResult, 'GuideAliasRestore', host.GuideAliasRestore(id, undoId)),
  guideDelete: (id) => decode(voidResult, 'GuideDelete', host.GuideDelete(id)),
  guideDeleteAll: () => decode(guideDeletedSchema, 'GuideDeleteAll', host.GuideDeleteAll(true)),
  guideRelate: (id, otherId, label) => decode(voidResult, 'GuideRelate', host.GuideRelate(id, otherId, label)),
  guideUnrelate: (id, otherId, label) => decode(voidResult, 'GuideUnrelate', host.GuideUnrelate(id, otherId, label)),
  guidePreview: (id, aliasIndex) => decode(guidePreviewSchema, 'GuidePreview', host.GuidePreview(id, aliasIndex ?? null)),
  guidePronounce: (id, source, aliasIndex) => decode(voidResult, 'GuidePronounce', host.GuidePronounce(id, aliasIndex ?? null, source)),
  guidePronounceUser: (id, ipa, aliasIndex) => decode(voidResult, 'GuidePronounceUser', host.GuidePronounceUser(id, aliasIndex ?? null, ipa)),
  guidePronunciationUseAlternate: (id, aliasIndex) =>
    decode(voidResult, 'GuidePronunciationUseAlternate', host.GuidePronunciationUseAlternate(id, aliasIndex ?? null)),
  guideDialogueCues: () => decode(guideDialogueCuesSchema, 'GuideDialogueCues', host.GuideDialogueCues()),
  guideDialogueCuesIn: (chapterIds) => decode(guideDialogueCuesSchema, 'GuideDialogueCuesIn', host.GuideDialogueCuesIn([...chapterIds])),
  guideCorrectCue: (cueId, speakerEntityId) => decode(voidResult, 'GuideCorrectCue', host.GuideCorrectCue(cueId, speakerEntityId)),
  guideRestoreCue: (cueId, state) => decode(voidResult, 'GuideRestoreCue', host.GuideRestoreCue(cueId, state)),
  guideAttributeSpeakers: () => decode(speakerAttributionSchema, 'GuideAttributeSpeakers', host.GuideAttributeSpeakers()),
  // The name's whole pronunciation as Undo writes it back; `status` is read from an older file only and is never written (the host answers the value it stored).
  guidePronunciationRestore: async (id, { status: _status, ...value }, aliasIndex) => {
    await decode(guidePronunciationSchema, 'GuidePronunciationRestore', host.GuidePronunciationRestore(id, aliasIndex ?? null, value));
  },
  guideRestoreSpeakers: (previous) => decode(restoredSpeakersSchema, 'GuideRestoreSpeakers', host.GuideRestoreSpeakers(previous)),
  guideMarkReviewed: (id, aliasIndex) => decode(voidResult, 'GuideMarkReviewed', host.GuideMarkReviewed(id, aliasIndex ?? null)),
  guideFlagReview: (id, aliasIndex) => decode(voidResult, 'GuideFlagReview', host.GuideFlagReview(id, aliasIndex ?? null)),
  guideSetSpeakerColor: (id, index) => decode(voidResult, 'GuideSetSpeakerColor', host.GuideSetSpeakerColor(id, index)),
  guideTypes: () => decode(guideTypesSchema, 'GuideTypes', host.GuideTypes()),
  guideTypesChanged: () => decode(guideTypesChangedSchema, 'GuideTypesChanged', host.GuideTypesChanged()),
  guideTypeAdd: (name) => decode(voidResult, 'GuideTypeAdd', host.GuideTypeAdd(name)),
  guideTypeRename: (name, to) => decode(voidResult, 'GuideTypeRename', host.GuideTypeRename(name, to)),
  guideTypeSetColour: (name, colour) => decode(voidResult, 'GuideTypeSetColour', host.GuideTypeSetColour(name, colour)),
  guideTypeSetSpeaks: (name, speaks) => decode(voidResult, 'GuideTypeSetSpeaks', host.GuideTypeSetSpeaks(name, speaks)),
  guideTypeRemove: (name) => decode(voidResult, 'GuideTypeRemove', host.GuideTypeRemove(name)),
  guideTypeRestore: (name) => decode(voidResult, 'GuideTypeRestore', host.GuideTypeRestore(name)),
  characterListRegions: () => decode(characterRegionsSchema, 'CharacterListRegions', host.CharacterListRegions()),
  characterApprove: (characterId, regionGuid, note) =>
    decode(characterReferenceSchema, 'CharacterApprove', host.CharacterApprove(characterId, regionGuid, note ?? '')),
  characterRevoke: (id) => decode(voidResult, 'CharacterRevoke', host.CharacterRevoke(id)),
  characterReferences: () => decode(approvedCharacterReferencesSchema, 'CharacterReferences', host.CharacterReferences()),
  characterRemoveVoiceData: () => decode(voidResult, 'CharacterRemoveVoiceData', host.CharacterRemoveVoiceData()),
  ttsInstall: (voiceId) => decode(ttsInstallJobSchema, 'TtsInstall', host.TtsInstall(voiceId)),
  ttsInstallState: (jobId) => decode(ttsInstallJobSchema, 'TtsInstallState', host.TtsInstallState(jobId)),
  ttsInstallCancel: (jobId) => decode(ttsInstallJobSchema, 'TtsInstallCancel', host.TtsInstallCancel(jobId)),
  whisperInstall: (modelId) => decode(whisperInstallJobSchema, 'WhisperInstall', host.WhisperInstall(modelId)),
  whisperInstallState: (jobId) => decode(whisperInstallJobSchema, 'WhisperInstallState', host.WhisperInstallState(jobId)),
  whisperInstallCancel: (jobId) => decode(whisperInstallJobSchema, 'WhisperInstallCancel', host.WhisperInstallCancel(jobId)),
  assetsList: () => decode(assetCatalogSchema, 'AssetsList', host.AssetsList()),
  assetsInstall: (kind, id) => decode(assetInstallJobSchema, 'AssetsInstall', host.AssetsInstall(kind, id)),
  assetsInstallState: (jobId) => decode(assetInstallJobSchema, 'AssetsInstallState', host.AssetsInstallState(jobId)),
  assetsInstallCancel: (jobId) => decode(assetInstallJobSchema, 'AssetsInstallCancel', host.AssetsInstallCancel(jobId)),
  assetsVerify: (kind, id) => decode(assetVerifyResultSchema, 'AssetsVerify', host.AssetsVerify(kind, id)),
  assetsOpenFolder: () => decode(voidResult, 'AssetsOpenFolder', host.AssetsOpenFolder()),
  assetsFolderPick: () => decode(assetFolderPickSchema, 'AssetsFolderPick', host.AssetsFolderPick()),
  assetsMoveStart: (target) => decode(assetMoveStateSchema, 'AssetsMoveStart', host.AssetsMoveStart(target)),
  assetsMoveState: () => decode(assetMoveStateSchema, 'AssetsMoveState', host.AssetsMoveState()),
  assetsMoveCancel: () => decode(assetMoveStateSchema, 'AssetsMoveCancel', host.AssetsMoveCancel()),
  assetsMoveDeleteOld: () => decode(voidResult, 'AssetsMoveDeleteOld', host.AssetsMoveDeleteOld()),
  assetsMoveKeepOld: () => decode(voidResult, 'AssetsMoveKeepOld', host.AssetsMoveKeepOld()),
  assetsRemove: (kind, id) => decode(voidResult, 'AssetsRemove', host.AssetsRemove(kind, id)),
  transcriptStart: (options) => decode(startResultSchema, 'TranscriptStart', host.TranscriptStart(options)),
  transcriptCancel: () => decode(voidResult, 'TranscriptCancel', host.TranscriptCancel()),
  transcriptReset: () => decode(voidResult, 'TranscriptReset', host.TranscriptReset()),
  transcriptLastCompleted: () => decode(lastCompletedSchema, 'TranscriptLastCompleted', host.TranscriptLastCompleted()),
  transcriptAddEquivalence: (id) => decode(equivalenceAddedSchema, 'TranscriptAddEquivalence', host.TranscriptAddEquivalence(id)),
  transcriptEquivalences: () => decode(equivalencesSchema, 'TranscriptEquivalences', host.TranscriptEquivalences()).then((value) => value.pairs),
  transcriptAddEquivalenceWords: (written, heard) =>
    decode(equivalenceAddedSchema, 'TranscriptAddEquivalenceWords', host.TranscriptAddEquivalenceWords(written, heard)),
  transcriptRemoveEquivalence: (pair) =>
    decode(equivalenceRemovedSchema, 'TranscriptRemoveEquivalence', host.TranscriptRemoveEquivalence(pair.written, pair.heard)),
  transcriptUndoEquivalence: (change) => decode(voidResult, 'TranscriptUndoEquivalence', host.TranscriptUndoEquivalence(change)),
  transcriptExportMarkers: () => decode(voidResult, 'TranscriptExportMarkers', host.TranscriptExportMarkers()),
  transcriptSuggestHints: () => decode(hintSuggestionsSchema, 'TranscriptSuggestHints', host.TranscriptSuggestHints()),
  transcriptHints: () => decode(hintsSchema, 'TranscriptHints', host.TranscriptHints()),
  transcriptSaveHints: (accepted) => decode(voidResult, 'TranscriptSaveHints', host.TranscriptSaveHints(accepted)),
  updateStatus: () => decode(updateStatusSchema, 'UpdateStatus', host.UpdateStatus()),
  updateCheck: () => decode(updateStatusSchema, 'UpdateCheck', host.UpdateCheck()),
  updateDownload: () => decode(updateJobSchema, 'UpdateDownload', host.UpdateDownload()),
  updateJobState: (jobId) => decode(updateJobSchema, 'UpdateJobState', host.UpdateJobState(jobId)),
  updateInstall: (jobId) => decode(updateJobSchema, 'UpdateInstall', host.UpdateInstall(jobId)),
  updateShowDownload: () => decode(voidResult, 'UpdateShowDownload', host.UpdateShowDownload()),
  updateJobCancel: (jobId) => decode(updateJobSchema, 'UpdateJobCancel', host.UpdateJobCancel(jobId)),
  updateOpenNotes: () => decode(voidResult, 'UpdateOpenNotes', host.UpdateOpenNotes()),
  subscribeUpdate: (onStatus) => subscribeChecked('update:status', updateStatusSchema, onStatus),
  reportClientDiagnostic: (kind, message) => decode(voidResult, 'SystemReportDiagnostic', host.SystemReportDiagnostic(kind, message)),
  systemNotify: (kind, title, body) => decode(voidResult, 'SystemNotify', host.SystemNotify(kind, title, body)),
  systemLookup: (word) => decode(dictionaryLookupResultSchema, 'SystemLookup', host.SystemLookup(word)),
  systemOpenLogFolder: () => decode(voidResult, 'SystemOpenLogFolder', host.SystemOpenLogFolder()),
  // Error-only Go bindings (src/studio/desktop/bindings_companion.go): Wails resolves them with no payload, so there is nothing to
  // check beyond the error `hostResult` already turns into text.
  companionModeEnter: async () => {
    await hostResult(host.CompanionModeEnter());
  },
  companionModeExit: async () => {
    await hostResult(host.CompanionModeExit());
  },
  systemDiagnosticsPreview: () => decode(diagnosticsPreviewSchema, 'SystemDiagnosticsPreview', host.SystemDiagnosticsPreview()),
  systemTraceBatch: (batch) => decode(traceBatchResultSchema, 'SystemTraceBatch', host.SystemTraceBatch(batch)),
  systemSaveDiagnostics: () => decode(saveDiagnosticsResultSchema, 'SystemSaveDiagnostics', host.SystemSaveDiagnostics()),
  windowZoom: () => decode(windowZoomSchema, 'WindowZoom', host.WindowZoom()),
  windowSetZoom: (factor) => decode(windowZoomSchema, 'WindowSetZoom', host.WindowSetZoom(factor)),
  windowSaveZoom: (level) => decode(voidResult, 'WindowSaveZoom', host.WindowSaveZoom(level)),
  windowCloseGuard: (held) => decode(voidResult, 'WindowCloseGuard', host.WindowCloseGuard(held)),
  windowCloseAsked: () => decode(voidResult, 'WindowCloseAsked', host.WindowCloseAsked()),
  windowCloseAnswer: (closeWindow) => decode(voidResult, 'WindowCloseAnswer', host.WindowCloseAnswer(closeWindow)),
  subscribeWindowCloseRequested: (onRequested) => subscribeChecked('window:close-requested', windowCloseRequestedSchema, onRequested),
  subscribeProjectAttach: (onUpdate) => subscribeChecked('system:attached', projectAttachStateSchema, onUpdate),
  subscribeLiveUpdateHealth: (onDegraded) => liveHealth.subscribe(onDegraded),
  subscribeNotices: (onNotice) => subscribeChecked('system:notice', noticeSchema, (event) => onNotice(event.text)),
  subscribeJobEnded: (onEnded) => subscribeChecked('job:ended', jobEndedSchema, onEnded),
  manuscriptChapters: () => decode(chapterListSchema, 'ManuscriptChapters', host.ManuscriptChapters()),
  readerState: () => decode(readerStateSchema, 'ManuscriptReaderState', host.ManuscriptReaderState()),
  manuscriptParagraphIds: () => decode(paragraphIdsSchema, 'ManuscriptParagraphIDs', host.ManuscriptParagraphIDs()),
  manuscriptParagraphs: (chapter) => decode(paragraphsSchema, 'ManuscriptParagraphs', host.ManuscriptParagraphs(chapter)),
  manuscriptSearch: (query) => decode(manuscriptSearchResultSchema, 'ManuscriptSearch', host.ManuscriptSearch(query)),
  manuscriptSetChapterStatus: (chapter, status) => decode(chapterSchema, 'ManuscriptSetChapterStatus', host.ManuscriptSetChapterStatus(chapter, status)),
  manuscriptSetChapterKind: (chapterId, kind) => decode(chapterKindResultSchema, 'ManuscriptSetChapterKind', host.ManuscriptSetChapterKind(chapterId, kind)),
  noteList: (chapter) => decode(notesSchema, 'ManuscriptNotes', host.ManuscriptNotes(chapter ?? '')),
  bookmarksList: () => decode(bookmarksSchema, 'BookmarksList', host.BookmarksList()),
  bookmarksAdd: (chapterId, paragraphId, offset) => decode(spotBookmarkSchema, 'BookmarksAdd', host.BookmarksAdd(chapterId, paragraphId, offset)),
  bookmarksSetStop: (chapterId, paragraphId, offset) => decode(bookmarksSchema, 'BookmarksSetStop', host.BookmarksSetStop(chapterId, paragraphId, offset)),
  bookmarksUpdate: (id, label, note) => decode(spotBookmarkSchema, 'BookmarksUpdate', host.BookmarksUpdate(id, label, note)),
  bookmarksRemove: (id) => decode(bookmarksSchema, 'BookmarksRemove', host.BookmarksRemove(id)),
  voiceTracksGet: () => decode(voiceTracksStateSchema, 'VoiceTracksGet', host.VoiceTracksGet()),
  voiceTracksSetLayout: (layout) => decode(voiceTracksStateSchema, 'VoiceTracksSetLayout', host.VoiceTracksSetLayout(layout)),
  voiceTracksSetCharacters: (track, characterIds) =>
    decode(voiceTracksStateSchema, 'VoiceTracksSetCharacters', host.VoiceTracksSetCharacters(track, characterIds)),
  voiceTracksSetNotAVoice: (guid, notAVoice) => decode(voiceTracksStateSchema, 'VoiceTracksSetNotAVoice', host.VoiceTracksSetNotAVoice(guid, notAVoice)),
  voiceTracksSetNarrator: (characterId) => decode(voiceTracksStateSchema, 'VoiceTracksSetNarrator', host.VoiceTracksSetNarrator(characterId)),
  boothVoiceSet: (chapterId, trackGuid) => decode(boothVoiceSchema, 'BoothVoiceSet', host.BoothVoiceSet(chapterId, trackGuid)),
  boothVoiceGet: (chapterId) => decode(boothVoiceSchema, 'BoothVoiceGet', host.BoothVoiceGet(chapterId)),
  boothVoiceAdd: (chapterId, name, characterIds) => decode(boothVoiceAddedSchema, 'BoothVoiceAdd', host.BoothVoiceAdd(chapterId, name, characterIds)),
  boothPunchTarget: (chapterId, paragraphId, fromWord, toWord) =>
    decode(boothPunchSchema, 'BoothPunchTarget', host.BoothPunchTarget(chapterId, paragraphId, fromWord, toWord)),
  voiceSamplesList: () => decode(voiceSamplesSchema, 'VoiceSamplesList', host.VoiceSamplesList()),
  voiceSampleMark: (request) => decode(voiceSampleAnswerSchema, 'VoiceSampleMark', host.VoiceSampleMark(request)),
  voiceSampleUpdate: (id, change) => decode(voiceSampleAnswerSchema, 'VoiceSampleUpdate', host.VoiceSampleUpdate(id, change)),
  voiceSampleSetPrimary: (id) => decode(voiceSamplesSchema, 'VoiceSampleSetPrimary', host.VoiceSampleSetPrimary(id)),
  voiceSampleRemove: (id) => decode(voiceSamplesRemovedSchema, 'VoiceSampleRemove', host.VoiceSampleRemove(id)),
  voiceSamplesRemoveAll: () => decode(voiceSamplesRemovedSchema, 'VoiceSamplesRemoveAll', host.VoiceSamplesRemoveAll()),
  voiceSampleMediaUrl: (id) => `${mediaRoute}?sample=${encodeURIComponent(id)}`,
  subscribeVoiceSamples: (onChange) => subscribeChecked('voice_samples_changed', voiceSamplesChangedSchema, onChange),
  passageMapRecordRun: (chapterId, run) => decode(passageMapSchema, 'PassageMapRecordRun', host.PassageMapRecordRun(chapterId, run)),
  passageMapList: (chapterId) => decode(passageMapSchema, 'PassageMapList', host.PassageMapList(chapterId)),
  editingAcceptedList: (chapterId) => decode(acceptedWordsSchema, 'EditingAcceptedList', host.EditingAcceptedList(chapterId)),
  editingAccept: (chapterId, keys, said) => decode(acceptedWordsChangeSchema, 'EditingAccept', host.EditingAccept(chapterId, keys, said)),
  editingUnaccept: (chapterId, keys) => decode(acceptedWordsChangeSchema, 'EditingUnaccept', host.EditingUnaccept(chapterId, keys)),
  marksList: () => decode(marksSchema, 'MarksList', host.MarksList()),
  marksTypesChanged: () => decode(marksTypesChangedSchema, 'MarksTypesChanged', host.MarksTypesChanged()),
  marksAdd: (chapterId, paragraphId, start, end, type, text) => decode(markSchema, 'MarksAdd', host.MarksAdd(chapterId, paragraphId, start, end, type, text)),
  marksRemove: (id) => decode(marksSchema, 'MarksRemove', host.MarksRemove(id)),
  marksSaveTypes: (types, removeUses) => decode(marksSchema, 'MarksSaveTypes', host.MarksSaveTypes(types, removeUses)),
  scriptPrepList: () => decode(scriptPrepSchema, 'ScriptPrepList', host.ScriptPrepList()),
  scriptPrepSetChapter: (chapterId, state) => decode(scriptPrepChapterSchema, 'ScriptPrepSetChapter', host.ScriptPrepSetChapter(chapterId, state)),
  extractionList: () => decode(extractionSuggestionsSchema, 'ExtractionList', host.ExtractionList()),
  extractionAccept: (id, text) => decode(extractionDecisionSchema, 'ExtractionAccept', host.ExtractionAccept(id, text ?? null)),
  extractionReject: (id) => decode(extractionDecisionSchema, 'ExtractionReject', host.ExtractionReject(id)),
  extractionReview: (id) => decode(extractionDecisionSchema, 'ExtractionReview', host.ExtractionReview(id)),
  extractionReopen: (id) => decode(extractionDecisionSchema, 'ExtractionReopen', host.ExtractionReopen(id)),
  extractionSources: () => decode(extractionSourcesSchema, 'ExtractionSources', host.ExtractionSources()),
  extractionScan: (sourceIds) => decode(extractionScanJobSchema, 'ExtractionScan', host.ExtractionScan(sourceIds)),
  extractionScanState: () => decode(extractionScanJobSchema, 'ExtractionScanState', host.ExtractionScanState()),
  extractionScanCancel: () => decode(extractionScanJobSchema, 'ExtractionScanCancel', host.ExtractionScanCancel()),
  extractionImportPreview: (text, hint) => decode(extractionImportPlanSchema, 'ExtractionImportPreview', host.ExtractionImportPreview(text, hint ?? '')),
  extractionImportCommit: (text, hint) => decode(extractionImportResultSchema, 'ExtractionImportCommit', host.ExtractionImportCommit(text, hint ?? '')),
  extractionImportUndo: (ids) => decode(extractionImportUndoneSchema, 'ExtractionImportUndo', host.ExtractionImportUndo(ids)),
  extractionImportPrompt: (format) => decode(extractionImportPromptSchema, 'ExtractionImportPrompt', host.ExtractionImportPrompt(format)),
  marksReply: (id, who, text) => decode(markSchema, 'MarksReply', host.MarksReply(id, who, text)),
  marksEditMessage: (id, index, text) => decode(markSchema, 'MarksEditMessage', host.MarksEditMessage(id, index, text)),
  marksDeleteMessage: (id, index) => decode(markThreadDeletedSchema, 'MarksDeleteMessage', host.MarksDeleteMessage(id, index)),
  marksRestoreMessage: (id, index, message) => decode(markSchema, 'MarksRestoreMessage', host.MarksRestoreMessage(id, index, message)),
  marksChange: (id, type, text) => decode(markSchema, 'MarksChange', host.MarksChange(id, type, text)),
  // The stored fields only: where the mark is now (its line, whether it is stale) is worked out again by the host.
  marksRestore: ({ paragraph: _line, stale: _stale, staleReason: _reason, status, ...mark }) =>
    decode(markSchema, 'MarksRestore', host.MarksRestore({ ...mark, status: status ?? '' })),
  // `stale` goes too: the host puts a mark that was already stale back as it was, and refuses one that has become so.
  marksRestoreType: (type, index, marks) =>
    decode(
      marksSchema,
      'MarksRestoreType',
      host.MarksRestoreType(
        type,
        index,
        marks.map((mark) => ({ ...mark, status: mark.status ?? '' })),
      ),
    ),
  marksSetStatus: (id, status) => decode(markSchema, 'MarksSetStatus', host.MarksSetStatus(id, status)),
  editingCutsList: (chapterId) => decode(editCutsSchema, 'EditingCutsList', host.EditingCutsList(chapterId)),
  editingCutCheck: (chapterId, cut) => decode(editCutsSchema, 'EditingCutCheck', host.EditingCutCheck(chapterId, cut)),
  editingCutRecord: (chapterId, cut) => decode(editCutsChangeSchema, 'EditingCutRecord', host.EditingCutRecord(chapterId, cut)),
  editingCutRemove: (chapterId, id) => decode(editCutsChangeSchema, 'EditingCutRemove', host.EditingCutRemove(chapterId, id)),
  editingWordFxList: (chapterId) => decode(wordFxListSchema, 'EditingWordFxList', host.EditingWordFxList(chapterId)),
  editingWordFxRecord: (chapterId, fx) => decode(wordFxChangeSchema, 'EditingWordFxRecord', host.EditingWordFxRecord(chapterId, fx)),
  editingWordFxRemove: (chapterId, id) => decode(wordFxChangeSchema, 'EditingWordFxRemove', host.EditingWordFxRemove(chapterId, id)),
  editingWordFxBypass: (chapterId, id, bypassed) => decode(wordFxChangeSchema, 'EditingWordFxBypass', host.EditingWordFxBypass(chapterId, id, bypassed)),
  replaceNarrators: () => decode(narratorsSchema, 'ReplaceNarrators', host.ReplaceNarrators()),
  replaceNarratorAdd: (name) => decode(narratorsChangeSchema, 'ReplaceNarratorAdd', host.ReplaceNarratorAdd(name)),
  replaceNarratorRemove: (id) => decode(narratorsChangeSchema, 'ReplaceNarratorRemove', host.ReplaceNarratorRemove(id)),
  replaceAddFile: (narratorId) => decode(replaceFileAnswerSchema, 'ReplaceAddFile', host.ReplaceAddFile(narratorId)),
  replacePlan: (chapterId, firstToken, lastToken, fileId, sourceStart, sourceEnd) =>
    decode(replacePlanSchema, 'ReplacePlan', host.ReplacePlan(chapterId, firstToken, lastToken, fileId, sourceStart, sourceEnd)),
  dawReplaceRange: (chapterId, firstToken, lastToken, fileId, sourceStart, sourceEnd, fadeMs, gainDb) =>
    decode(replaceAnswerSchema, 'DawReplaceRange', host.DawReplaceRange(chapterId, firstToken, lastToken, fileId, sourceStart, sourceEnd, fadeMs, gainDb)),
  dawRestoreReplacement: (chapterId, replacementId) =>
    decode(replaceAnswerSchema, 'DawRestoreReplacement', host.DawRestoreReplacement(chapterId, replacementId)),
  retakePlan: (chapterId, findingId) => decode(retakePlanSchema, 'RetakePlan', host.RetakePlan(chapterId, findingId)),
  dawUseRetake: (chapterId, findingId) => decode(retakeAnswerSchema, 'DawUseRetake', host.DawUseRetake(chapterId, findingId)),
  dawRestoreRetake: (chapterId, findingId) => decode(retakeAnswerSchema, 'DawRestoreRetake', host.DawRestoreRetake(chapterId, findingId)),
  retakeForget: (chapterId, findingId) => decode(retakeAnswerSchema, 'RetakeForget', host.RetakeForget(chapterId, findingId)),
  editingReplacementsList: (chapterId) => decode(replacementsSchema, 'EditingReplacementsList', host.EditingReplacementsList(chapterId)),
  editingReplacementRemove: (chapterId, id) => decode(replacementsChangeSchema, 'EditingReplacementRemove', host.EditingReplacementRemove(chapterId, id)),
  replaceFilePeaks: (fileId) => decode(replaceFilePeaksSchema, 'ReplaceFilePeaks', host.ReplaceFilePeaks(fileId)),
  editingStacksList: (chapterId) => decode(stackListSchema, 'EditingStacksList', host.EditingStacksList(chapterId)),
  editingStackRecord: (chapterId, stack) => decode(stackChangeSchema, 'EditingStackRecord', host.EditingStackRecord(chapterId, stack)),
  editingStackRemove: (chapterId, passageId, takeIds) =>
    decode(stackChangeSchema, 'EditingStackRemove', host.EditingStackRemove(chapterId, passageId, takeIds)),
  editingRetryModeGet: (level, chapterId, passageId) =>
    decode(retryModeAnswerSchema, 'EditingRetryModeGet', host.EditingRetryModeGet(level, chapterId, passageId)),
  editingRetryModeSet: (level, chapterId, passageId, mode) =>
    decode(retryModeAnswerSchema, 'EditingRetryModeSet', host.EditingRetryModeSet(level, chapterId, passageId, mode)),
  subscribeTranscript: (onUpdate) => subscribeChecked('transcript:state', transcriptStateSchema, onUpdate),
  coverageStart: (chapterId, options) => decode(coverageStartResultSchema, 'CoverageStart', host.CoverageStart(chapterId, coverageStartOptions(options))),
  coverageGapAccept: (chapterId, gapId) => decode(findingSchema, 'CoverageGapAccept', host.CoverageGapAccept(chapterId, gapId)),
  coverageGapIgnore: (chapterId, gapId) => decode(voidResult, 'CoverageGapIgnore', host.CoverageGapIgnore(chapterId, gapId)),
  coverageGapReviews: (chapterId) => decode(coverageGapReviewsSchema, 'CoverageGapReviews', host.CoverageGapReviews(chapterId)),
  coverageEngines: () => decode(coverageEnginesSchema, 'CoverageEngines', host.CoverageEngines()),
  coverageWorkerPlan: (options) => decode(coverageWorkerPlanSchema, 'CoverageWorkerPlan', host.CoverageWorkerPlan(coverageStartOptions(options))),
  coverageState: () => decode(coverageStateSchema, 'CoverageState', host.CoverageState()),
  coverageCancel: () => decode(voidResult, 'CoverageCancel', host.CoverageCancel()),
  coverageResult: (chapterId) => decode(coverageResultSchema, 'CoverageResult', host.CoverageResult(chapterId)),
  stageRecommendations: () => decode(stageRecommendationsSchema, 'StageRecommendations', host.StageRecommendations()),
  stageConfirm: (chapterId, target, basisKey) => decode(stageDecisionResultSchema, 'StageConfirm', host.StageConfirm(chapterId, target, basisKey)),
  stageDismiss: (chapterId, target, basisKey) => decode(stageDecisionResultSchema, 'StageDismiss', host.StageDismiss(chapterId, target, basisKey)),
  stageRevert: (chapterId) => decode(stageDecisionResultSchema, 'StageRevert', host.StageRevert(chapterId)),
  proofingRenderState: (chapterId) => decode(proofingRenderSchema, 'ProofingRenderState', host.ProofingRenderState(chapterId)),
  proofingChooseRender: (chapterId) => decode(proofingChooseRenderResultSchema, 'ProofingChooseRender', host.ProofingChooseRender(chapterId)),
  proofingClearRender: (chapterId) => decode(proofingRenderSchema, 'ProofingClearRender', host.ProofingClearRender(chapterId)),
  productionOverview: () => decode(productionOverviewSchema, 'ProductionOverview', host.ProductionOverview()),
  productionStartTimer: (chapterId, stage) => decode(productionStartResultSchema, 'ProductionStartTimer', host.ProductionStartTimer(chapterId, stage)),
  productionStopTimer: () => decode(productionStopResultSchema, 'ProductionStopTimer', host.ProductionStopTimer()),
  productionOpenReportsFolder: () => decode(reportsFolderResultSchema, 'ProductionOpenReportsFolder', host.ProductionOpenReportsFolder()),
  productionStatusReport: (include) => decode(productionReportExportSchema, 'ProductionStatusReport', host.ProductionStatusReport(include)),
  productionStatusReportPreview: (include) =>
    decode(productionReportPreviewSchema, 'ProductionStatusReportPreview', host.ProductionStatusReportPreview(include)),
  subscribeCoverage: (onUpdate) => subscribeChecked('coverage:state', coverageStateSchema, onUpdate),
  editingStart: (documentId, chapterId, chapterTitle) =>
    decode(editingStartResultSchema, 'EditingStart', host.EditingStart(documentId, chapterId, chapterTitle)),
  editingState: () => decode(editingStateSchema, 'EditingState', host.EditingState()),
  editingCancel: () => decode(voidResult, 'EditingCancel', host.EditingCancel()),
  editingCandidates: (chapterId) => decode(editingCandidatesSchema, 'EditingCandidates', host.EditingCandidates(chapterId)),
  // EditingSourceChoice/EditingSetSourceChoice are not yet in wailsjs/.../host.ts - this sandbox has no
  // wails3 CLI to regenerate it (bindings_editing.go's own doc comment; `pnpm --dir src/studio/desktop bindings` fails the
  // same way here). host.EditingSourceChoice/EditingSetSourceChoice below type-check once that
  // regeneration adds them, the same shape every other bare-string binding above already has.
  editingSourceChoice: (chapterId) => decode(editingSourceChoiceSchema, 'EditingSourceChoice', host.EditingSourceChoice(chapterId)),
  editingSetSourceChoice: (chapterId, choice) => decode(editingSourceChoiceSchema, 'EditingSetSourceChoice', host.EditingSetSourceChoice(chapterId, choice)),
  levelMatchPreview: (chapterId, metric, targetValueDb, toleranceDb) =>
    decode(levelMatchPreviewResultSchema, 'LevelMatchPreview', host.LevelMatchPreview(chapterId, metric, targetValueDb, toleranceDb)),
  levelMatchApply: (chapterId, metric, targetValueDb, toleranceDb) =>
    decode(levelMatchApplyResultSchema, 'LevelMatchApply', host.LevelMatchApply(chapterId, metric, targetValueDb, toleranceDb)),
  workspaceAlignment: (chapterId) => decode(workspaceAlignmentResultSchema, 'WorkspaceAlignment', host.WorkspaceAlignment(chapterId)),
  workspaceGoTo: (chapterId, tokenIndex) => decode(findingNavigationSchema, 'WorkspaceGoTo', host.WorkspaceGoTo(chapterId, tokenIndex)),
  workspaceListFXChains: () => decode(workspaceFXChainsResultSchema, 'WorkspaceListFXChains', host.WorkspaceListFXChains()),
  workspaceTakes: (chapterId, firstToken, lastToken) =>
    decode(workspaceTakesResultSchema, 'WorkspaceTakes', host.WorkspaceTakes(chapterId, firstToken, lastToken)),
  workspaceTakeEvidence: (chapterId, firstToken, lastToken) =>
    decode(takeEvidenceResultSchema, 'WorkspaceTakeEvidence', host.WorkspaceTakeEvidence(chapterId, firstToken, lastToken)),
  workspaceUseTake: (chapterId, firstToken, lastToken, candidateId) =>
    decode(workspaceUseTakeResultSchema, 'WorkspaceUseTake', host.WorkspaceUseTake(chapterId, firstToken, lastToken, candidateId)),
  workspaceProjectFx: () => decode(workspaceProjectFxResultSchema, 'WorkspaceProjectFx', host.WorkspaceProjectFx()),
  workspacePreviewTake: (chapterId, firstToken, lastToken, candidateId) =>
    decode(dawResultSchema, 'WorkspacePreviewTake', host.WorkspacePreviewTake(chapterId, firstToken, lastToken, candidateId)),
  workspacePeaks: (chapterId) => decode(workspacePeaksResultSchema, 'WorkspacePeaks', host.WorkspacePeaks(chapterId)),
  workspaceSnap: (chapterId, itemGuid, sourceTime) => decode(workspaceSnapResultSchema, 'WorkspaceSnap', host.WorkspaceSnap(chapterId, itemGuid, sourceTime)),
  previewCandidates: () => decode(previewResultSchema, 'PreviewCandidates', host.PreviewCandidates()),
  previewPin: () => decode(pinnedPreviewSchema, 'PreviewPin', host.PreviewPin()),
  previewPinSet: (chapterId, paragraphIds) => decode(pinnedPreviewSchema, 'PreviewPinSet', host.PreviewPinSet(chapterId, paragraphIds)),
  previewPinAdjust: (edge, grow) => decode(pinnedPreviewSchema, 'PreviewPinAdjust', host.PreviewPinAdjust(edge, grow)),
  previewPinClear: () => decode(pinnedPreviewSchema, 'PreviewPinClear', host.PreviewPinClear()),
  productionPlan: () => decode(productionPlanSchema, 'ProductionPlan', host.ProductionPlan()),
  setProductionDeadline: (deadline, contractedAmount) =>
    decode(productionPlanSchema, 'ProductionSetDeadline', host.ProductionSetDeadline(deadline, contractedAmount)),
  setProductionPayment: (payment) => decode(productionPlanSchema, 'ProductionSetPayment', host.ProductionSetPayment(payment)),
  setProductionRateBasis: (basis) => decode(productionPlanSchema, 'ProductionSetRateBasis', host.ProductionSetRateBasis(basis)),
  saveProductionMilestones: (milestones) => decode(productionPlanSchema, 'ProductionSaveMilestones', host.ProductionSaveMilestones(milestones)),
  lineIdentityStamp: (rows, overwrite) => decode(lineIdentityStartResultSchema, 'LineIdentityStamp', host.LineIdentityStamp(rows, overwrite)),
  lineIdentityRead: () => decode(lineIdentityStartResultSchema, 'LineIdentityRead', host.LineIdentityRead()),
  lineIdentityState: () => decode(lineIdentityStateSchema, 'LineIdentityState', host.LineIdentityState()),
  subscribeLineIdentity: (onUpdate) => subscribeChecked('lineidentity:state', lineIdentityStateSchema, onUpdate),
  pickupsImport: (csvText) => decode(pickupsImportResultSchema, 'PickupsImport', host.PickupsImport(csvText)),
  pickupsExport: () => decode(pickupsStartResultSchema, 'PickupsExport', host.PickupsExport()),
  pickupsResolve: (position) => decode(pickupsStartResultSchema, 'PickupsResolve', host.PickupsResolve(position)),
  pickupsReopen: (position) => decode(pickupsStartResultSchema, 'PickupsReopen', host.PickupsReopen(position)),
  pickupsListMarkers: () => decode(pickupsStartResultSchema, 'PickupsListMarkers', host.PickupsListMarkers()),
  pickupsCount: () => decode(pickupsStartResultSchema, 'PickupsCount', host.PickupsCount()),
  pickupsState: () => decode(pickupsStateSchema, 'PickupsState', host.PickupsState()),
  pickupsList: () => decode(pickupListSchema, 'PickupsList', host.PickupsList()),
  pickupsOpenCount: () => decode(pickupsOpenCountSchema, 'PickupsOpenCount', host.PickupsOpenCount()),
  pickupsAdd: (chapterId, time, line) => decode(pickupListSchema, 'PickupsAdd', host.PickupsAdd(chapterId, time, line)),
  pickupsRemove: (id) => decode(pickupListSchema, 'PickupsRemove', host.PickupsRemove(id)),
  pickupsSetIncluded: (id, included) => decode(pickupListSchema, 'PickupsSetIncluded', host.PickupsSetIncluded(id, included)),
  pickupsSetDone: (id, done) => decode(pickupListSchema, 'PickupsSetDone', host.PickupsSetDone(id, done)),
  subscribePickups: (onUpdate) => subscribeChecked('pickups:state', pickupsStateSchema, onUpdate),
  renderConfigConfigure: (outputFolder) => decode(renderConfigStartResultSchema, 'RenderConfigConfigure', host.RenderConfigConfigure(outputFolder)),
  renderConfigSuggestFolder: () => decode(renderConfigSuggestedFolderSchema, 'RenderConfigSuggestFolder', host.RenderConfigSuggestFolder()),
  renderConfigState: () => decode(renderConfigStateSchema, 'RenderConfigState', host.RenderConfigState()),
  subscribeRenderConfig: (onUpdate) => subscribeChecked('renderconfig:state', renderConfigStateSchema, onUpdate),
  cleanupToolsLaunch: (tool) => decode(cleanupToolsStartResultSchema, 'CleanupToolsLaunch', host.CleanupToolsLaunch(tool)),
  cleanupToolsState: () => decode(cleanupToolsStateSchema, 'CleanupToolsState', host.CleanupToolsState()),
  subscribeCleanupTools: (onUpdate) => subscribeChecked('cleanuptools:state', cleanupToolsStateSchema, onUpdate),
  projectStateCheck: () => decode(projectStateStartResultSchema, 'ProjectStateCheck', host.ProjectStateCheck()),
  projectStateChangedSince: (current, baseline) =>
    decode(projectStateChangedSchema, 'ProjectStateChangedSince', host.ProjectStateChangedSince(current, baseline)),
  subscribeProjectState: (onUpdate) => subscribeChecked('projectstate:state', projectStateStateSchema, onUpdate),
  chapterTagsPreview: () => decode(chapterTagsPreviewSchema, 'ChapterTagsPreview', host.ChapterTagsPreview()),
  chapterTagsEmbed: (destPath) => decode(chapterTagsEmbedResultSchema, 'ChapterTagsEmbed', host.ChapterTagsEmbed(destPath)),
  projectRecents: () => decode(recentProjectsSchema, 'ProjectRecents', host.ProjectRecents()),
  selectProjectFolder: () => decode(projectFolderSelectionSchema, 'ProjectSelectFolder', host.ProjectSelectFolder()),
  switchProject: (path, name) => decode(projectSwitchResultSchema, 'ProjectSwitch', host.ProjectSwitch(path, name ?? '')),
  createProject: (parent, name) => decode(projectSwitchResultSchema, 'ProjectCreateIn', host.ProjectCreateIn(parent, name)),
  projectDefaultLocation: () => decode(projectDefaultLocationSchema, 'ProjectDefaultLocation', host.ProjectDefaultLocation()),
  removeRecentProject: (path) => decode(recentProjectsSchema, 'ProjectRemoveRecent', host.ProjectRemoveRecent(path)),
  setProjectPinned: (path, pinned) => decode(recentProjectsSchema, 'ProjectSetPinned', host.ProjectSetPinned(path, pinned)),
  projectRunningDaw: () => decode(runningDawProjectSchema, 'ProjectRunningDaw', host.ProjectRunningDaw()),
  linkDawFile: () => decode(dawLinkResultSchema, 'ProjectLinkDawFile', host.ProjectLinkDawFile()),
  launchDaw: () => decode(dawLaunchResultSchema, 'DawLaunch', host.DawLaunch()),
  creditsTemplates: () => decode(creditTemplatesSchema, 'CreditsTemplates', host.CreditsTemplates()),
  creditsChanged: () => decode(creditsChangedSchema, 'CreditsChanged', host.CreditsChanged()),
  saveCreditsTemplate: (id, kind, name, body) => decode(creditTemplateSchema, 'CreditsSaveTemplate', host.CreditsSaveTemplate(id, kind, name, body)),
  duplicateCreditsTemplate: (id) => decode(creditTemplateSchema, 'CreditsDuplicateTemplate', host.CreditsDuplicateTemplate(id)),
  deleteCreditsTemplate: (id) => decode(voidResult, 'CreditsDeleteTemplate', host.CreditsDeleteTemplate(id)),
  creditsProjectValues: () => decode(creditsProjectValuesResultSchema, 'CreditsProjectValues', host.CreditsProjectValues()),
  creditsSetupState: () => decode(creditsSetupStateSchema, 'CreditsSetupState', host.CreditsSetupState()),
  creditsSetupDismiss: (scope) => decode(creditsSetupStateSchema, 'CreditsSetupDismiss', host.CreditsSetupDismiss(scope)),
  creditsSetupSave: (values, useForAll) =>
    decode(
      creditsSetupStateSchema,
      'CreditsSetupSave',
      host.CreditsSetupSave(Object.fromEntries(Object.entries(values).filter((entry): entry is [string, string] => typeof entry[1] === 'string')), useForAll),
    ),
  saveCreditsProjectValues: (values) =>
    decode(
      creditsProjectValuesResultSchema.shape.values,
      'CreditsSaveProjectValues',
      host.CreditsSaveProjectValues(
        values.title ?? '',
        values.subtitle ?? '',
        values.author ?? '',
        values.series ?? '',
        values.bookNumber ?? '',
        values.copyright ?? '',
        values.year ?? '',
        values.copyrightHolder ?? '',
        values.publisher ?? '',
      ),
    ),
  creditsPreview: (body) => decode(creditsRenderResultSchema, 'CreditsPreview', host.CreditsPreview(body)),
  creditsChapterAnnouncements: (body) => decode(creditsAnnouncementsSchema, 'CreditsChapterAnnouncements', host.CreditsChapterAnnouncements(body)),
  creditsRetailSample: () => decode(retailSampleAnswerSchema, 'CreditsRetailSample', host.CreditsRetailSample()),
  saveCreditsRetailSample: (start, end) => decode(retailSampleAnswerSchema, 'CreditsSaveRetailSample', host.CreditsSaveRetailSample(start, end)),
  creditsStatuses: () => decode(creditsStatusesSchema, 'CreditsStatuses', host.CreditsStatuses()),
  setCreditsStatus: (kind, status) => decode(creditsStatusesSchema, 'CreditsSetStatus', host.CreditsSetStatus(kind, status)),
  creditsRecordedLengths: () => decode(creditsRecordedLengthsSchema, 'CreditsRecordedLengths', host.CreditsRecordedLengths()),
  dawCatalogList: () => decode(dawCatalogListSchema, 'DawCatalogList', host.DawCatalogList()),
  dawCatalogOpenDownloadPage: (id) => decode(voidResult, 'DawCatalogOpenDownloadPage', host.DawCatalogOpenDownloadPage(id)),
  pronunciationLookupOpen: (source, word) => decode(voidResult, 'PronunciationLookupOpen', host.PronunciationLookupOpen(source, word)),
  pronunciationCommonsAudioOpen: (word) => decode(voidResult, 'PronunciationCommonsAudioOpen', host.PronunciationCommonsAudioOpen(word)),
  pronunciationOnlineKeyStatus: () => decode(pronunciationOnlineKeyStatusSchema, 'PronunciationOnlineKeyStatus', host.PronunciationOnlineKeyStatus()),
  pronunciationOnlineKeySet: (key) => decode(pronunciationOnlineKeyStatusSchema, 'PronunciationOnlineKeySet', host.PronunciationOnlineKeySet(key)),
  pronunciationOnlineKeyClear: () => decode(pronunciationOnlineKeyStatusSchema, 'PronunciationOnlineKeyClear', host.PronunciationOnlineKeyClear()),
  pronunciationOnlineSignUpOpen: () => decode(voidResult, 'PronunciationOnlineSignUpOpen', host.PronunciationOnlineSignUpOpen()),
  pronunciationOnlineLookup: (word) => decode(pronunciationOnlineResultSchema, 'PronunciationOnlineLookup', host.PronunciationOnlineLookup(word)),
  pronunciationSources: () => decode(pronunciationSourcesSchema, 'PronunciationSources', host.PronunciationSources()),
  pronunciationCandidate: (word, source) => decode(pronunciationCandidateSchema, 'PronunciationCandidate', host.PronunciationCandidate(word, source)),
  pronunciationCandidates: (word) => decode(pronunciationCandidatesSchema, 'PronunciationCandidates', host.PronunciationCandidates(word)),
  pronunciationPreview: (text, ipa) => decode(guidePreviewSchema, 'PronunciationPreview', host.PronunciationPreview(text, ipa)),
  userDictionarySave: (word, say) => decode(userDictionaryWordSchema, 'UserDictionarySave', host.UserDictionarySave(word, say)),
  userDictionaryRemove: (word, source, say) => decode(userDictionaryWordSchema, 'UserDictionaryRemove', host.UserDictionaryRemove(word, source, say)),

  dawCapabilities: () => decode(dawCapabilitiesSchema, 'DawCapabilities', host.DawCapabilities()),
  subscribeDawCapabilities: (onUpdate) => subscribeChecked('daw_capabilities_changed', dawCapabilitiesSchema, onUpdate),
  dawChoice: () => decode(dawChoiceSchema, 'DawChoice', host.DawChoice()),
  dawChoose: (daw) => decode(dawChoiceSchema, 'DawChoose', host.DawChoose(daw)),
  dawLinkFound: () => decode(dawChoiceSchema, 'DawLinkFound', host.DawLinkFound()),
  audacityLink: () => decode(audacityLinkSchema, 'AudacityLink', host.AudacityLink()),
  audacityLinkCheck: () => decode(audacityLinkSchema, 'AudacityLinkCheck', host.AudacityLinkCheck()),
  audacityEnableModule: () => decode(audacityLinkSchema, 'AudacityEnableModule', host.AudacityEnableModule()),
  audacityLinkFile: () => decode(audacityLinkSchema, 'AudacityLinkFile', host.AudacityLinkFile()),
  audacityLinkOpenProject: () => decode(audacityLinkSchema, 'AudacityLinkOpenProject', host.AudacityLinkOpenProject()),
  audacityUnlink: () => decode(audacityLinkSchema, 'AudacityUnlink', host.AudacityUnlink()),
  providerCapabilities: () => decode(providerCapabilitiesSchema, 'ProviderCapabilities', host.ProviderCapabilities()),
  masteringProviders: () => decode(masteringProvidersSchema, 'MasteringProviders', host.MasteringProviders()),
  masteringChooseProvider: (name) => decode(masteringProvidersSchema, 'MasteringChooseProvider', host.MasteringChooseProvider(name)),
  recorderState: () => decode(recorderStateSchema, 'RecorderState', host.RecorderState()),
  recorderDevices: () => decode(recorderDevicesResultSchema, 'RecorderDevices', host.RecorderDevices()),
  recorderMeterStart: (device) => decode(recorderStateSchema, 'RecorderMeterStart', host.RecorderMeterStart(device)),
  recorderMeterStop: () => decode(recorderStateSchema, 'RecorderMeterStop', host.RecorderMeterStop()),
  recorderSetTakeLine: (takeName, entityId) => decode(recorderStateSchema, 'RecorderSetTakeLine', host.RecorderSetTakeLine(takeName, entityId)),
  recorderSetTakeKeeper: (takeName, keeper) => decode(recorderStateSchema, 'RecorderSetTakeKeeper', host.RecorderSetTakeKeeper(takeName, keeper)),
  subscribeRecorderState: (onUpdate) => subscribeChecked('recording:state', recorderStateSchema, onUpdate),
  subscribeRecorderLevel: (onLevel) => subscribeChecked('recording:level', recorderLevelSchema, onLevel),
  subscribeDawTransport: (onUpdate) => subscribeChecked('daw_transport_changed', dawTransportSchema, onUpdate),
  dawProjectState: () => decode(dawProjectStateSchema, 'DawProjectState', host.DawProjectState()),
  workspaceHideTakes: (chapterId, firstToken, lastToken, keepCandidateId) =>
    decode(dawResultSchema, 'WorkspaceHideTakes', host.WorkspaceHideTakes(chapterId, firstToken, lastToken, keepCandidateId)),
  dawRoll: (chapterId, at, confirmed) => decode(dawResultSchema, 'DawRoll', host.DawRoll(chapterId, at, confirmed)),
  dawDeleteRange: (chapterId, firstToken, lastToken, mode, fadeMs, padMs, roomTone, said) =>
    decode(dawResultSchema, 'DawDeleteRange', host.DawDeleteRange(chapterId, firstToken, lastToken, mode, fadeMs, padMs, roomTone, said)),
  dawTrimRange: (chapterId, itemId, start, end, fadeMs) => decode(dawResultSchema, 'DawTrimRange', host.DawTrimRange(chapterId, itemId, start, end, fadeMs)),
  dawLocateGaps: (chapterId, gaps) => decode(dawGapPlacesSchema, 'DawLocateGaps', host.DawLocateGaps(chapterId, gaps)),
  dawApplyFxToRange: (chapterId, firstToken, lastToken, chainName, fadeMs) =>
    decode(dawResultSchema, 'DawApplyFxToRange', host.DawApplyFxToRange(chapterId, firstToken, lastToken, chainName, fadeMs)),
  dawRemoveFxFromRange: (chapterId, firstToken, lastToken, chainName) =>
    decode(dawResultSchema, 'DawRemoveFxFromRange', host.DawRemoveFxFromRange(chapterId, firstToken, lastToken, chainName)),
  dawFxRangeParams: (chapterId, firstToken, lastToken, chainName) =>
    decode(dawFxRangeSettingsSchema, 'DawFxRangeParams', host.DawFxRangeParams(chapterId, firstToken, lastToken, chainName)),
  dawSetFxRangeParam: (chapterId, firstToken, lastToken, chainName, fx, index, value) =>
    decode(dawResultSchema, 'DawSetFxRangeParam', host.DawSetFxRangeParam(chapterId, firstToken, lastToken, chainName, fx, index, value)),
  dawBypassFxRange: (chapterId, firstToken, lastToken, chainName, bypass) =>
    decode(dawResultSchema, 'DawBypassFxRange', host.DawBypassFxRange(chapterId, firstToken, lastToken, chainName, bypass)),
  dawCompareFxRange: (chapterId, firstToken, lastToken, chainName) =>
    decode(dawFxRangeCompareSchema, 'DawCompareFxRange', host.DawCompareFxRange(chapterId, firstToken, lastToken, chainName)),
  dawStopFxCompare: () => decode(dawResultSchema, 'DawStopFxCompare', host.DawStopFxCompare()),
  dawChooseFxForRange: (chapterId, firstToken, lastToken, fadeMs) =>
    decode(dawResultSchema, 'DawChooseFxForRange', host.DawChooseFxForRange(chapterId, firstToken, lastToken, fadeMs)),
  dawChosenFxForRange: (chapterId, firstToken, lastToken) =>
    decode(dawFxRangeChoiceSchema, 'DawChosenFxForRange', host.DawChosenFxForRange(chapterId, firstToken, lastToken)),
  dawStackTakes: (chapterId, passageIds) => decode(dawResultSchema, 'DawStackTakes', host.DawStackTakes(chapterId, passageIds)),
  dawUnstackTakes: (chapterId, passageIds) => decode(dawResultSchema, 'DawUnstackTakes', host.DawUnstackTakes(chapterId, passageIds)),
  dawSplitTake: (chapterId, takeId, at) => decode(dawResultSchema, 'DawSplitTake', host.DawSplitTake(chapterId, takeId, at)),
  dawReduceRangeGain: (chapterId, takeId, stretches, reduceDb) =>
    decode(dawResultSchema, 'DawReduceRangeGain', host.DawReduceRangeGain(chapterId, takeId, stretches, reduceDb)),
  dawRepairClick: (chapterId, takeId, clicks) => decode(dawResultSchema, 'DawRepairClick', host.DawRepairClick(chapterId, takeId, clicks)),
  dawLastAction: (kind) => decode(dawLastActionSchema, 'DawLastAction', host.DawLastAction(kind)),
  dawUndoLast: (kind, steps) => decode(dawResultSchema, 'DawUndoLast', host.DawUndoLast(kind, steps)),
  dawSaveProject: () => decode(dawResultSchema, 'DawSaveProject', host.DawSaveProject()),
  chapterNewerTake: (chapterId) => decode(chapterNewerTakeSchema, 'ChapterNewerTake', host.ChapterNewerTake(chapterId)),
  dawOpenProject: () => decode(dawResultSchema, 'DawOpenProject', host.DawOpenProject()),
  dawMonitorLevel: () => decode(dawMonitorLevelSchema, 'DawMonitorLevel', host.DawMonitorLevel()),
  dawSetMonitorLevel: (level) => decode(dawMonitorLevelSchema, 'DawSetMonitorLevel', host.DawSetMonitorLevel(level)),
  dawPunchPreroll: () => decode(dawPunchPrerollSchema, 'DawPunchPreroll', host.DawPunchPreroll()),
  dawMeters: () => decode(dawMetersSchema, 'DawMeters', host.DawMeters()),
  dawPlace: () => decode(dawPlaceSchema, 'DawPlace', host.DawPlace()),
  dawGoToChapter: (chapterId, where, seconds) => decode(dawResultSchema, 'DawGoToChapter', host.DawGoToChapter(chapterId, where, seconds)),
  dawArmBoothVoice: (chapterId) => decode(dawResultSchema, 'DawArmBoothVoice', host.DawArmBoothVoice(chapterId)),
  dawReleaseBoothMonitor: () => decode(dawResultSchema, 'DawReleaseBoothMonitor', host.DawReleaseBoothMonitor()),
  dawSoloChapter: (chapterId) => decode(dawResultSchema, 'DawSoloChapter', host.DawSoloChapter(chapterId)),
  dawSoloRestore: () => decode(dawResultSchema, 'DawSoloRestore', host.DawSoloRestore()),
  workspaceWordTimes: (chapterId) => decode(wordTimesSchema, 'WorkspaceWordTimes', host.WorkspaceWordTimes(chapterId)),
  subscribeDawRecordEnded: (onUpdate) => subscribeChecked('daw_record_ended', dawRecordEndedSchema, onUpdate),
  subscribeDawProjectEdited: (onUpdate) => subscribeChecked('daw_project_edited', dawProjectEditedSchema, onUpdate),
  dawTransportSync: (action, seconds, until = 0, chapterId = '') =>
    decode(dawResultSchema, 'DawTransportSync', host.DawTransportSync(action, seconds, until, chapterId)),
  subscribeDawPosition: (onUpdate) => subscribeChecked('daw_position_changed', dawPositionSchema, onUpdate),
  subscribeDawPreview: (onUpdate) => subscribeChecked('daw_preview_position', dawPreviewSchema, onUpdate),
  dawBackupAround: (chapterId, firstToken, lastToken, label, said) =>
    decode(dawResultSchema, 'DawBackupAround', host.DawBackupAround(chapterId, firstToken, lastToken, label, said)),
  dawRestoreBackup: (backupId) => decode(dawResultSchema, 'DawRestoreBackup', host.DawRestoreBackup(backupId)),
  dawStopFilePreview: () => decode(dawResultSchema, 'DawStopFilePreview', host.DawStopFilePreview()),
  masterPlayQuietest: (fileId) => decode(dawResultSchema, 'MasterPlayQuietest', host.MasterPlayQuietest(fileId)),
  masterOpenInDaw: (fileId) => decode(dawResultSchema, 'MasterOpenInDaw', host.MasterOpenInDaw(fileId)),
  dawBackups: () => decode(dawBackupsFileSchema, 'DawBackups', host.DawBackups()),
  subscribeAudacityLink: (onUpdate) => subscribeChecked('audacity_link_changed', audacityLinkSchema, onUpdate),
  tracksDiscover: () => decode(tracksDiscoverySchema, 'TracksDiscover', host.TracksDiscover()),
  tracksSelect: (path) => decode(tracksDiscoverySchema, 'TracksSelect', host.TracksSelect(path)),
  tracksList: () => decode(tracksProjectSchema, 'TracksList', host.TracksList()),
  tracksLive: () => decode(tracksLiveSchema, 'TracksLive', host.TracksLive()),
  tracksStamp: () => decode(tracksStampSchema, 'TracksStamp', host.TracksStamp()),
  subscribeTracksChanged: (onUpdate) => subscribeChecked('daw_tracks_changed', tracksChangedSchema, onUpdate),
  chapterTrackMapList: () => decode(chapterTrackMappingSchema, 'ChapterTrackMapList', host.ChapterTrackMapList()),
  chapterTrackSet: (chapterId, trackGuid) => decode(chapterTrackSetSchema, 'ChapterTrackSet', host.ChapterTrackSet(chapterId, trackGuid)),
  chapterTrackCreate: (chapterId, choice) =>
    decode(chapterTrackCreateSchema, 'ChapterTrackCreate', host.ChapterTrackCreate(chapterId, choice ? JSON.stringify(choice) : '')),
  chapterCreateOptions: () => decode(chapterCreateOptionsSchema, 'ChapterCreateOptions', host.ChapterCreateOptions()),
  chapterCreateDefaultSet: (choice) => decode(chapterCreateOptionsSchema, 'ChapterCreateDefaultSet', host.ChapterCreateDefaultSet(JSON.stringify(choice))),
  chapterFoldersCheck: () => decode(chapterFoldersSchema, 'ChapterFoldersCheck', host.ChapterFoldersCheck()),
  chapterFoldersRepair: (expected) => decode(chapterFoldersSchema, 'ChapterFoldersRepair', host.ChapterFoldersRepair(expected)),
  chapterTrackUnlink: (chapterId) => decode(chapterTrackMappingSchema, 'ChapterTrackUnlink', host.ChapterTrackUnlink(chapterId)),
  chapterSyncState: () => decode(chapterSyncStateSchema, 'ChapterSyncState', host.ChapterSyncState()),
  chapterSyncPreview: () => decode(chapterSyncPreviewSchema, 'ChapterSyncPreview', host.ChapterSyncPreview()),
  chapterSyncSetEnabled: (on) => decode(chapterSyncStateSchema, 'ChapterSyncSetEnabled', host.ChapterSyncSetEnabled(on)),
  chapterSyncUndo: (trackGuid) => decode(chapterSyncStateSchema, 'ChapterSyncUndo', host.ChapterSyncUndo(trackGuid)),
  subscribeChapterSync: (onUpdate) => subscribeChecked('chaptersync:state', chapterSyncStateSchema, onUpdate),
  chapterTrackLinks: () => decode(chapterTrackLinksSchema, 'ChapterTrackLinks', host.ChapterTrackLinks()),
  trackSelectInReaper: (trackGuid) => decode(trackSelectResultSchema, 'TrackSelectInReaper', host.TrackSelectInReaper(trackGuid)),
  chapterRegionsPreview: (openingTrackGuid, closingTrackGuid) =>
    decode(chapterRegionPlanSchema, 'ChapterRegionsPreview', host.ChapterRegionsPreview(openingTrackGuid, closingTrackGuid)),
  chapterRegionsCreate: (openingTrackGuid, closingTrackGuid, update) =>
    decode(chapterRegionsCreatedSchema, 'ChapterRegionsCreate', host.ChapterRegionsCreate(openingTrackGuid, closingTrackGuid, update)),
  chapterTrackMatch: (chapterId) => decode(chapterTrackMatchSchema, 'ChapterTrackMatch', host.ChapterTrackMatch(chapterId)),
  findingsList: (query) => decode(findingsPageSchema, 'FindingsList', host.FindingsList(query)),
  findingsGet: (id) => decode(findingSchema, 'FindingsGet', host.FindingsGet(id)),
  findingsReview: ({ id, evidenceVersion, status, note, fix }) =>
    decode(findingSchema, 'FindingsReview', host.FindingsReview(id, evidenceVersion, status, note, fix ?? '')),
  findingsSetType: (id, evidenceVersion, type) => decode(findingSchema, 'FindingsSetType', host.FindingsSetType(id, evidenceVersion, type)),
  findingsThread: (id, change) =>
    decode(
      findingSchema,
      'FindingsThread',
      host.FindingsThread(
        id,
        change.op,
        'messageId' in change ? change.messageId : '',
        change.op === 'add' ? change.who : '',
        'text' in change ? change.text : '',
      ),
    ),
  findingsSummary: () => decode(findingsSummarySchema, 'FindingsSummary', host.FindingsSummary()),
  findingsGoTo: (id) => decode(findingNavigationSchema, 'FindingsGoTo', host.FindingsGoTo(id)),
  findingsLoop: (id) => decode(findingNavigationSchema, 'FindingsLoop', host.FindingsLoop(id)),
  findingsStopLoop: () => decode(findingNavigationSchema, 'FindingsStopLoop', host.FindingsStopLoop()),
  findingsAddMarker: (id) => decode(findingMarkerSchema, 'FindingsAddMarker', host.FindingsAddMarker(id)),
  measurePickFiles: () => decode(measurePickResultSchema, 'MeasurePickFiles', host.MeasurePickFiles()),
  measureAnalyze: (paths) => decode(measureJobSchema, 'MeasureAnalyze', host.MeasureAnalyze(paths)),
  measureState: () => decode(measureJobSchema, 'MeasureState', host.MeasureState()),
  measureCancel: () => decode(measureJobSchema, 'MeasureCancel', host.MeasureCancel()),
  deliveryExportReport: (includePaths) => decode(deliveryReportExportSchema, 'DeliveryExportReport', host.DeliveryExportReport(includePaths)),
  deliveryProfiles: () => decode(deliveryProfilesStateSchema, 'DeliveryProfiles', host.DeliveryProfiles()),
  deliverySelectProfile: (scope, id, version) => decode(deliveryProfilesStateSchema, 'DeliverySelectProfile', host.DeliverySelectProfile(scope, id, version)),
  deliveryDuplicateProfile: (id, version) => decode(deliveryProfileSchema, 'DeliveryDuplicateProfile', host.DeliveryDuplicateProfile(id, version)),
  deliverySaveProfile: (edit) => decode(deliveryProfileSchema, 'DeliverySaveProfile', host.DeliverySaveProfile(JSON.stringify(edit))),
  deliveryDeleteProfile: (id) => decode(deliveryProfilesStateSchema, 'DeliveryDeleteProfile', host.DeliveryDeleteProfile(id)),
  diagnosticsAnalyze: (paths, sourceKind) => decode(diagnosticsJobSchema, 'DiagnosticsAnalyze', host.DiagnosticsAnalyze(paths, sourceKind)),
  diagnosticsState: () => decode(diagnosticsJobSchema, 'DiagnosticsState', host.DiagnosticsState()),
  diagnosticsCancel: () => decode(diagnosticsJobSchema, 'DiagnosticsCancel', host.DiagnosticsCancel()),
  teleprompterStart: (options) => decode(teleprompterStartResultSchema, 'TeleprompterStart', host.TeleprompterStart(toStartOptions(options))),
  teleprompterStop: () => decode(voidResult, 'TeleprompterStop', host.TeleprompterStop()),
  teleprompterSeek: (word) => decode(voidResult, 'TeleprompterSeek', host.TeleprompterSeek(word)),
  teleprompterSaveFlags: (chapterId, flags) => decode(teleprompterFlagFindingsSchema, 'TeleprompterSaveFlags', host.TeleprompterSaveFlags(chapterId, flags)),
  teleprompterState: () => decode(teleprompterStateSchema, 'TeleprompterState', host.TeleprompterState()),
  teleprompterDevices: () => decode(teleprompterDevicesResultSchema, 'TeleprompterDevices', host.TeleprompterDevices()),
  teleprompterRoomTone: (device) => decode(teleprompterRoomToneSchema, 'TeleprompterRoomTone', host.TeleprompterRoomTone(device)),
  teleprompterMeterStart: (device) => decode(voidResult, 'TeleprompterMeterStart', host.TeleprompterMeterStart(device)),
  teleprompterMeterStop: () => decode(voidResult, 'TeleprompterMeterStop', host.TeleprompterMeterStop()),
  teleprompterPause: (paused) => decode(voidResult, 'TeleprompterPause', host.TeleprompterPause(paused)),
  readAloudReaperState: (chapterId) => decode(readAloudReaperStateSchema, 'ReadAloudReaperState', host.ReadAloudReaperState(chapterId)),
  readAloudRecordStart: (chapterId) => decode(readAloudRecordingSchema, 'ReadAloudRecordStart', host.ReadAloudRecordStart(chapterId)),
  readAloudRecordStartAt: (chapterId, at) => decode(readAloudRecordingSchema, 'ReadAloudRecordStartAt', host.ReadAloudRecordStartAt(chapterId, at)),
  readAloudRecordStartAtEnd: (chapterId) => decode(readAloudRecordingSchema, 'ReadAloudRecordStartAtEnd', host.ReadAloudRecordStartAtEnd(chapterId)),
  readAloudRecordStop: () => decode(readAloudRecordingSchema, 'ReadAloudRecordStop', host.ReadAloudRecordStop()),
  readAloudRecordStopDawTake: () => decode(readAloudRecordingSchema, 'ReadAloudRecordStopDawTake', host.ReadAloudRecordStopDawTake()),
  teleprompterReaperInput: (chapterId) => decode(teleprompterReaperInputSchema, 'TeleprompterReaperInput', host.TeleprompterReaperInput(chapterId)),
  teleprompterLocate: (chapterId, options) =>
    decode(teleprompterLocateResultSchema, 'TeleprompterLocate', host.TeleprompterLocate(chapterId, options?.trackGuid ?? '', options?.model ?? '')),
  subscribeTeleprompterEvent: subscribeTeleprompterEvents,
  subscribeTeleprompterState: (onState) => subscribeChecked('teleprompter:state', teleprompterStateSchema, onState),
  teleprompterResumeFollow: (chapterId, trackGuid) =>
    decode(teleprompterResumeFollowSchema, 'TeleprompterResumeFollow', host.TeleprompterResumeFollow(chapterId, trackGuid ?? '')),
  teleprompterResumeUnfollow: () => decode(teleprompterResumeFollowSchema, 'TeleprompterResumeUnfollow', host.TeleprompterResumeUnfollow()),
  subscribeTeleprompterResumeFollow: (onEvent) => subscribeChecked('teleprompter_resume_follow', teleprompterResumeFollowEventSchema, onEvent),
  mediaUrl: (sourceFile) => `${mediaRoute}?path=${encodeURIComponent(sourceFile)}`,
  exportPickFiles: () => decode(measurePickResultSchema, 'ExportPickFiles', host.ExportPickFiles()),
  exportPlan: (req) => decode(exportPlanSchema, 'ExportPlan', host.ExportPlan(hostExportRequest(req))),
  exportStart: (req) => decode(exportJobSchema, 'ExportStart', host.ExportStart(hostExportRequest(req))),
  exportState: () => decode(exportJobSchema, 'ExportState', host.ExportState()),
  exportCancel: () => decode(exportJobSchema, 'ExportCancel', host.ExportCancel()),
  packageStart: (req) => decode(packageJobSchema, 'PackageStart', host.PackageStart(req)),
  packageState: () => decode(packageJobSchema, 'PackageState', host.PackageState()),
  packageCancel: () => decode(packageJobSchema, 'PackageCancel', host.PackageCancel()),
  deliveryOpenPackageFolder: () => decode(packageFolderResultSchema, 'DeliveryOpenPackageFolder', host.DeliveryOpenPackageFolder()),
  packageStartMulti: (req) => decode(multiPackageJobSchema, 'PackageStartMulti', host.PackageStartMulti(req)),
  packageMultiState: () => decode(multiPackageJobSchema, 'PackageMultiState', host.PackageMultiState()),
  packageMultiCancel: () => decode(multiPackageJobSchema, 'PackageMultiCancel', host.PackageMultiCancel()),
};
