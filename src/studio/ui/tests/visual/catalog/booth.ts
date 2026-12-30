// The `booth` rows of STATE_CATALOG (see state-catalog.ts), in the order they are captured: the rebuilt Booth
// (docs/research/mockups/research-mock/src/pages/Booth.tsx), mounted at `/booth` by SN-O10, and the Companion, which has its own route.
import type { StateEntry } from '../lib/types';
import { COMPANION, FREEZES_THE_CLOCK, POPUP_ANCHORED_AT_FIRST_WIDTH, REFLOW, REFLOW_AND_SMALL_WINDOW, SIDE_PANEL_DEPENDS_ON_WIDTH } from './shared';

export const boothStates: StateEntry[] = [
  {
    page: 'booth',
    state: 'setup',
    description:
      "Booth, ready to record (REAPER linked and answering, the mock's default): the top bar with the chapter stepper, the progress line, the \"Recorded through …\" chip (Chapter 1 is recorded through ¶ 14, #2633) and the REAPER setup chip, with no resume line since the chapter opens at ¶ 14, where its recording ends; the text full-bleed, scrolled to that paragraph, the reading position on its first word; the side panel (In this chapter, Coming up, Last punch, This session); the footer with Record, the timer, Levels, and at its right the level bar and the room tone chip (the mock's .lvl-inline), and the key hints from the catalogue. Also captured at the 390 px reflow width (#1718): the top bar wraps as the mock's .btop does, the chapter picker at the mock's medium 190 px, so the progress line, the resume line and the setup chip never overlap the picker",
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'refused-start',
    description:
      'Booth after the DAW refused the start (#3322): one error message with the refusal sentence and Check again above the footer, whole and inside the window (its action row under the text in a window of 24 rem or less); the sentence is not drawn again in the footer, which keeps its size, and no note about the start is beside it',
    ...SIDE_PANEL_DEPENDS_ON_WIDTH,
    ...REFLOW_AND_SMALL_WINDOW,
  },
  {
    page: 'booth',
    state: 'voices',
    description:
      'Booth on a chapter linked to a folder of voices (?mockVoiceFolders=1, Voice folders): the voice control on the record bar after Levels, "Num 0 Narrator", the take records on, and the key hints gaining Num 0 Narrator, Num − Num + Voice and Num . Voices',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'voices-list',
    description:
      "Booth's voice list open from the voice control (?mockVoiceFolders=1, Num . or a press): a search box over the folder's voices in REAPER's order with their keys, Narrator (checked, the voice the take records on), White Rabbit (its character by name) and Extras (Hatter and Cheshire Cat, assigned), then every character, one list: under In this chapter those the chapter names or gives a line to (Alice, with her line and no track), under Everyone else the rest of the story (#2839, #3970)",
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'voices-none-yet',
    description:
      'Booth on a chapter linked to a folder that holds no voice track yet (?mockVoiceFolders=empty, #4228): the voice control is still on the record bar, "No voice tracks", and its popup says why in a sentence and offers Create tracks for the chapter\'s characters',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'voices-who-is-in',
    description:
      "Booth's \"Who is in Num 7?\" (?mockVoiceFolders=1, Num 7 pressed with three voices, #2839): how to record them (A new track, its key Num 3; An existing track; The Narrator, this time, Num 0), the chapter's characters with their lines or their key and the speakers with no track ticked, the rest of the book in its own capped group, and the track name (the one character's, or Extras); Cancel and Add track",
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'voices-who-records',
    description:
      'Booth\'s "Who records …?" for a character with no track (?mockVoiceFolders=1, a character with no track, Alice, picked in the voice list while stopped): the same three answers for that one character, the new track named after it; Cancel and Add track',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'heading-title-only',
    description:
      'Booth on a chapter with a title and no subtitle (?mockManuscript=mixed, Next chapter from Chapter 1 to "A Message from the Author"): the title is the first line of the text (#2251 item 7), semibold and unindented, with the reading position on its first word and a half line before the first paragraph; no empty subtitle line',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'heading-long-subtitle',
    description:
      'Booth on a chapter whose subtitle is long enough to wrap (?mockManuscript=mixed, its third chapter, "Or, How the Understudy Learned Every Line by Heart and Several That Were Cut in Rehearsal"): the title, then the subtitle a step smaller wrapping inside the text column at every width, before the first paragraph; the reading position on the title\'s first word',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'daw-not-linked',
    description:
      'Booth for a folder holding one .rpp that is not linked (?mockDawChoice=found): the setup chip reads "REAPER · not linked" in the warning tone, its accessible name "Recording setup: REAPER, not linked" (the tooltip that names Alice.rpp is pinned by record.test.tsx, not captured)',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'daw-not-running',
    description:
      'Booth with REAPER linked and its bridge open but not answering (?mockDawChoice=not-running): the setup chip reads "REAPER · not running" in the warning tone, its accessible name "Recording setup: REAPER, not running"',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-unlinked',
    description:
      'Booth on a chapter with no linked track (?mockReaperState=no_link, issue 2251 items 3 and 4): the "Chapter 1 is not linked to a track" dialog opens by itself, saying Record cannot start until the chapter has a track, with the project\'s tracks to choose from (best match preselected), Link track, the offer to create a new track named after the chapter, Check again and when it last checked',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-unlinked-folders',
    description:
      'The same dialog in a Voice folders project (?mockVoiceFolders=1): "Chapter 1 is not linked to a folder", and above Create a new folder the list of what the folder is made with, the Narrator as always made, the voices (White Rabbit and Alice ticked, Cheshire Cat left out) with All 3 voices, and Extras ticked (#3748)',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-unlinked-closed',
    description:
      'The same Booth after the dialog was closed: the "Not linked to a track" chip on the top bar reopens it, Record looks off (its description, not drawn in the footer while the chip is up, says the chapter has no track to record on and that Record links one); a press of Record reopens the dialog',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-unlinked-create-off',
    description:
      'The same dialog when the DAW cannot add a track from the app (?mockDawCreate=off): Create a new track is off, with no line of explanation in the dialog; hovering or focusing it shows why on its tooltip, and Link track and Check again work as before',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-track-missing',
    description:
      'Booth on a chapter whose linked track is no longer in the project (the host answers track_missing; the page injects it): the "Chapter 1’s track is not in the project" dialog opens by itself, saying Record cannot start until the chapter is linked to a track that is in the project, with Link track, Create a new track and Check again',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-unlinked-link-refused',
    description:
      'The Link dialog after the host refuses the link (Link track pressed, "That chapter is not in the manuscript."): the dialog stays open for a retry and the failure is an error toast over it, "The link could not be made: …", with no line added to the dialog',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-track-missing-closed',
    description:
      'The same Booth after the dialog was closed: the "Track missing" chip on the top bar reopens it, the top-bar setup chip reads "REAPER · track missing", and Record looks off',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-unlinked-created',
    description:
      'The same Booth after Create a new track: REAPER added a track named after the chapter and it is linked; the message says so and that the REAPER project should be saved, the chip is gone and Record is ready',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-connect',
    description:
      "Booth opened without REAPER's bridge (?mockDawConnected=0 with the record capability on, the app started on its own): Record is disabled with the capability's sentence, and a dialog opens by itself saying REAPER is not connected, with what still works, when it last checked, the launcher steps (the mock reports no launcher path, so the step names the file; the Booth/RecordSetup stories show the path with Copy path), Open in REAPER and connect (off until a project file is linked) and Check again",
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-starting',
    description:
      'Booth for a linked project while the app opens REAPER on it (?mockDawConnected=0&mockDawChoice=starting, #3668): a toast reads "Starting REAPER…" and no dialog opens; Record stays disabled until REAPER answers',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-connect-closed',
    description:
      'The same Booth after the dialog was closed with its X: a "REAPER is not connected." toast with Show details says it and reopens it (nothing is drawn under the text for it); Record stays disabled, described by the capability\'s sentence, which the footer does not draw while the setup is up',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-turned-away',
    description:
      'Booth after REAPER was started from its connect notice but the busy app turned the project away (?mockDaw=busy, Record turned on and the project linked first): the connect dialog (reopened for it) says "REAPER started, but its project was turned away." and under it "The app is busy, so the current project was left unchanged. Finish or cancel what is running, then press Open in REAPER and connect again.", and the host\'s sentence stays as a message until it is dismissed; Record stays off',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'record-other-project',
    description:
      'Booth after REAPER was started from its connect notice and answered with another project open (?mockDaw=different, Record turned on and the project linked first): the "REAPER has a different project open" dialog opens by itself, saying a take would not land in the linked project, with Link the open project and its caption, DAW settings on its own line, what it waits for and when it last checked, and Check again; behind it the chip on the top bar, the top bar\'s setup chip warning "REAPER · other project", Record off and no repeat of the reason in the footer',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'builtin-setup',
    description:
      'Booth for a project that records with the built-in recorder (?mockEngine=builtin, the record capability on): the setup chip reads "Built-in", Record is enabled with no track to link, and the footer\'s Levels lists the computer\'s microphones to choose from',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'builtin-recording',
    description:
      'Booth, a take running with the built-in recorder (Record pressed, the page clock paused so the timer reads 00:00): Stop in place of Record, the REC pill beside the "Built-in" chip, and the session section counting the take',
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'builtin-take-ended',
    description:
      "Booth after the built-in recorder's take ended by itself (the microphone stopped delivering audio, ?mockRecorder=failed): Record is back, and a message says why it stopped and that the audio before it is kept in the project's Recordings folder",
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'recording',
    description:
      'Booth, a take running (Record pressed, the page clock paused so the timer reads 00:00): Stop in place of Record, the REC pill beside the setup chip, the resume line gone, and the session section counting the take',
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'recording-in-daw',
    description:
      "Booth, a take the narrator started in REAPER itself (this chapter's track armed, the mock's default; the page clock paused): the Booth follows it, so Stop and the REC pill show, the footer's Record / stop and Punch and roll hints are struck through, and Stop was pressed once: \"REAPER started this take, so stop it in REAPER.\" (#3666)",
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'take-saved',
    description:
      'Booth right after a take stopped in the DAW (Stop pressed): Record is back, and the message "Take saved" offers Undo, which takes the take back in the DAW; a second, quieter message offers Check recordings for the chapter; the take is in the undo history as "Recorded a take of <chapter>"',
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'start-waiting',
    description:
      'Booth a few seconds after Record on a 10 s DAW link (the page clock paused): Record is busy, the message "Waiting for REAPER to start the take. Press again to call it off." is up, and the reading has not moved (#4355)',
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'start-called-off',
    description:
      'Booth on a 10 s DAW link after the take key was pressed again while the start was out: Record is still busy and the message "Take called off. If REAPER starts it, the Booth stops it." is up (#4355)',
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'start-unconfirmed',
    description:
      'Booth after a record start the DAW never confirmed: Record is back, and an error message says the app cannot tell whether REAPER started the take, with Check again (#4355)',
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'following',
    description:
      'Booth, six seconds into a take (the page clock run on, then held): the text follows the voice - the mock teleprompter replays a recorded reading, so the reading position has left ¶ 1 and the progress line counts it; Levels names the microphone the DAW records from, so the footer says nothing about the listening',
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'cold-read',
    description:
      'Booth, thirty seconds into a cold read (#2251 item 13; Cold read chosen in the side menu and the main button pressed, the page clock run on, then held): the ghost - a dashed outline and muted wash with a dashed tick - on the word the mock teleprompter has reached, and the view resting on it; the real cursor still on the first word, the progress line still at ¶ 1, no REC and no timer running; the dashed REC-tone "Mic on · cold read" badge in the top bar and the main button reading Stop in the cold-read blue outline (never the red of a take), beside its Levels caret',
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  // Voice samples (phase 5 of docs/prds/character-voice-samples.prd.md), seeded by `?mockVoiceSamples=bible`: a Queen of Hearts with four samples and the Hatter
  // with one. A listening session paused by a sample has Vitest and no row: a session runs only during a take, and a sample is refused during one.
  {
    page: 'booth',
    state: 'voice-samples-picker',
    description:
      'Booth, the speaker picker opened from a speaker chip: the characters who speak in the chapter under In this chapter, then Everyone else, a count and a play control on each character who has voice samples, "no sample" on the rest',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'voice-samples-panel',
    description:
      'Booth, "In this chapter" in the side panel with voice samples: a play control and the count on each voice that has some, the Queen of Hearts opened to list her samples (the primary starred), and where to make one for a voice with none',
    ...REFLOW,
    ...SIDE_PANEL_DEPENDS_ON_WIDTH,
  },
  {
    page: 'booth',
    state: 'voice-samples-recording',
    description: 'Booth, a take recording: the voices\' play controls are off, and the hint on a control says "Not while recording. Stop the take first."',
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'listening-no-mic',
    description:
      'Booth with no microphone listed (?mockNoDevices=1): Record options wears a dot (its tooltip says why the text cannot follow the voice), the footer draws no sentence; Record still records',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'model-required',
    description:
      "Booth, Record pressed with the live engine's model not installed (?mockAssets=missing): the take starts and the first-use question asks to download the model, naming its size, publisher and licence; nothing downloads until Download model",
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'leave-dialog',
    description:
      'Booth, Escape pressed during a take: the "Stop recording?" question ("REAPER is recording. Leaving the Booth for Script stops it and saves the take."), with Keep recording (the mock\'s name for staying) and Stop and leave; the take is held while it is open, so the pill reads REC PAUSED',
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'roll-confirm',
    description:
      'Booth, R pressed during a take on a DAW whose roll replaces audio (?mockRollReplaces=1, REAPER\'s punch declared destructive): "Roll again from ¶ n?" asks first, with the take held',
    ...FREEZES_THE_CLOCK,
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'back-to-top',
    description:
      "Booth, Home pressed on a chapter with audio: the reading is on the chapter's first word, chosen as the start, and one notice says Record starts there over the earlier audio, with Go back",
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'back-to-top-button',
    description: 'Booth with the chapter read past its first screen: Back to top floats at the lower right of the text, with its Home key',
    ...REFLOW,
    sameAs: {
      of: 'booth/setup',
      reason:
        'The mock opens chapter 1 where its recording ends, past its first screen, so the ready Booth already shows the button: the driver only makes sure of it.',
    },
  },
  {
    page: 'booth',
    state: 'back-to-top-builtin',
    description:
      'Booth with the built-in recorder (?mockEngine=builtin), Home pressed on a chapter with audio: the notice says Record makes a new take and the old takes are kept, with Go back',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'recorded-partly',
    description:
      'Booth, a chapter recorded two thirds of the way chosen from the chapter menu (chapter 4): it opens on the word after the recording ends, the top bar says "Recorded 65%" (its tip quotes the last recorded words)',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu',
    description:
      "Booth, the footer's Levels menu open with the narrator's settings untouched: the input level and the microphone the DAW records from, named, with \"Same as REAPER\", what REAPER records from (device · channel) and plays on, and Choose a different one (TeleprompterReaperInput, #2251); REAPER's own meters and pre-roll show with no switch (they only read), and the monitor slider, which writes, is off with Turn on in Settings",
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu-builtin',
    description:
      "Booth for a project that records with the built-in recorder (?mockEngine=builtin), a microphone chosen and the Levels menu open: its one Input meter is the built-in recorder's own level, started on that microphone when the menu opened and moving with its recording:level stream (#2732)",
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu-builtin-long-name',
    description:
      'The Levels menu of levels-menu-builtin with a microphone whose name is very long (?mockMics=long): the picker and the Input meter keep the menu its bounded width, the name wraps',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu-builtin-rtl-name',
    description:
      'The Levels menu of levels-menu-builtin with an Arabic microphone name with an emoji (?mockMics=weird, "ميكروفون 🎤 (USB)") chosen: the name reads right to left in the picker and the Input meter runs on it',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu-builtin-refused',
    description:
      'The Levels menu of levels-menu-builtin when the built-in recorder cannot open the microphone (?mockRecorder=start-fails): the Input meter dimmed with no reading, "The meter did not start." under it in the error colour with Check again, and the recorder\'s own reason in an error toast',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu-builtin-opening',
    description:
      'The Levels menu of levels-menu-builtin while the meter\'s start has not answered (?mockRecorder=meter-hangs): the Input meter dimmed with no reading and "Opening the microphone…" under it, the menu the same height as when it reads',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu-builtin-paused',
    description:
      'The Levels menu of levels-menu-builtin after the window lost focus: the meter stopped, dimmed, and "Paused while the app is in the background." under it',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu-builtin-no-mic',
    description:
      'The Levels menu with the built-in recorder when it no longer lists the chosen microphone (?mockRecorder=mic-gone): no meter started, the Input meter dimmed and "No microphone chosen." under it, the picker showing the chosen one as not found',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu-mic-uncertain',
    description:
      'Booth, the Levels menu when REAPER\'s input could be either of two microphones (?mockReaperInput=uncertain): the host\'s sentence in the warning colour, one button per microphone, "Listening to … until you pick", and Choose a different one',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu-mic-chosen',
    description:
      "Booth, the Levels menu after Choose a different one: the microphone picker with the narrator's choice, \"Your choice, kept over REAPER's input.\", what REAPER records from, and Use REAPER's input to go back",
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu-preroll',
    description:
      'Booth, the Levels menu open: the Punch part is REAPER\'s own pre-roll, read only, in one line ("Pre-roll off · 2 measures (4.0 s)") with an info button for the explanation; with no track armed in REAPER, so the input meter says so instead of a level',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'levels-menu-preroll-about',
    description:
      'Booth, the Levels menu\'s Punch line ("Pre-roll off · 2 measures (4.0 s)") with its info button opened from the keyboard: the note under it, inside the menu, says what REAPER\'s pre-roll does, how long one measure is at the cursor, and where to change it in REAPER',
    ...REFLOW,
    reloadPerViewport: true,
  },
  {
    page: 'booth',
    state: 'room-tone-kept',
    description:
      'Booth ready to record with a room tone the host kept for the microphone (an earlier take or Levels meter measured it): the footer chip reads "Room −58.6 dB" with the menu closed (TeleprompterRoomTone)',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'text-popover',
    description:
      "Booth (as setup) with the top bar's Text settings open: the reader font (the choice the Script's text settings share), the Booth size, 40 px, on a slider from 24 to 72 in steps of 4, and the Column width, Medium (the Script's and Settings › Reader text's Column width, one saved choice), on a slider from Narrow to Full",
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'text-width-narrow',
    description:
      'Booth (as setup) with Text settings › Column width moved to Narrow and the popover closed: the text column 48ch wide, the Script’s Narrow (Medium is 64ch), centred in the text area, each paragraph starting at the column edge with no indent and a small gap above it',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'text-width-full',
    description:
      'Booth (as setup) with Text settings › Column width moved to Full and the popover closed: the column is 100 characters or the whole text area, whichever is less, so it is wider than Narrow wherever the text area holds more than 48 characters (the desktop) and runs up to the gutters on both sides, centred, no paragraph indent',
    sameAs: {
      of: 'booth/text-width-narrow',
      reason:
        'The column is its characters a line or the whole text area, whichever is less. Below the desktop the Booth text area holds fewer than 48 characters at its size, so Narrow already fills it and Full is the same picture.',
      viewports: ['small-desktop', 'tablet', 'reflow'],
    },
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'marked-note',
    description:
      "Booth after a word was marked on the Script with a Word stress note: the word underlined in its type colour, the note under its paragraph, and a click on the word shows the note in the side panel's Reference",
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'bookmarks-ribbon',
    description:
      'Booth (as setup) after a click on the first paragraph\'s first word (the chapter title and subtitle above it are no paragraph a bookmark can name) and B: the word being read is bookmarked, a ribbon shows in the margin to the right of the text level with its line, and the toast says "Bookmark added." with Undo',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'page-break-stop',
    description:
      'Booth (as setup) with the reading stepped down to the first page break (the end of the paragraph that holds the 250th word): a dashed hairline across the text between two paragraphs and a vertical "Page 2" in the right margin; right-clicking it and choosing Read to here puts the chapter\'s stopping place there, a chequered-flag ribbon, and the toast says "Stopping place marked." with Undo',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'search-shown',
    description:
      'Booth (as setup) after Ctrl+F, "the" and choosing a match under "In this chapter": every match in the text tinted, the chosen one ringed and the reading position on it',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'pickup-session',
    description:
      'Booth opened from Pickups\' "Open in Booth at this line" (/booth?chapter=<id>&pickups=<id>): the top bar\'s "Pickups · n of m left" chip, the pickup\'s paragraph marked with a bar in the text and the reading position on it, the side panel\'s Pickups section listing the line first, and N "Next pickup" in the footer hints',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'credits-unresolved',
    description:
      "Booth on the closing credits (?credits=closing, the record capability on): the credits read as the text, and the top bar's warning chip says how many tokens have no value; it opens Settings > Credits",
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'credits-missing',
    description:
      'Booth on the closing credits with no closing template (?credits=closing&mockCreditsMissing=1): a panel says "The closing credits are not set up" and offers Set up credits in Settings and Back to the chapters (Escape leaves the Booth), instead of a blank window',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'credits-unread',
    description:
      'Booth on the opening credits when their templates cannot be read: a panel says "The credits could not be read" with the reason, Retry (it stays until they are read) and Back to the chapters, never the set-up panel',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'names-unread',
    description:
      'Booth when the Story Bible entries cannot be read: the text without its names, "The names could not be read." in the side panel, a message with the reason and Retry, and "Read again what could not be read" first among the tools of the top bar, where it stays until the read works',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'pickups-unread',
    description:
      'Booth opened from Pickups on a Voice folders project when neither the pickups nor the voice the chapter records on can be read: "The pickups could not be read." in the side panel, "Voice not read" on the voice control, a message with the reason and Retry for each, and one "Read again what could not be read" in the top bar for both',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'dark',
    description:
      'Booth (as setup) with Dark selected in Settings > Appearance - the Booth follows the app theme, so this differs from setup only in the palette',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'companion-default',
    description:
      'The Companion (/companion, opened from the jump menu\'s Open Companion; frozen as built, DQ-13): the same session in CompactShell, the whole window (the host narrows it to 380 px and pins it beside the DAW, src/studio/desktop/bindings_companion.go; also captured at that companion width) - the Companion heading with REAPER\'s playhead badge ("Playhead stopped") and Full app, then the Script (chapter title, Play and Stop reading as icon buttons with tooltips, the resume prompt and the text in its own scroll box), the Pickups section, the Hotkeys that work while this window has focus, and the reserved Note at playhead and This chapter sections ("Coming soon")',
    ...COMPANION,
  },
  {
    page: 'booth',
    state: 'companion-listening',
    description:
      'The Companion mid-session (?mockTeleprompter=listening, 30 words into the first paragraph) with REAPER playing (?mockDawPlayhead=134.6) - the header badge reads "Playhead 2:14.6", the Script shows the Pause and Stop reading icon buttons and Follow, and the current word highlighted in its scroll box',
    ...COMPANION,
  },
  {
    page: 'booth',
    state: 'companion-stopped',
    description:
      'The Companion after Stop reading on a running session (?mockTeleprompter=listening, then the Stop reading icon button): the header badge is back to REAPER\'s own "Playhead stopped" (it reads "Reading" while the session runs), Stop reading is dimmed, and the "Where you stopped" prompt with Resume from here and Start from the top is back above the text',
    ...COMPANION,
  },
  {
    page: 'booth',
    state: 'suspected-second-listen',
    description:
      'Booth on a session whose suspected flags the trailing confirmation pass has judged (?mockTeleprompter=checked), the side panel open on "Suspected": the first line, which the second listen heard too, has a Confirmed chip beside its kind and keeps its Dismiss button; the last, which it did not hear because it read the script there, has a Not confirmed chip on a dimmed card with no Dismiss button, and the count in the heading leaves it out (5 of the 6 cards)',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'no-manuscript',
    description: 'Booth with no manuscript imported (?mockNoManuscript=1): the page asks for the manuscript and keeps the rail, which a recording would hide',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'loading',
    description:
      'Booth while its chapters are still being read (?mockChapters=loading): the page in its own frame as grey blocks - the top bar with the chapter and the progress, the reading column, the side panel (inline only above 1280 px) and the footer - with the hidden page title kept and one polite "Reading the chapters…" status',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'load-failed',
    description:
      'Booth when the chapters cannot be read (?mockChapters=fails): the page title and "This page could not be loaded" with the read\'s own sentence as an alert and a Retry button that reads the chapters again and a Leave the Booth button beside it (Escape leaves too); no skeleton left behind',
    ...REFLOW,
  },
  {
    page: 'booth',
    state: 'companion-loading',
    description:
      'The Companion while its chapters are still being read (?mockChapters=loading): the whole-window column with its Companion title and grey blocks where the playhead badge, Full app and the sections will be, with one polite "Reading the chapters…" status',
    ...COMPANION,
  },
  {
    page: 'booth',
    state: 'address-checking',
    description:
      'Booth opened from a link to a chapter the list does not have, while the list is read once more (?mockChapters=reread-hangs, at /booth?chapter=gone): the Booth\'s top bar with its visible Booth title and a Go to Production button, then the reading column, side panel and footer as grey blocks, with one polite "Checking this link…" status',
    ...REFLOW,
  },
];
