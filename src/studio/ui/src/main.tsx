import { overlay } from './overlay/overlayService';
import { retryAction } from './components/primitives/Toast';
import { AUDACITY_LINK_MOCK_SEEDS, type AudacityLinkMockName } from './api/audacityLinkMock';
import { DAW_CHOICE_MOCK_SEEDS, type DawChoiceMockName } from './api/dawChoiceMock';
import { DAW_MOCK_SCRIPTS, type DawMockControl, type DawMockSeed } from './api/dawMock';
import { bookOfHours, bookTracks } from './fixtures/bookSize';
import { BOOTH_STRESS, MIC_STRESS, boothStressSeed, micStressDevices } from './fixtures/boothStress';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ApiProvider } from './api/ApiContext';
import { wailsClient } from './api/wailsClient';
import { enableUiLog } from './api/uiLog';
import { installTracing } from './trace/installTracing';
import { withTracing } from './api/withTracing';
import { withCallLog } from './api/withCallLog';
import { withChapterListWrites } from './api/chapterListWrites';
import { parseDawLatency, withDawLatency } from './api/dawLatency';
import { withCoalescedReads } from './api/withCoalescedReads';
import type { RecordingMockSeed } from './api/recordingMock';
import { createMockApi } from './api/mockApi';
import { SLOW_READS } from './api/mockHost/state';
import { MOCK_BIBLE_READS } from './api/mockHost/state';
import { installMockAudioOutputs, MOCK_AUDIO_OUTPUT_MODES } from './api/mockHost/audioOutputs';
import { scenarioFromToday } from './api/productionMock';
import { MOCK_FIDELITY, mockFidelityFrom } from './api/mockHost/mockFidelity';
import {
  WIRE_CHAPTERS,
  WIRE_FINDINGS,
  WIRE_ONE_WORD_MISREAD,
  WIRE_TICKED_CHAPTER_LINKS,
  WIRE_TRACKS_PROJECT,
  editingCandidateFor,
  takeReviewPickupFor,
} from './api/mockFixtures';
import { COVERAGE_REFUSAL_REASONS } from './api/schemas/coverage';
import { EDITING_REFUSAL_REASONS } from './api/schemas/editing';
import type { StageUnknownCause } from './api/contracts/stages';
import type { PreviewCandidate } from './api/contracts/preview';
import { MOCK_RESUME_SEEDS } from './api/resumeMockSeed';
import { MOCK_REAPER_INPUT_SEEDS, MOCK_REAPER_SEEDS } from './api/teleprompterMock';
import { scenarioFromParams } from './components/devtools/mockStates';
import { ThemeProvider } from './theme/ThemeContext';
import { appExtension } from './appExtension';
import { LiveCommandRouter } from './input/LiveCommandRouter';
import { createKeyboardSource } from './input/KeyboardSource';
import { combineSources, midiSource } from './input/MidiSource';
import { hidSource } from './input/HidSource';
import './fonts';
import './styles.css';

// docs/architecture/studio-shell-and-registries.md: the router's one `source` slot carries KeyboardSource, MidiSource and HidSource. Built once, here, so
// `router.tsx` never needs to know MIDI or HID exist.
// Inside the public site's demo window (a frame) the browser refuses MIDI and HID access and logs the refusal, so that build's extension
// (appExtension.ts) asks for the keyboard only; a pedal still works in the demo opened in a tab of its own.
const commandInputSource = appExtension().keyboardOnly ? createKeyboardSource() : combineSources(createKeyboardSource(), midiSource, hidSource);

// Mock mode runs the complete UI in a browser without the desktop host.
//
// Visual tests set mock overrides before the app starts.
declare global {
  interface Window {
    __NARRATION_MOCK_OVERRIDES__?: Parameters<typeof createMockApi>[0];
    /** The mock api under the overrides, so an override can answer as the mock does until a test makes it fail (tests/visual/error-shift.spec.ts). */
    __NARRATION_MOCK_BASE__?: ReturnType<typeof createMockApi>;
    __NARRATION_MOCK_DAW__?: DawMockControl;
    /** The mock microphone's side: unplug it mid-session (teleprompterMock.ts). */
    /** The mock's side of the report dialog's open-folder button: how many times the host was asked (the real host opens the file manager and shows nothing). */
    __NARRATION_MOCK_REPORTS__?: { folderOpens: number };
    __NARRATION_MOCK_TELEPROMPTER__?: { failListening: (message: string) => void };
  }
}
// Production is a native Wails window. Browser use is supported only through
// the explicit mock mode used by UI tests; no loopback HTTP host exists.
// `?mockNoProject=1` boots straight into ProjectPicker (no project folder
// attached yet) - a URL param rather than a window global so a Playwright
// driver can reach it with a plain second `page.goto`, no init-script
// plumbing needed before the app's first render.
// `?mockMultipleRpp=1` seeds two .rpp candidates so the audio engine panel shows
// its choose-a-project-file prompt instead of auto-selecting the only one.
const mockParams = new URLSearchParams(window.location.search);
const mockNoProject = mockParams.has('mockNoProject');
const mockMultipleRpp = mockParams.has('mockMultipleRpp');
// `?mockNoRpp=1` seeds zero candidates: the project folder has no .rpp file.
const mockNoRpp = mockParams.has('mockNoRpp');
// `?mockTrackFolders=1` puts the project's tracks in REAPER folders: the track pickers draw the tree.
const mockTrackFolders = mockParams.has('mockTrackFolders');
// `?mockLiveTracks=saved` has REAPER not answering, so the engine panel's tracks are the saved project's and say why; `failing` answers the
// first live read and refuses every later one, so Chapter links says it cannot tell and when it last read the tracks; `unreadable` refuses
// every read, the first too, so every page says the tracks could not be read.
const mockLiveTracksParam = mockParams.get('mockLiveTracks');
const mockLiveTracks: 'saved' | 'failing' | 'unreadable' | undefined =
  mockLiveTracksParam === 'saved' || mockLiveTracksParam === 'failing' || mockLiveTracksParam === 'unreadable' ? mockLiveTracksParam : undefined;
// `?mockVoiceFolders=1` is a Voice folders project: Chapter 1 linked to a folder of voice tracks (the Engine panel's Voices card).
const mockVoiceFolders = mockParams.has('mockVoiceFolders');
// `?mockVoiceFolders=empty`: the linked folder holds no voice tracks yet (the Booth's voice control then says so and offers to create them).
const mockVoiceFoldersEmpty = mockParams.get('mockVoiceFolders') === 'empty';
// `?mockEmptyTracks=1`: every track of the saved project holds no item (a chapter never recorded), so Editing's note says its track is empty.
const mockEmptyTracks = mockParams.has('mockEmptyTracks');
// `?mockNestedChapters=1`: Chapters 2 and 3's tracks sit inside Chapter 1's folder in REAPER (#2838), so the Chapter links panel offers the repair.
const mockNestedChapters = mockParams.has('mockNestedChapters');
// `?mockNoDaw=1` boots a project with no linked REAPER project (.rpp) file: the header pill reads "No REAPER project
// linked", Proofing's nav item/Home card/Start are gated, and
// Tracks/Settings show their unlinked DAW-link controls. The mock otherwise defaults `dawFileLinked` to true so every
// other capture (and App.test.tsx's default click into Proofing) keeps working without this param.
const mockNoDaw = mockParams.has('mockNoDaw');
// `?mockDawRunning=1` simulates REAPER running with the project linked to the second recent project, so ProjectPicker (with
// `?mockNoProject=1`) draws its "REAPER is running with a project linked to" banner.
const mockDawRunning = mockParams.has('mockDawRunning');
// `?mockDawMismatch=1` simulates a live REAPER heartbeat whose open project disagrees with the linked file:
// the engine chip reads "Wrong REAPER project open".
const mockDawMismatch = mockParams.has('mockDawMismatch');
// `?mockDawNotDetected=1` makes the DAW catalog panel (Settings > DAW Integration, docs/architecture/
// daw-integration.md) report REAPER as not detected, so its "Get REAPER" button can be seen without a host.
const mockDawNotDetected = mockParams.has('mockDawNotDetected');
// `?mockDaw=Audacity` boots the app talking to Audacity instead of REAPER: Proof's finding detail
// leaves out REAPER's take management (Go to/Loop/Add marker, take review, take comparison), which has no
// Audacity analog, while everything else about a finding works the same.
const mockDawAudacity = mockParams.get('mockDaw') === 'Audacity';
// `?mockDaw=live|late|quiet|different|refuse|restart` boots a fresh machine (REAPER not connected, no project file linked) with a mock DAW that
// moves like the host's: linking, the launcher, a saved setting, the engine choice, a heartbeat and a take each change what the Booth sees. The
// value is what REAPER does once the app starts it (dawMock.ts). A Playwright driver plays the rest through window.__NARRATION_MOCK_DAW__.
const mockDawScriptParam = mockParams.get('mockDaw');
const mockDawScript = DAW_MOCK_SCRIPTS.find((script) => script === mockDawScriptParam);
// `?mockDawChoice=found|several|linked|not-running|not-installed|starting|bridge-problem` seeds the project's DAW choice (dawChoiceMock.ts) and, for every
// one, a REAPER that is not answering: Settings > Recording's link and start rows and the Booth chip's states, without a host.
const mockDawChoiceName = mockParams.get('mockDawChoice');
const mockDawChoice = mockDawChoiceName && mockDawChoiceName in DAW_CHOICE_MOCK_SEEDS ? (mockDawChoiceName as DawChoiceMockName) : undefined;
// `?mockAudacityLink=first-start|module-off|not-running|needs-restart|answering|linked|dialog|no-project|audacity4|not-installed` boots a
// project that records with Audacity, at that point on the way to a working link (audacityLinkMock.ts): Settings > Recording's
// Audacity card, the engine panel and the header chip, without a host.
const mockAudacityLinkName = mockParams.get('mockAudacityLink');
const mockAudacityLink = mockAudacityLinkName && mockAudacityLinkName in AUDACITY_LINK_MOCK_SEEDS ? (mockAudacityLinkName as AudacityLinkMockName) : undefined;
// `?mockCreditsMissing=1` drops the closing credit templates: Home's chapter table shows the
// Closing credits row as "Not set up" with a link to Settings > Credits.
const mockCreditsMissing = mockParams.has('mockCreditsMissing');
// `?mockNoManuscript=1` boots a project with no manuscript imported yet, so
// Home shows its manuscript-not-found banner and Proofing/Story Bible are locked.
const mockNoManuscript = mockParams.has('mockNoManuscript');
// `&mockUnseenManuscript=1` with it: the host has a manuscript after all, so Import is answered with the reset question.
const mockUnseenManuscript = mockParams.has('mockUnseenManuscript');
// `?mockPickupList=unreadable|loading` makes every read of the Pickups list fail, to see the page's reason and Retry without a host, or never answer, to see it loading.
const mockPickupList = (['unreadable', 'loading'] as const).find((seed) => seed === mockParams.get('mockPickupList'));
// `?mockPickupChapters=many` spreads the sample open pickups over every chapter (one each), so Production's Next up names several chapters (#4304).
const mockPickupChapters = mockParams.get('mockPickupChapters') === 'many';
// `?mockManuscriptCandidate=1` boots a project with no imported manuscript but a
// manuscript.docx in its folder, so Home shows the import offer.
const mockManuscriptCandidate = mockParams.has('mockManuscriptCandidate');
// `?mockManuscript=mixed` adds a buttonless Front Matter row and a 5-digit word count to the Manuscript page's chapter
// list, so the header's aligned stat block and action slot can be seen across a mix of row shapes,
// plus four of the owner's chapter-heading shapes - source capitals
// with a subtitle, no subtitle, a long subtitle, and a title already ending in a colon - so a chapter's name reads
// the same way everywhere it is drawn.
const mockManuscript = (['mixed', 'long'] as const).find((seed) => seed === mockParams.get('mockManuscript'));
// `?mockTeleprompter=listening|waiting|done|flagged` boots the teleprompter already part-way
// through the first chapter, as a session the host kept running (`flagged`: further in, with suspected flags raised; `checked`: the same, after the
// confirmation pass confirmed the first and cleared the last);
// `ended` boots one that already stopped itself at the end of the chapter (the host's auto-stop).
const mockTeleprompter = (['listening', 'waiting', 'done', 'ended', 'flagged', 'checked'] as const).find((seed) => seed === mockParams.get('mockTeleprompter'));
// `?mockLevel=-18` makes every microphone level the teleprompter mock sends that RMS in dBFS (-100 to 0), so the level meter
// holds still for a capture.
const mockLevelParam = Number(mockParams.get('mockLevel') ?? Number.NaN);
const mockLevel = Number.isFinite(mockLevelParam) && mockLevelParam >= -100 && mockLevelParam <= 0 ? mockLevelParam : undefined;
// `?mockRoomTone=-58.6` has the host answer that room tone (dBFS, -100 to 0) as kept for every microphone.
const mockRoomToneParam = Number(mockParams.get('mockRoomTone') ?? Number.NaN);
const mockRoomTone = Number.isFinite(mockRoomToneParam) && mockRoomToneParam >= -100 && mockRoomToneParam <= 0 ? mockRoomToneParam : undefined;
// `?mockZoom=125` boots the app already zoomed to that percentage (the header's zoom chip shows), so the visual
// suite can capture a non-100% level without driving Ctrl+wheel or a button click first.
const mockZoomParam = Number(mockParams.get('mockZoom') ?? Number.NaN);
const mockZoom = Number.isFinite(mockZoomParam) && mockZoomParam > 0 ? mockZoomParam / 100 : undefined;
// `?mockReaperState=ready|not_armed|other_armed|several_armed|no_link|recording_here|recording_elsewhere|unavailable` makes
// the read-aloud dialog's REAPER state answer that for every chapter.
const mockReaperState = MOCK_REAPER_SEEDS.find((seed) => seed === mockParams.get('mockReaperState'));
// `?mockReaperInput=matched|uncertain|no_match|reaper_no_device` makes the microphone REAPER records from
// answer that.
const mockReaperInput = MOCK_REAPER_INPUT_SEEDS.find((seed) => seed === mockParams.get('mockReaperInput'));
// `?mockResume=agree|disagree|prompter_only|low_confidence|complete|not_found|ambiguous|none|no_recording|source_missing|source_unsupported|error`
// makes the read-aloud dialog's resume prompt show that state for any chapter,
// so each can be seen without a REAPER project, a recording or a Whisper run.
const mockResume = MOCK_RESUME_SEEDS.find((seed) => seed === mockParams.get('mockResume'));
// `?mockRemoved=1`: the last narration chapter boots removed from recording.
const mockRemoved = mockParams.get('mockRemoved') === '1';
// `?mockChapterSync=ask|off|linked|unsaved|pickups|activity|needs-you|background`: chapter sync's consent at boot
// (`unsaved` is REAPER holding unsaved edits, with one stored batch; `pickups` is a chapter whose pickup track changed since its last scan; `activity` is a sync that
// made an automatic and a manual link, `needs-you` the same after the automatic one was undone; `background` is a background check waiting because the
// heartbeat says REAPER is recording).
const mockChapterSync = (['ask', 'off', 'linked', 'unsaved', 'pickups', 'activity', 'needs-you', 'background'] as const).find(
  (seed) => seed === mockParams.get('mockChapterSync'),
);
// `?mockBackgroundChecks=confirm|running|waiting`: background recording checks at boot (`confirm` shows the first-time notice, `running`
// has a background check held at 42% with one chapter waiting, `waiting` has two chapters waiting while REAPER records).
const mockBackgroundChecks = (['confirm', 'running', 'waiting'] as const).find((seed) => seed === mockParams.get('mockBackgroundChecks'));
// `?mockBooth=huge-chapter|many-chapters|emoji|rtl|odd-titles` replaces the manuscript with the Booth's worst cases (fixtures/boothStress.ts): a
// 100,000-word chapter, 5000 chapters (`many-unbroken`: 200 whose titles may be 10,000 characters long), all-emoji, right-to-left and hostile titles and text. `?mockMics=0|1|50|weird|long` lists that many microphones,
// or ones with quotes, newlines, right-to-left text and emoji in their names, to the teleprompter and the built-in recorder.
const mockBoothStress = BOOTH_STRESS.find((name) => name === mockParams.get('mockBooth'));
// `?mockBookHours=17` replaces the manuscript with a synthetic book of that many hours of narration (fixtures/bookSize.ts), for the page
// benchmark (scripts/dev/page-bench.mjs). `?mockCallLog=1` records every host call (name, ms, answer bytes) in `window.__hostCalls`.
const mockBookHours = Number(mockParams.get('mockBookHours')) || undefined;
const mockCallLog = mockParams.has('mockCallLog');
// `?mockBookTracks=1` (with `mockBookHours`) gives that book a saved REAPER project of one track of 100 takes a chapter, each linked to its chapter (fixtures/bookSize.ts).
const mockBookTracks = mockParams.has('mockBookTracks');
const mockMicsStress = MIC_STRESS.find((name) => name === mockParams.get('mockMics'));
// `?mockNoDevices=1` boots the teleprompter with an empty device listing, so the
// blocked "No microphone found" state (no typed fallback) can be seen without a host.
const mockNoDevices = mockParams.has('mockNoDevices');
// `?mockAudioOutputs=none|blank|long|refused` changes the computer's audio outputs the Editing page's Output popover and Settings > Voice sample output list:
// a list that will not come, outputs with no names, long and right-to-left names, or an audio system that refuses every named one. Without it the mock names two outputs.
const mockAudioOutputs = MOCK_AUDIO_OUTPUT_MODES.find((mode) => mode === mockParams.get('mockAudioOutputs'));
// `?mockCredits=filled` boots the project with its credits values set (title, author, narrator), so the credits read on the
// teleprompter with every token resolved can be seen without saving them in Settings first.
// `?mockCredits=extras` does that too and adds a chapter announcement template and a retail sample on lines 1-3 of
// Chapter 3, so the announcement preview and the sample marker can be seen without picking them.
const mockCreditsExtras = mockParams.get('mockCredits') === 'extras';
const mockCreditsFilled = mockParams.get('mockCredits') === 'filled' || mockCreditsExtras;
// `?mockCredits=detected` widens the manuscript-detected candidates past Title/Author to every token the front matter
// parser can find - Year, Copyright holder, a low-confidence Publisher - so Settings > Credits' per-field source
// caption can be seen on every field.
const mockCreditsDetected = mockParams.get('mockCredits') === 'detected';
// `?mockCredits=setup`: the project has no credits values and its setup prompt has not been answered, so Home asks.
const mockCreditsSetup = mockParams.get('mockCredits') === 'setup' || mockParams.get('mockCredits') === 'setup-narrator-default';
// `?mockCredits=setup-narrator-default`: as `setup`, but the narrator token already has a value, so the prompt asks
// for only Title and Author - the state a returning narrator with a saved default sees.
const mockCreditsSetupNarratorDefault = mockParams.get('mockCredits') === 'setup-narrator-default';
// `?mockPreviewError=<text>` makes the Story Bible preview fail with that text once the
// preview voice is installed, so the failure toast can be seen without a real host.
const mockPreviewError = mockParams.get('mockPreviewError');
// `?mockPreviewCandidates=no-manuscript|nothing-eligible|computing|shorter|warnings|pinned|pin-stale` forces the
// Proof chapter view's Preview panel into a named state the unseeded
// demo book (the full Alice's Adventures in Wonderland text, aliceManuscript.ts) wouldn't otherwise reach on its own - every chapter there is long enough to hit the target
// length cleanly, so the plain default state has no warnings at all: `no-manuscript`/`nothing-eligible` force
// PreviewApi's outcome directly (the route itself already redirects away with no manuscript at all, so this is
// the only way to see that defensive state on the real page); `computing` never resolves the read; `shorter` and
// `warnings` each seed one hand-built candidate (the engine's two warning texts, `preview.reasonsFor` and
// `wholeChapterCandidate`) rather than a real short or unclassified chapter, so their paragraph ids are
// illustrative only - opening one in the reader or copying its range lands on the chapter's first paragraph
// rather than the exact seeded range. `pinned` and `pin-stale` seed a narrator pin on the first
// chapter's real paragraphs alongside the normal default candidates, the second with a `text_changed` staleness.
const mockPreviewCandidatesParam = (['no-manuscript', 'nothing-eligible', 'computing', 'shorter', 'warnings', 'pinned', 'pin-stale'] as const).find(
  (seed) => seed === mockParams.get('mockPreviewCandidates'),
);
// `pinned` and `pin-stale` seed a narrator pin on the demo book's first chapter alongside the normal
// default candidates, so the pinned section can be captured with and without its stale banner.
const MOCK_PREVIEW_PIN_CHAPTER = WIRE_CHAPTERS[0];
const MOCK_PREVIEW_PIN_PARAGRAPH_IDS = (MOCK_PREVIEW_PIN_CHAPTER.paragraphIds ?? []).map((paragraph) => paragraph.id);
const MOCK_PREVIEW_SHORTER_CANDIDATE: PreviewCandidate = {
  chapterId: WIRE_CHAPTERS[10].id,
  chapterTitle: WIRE_CHAPTERS[10].title,
  paragraphIds: (WIRE_CHAPTERS[10].paragraphIds ?? []).map((paragraph) => paragraph.id),
  wordCount: 210,
  estimatedSeconds: 81,
  shorter: true,
  reasons: ['Mostly narration, little or no dialogue.', 'No Story Bible entities mentioned in this range.', 'Starts and ends on paragraph boundaries.'],
  warnings: ['This chapter is shorter than the target length even in full.'],
};
const MOCK_PREVIEW_WARNING_CANDIDATE: PreviewCandidate = {
  chapterId: WIRE_CHAPTERS[1].id,
  chapterTitle: WIRE_CHAPTERS[1].title,
  paragraphIds: (WIRE_CHAPTERS[1].paragraphIds ?? []).map((paragraph) => paragraph.id),
  wordCount: 780,
  estimatedSeconds: 305,
  shorter: false,
  reasons: ['Mixes narration and dialogue (50% of paragraphs have dialogue).', 'One Story Bible entity present.', 'Starts and ends on paragraph boundaries.'],
  warnings: ['This manuscript was imported before chapters were classified narration, opening or reference; treated as narration.'],
};
// `?mockInvalidPayload=bootstrap|manuscript|storybible|production` makes that payload arrive in the wrong shape (through the real `parseWire`),
// so the startup error screen and the inline page errors for a payload the app could not read can be seen without a host.
const mockInvalidPayload = (['bootstrap', 'manuscript', 'storybible', 'production'] as const).find((which) => which === mockParams.get('mockInvalidPayload'));
// `?mockLiveDegraded=1` tells the app at once that live updates are degraded, so the notice can be seen without a failing host.
const mockLiveDegraded = mockParams.has('mockLiveDegraded');
// `?mockHoldEdits=1` makes every Story Bible edit hang, so the busy Save button can be seen without a host.
const mockHoldEdits = mockParams.has('mockHoldEdits');
// `?mockOpenFolder=fail` makes the Export status report dialog's open-folder button fail, so its error toast with Retry can be seen without a host.
const mockOpenFolder = mockParams.get('mockOpenFolder') === 'fail' ? ('fail' as const) : undefined;
// `?mockUpdate=available|found|downloading|download-fails|ready|install-blocked|install-refused|failed|current|development` boots the mock host in that update state ("Version 0.2.7 is available", "could not reach
// GitHub", "up to date", a development build), so the About and updates page can be seen without GitHub. `found` also notifies at once.
const mockUpdate = (
  ['available', 'found', 'downloading', 'download-fails', 'ready', 'install-blocked', 'install-refused', 'failed', 'current', 'development'] as const
).find((seed) => seed === mockParams.get('mockUpdate'));
// `?mockAssets=missing|downloading|verifying|download-fails` boots without the voice, model and language model installed (so the first-use questions show) and makes the next voice or model download hold at 40 percent, hold at the check, or fail after 40
// percent, so the download dialogs can be seen without a host or a 114 MB transfer. Unset, a download runs through its steps to the end.
// `installing|checking|damaged` are for Settings > Local assets: they boot with the Whisper model and the language model installed, and
// `installing` / `checking` with the voice download already running (held at 40 percent, or at the check), `damaged` with the Whisper model failing its check.
const mockAssets = (['missing', 'downloading', 'verifying', 'download-fails', 'installing', 'checking', 'damaged'] as const).find(
  (seed) => seed === mockParams.get('mockAssets'),
);
// `?mockAssetsList=loading|fails` makes the list of downloads never answer, or fail to read, so Settings > Models & downloads shows its loading rows or its error.
const mockAssetsList = (['loading', 'fails'] as const).find((seed) => seed === mockParams.get('mockAssetsList'));
// `?mockLocalModel=none` is the app as it ships: no local model for unknown speakers is installed, so Settings shows its switch off with the reason.
const mockLocalModel = mockParams.get('mockLocalModel') === 'none' ? ('none' as const) : undefined;
// `?mockAssetsVerify=damaged|absent|fails|silent|hangs` sets what Settings > Models & downloads' Check the files answers: the asset damaged,
// gone, a refusal in the host's words, a refusal with no words, or no answer. `?mockAssetNames=long` gives the Whisper model a long name.
const mockAssetsVerify = (['damaged', 'absent', 'fails', 'silent', 'hangs'] as const).find((seed) => seed === mockParams.get('mockAssetsVerify'));
// `?mockMove=copying|verifying|fails|moved|cancel` sets how Settings > Models & downloads' Change location behaves: the move holds while copying or
// checking, fails, boots already moved with the old copy awaiting an answer, or the folder dialog is closed without a choice.
const mockMove = (['copying', 'verifying', 'fails', 'moved', 'cancel'] as const).find((seed) => seed === mockParams.get('mockMove'));
const mockAssetNames = mockParams.get('mockAssetNames') === 'long' ? ('long' as const) : undefined;
// `?mockHold=overview,entities` makes those reads never answer, so Production and the Story Bible show their loading skeleton.
// `?mockHold=tracks:12s` holds the track and link reads that long before they answer, as a host busy at launch does (#4303); bare `tracks` never answers.
const mockHoldItems = (mockParams.get('mockHold') ?? '').split(',');
const mockHold = mockHoldItems.filter((name): name is 'overview' | 'entities' => name === 'overview' || name === 'entities');
const mockHoldTracks = mockHoldItems.find((item) => item === 'tracks' || item.startsWith('tracks:'));
const mockHoldTracksMs =
  mockHoldTracks === undefined ? undefined : mockHoldTracks === 'tracks' ? Infinity : parseDawLatency(mockHoldTracks.slice('tracks:'.length)).delay;
// `?mockHold=overview:6s,pickups:3s` answers those reads that late, and `overview:fails` fails one (mockHost/state.ts `SLOW_READS`).
const mockSlowReads = Object.fromEntries(
  mockHoldItems.flatMap((item) => {
    const [name = '', how] = item.split(':');
    if (how === undefined || !SLOW_READS.some((read) => read === name)) return [];
    return [[name, how === 'fails' ? how : parseDawLatency(how).delay]];
  }),
);
// `?mockPlan=loading|fails` makes the Schedule's read of the production plan never answer, or fail, so it shows its loading skeleton or its error.
const mockPlan = (['loading', 'fails'] as const).find((seed) => seed === mockParams.get('mockPlan'));
// `?mockChapters=loading|fails` makes the read of the manuscript's chapters never answer, or fail, so a page that reads them (the Booth) shows its loading skeleton or its error.
// `reread-hangs` answers while the app is on `/` and never once it has moved to another page, so a link to a chapter the list lacks stays on the address gate's "Checking this link…".
const mockChapters = (['loading', 'fails', 'reread-hangs'] as const).find((seed) => seed === mockParams.get('mockChapters'));
// `?mockChapterRead=fails` makes the read of one chapter's check state fail, so Editing's chapter and Proof's chapter view show their error and Retry.
const mockChapterRead = (['fails'] as const).find((seed) => seed === mockParams.get('mockChapterRead'));
// `?mockProfileRead=fails` makes the read of the delivery profiles fail, `unreadable` makes the narrator's own profiles unreadable so the host judges by
// the default, so Master & QC says so and offers Retry.
const mockProfileRead = (['fails', 'unreadable'] as const).find((seed) => seed === mockParams.get('mockProfileRead'));
// `?mockCuesRead=fails` makes the read of the dialogue cues a reader draws fail, so Script says so and offers Retry.
const mockCuesRead = (['fails'] as const).find((seed) => seed === mockParams.get('mockCuesRead'));
// `?mockCreditsRead=fails` makes the read of the credit templates fail, so Production lists no credits, says so and offers Retry.
const mockCreditsRead = (['fails'] as const).find((seed) => seed === mockParams.get('mockCreditsRead'));
// `?mockBibleReads=entries,suggestions,sources,scan,prompts` makes any of those reads of the Story Bible fail (`entries`: every one after the first).
const askedBibleReads = (mockParams.get('mockBibleReads') ?? '').split(',');
const mockBibleReads = MOCK_BIBLE_READS.filter((read) => askedBibleReads.includes(read));
// `?mockGuideSave=fails` makes a Story Bible entry's Save fail a moment after it is pressed, so a late failure can be seen.
const mockGuideSave = (['fails'] as const).find((seed) => seed === mockParams.get('mockGuideSave'));
// `?mockSettings=loading|unreadable|save-fails` makes the settings file never answer a read, fail every read, or refuse every save as read-only,
// so Settings can be seen loading, unreadable and failing to save.
const mockSettings = (['loading', 'unreadable', 'save-fails', 'odd-chunk'] as const).find((seed) => seed === mockParams.get('mockSettings'));
// `?mockVoiceSamples=bible|full|daw` boots with voice samples already saved (api/voiceSamplesMock.ts): `bible` is the Story Bible's states (a Queen of
// Hearts with four samples, one whose passage changed and one whose audio file is missing, the Hatter's, Narration's, and one for a character who left
// the Story Bible); `full` is a Queen with the 20 a character may have; `daw` is a Queen with samples kept in REAPER (the region's states).
const mockVoiceSamples = (['bible', 'full', 'daw'] as const).find((seed) => seed === mockParams.get('mockVoiceSamples'));
// `?mockDictionary=missing|damaged` boots without the offline dictionary, or with one whose index fails its check, so the reader's Look up asks to
// download it (or to download it again) first.
const mockDictionary = (['missing', 'damaged'] as const).find((seed) => seed === mockParams.get('mockDictionary'));
// `?mockImportPreview=markdown|repaired|text` makes the next manuscript import a Markdown file (so the chapter heading level choice can be seen in the review dialog), a
// Word file whose headings the importer had to repair (so the repairs note can), or a plain-text file with an epigraph read as a subtitle (so a subtitle
// that returns to the text when it is turned off can).
const mockImportPreview = (['markdown', 'repaired', 'text'] as const).find((kind) => kind === mockParams.get('mockImportPreview'));
// `?mockChapterLink=none|missing|ambiguous|confirmed|recorded` seeds the first chapter's mapping (all the ticked chapters' for `recorded`) directly, so a track-link state
// that would otherwise need a real REAPER round trip (or several link/relink clicks) can be seen on load: `none` links no chapter to a track (the
// state of a chapter whose stage says recorded but whose track was never linked: Editing says there is no audio to edit, Proof no recording to
// check); `missing` confirms a track GUID that is not in the mock REAPER project (the audio engine panel's "Track missing" state);
// `ambiguous` confirms it to two tracks at once; `confirmed` links it to its own suggested "Chapter 1" track outright, without a Change/Confirm
// click. `recorded` links every chapter whose Record stage is ticked (Chapters 1-3 and 7-10) to the track of its name. Unset is `recorded` (see
// `chapterLink` below): the mock project has a track for each of those chapters, so the assembled mock agrees with itself (Production's Rec.
// column measures every ticked chapter, and Editing and Proof say Chapter 1 is recorded) and Editing opens on a take.
const mockChapterLinkSeed = (['none', 'missing', 'ambiguous', 'confirmed', 'recorded'] as const).find((seed) => seed === mockParams.get('mockChapterLink'));
// `?mockLineIdentity=success|conflict|error` boots the audio engine panel's "Link chapters" dialog with LineIdentityState already at that
// result, so its stale/conflict/drift and error states can be seen without a real REAPER round trip.
const mockLineIdentity = (['success', 'conflict', 'error'] as const).find((seed) => seed === mockParams.get('mockLineIdentity'));
// `?mockPickups=import-success|next-success|export-success|error` boots the Pickups page (and the Booth companion's
// Pickups section) with PickupsState already at that result, so the remaining-count, next and export states can be seen without a real
// REAPER round trip.
const mockPickups = (['import-success', 'next-success', 'export-success', 'error'] as const).find((seed) => seed === mockParams.get('mockPickups'));
// `?mockRenderConfig=success|no-regions|error` boots the audio engine panel's "Prepare chapter render" dialog with
// RenderConfigState already at that result, so the confirmed-file-names, no-regions-yet and error states can be
// seen without a real REAPER round trip.
const mockRenderConfig = (['success', 'no-regions', 'error'] as const).find((seed) => seed === mockParams.get('mockRenderConfig'));
// `?mockCleanupTools=launched|error` boots the audio engine panel's "Cleanup tools" dialog with CleanupToolsState already at
// that result (error: Magnolius DeClick not installed), so both can be seen without a real REAPER round trip.
const mockCleanupTools = (['launched', 'error'] as const).find((seed) => seed === mockParams.get('mockCleanupTools'));
// `?mockChapterTags=ready|not-rendered` boots the audio engine panel's "Embed chapter tags" dialog with ChapterTagsPreview
// already at that result, so the ready and not-yet-rendered states can be seen without a real chapter render.
// `?mockChapterTagsEmbedError=1` makes the embed action always fail, so the error state can be seen too.
const mockChapterTags = (['ready', 'not-rendered'] as const).find((seed) => seed === mockParams.get('mockChapterTags'));
const mockChapterTagsEmbedError = mockParams.has('mockChapterTagsEmbedError');
// `?mockRegionsCreateError=1` makes the audio engine panel's "Create chapter regions…" dialog always fail to create, so its
// error state can be seen without a real REAPER round trip.
const mockRegionsCreateError = mockParams.has('mockRegionsCreateError');
// `?mockLogFolder=refused`: Settings' Reveal the log folder in the file manager is refused by the host, so its error toast can be seen.
const mockLogFolderRefused = mockParams.get('mockLogFolder') === 'refused';
// `?mockDawMeters=unarmed`: the DAW's meters answer with no track armed, so the Levels menu says so instead of an input level.
const mockDawMetersUnarmed = mockParams.get('mockDawMeters') === 'unarmed';
// `?mockDawConnected=0` boots with REAPER declared but its bridge not connected (the app opened on its own, not from REAPER's
// launcher action): every capability that needs the bridge answers 'standalone', and the Booth shows its REAPER connection steps.
// `?mockDawUnsaved=1|never-saved`: REAPER holds changes its saved file lacks (`1`; with `?mockChapterLink=missing` Editing says a recording may be waiting
// there and offers **Save in REAPER and read**), or a project that was never saved, whose save the host refuses (`never-saved`).
const mockDawUnsaved = (['1', 'never-saved'] as const).find((seed) => seed === mockParams.get('mockDawUnsaved'));
// `?mockNewerTake=1`: REAPER holds a take the saved project lacks, so Editing says so until it is saved.
const mockNewerTake = mockParams.get('mockNewerTake') === '1';
const mockDawDisconnected = mockParams.get('mockDawConnected') === '0';
// `?mockDawCreate=off`: the DAW cannot add a track from the app, so the Link dialog's Create is off and its reason is on the button's tooltip.
const mockDawCreateOff = mockParams.get('mockDawCreate') === 'off';
// `?mockRollReplaces=1` declares REAPER's punch destructive, the way a DAW that replaces audio on a
// roll declares it (Audacity without backups), so the Booth's roll asks first: the visual suite's `booth/roll-confirm`.
const mockRollReplaces = mockParams.has('mockRollReplaces');
// `?mockDawPlayhead=134.6` seeds the DAW port's live transport (daw_transport_changed) as playing at that project time, for
// the companion panel's playhead badge. Without it, the transport is stopped.
// `?mockDawRecording=1` boots with the DAW already recording a take this app did not start: the Booth after a reload mid-take, the take still running
// in REAPER (the reload lost this page's own memory of it).
const mockDawRecording = mockParams.has('mockDawRecording');
const mockDawPlayhead = Number.parseFloat(mockParams.get('mockDawPlayhead') ?? '');
// `?mockCoverage=hold|hold-recheck|hold-none|hold-all|stale|pickups|cascade|recheck-required` holds a started recording check at its last
// transcribing step (so the running dialog can be seen), makes Chapter 4's stored check read stale (an item was
// trimmed since), or gives Chapter 4 two interior pickups (a skip and a short read) plus a small tail instead of its
// default tail-only split, and seeds a take-review pickup and two open project-wide pickups for the same chapter, so
// the recording check summary's headline, "Recorded to" line and all three Pickups lines can be seen together.
// `cascade` gives Chapter 4's result the model cascade's own
// pickups and recheck label; `recheck-required` answers the next
// start with the re-check model's own missing-model gate, offering "Check with tiny only" beside the download.
// `?mockCoverageRefusal=<reason>` answers every start with that refusal (docs/utilities/recording-coverage.md).
const mockCoverage = (['hold', 'hold-recheck', 'hold-none', 'hold-all', 'stale', 'pickups', 'cascade', 'recheck-required'] as const).find(
  (seed) => seed === mockParams.get('mockCoverage'),
);
const mockCoverageRefusal = COVERAGE_REFUSAL_REASONS.find((reason) => reason === mockParams.get('mockCoverageRefusal'));
// `?mockStages=mixed|error` puts the Home breakdown's stage suggestions in every state at
// once, or makes reading them fail. `mixed`: Chapter 4 read in full (suggested: Editing), Chapter 5 with no track linked (can't tell),
// Chapter 6 as the fixture has it (not ready), Chapter 7 confirmed into Editing and since found short (evidence changed), Chapter 8
// confirmed into Editing on evidence that still holds.
const mockStages = (['mixed', 'error'] as const).find((seed) => seed === mockParams.get('mockStages'));
// `?mockEditing=hold` holds a started editing check at its first item, so the
// running progress and Cancel (and the `partial` result a cancel leaves) can be seen. `?mockEditingRefusal=<reason>` answers
// every start with that refusal (src/studio/desktop/internal/editing/service.go). `?mockEditingCandidates=1` seeds Chapter 7 with
// two open empty-space candidates (in the shared findings store, same as any other finding) instead of the default clean
// pass, so the panel's candidate rows (Hear, Accept, Dismiss, Defer, Go to in REAPER) can be seen without a scan.
const mockEditing = (['hold'] as const).find((seed) => seed === mockParams.get('mockEditing'));
const mockEditingCandidates = mockParams.has('mockEditingCandidates');
const mockEditingRefusal = EDITING_REFUSAL_REASONS.find((reason) => reason === mockParams.get('mockEditingRefusal'));
// `?mockEditingSignal=never|stale|unsupported|settings-unset|met|not-met` seeds Chapter 7's (already in Editing status)
// empty-space signal directly, so a signal state that needs no scan click - shown at once in SR's evidence popover
// and the editing check panel alike - can be seen without a host. Click and breath are never seeded: their corpus
// validation has not shipped, so this mock, like the real engine, always reports them `unknown` (stagesMock.ts).
const mockEditingSignal = (['never', 'stale', 'unsupported', 'settings-unset', 'met', 'not-met'] as const).find(
  (seed) => seed === mockParams.get('mockEditingSignal'),
);
const MOCK_EDITING_SIGNAL_SEED: Record<NonNullable<typeof mockEditingSignal>, { unknown: StageUnknownCause; reason?: string } | 'met' | 'not_met'> = {
  never: { unknown: 'never_analyzed' },
  stale: { unknown: 'stale' },
  unsupported: { unknown: 'measurement_unavailable', reason: 'An item on this chapter’s track is not a WAV file the check can analyze.' },
  'settings-unset': { unknown: 'measurement_unavailable', reason: 'No maximum gap is set for empty space. Set it in Settings > Editing, then check again.' },
  met: 'met',
  'not-met': 'not_met',
};
// `?mockProofingStages=mixed` seeds the Proofing page panel's two default proofing-stage chapters:
// Chapter 9's pickups read clear (Suggested: Finalized), Chapter 10 has one open
// (Not ready), so the panel's summary and its evidence view can be seen without a host.
const mockProofingStages = mockParams.get('mockProofingStages') === 'mixed';
// `?mockProofingSignal=unmapped-track` seeds Chapter 9's pickups signal directly with an unknown cause that needs a track link, so
// the evidence view's cause action ("Open Tracks", never "Check recordings" - stageText.ts's `PROOFING_CAUSE_TEXT`) can be seen
// without a host.
const mockProofingSignal = mockParams.get('mockProofingSignal') === 'unmapped-track';
// `?mockProofingRender=chapter-9-stale` seeds Chapter 9's chosen render as stale, so the "Rendered file" section's
// stale state can be seen without choosing a file and then editing the
// chapter to invalidate it.
const mockProofingRenderStale = mockParams.get('mockProofingRender') === 'chapter-9-stale';
const MOCK_STAGES_MEASURED = { [WIRE_CHAPTERS[3].id]: 1 };
const MOCK_STAGES_SEEDS = {
  mixed: {
    recording: {
      [WIRE_CHAPTERS[4].id]: { unknown: 'unmapped_track' as const },
      [WIRE_CHAPTERS[6].id]: 'not_met' as const,
      [WIRE_CHAPTERS[7].id]: 'met' as const,
    },
    confirmed: [WIRE_CHAPTERS[6].id, WIRE_CHAPTERS[7].id],
  },
  error: { unavailable: 'the saved REAPER project could not be read' },
};
// `?mockFindings=empty|changed` boots the Review page with no findings at all, or with an analyzer that runs again right after the page
// lists its findings, so the empty queue and a decision refused on changed evidence can be seen without a host.
// `misread` adds a one-word misread (Dinah heard as Dina) for "Treat these as the same" (#2736); `misread-long` and `misread-rtl`
// give it a 45-letter word with no place to break, and Hebrew and emoji words, so the button's place can be seen with them. `click` adds one click
// note (an audio finding), for the Repair in REAPER button the inspector draws on a click, a breath or a plosive (#2821).
const mockFindings = (['empty', 'changed', 'misread', 'misread-long', 'misread-rtl', 'click'] as const).find((seed) => seed === mockParams.get('mockFindings'));
const MISREAD_WORDS = {
  misread: ['Dinah', 'Dina'],
  'misread-long': ['Pneumonoultramicroscopicsilicovolcanoconiosis', 'Pneumonoultramicroscopicsilicovolcanokoniosis'],
  'misread-rtl': ['שָׁלוֹם👋🏽', 'שלם'],
} as const;
const misreadWords = mockFindings && mockFindings in MISREAD_WORDS ? MISREAD_WORDS[mockFindings as keyof typeof MISREAD_WORDS] : undefined;
// `?mockReaper=standalone|not-running|stale|recording|outdated` sets what the Review page's REAPER does for Go to, Loop and Stop:
// not there at all, gone quiet, or connected and refusing for that reason. Connected when absent.
const mockReaper = (['standalone', 'not-running', 'stale', 'recording', 'outdated'] as const).find((seed) => seed === mockParams.get('mockReaper'));
// `?mockMeasure=running|fails` holds a started measurement part way through (so Master & QC's progress and Cancel can be seen),
// or breaks it at its first poll. `?mockMeasure=spread` boots the
// page with several already-measured chapters whose levels vary (a book-wide spread),
// so it can be seen without measuring several files by hand. `?mockDeliveryProfile=custom` boots the project judged against a
// custom delivery profile, so the page judged by it can be seen without making one in
// Settings first; ACX judges otherwise.
const mockMeasure = (['running', 'fails', 'spread'] as const).find((seed) => seed === mockParams.get('mockMeasure'));
// `?mockDiagnostics=running|fails` does the same for Master & QC's Diagnostics section.
const mockDiagnostics = (['running', 'fails'] as const).find((seed) => seed === mockParams.get('mockDiagnostics'));
// `?mockRenderExport=running` does the same for Master & QC's export job.
const mockRenderExportHold = mockParams.get('mockRenderExport') === 'running';
// `?mockPackageMulti=running` holds a started multi-platform package build part way through, separately from
// `mockRenderExport` (which would also hold the export job itself mid-run, leaving no completed files to build
// packages from).
const mockPackageMultiHold = mockParams.get('mockPackageMulti') === 'running';
// `?mockMastering=daw|audacity` boots the project with that mastering row chosen, so Master & encode asks the narrator's approval
// for the render (#2739) without choosing the row on the chain card first. `no-audacity` boots it with the Audacity row not
// available on this computer, so the chain card draws a row it cannot choose.
const mockMastering = (['daw', 'audacity', 'no-audacity'] as const).find((seed) => seed === mockParams.get('mockMastering'));
// `?mockMasterChain=long|empty|unreadable|outdated|changes|toomany` (with `?mockMastering=daw`) changes the DAW chain the approval dialog
// lists (#2932): one long enough to scroll, none, one the bridge cut short or one from a script older than #2995, which refuse the
// plan, or one whose setting moves after every read, so the approved render stops at its first file (#2995).
const mockMasterChain = (['long', 'empty', 'unreadable', 'outdated', 'changes', 'toomany'] as const).find((seed) => seed === mockParams.get('mockMasterChain'));
// `?mockExportPick=many|long` makes Master & QC's export picker choose a 40-chapter book, or files with very long names, so the
// approval dialog's capped list can be seen full.
const mockExportPick = (['many', 'long'] as const).find((seed) => seed === mockParams.get('mockExportPick'));
const mockDeliveryProfile = mockParams.get('mockDeliveryProfile') === 'custom' ? ('custom' as const) : undefined;
// `?mockDelivery=ready|building|fails|quiet` boots Delivery with every chapter and both credits files measured and passing and the files
// mastered and encoded, so Build is on: `ready` waits for a press (which builds at once), `building` holds a started build running,
// `fails` ends it with the host's refusal, `quiet` holds it running and then stops answering the job's reads.
const mockDelivery = (['ready', 'building', 'fails', 'quiet'] as const).find((seed) => seed === mockParams.get('mockDelivery'));
// `?mockProduction=on-pace|at-risk` seeds the Production page with a time log, a running timer (on-pace only), a deadline and a
// contracted amount; `linked` measures every chapter's linked track with no stage moved on; with none, nothing is logged or set yet.
const mockProduction = (['on-pace', 'at-risk', 'linked'] as const).find((seed) => seed === mockParams.get('mockProduction'));
// `?mockFidelity=05` draws the mock backend as benchmark mock 05 draws Master & QC, for the pixel-match tool (mockHost/mockFidelity.ts).
const mockFidelity = mockFidelityFrom(mockParams.get('mockFidelity'));

// `?mockRecorder=recording|failed|empty|no-devices|start-fails|meter-hangs|mic-gone|unavailable` seeds the Booth's built-in recorder
// with `?mockEngine=builtin` choosing it: a take 42 s in; the last take ended on
// its own; no takes yet; no input device listed; a device that will not open on Record; a Levels meter whose start never answers; a
// recorder that no longer lists the microphone the Booth listens on (other microphones listed); the wasapi row unavailable here.
const MOCK_RECORDER_SEEDS: Record<string, RecordingMockSeed> = {
  recording: { recording: true },
  failed: { lastTakeFailed: true },
  empty: { takes: 'none' },
  'no-devices': { takes: 'none', devices: 'none' },
  'start-fails': { startFails: true },
  'meter-hangs': { meterHangs: true },
  'mic-gone': { deviceNames: ['USB Headset (Jabra Evolve2)', 'Line In (Realtek(R) Audio)'] },
  unavailable: { unavailable: true },
};
const mockRecorderParam = mockParams.get('mockRecorder') ?? '';
const mockRecorder = Object.hasOwn(MOCK_RECORDER_SEEDS, mockRecorderParam) ? MOCK_RECORDER_SEEDS[mockRecorderParam] : undefined;
// `?mockChapters=12|40` and `?mockHeadings=titleAndSubtitle|titleOnly|legacyNewline` boot the scenario book (SN-S61,
// fixtures/scenario.ts) in place of the Alice chapters; an unknown value is ignored.
const mockScenario = scenarioFromParams(mockParams);
// The chapter link the mock boots with: the seed, else every ticked chapter linked to its track. The consent seed shows the flow that makes the
// first link, so it starts from none.
const chapterLink = mockChapterLinkSeed ?? (mockChapterSync ? 'none' : 'recorded');
/** The DAW seed every `mockDaw*` param adds to, merged: a later param adds to what an earlier one set (their depths together) instead of
 * replacing it. */
function mergeDawSeeds(...parts: Array<DawMockSeed | undefined>): DawMockSeed | undefined {
  const present = parts.filter((part): part is DawMockSeed => part !== undefined);
  if (present.length === 0) return undefined;
  return present.reduce<DawMockSeed>(
    (merged, part) => ({
      ...merged,
      ...part,
      depth: { ...merged.depth, ...part.depth },
    }),
    {},
  );
}
const mockInitial = {
  ...(mockScenario ? mockScenario.seed : {}),
  ...(mockFidelity ? MOCK_FIDELITY[mockFidelity] : {}),
  ...(mockRecorder ? { recording: mockRecorder } : {}),
  ...(mockMeasure ? { measure: mockMeasure === 'running' ? ('hold' as const) : mockMeasure === 'spread' ? ('spread' as const) : ('fails' as const) } : {}),
  ...(mockDiagnostics ? { diagnostics: mockDiagnostics === 'running' ? ('hold' as const) : ('fails' as const) } : {}),
  ...(mockDelivery ? { measure: 'delivery-ready' as const, renderExport: mockDelivery } : {}),
  ...(mockRenderExportHold ? { renderExport: 'hold' as const } : {}),
  ...(mockPackageMultiHold ? { renderPackageMulti: 'hold' as const } : {}),
  ...(mockMastering === 'no-audacity'
    ? { mastering: { unavailable: { audacity: "Audacity's effect macro is not available on this computer." } } }
    : mockMastering
      ? { mastering: { choice: mockMastering, ...(mockMasterChain ? { chain: mockMasterChain } : {}) } }
      : {}),
  ...(mockExportPick ? { renderExportPick: mockExportPick } : {}),
  ...(mockDeliveryProfile ? { deliveryProfile: mockDeliveryProfile } : {}),
  ...(mockProduction ? { production: scenarioFromToday(mockProduction) } : {}),
  ...(mockReaper ? { reaper: mockReaper } : {}),
  ...(mockFindings === 'empty' ? { findings: [] } : {}),
  ...(mockFindings === 'changed' ? { findingsRerun: true } : {}),
  ...(misreadWords
    ? {
        findings: [
          ...WIRE_FINDINGS,
          {
            ...WIRE_ONE_WORD_MISREAD,
            manuscript: {
              ...WIRE_ONE_WORD_MISREAD.manuscript,
              expected: misreadWords[0],
              recorded: misreadWords[1],
            },
          },
        ],
      }
    : {}),
  ...(mockFindings === 'click'
    ? {
        findings: [
          ...WIRE_FINDINGS,
          {
            ...WIRE_ONE_WORD_MISREAD,
            id: 'mock-click-1',
            analyzer: 'audio-qa',
            category: 'audio_quality',
            evidence: { kind: 'mouth_click' },
            manuscript: { ...WIRE_ONE_WORD_MISREAD.manuscript, expected: '', recorded: '' },
          },
        ],
      }
    : {}),
  ...(mockImportPreview ? { importPreview: mockImportPreview } : {}),
  ...(mockAssets ? { assets: mockAssets } : {}),
  ...(mockAssetsList ? { assetsList: mockAssetsList } : {}),
  ...(mockLocalModel ? { localModel: mockLocalModel } : {}),
  ...(mockAssetsVerify ? { assetsVerify: mockAssetsVerify } : {}),
  ...(mockAssetNames ? { assetNames: mockAssetNames } : {}),
  ...(mockMove ? { assetMove: mockMove } : {}),
  ...(mockChapters ? { chaptersRead: mockChapters } : {}),
  ...(mockChapterRead ? { chapterRead: mockChapterRead } : {}),
  ...(mockProfileRead ? { profileRead: mockProfileRead } : {}),
  ...(mockCuesRead ? { cuesRead: mockCuesRead } : {}),
  ...(mockCreditsRead ? { creditsRead: mockCreditsRead } : {}),
  ...(mockBibleReads.length > 0 ? { bibleReads: mockBibleReads } : {}),
  ...(mockGuideSave ? { guideSave: mockGuideSave } : {}),
  ...(mockPlan ? { planRead: mockPlan } : {}),
  ...(mockHold.length > 0 ? { held: mockHold } : {}),
  ...(mockHoldTracksMs !== undefined ? { heldTracksMs: mockHoldTracksMs } : {}),
  ...(Object.keys(mockSlowReads).length > 0 ? { slowReads: mockSlowReads } : {}),
  ...(mockOpenFolder ? { openFolder: mockOpenFolder } : {}),
  ...(mockSettings ? { settings: mockSettings } : {}),
  ...(mockVoiceSamples ? { voiceSamples: mockVoiceSamples } : {}),
  ...(mockDictionary ? { dictionary: mockDictionary } : {}),
  ...(mockUpdate ? { update: mockUpdate } : {}),
  ...(mockLiveDegraded ? { liveUpdatesDegraded: true } : {}),
  ...(mockHoldEdits ? { holdEdits: true } : {}),
  ...(mockInvalidPayload ? { invalidPayload: mockInvalidPayload } : {}),
  ...(mockNoManuscript ? { noManuscript: true } : {}),
  ...(mockUnseenManuscript ? { unseenManuscript: true } : {}),
  ...(mockParams.has('mockImportHangs') ? { importHangs: true } : {}),
  ...(mockParams.has('mockImportFails') ? { importFails: true } : {}),
  ...(mockPickupList ? { pickupList: mockPickupList } : {}),
  ...(mockPickupChapters ? { pickupChapters: 'many' as const } : {}),
  ...(mockNoDaw ? { dawFileLinked: false } : {}),
  ...(mockDawRunning ? { dawRunningProject: true } : {}),
  ...(mockDawMismatch ? { dawEngineMismatch: true } : {}),
  ...(mockDawNotDetected ? { dawCatalogInstalled: false } : {}),
  ...(mockCreditsMissing ? { creditsMissingClosing: true } : {}),
  ...(mockCreditsDetected ? { creditsDetected: true } : {}),
  ...(mockCreditsSetup ? { creditsSetup: true } : {}),
  ...(mockPreviewError ? { previewError: mockPreviewError } : {}),
  ...(mockPreviewCandidatesParam === 'no-manuscript' ? { preview: { outcome: 'no_manuscript' as const } } : {}),
  ...(mockPreviewCandidatesParam === 'nothing-eligible' ? { preview: { outcome: 'nothing_eligible' as const } } : {}),
  ...(mockPreviewCandidatesParam === 'computing' ? { preview: { hold: true } } : {}),
  ...(mockPreviewCandidatesParam === 'shorter' ? { preview: { outcome: 'ok' as const, candidates: [MOCK_PREVIEW_SHORTER_CANDIDATE] } } : {}),
  ...(mockPreviewCandidatesParam === 'warnings' ? { preview: { outcome: 'ok' as const, candidates: [MOCK_PREVIEW_WARNING_CANDIDATE] } } : {}),
  ...(mockPreviewCandidatesParam === 'pinned'
    ? { preview: { pin: { chapterId: MOCK_PREVIEW_PIN_CHAPTER.id, paragraphIds: MOCK_PREVIEW_PIN_PARAGRAPH_IDS } } }
    : {}),
  ...(mockPreviewCandidatesParam === 'pin-stale'
    ? { preview: { pin: { chapterId: MOCK_PREVIEW_PIN_CHAPTER.id, paragraphIds: MOCK_PREVIEW_PIN_PARAGRAPH_IDS, stale: 'text_changed' as const } } }
    : {}),
  ...(mockTeleprompter ? { teleprompter: mockTeleprompter } : {}),
  ...(mockNoDevices ? { teleprompterDevices: [] } : {}),
  ...(mockBoothStress ? boothStressSeed(mockBoothStress) : {}),
  ...(mockBookHours ? bookOfHours(mockBookHours) : {}),
  ...(mockMicsStress
    ? {
        teleprompterDevices: micStressDevices(mockMicsStress),
        recording: {
          deviceNames: micStressDevices(mockMicsStress).map((device) => device.name),
          ...(mockMicsStress === '0' ? { devices: 'none' as const } : {}),
        },
      }
    : {}),
  ...(mockLevel === undefined ? {} : { teleprompterLevel: mockLevel }),
  ...(mockRoomTone === undefined ? {} : { teleprompterRoomTone: mockRoomTone }),
  ...(mockZoom === undefined ? {} : { zoom: mockZoom }),
  ...(mockReaperState ? { reaperState: mockReaperState } : {}),
  ...(mockReaperInput ? { reaperInput: mockReaperInput } : {}),
  ...(mockResume ? { resume: mockResume } : {}),
  ...(mockRemoved ? { removedChapter: true } : {}),
  ...(mockChapterSync ? { chapterSync: mockChapterSync } : {}),
  ...(mockBackgroundChecks ? { backgroundChecks: mockBackgroundChecks } : {}),
  ...(mockCreditsFilled ? { creditValues: { title: 'Alice’s Adventures in Wonderland', author: 'Lewis Carroll', narrator: 'Ada Finch' } } : {}),
  ...(mockCreditsSetupNarratorDefault ? { creditValues: { narrator: 'Jamie Rivers' } } : {}),
  ...(mockCreditsExtras ? { chapterAnnouncement: '[Chapter]{: [Chapter Title]}.', retailSample: { chapterIndex: 2, startLine: 1, endLine: 3 } } : {}),
  ...(mockNoProject ? { projectFolder: '' } : {}),
  ...(mockMultipleRpp ? { tracksCandidates: ['C:/Projects/Alice-in-Wonderland/Alice.rpp', 'C:/Projects/Alice-in-Wonderland/Alice-alt-mix.rpp'] } : {}),
  ...(mockNoRpp ? { tracksCandidates: [] } : {}),
  ...(mockTrackFolders ? { trackFolders: true } : {}),
  ...(mockLiveTracks ? { liveTracks: mockLiveTracks } : {}),
  ...(mockVoiceFolders ? { voiceFolders: true, ...(mockVoiceFoldersEmpty ? { voiceFoldersEmpty: true } : {}) } : {}),
  ...(mockEmptyTracks ? { emptyTracks: true } : {}),
  ...(mockNestedChapters ? { nestedChapters: true } : {}),
  ...(mockManuscriptCandidate ? { manuscriptCandidate: { path: 'C:/Projects/Alice-in-Wonderland/manuscript.docx', name: 'manuscript.docx' } } : {}),
  ...(mockManuscript ? { mockManuscript } : {}),
  ...(chapterLink === 'missing'
    ? {
        chapterTrackMappings: [
          { trackGuid: '{NOT-A-REAL-TRACK-GUID}', chapterId: WIRE_CHAPTERS[0].id, chapterTitle: WIRE_CHAPTERS[0].title, confirmedAt: '2026-09-01T12:00:00Z' },
        ],
      }
    : {}),
  ...(chapterLink === 'ambiguous'
    ? {
        chapterTrackMappings: [
          {
            trackGuid: WIRE_TRACKS_PROJECT.tracks[0].guid,
            chapterId: WIRE_CHAPTERS[0].id,
            chapterTitle: WIRE_CHAPTERS[0].title,
            confirmedAt: '2026-09-01T12:00:00Z',
          },
          {
            trackGuid: WIRE_TRACKS_PROJECT.tracks[1].guid,
            chapterId: WIRE_CHAPTERS[0].id,
            chapterTitle: WIRE_CHAPTERS[0].title,
            confirmedAt: '2026-09-02T12:00:00Z',
          },
        ],
      }
    : {}),
  ...(chapterLink === 'confirmed' ? { chapterTrackMappings: WIRE_TICKED_CHAPTER_LINKS.slice(0, 1) } : {}),
  ...(chapterLink === 'recorded' ? { chapterTrackMappings: WIRE_TICKED_CHAPTER_LINKS } : {}),
  // After the link scenarios: a sized book's links are its own chapters', not the Alice project's.
  ...(mockBookHours && mockBookTracks ? bookTracks(bookOfHours(mockBookHours).chapters) : {}),
  ...(mockLineIdentity ? { lineIdentity: mockLineIdentity } : {}),
  ...(mockPickups ? { pickups: mockPickups } : {}),
  ...(mockRenderConfig ? { renderConfig: mockRenderConfig } : {}),
  ...(mockCleanupTools ? { cleanupTools: mockCleanupTools } : {}),
  ...(mockChapterTags ? { chapterTags: mockChapterTags } : {}),
  ...(mockChapterTagsEmbedError ? { chapterTagsEmbedAlwaysErrors: true } : {}),
  ...(mockRegionsCreateError ? { regionsCreateAlwaysErrors: true } : {}),
  ...(mockLogFolderRefused ? { logFolderRefused: true } : {}),
  ...(mockCoverage || mockCoverageRefusal || mockStages === 'mixed'
    ? {
        coverage: {
          ...(mockStages === 'mixed' ? { measured: MOCK_STAGES_MEASURED } : {}),
          ...(mockCoverage === 'hold' || mockCoverage === 'hold-recheck' || mockCoverage === 'hold-none' || mockCoverage === 'hold-all' ? { hold: true } : {}),
          ...(mockCoverage === 'hold-recheck' ? { activity: 'recheck' as const } : {}),
          ...(mockCoverage === 'hold-none' ? { activity: 'none' as const } : {}),
          ...(mockCoverage === 'hold-all' ? { activity: 'all' as const } : {}),
          ...(mockCoverage === 'stale' ? { stale: [WIRE_CHAPTERS[3].id] } : {}),
          ...(mockCoverage === 'pickups' || mockCoverage === 'cascade' ? { pickups: [WIRE_CHAPTERS[3].id] } : {}),
          ...(mockCoverage === 'cascade' ? { cascade: [WIRE_CHAPTERS[3].id] } : {}),
          ...(mockCoverage === 'recheck-required' ? { recheckAssetRequired: true } : {}),
          ...(mockCoverageRefusal ? { refusal: mockCoverageRefusal } : {}),
        },
      }
    : {}),
  // Chapter 4's other pickups: one unreviewed take-review pickup
  // for the same chapter `?mockCoverage=pickups` gives interior gaps, so the summary's own gaps and its "Take
  // review" count and Open Review link can be seen together, as the mockup does.
  ...(mockCoverage === 'pickups' ? { findings: [...WIRE_FINDINGS, takeReviewPickupFor(WIRE_CHAPTERS[3].id, WIRE_CHAPTERS[3].title)] } : {}),
  // The proofer's project-wide pickup list: two still open, so the
  // summary's "Pickup list" line reads a real count alongside the check's own gaps and take review's, as the mockup does.
  ...(mockCoverage === 'pickups' ? { pickups: 'next-success' as const } : {}),
  ...(mockStages ? { stages: MOCK_STAGES_SEEDS[mockStages] } : {}),
  ...(mockEditing || mockEditingRefusal
    ? {
        editing: {
          ...(mockEditingRefusal ? { refusal: mockEditingRefusal } : {}),
          ...(mockEditing === 'hold' ? { hold: true } : {}),
        },
      }
    : {}),
  ...(mockEditingCandidates
    ? {
        findings: [
          ...WIRE_FINDINGS,
          editingCandidateFor(WIRE_CHAPTERS[6].id, WIRE_CHAPTERS[6].title, 0),
          editingCandidateFor(WIRE_CHAPTERS[6].id, WIRE_CHAPTERS[6].title, 1),
        ],
      }
    : {}),
  ...(mockEditingSignal
    ? { stages: { ...(mockStages ? MOCK_STAGES_SEEDS[mockStages] : {}), editing: { [WIRE_CHAPTERS[6].id]: MOCK_EDITING_SIGNAL_SEED[mockEditingSignal] } } }
    : {}),
  ...(mockProofingStages ? { stages: { proofing: { [WIRE_CHAPTERS[8].id]: 'met' as const, [WIRE_CHAPTERS[9].id]: 'not_met' as const } } } : {}),
  ...(mockProofingSignal ? { stages: { proofing: { [WIRE_CHAPTERS[8].id]: { unknown: 'unmapped_track' as StageUnknownCause } } } } : {}),
  ...(mockProofingRenderStale ? { proofingRender: { [WIRE_CHAPTERS[8].id]: { state: 'stale' as const } } } : {}),
  ...(mockDawScript ? { dawScript: mockDawScript, dawFileLinked: false } : {}),
  ...(mockDawChoice ? { dawChoice: DAW_CHOICE_MOCK_SEEDS[mockDawChoice] } : {}),
  ...(mockAudacityLink ? { audacityLink: AUDACITY_LINK_MOCK_SEEDS[mockAudacityLink] } : {}),
  daw: mergeDawSeeds(
    mockScenario?.seed.daw,
    mockDawAudacity || mockAudacityLink ? { daw: 'Audacity' } : undefined,
    mockDawScript ? { connected: false } : undefined,
    mockAudacityLink ? { connected: true, reachable: mockAudacityLink === 'answering' || mockAudacityLink === 'linked' } : undefined,
    mockDawMetersUnarmed ? { meters: 'unarmed' as const } : undefined,
    mockDawDisconnected ? { connected: false } : undefined,
    mockDawCreateOff ? { noTrackCreate: true } : undefined,
    mockDawUnsaved ? { savedAt: '2026-11-10T09:00', unsavedChanges: true, neverSaved: mockDawUnsaved === 'never-saved' } : undefined,
    mockNewerTake ? { newerTake: true } : undefined,
    mockRollReplaces ? { depth: { punch: { destructive: true } } } : undefined,
    mockDawChoice ? (mockDawChoice === 'not-running' ? { connected: true, reachable: false } : { connected: false }) : undefined,
    Number.isFinite(mockDawPlayhead) ? { transport: { playing: true, recording: false, position: mockDawPlayhead } } : undefined,
    mockDawRecording ? { transport: { playing: true, recording: true, position: 12 } } : undefined,
  ),
};
if (import.meta.env.VITE_USE_MOCK_API === '1') installMockAudioOutputs(mockAudioOutputs);
// `?mockDawLatency=<profile>` puts the mock on a slow DAW link (api/dawLatency.ts, docs/architecture/reaper-bridge.md#a-slow-link-on-demand).
const mockApi = () => withDawLatency(createMockApi(window.__NARRATION_MOCK_OVERRIDES__, mockInitial), parseDawLatency(mockParams.get('mockDawLatency') ?? ''));
const hostApi = import.meta.env.VITE_USE_MOCK_API === '1' ? mockApi() : wailsClient;
if (hostApi === wailsClient) {
  enableUiLog();
  installTracing(wailsClient);
}
// Identical reads that are in flight together are one host call (#3560). The call log (mock builds) sits under it, so it counts the calls that reach the host.
// The calls that change what the chapter list holds announce themselves, so the store's chapter list reads again (#3658).
// withChapterListWrites sits OUTSIDE the coalescer: its announcement then runs after the coalescer has counted the writer as answered, so the chapter list it
// triggers is read fresh and never joins a read that began while the writer ran.
const coalesced = withChapterListWrites(withCoalescedReads(mockCallLog ? withCallLog(hostApi) : hostApi));
// An embedding build (appExtension.ts) may wrap the mock API; the Wails client is never wrapped.
const api = hostApi === wailsClient ? withTracing(coalesced) : (appExtension().wrapApi?.(coalesced) ?? coalesced);
appExtension().start?.(api);

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <ApiProvider api={api}>
        {/* docs/architecture/studio-shell-and-registries.md: the command registry with keyboard, MIDI and HID as its input sources. Wired to the DAW port's
            live transport state, so a `noisy` command (workspace.play, Editing's Play) goes silent while the DAW reports recording. */}
        <LiveCommandRouter source={commandInputSource}>
          <App />
        </LiveCommandRouter>
      </ApiProvider>
    </ThemeProvider>
  </React.StrictMode>,
);

// The mock build lets the visual suite raise a toast on any page (`tests/visual/toast-covers-no-button.spec.ts`): the message the app raises
// for a failed action, with Retry. Only the mock build holds it; the shipped build drops the branch.
// Builds new because: no existing mock hook or seed raises a toast on any page (`__NARRATION_MOCK_DAW__`, `__NARRATION_MOCK_BASE__` and the mock-state seeds set app state), and the real flows that do (a failed
// save, a Booth take) each need a project, a DAW or a recording first, so the guard could not reach every page with the same toast.
if (import.meta.env.VITE_USE_MOCK_API === '1') {
  // `actionLabel`: undefined is a Retry button; null is no button; a string is a button with that label (`tests/visual/booth-refusals-two-lines.spec.ts` passes "Check again",
  // the longest label a Booth message carries).
  // `tone`: an error unless 'info' is asked for (`tests/visual/toast-region.spec.ts` raises information behind and before errors, #4246).
  (window as unknown as { __raiseToast?: (text: string, actionLabel?: string | null, tone?: 'info' | 'error') => void }).__raiseToast = (
    text,
    actionLabel,
    tone = 'error',
  ) => {
    const action =
      actionLabel === undefined ? retryAction(() => undefined) : actionLabel === null ? undefined : { label: actionLabel, onAction: () => undefined };
    if (tone === 'info') return overlay.toast(text, { tone: 'info', action });
    // The three error sites stay literal, so `toastFix.guard.test.ts` can read each.
    if (actionLabel === undefined) overlay.toast(text, { tone: 'error', action: retryAction(() => undefined) });
    else if (actionLabel === null) overlay.toast(text, { tone: 'error' });
    else overlay.toast(text, { tone: 'error', action });
  };
}

// `?mockPanel=1` opens the dev-only Mock states panel beside the app. Only the mock build reaches the dynamic import, so the
// shipped build holds neither the panel nor its sentence.
if (import.meta.env.VITE_USE_MOCK_API === '1' && mockParams.get('mockPanel') === '1') {
  void import('./components/devtools/MockStatesPanel').then(({ mountMockStatesPanel }) => mountMockStatesPanel());
}
