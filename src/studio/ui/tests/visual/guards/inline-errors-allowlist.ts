// Files that draw an error in a page's flow, with how many, as guards/inlineErrors.ts counts them (an error drawn in some states, or always
// drawn with text that comes and goes, outside an overlay and outside an always-drawn slot with a fixed min-height). An error that appears
// in flow shifts the layout under the narrator; it belongs in a toast, a modal or an always-present fixed result box
// (docs/design/design-system.md#errors). Every entry is in docs/research/2026-11-inline-error-audit.md, which says how each is fixed; issue
// #4045 fixes them page by page.
// guards/inlineErrors.test.ts fails on a file that draws more than listed and on an entry higher than the guard finds, so fixing one means
// lowering its number here. Nothing checks a number against the base branch: raising one to let a new error in is refused in review, and
// the only rise this list takes is the guard learning to see more.
export const INLINE_ERRORS: Record<string, number> = {
  'components/booth/page/BoothNextPage.tsx': 1,
  'components/delivery/page/OutputPanel.tsx': 2,
  'components/delivery/profile/ProfileCard.tsx': 3,
  'components/engine/AudacityLinkCard.tsx': 2,
  'components/engine/ChapterLinksTable.tsx': 1,
  'components/engine/ChapterSyncPanel.tsx': 1,
  'components/engine/EnginePanel.tsx': 3,
  'components/layout/AddressGate.tsx': 1,
  'components/layout/LoadError.tsx': 1,
  'components/layout/NotFoundPage.tsx': 1,
  'components/master/FileRulesPanel.tsx': 1,
  'components/master/MasterToSpecPanel.tsx': 1,
  'components/master/MasteringChain.tsx': 1,
  'components/master/MultiPlatformExportPanel.tsx': 1,
  'components/masterqc/files/FileChecks.tsx': 1,
  'components/pickups/list/PickupsTable.tsx': 2,
  'components/primitives/ErrorBoundary.tsx': 1,
  'components/primitives/Field.tsx': 1,
  'components/production/ChapterTrackPanel.tsx': 4,
  'components/production/CreditsRowPanel.tsx': 1,
  'components/production/ProductionPage.tsx': 1,
  'components/production/readiness/ReadinessPanel.tsx': 2,
  'components/project/ProjectPicker.tsx': 2,
  'components/proof/CompareRun.tsx': 2,
  'components/proof/NativeTakesPanel.tsx': 1,
  'components/proof/PreviewPanel.tsx': 3,
  'components/proof/ProofChapterPage.tsx': 2,
  'components/proof/RenderAssociationSection.tsx': 3,
  'components/proof/checkcard/CheckCard.tsx': 2,
  'components/proof/inspector/EvidenceChangedBanner.tsx': 1,
  'components/proof/inspector/FindingThread.tsx': 1,
  'components/proof/inspector/Inspector.tsx': 2,
  'components/proof/inspector/TrimGap.tsx': 1,
  'components/schedule/SchedulePage.tsx': 1,
  'components/stages/StageEvidence.tsx': 2,
  'components/stages/StageSuggestion.tsx': 1,
  'components/storybible/CommonsAudioLookup.tsx': 1,
  'components/storybible/DialogueCueAttribution.tsx': 1,
  'components/storybible/Guide.tsx': 2,
  'components/storybible/GuideDetail.tsx': 1,
  'components/storybible/OnlinePronunciationLookup.tsx': 1,
  'components/storybible/VoiceReferencesSection.tsx': 1,
  'components/storybible/source/NamePronunciation.tsx': 1,
  'components/storybible/voicesamples/VoiceSampleRow.tsx': 1,
};
