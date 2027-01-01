# Toast buttons that carry a fix (audit for issue 5046)

The rule is in [product rules](../../.claude/rules/product-rules.md): never put a fix behind a toast. `src/studio/ui/src/toastFix.guard.test.ts` counts the buttons listed here and fails on a new one. Its list only shrinks. Line numbers are from the commit that added this page.

Not listed, because they fix nothing: **Undo**, **Resume** after Pause, **Open** and **Show details**, and a finished job’s button that opens what it made. A toast with no button whose sentence names a step outside the app belongs to issue 5053.

98 buttons in 72 files. The order of fixes is the order below; related: issues 3850, 3851, 4045.

## A read that failed (62)

Read again by itself (about 2 s, 10 s, then once a minute, and when the window or the DAW comes back); "Not read" where the data would be, with its small Retry on the page; one toast with no button after the third failure.

| File (under `src/studio/ui/src/`) | Line | Button |
| - | - | - |
| `components/booth/CompanionShell.tsx` | 152 | Retry |
| `components/booth/ResumePrompt.tsx` | 577 | Retry |
| `components/booth/frame/LevelsMenu.tsx` | 356 | Retry |
| `components/booth/page/BoothNextPage.tsx` | 543 | Retry |
| `components/booth/page/useBoothStoryBible.ts` | 87 | Retry |
| `components/booth/samples/useBoothSamples.ts` | 78 | Retry |
| `components/booth/useSaidAfterTake.ts` | 25 | Retry |
| `components/booth/voices/useBoothVoices.ts` | 636 | Retry |
| `components/chapterTracks/ChapterTrackState.tsx` | 378 | Retry |
| `components/chapterTracks/ChapterTrackState.tsx` | 392 | Retry |
| `components/chapterTracks/ChapterTrackState.tsx` | 550 | Retry |
| `components/delivery/page/OutputPanel.tsx` | 76 | Retry |
| `components/delivery/page/Preflight.tsx` | 58 | Retry |
| `components/editing/EditingCheckPanel.tsx` | 401 | Retry |
| `components/editing/EditingCheckPanel.tsx` | 402 | Retry |
| `components/editing/EditingCheckPanel.tsx` | 404 | Retry |
| `components/editing/backups/BackupsInspector.tsx` | 44 | Retry |
| `components/editing/backups/useBackups.ts` | 92 | Retry |
| `components/editing/cleanup/CleanupTab.tsx` | 71 | Retry |
| `components/editing/effects/AddEffect.tsx` | 73 | Retry |
| `components/editing/effects/CoverageStrip.tsx` | 57 | Retry |
| `components/editing/effects/ProjectFx.tsx` | 43 | Retry |
| `components/editing/page/EditingBody.tsx` | 873 | Retry |
| `components/editing/page/NoAudioMark.tsx` | 49 | Retry |
| `components/editing/page/useLines.ts` | 153 | Retry |
| `components/editing/page/useLines.ts` | 186 | Retry |
| `components/editing/range/replace/ReplaceDialog.tsx` | 240 | Retry |
| `components/editing/stack/RetryBar.tsx` | 38 | Retry |
| `components/engine/useLiveTracks.ts` | 263 | Retry |
| `components/master/DiagnosticsSection.tsx` | 205 | Retry |
| `components/master/MasterToSpecPanel.tsx` | 100 | Retry |
| `components/master/MasteringChain.tsx` | 146 | Retry |
| `components/masterqc/page/MasterPage.tsx` | 239 | Retry |
| `components/masterqc/page/MeasureRun.tsx` | 176 | Retry |
| `components/production/ProductionPage.tsx` | 281 | Retry |
| `components/production/ProductionPage.tsx` | 390 | Retry |
| `components/production/ProductionPage.tsx` | 512 | Retry |
| `components/production/ProductionPage.tsx` | 514 | Retry |
| `components/production/useChapterTools.tsx` | 167 | Retry |
| `components/script/bookmarks/model/useBookmarkCommands.ts` | 56 | Retry |
| `components/script/page/ScriptPage.tsx` | 233 | Retry |
| `components/script/page/rail/words/DefinitionBlock.tsx` | 93 | Retry |
| `components/settings/BackupsSection.tsx` | 68 | Retry |
| `components/settings/CreditsPanel.tsx` | 209 | Retry |
| `components/settings/CreditsPanel.tsx` | 244 | Retry |
| `components/settings/DeliveryProfilesPanel.tsx` | 72 | Retry |
| `components/settings/RetailSamplePanel.tsx` | 75 | Retry |
| `components/settings/analysis/AnalysisToolsSection.tsx` | 28 | Retry |
| `components/settings/controls/CreditsBody.tsx` | 98 | Retry |
| `components/settings/controls/EngineBody.tsx` | 149 | Retry |
| `components/settings/controls/MicBody.tsx` | 86 | Retry |
| `components/settings/controls/MicBody.tsx` | 206 | Retry |
| `components/settings/controls/MwKeyBody.tsx` | 38 | Retry |
| `components/settings/data/settingsForms.tsx` | 98 | Retry |
| `components/settings/page/MarksPanel.tsx` | 35 | Retry |
| `components/settings/page/ModelsPane.tsx` | 75 | Retry |
| `components/settings/page/SettingsPage.tsx` | 291 | Retry |
| `components/storybible/source/NamePronunciation.tsx` | 97 | Retry |
| `components/storybible/source/PronunciationCandidates.tsx` | 76 | Retry |
| `components/storybible/useToldRead.ts` | 124 | Retry |
| `components/storybible/voicesamples/VoiceSamplesBody.tsx` | 69 | Retry |
| `hooks/useStaleRecordedNotice.ts` | 28 | Retry |

## A save or change of the narrator’s that failed (17)

Try once again by itself where a repeat is safe, keep what was typed, then ask in a modal: Try again / Cancel.

| File (under `src/studio/ui/src/`) | Line | Button |
| - | - | - |
| `components/booth/suspected/SuspectedLines.tsx` | 75 | Retry |
| `components/credits/setupSaves.ts` | 66 | Open credits setup |
| `components/editing/EditingCheckPanel.tsx` | 290 | Retry |
| `components/production/ManuscriptImport.tsx` | 134 | Retry |
| `components/production/ProductionPage.tsx` | 365 | Retry |
| `components/script/scriptPageHost.ts` | 170 | Retry |
| `components/settings/BackupsSection.tsx` | 213 | Retry |
| `components/settings/CreditsPanel.tsx` | 406 | Retry |
| `components/settings/CreditsPanel.tsx` | 519 | Retry |
| `components/settings/CreditsPanel.tsx` | 554 | Retry |
| `components/settings/CreditsPanel.tsx` | 590 | Retry |
| `components/settings/CreditsPanel.tsx` | 647 | Retry |
| `components/settings/KeyboardPanel.tsx` | 454 | Retry |
| `components/settings/controls/AppearanceBodies.tsx` | 249 | Retry |
| `components/settings/page/ScopedFieldsPanel.tsx` | 180 | Retry |
| `components/settings/page/ScopedFieldsPanel.tsx` | 211 | Retry |
| `components/settings/page/StoryBibleTypesPanel.tsx` | 288 | Retry |

## A press that did not do its job (start, play, open, list changes) (11)

Try once again by itself where a repeat is safe, else ask in a modal: Try again / Cancel.

| File (under `src/studio/ui/src/`) | Line | Button |
| - | - | - |
| `components/booth/listening/useStopFailedSentence.ts` | 50 | Retry |
| `components/booth/page/useBoothPage.ts` | 1091 | Retry |
| `components/editing/CleanupAction.tsx` | 59 | Retry |
| `components/editing/EditingCheckPanel.tsx` | 379 | Retry |
| `components/editing/bar/useScriptPlayback.ts` | 94 | Retry |
| `components/editing/takes/prep/usePrepSteps.tsx` | 175 | Retry |
| `components/editing/takes/useTakeAudition.ts` | 79 | Retry |
| `components/pickups/PickupsPage.tsx` | 82 | Retry |
| `components/production/report/ReportDialog.tsx` | 90 | Retry |
| `components/proof/inspector/HearIt.tsx` | 125 | Retry |
| `components/proof/inspector/HearIt.tsx` | 226 | Retry |

## A state the narrator is asked to check again (6)

Check by itself; where only the narrator can decide, a modal.

| File (under `src/studio/ui/src/`) | Line | Button |
| - | - | - |
| `components/booth/page/BoothNextPage.tsx` | 1135 | Check again |
| `components/booth/page/BoothNextPage.tsx` | 1225 | Check again |
| `components/booth/record/useRecordControl.ts` | 1328 | Check again |
| `components/booth/samples/useBoothSamples.ts` | 98 | Check again |
| `components/settings/UpdatesPanel.tsx` | 23 | Retry |
| `components/settings/UpdatesPanel.tsx` | 48 | Retry |

## Another way out (2)

A modal (Forget the cut), or do the check by itself (the Check recordings offer after a take).

| File (under `src/studio/ui/src/`) | Line | Button |
| - | - | - |
| `components/booth/page/useBoothPage.ts` | 1674 | Check recordings |
| `components/editing/range/cut/useCutWords.tsx` | 195 | Forget the cut |
