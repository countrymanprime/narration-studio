// The `settings` rows of STATE_CATALOG (see state-catalog.ts), in the order they are captured: one page of eight categories and an index of what
// moved to a page (src/studio/ui/src/components/settings), then the states of the page itself (search, a deep link, loading, unreadable, save failed).
import type { StateEntry } from '../lib/types';
import {
  REFLOW,
  KEEPS_DESKTOP_SCROLL,
  FOLDS_WITH_THE_PAGE_WIDTH,
  FREEZES_THE_CLOCK,
  TOAST_FADES_OUT,
  wholePage,
  POPUP_ANCHORED_AT_FIRST_WIDTH,
} from './shared';

export const settingsStates: StateEntry[] = [
  {
    page: 'settings',
    state: 'jump-menu',
    description: 'Settings, the jump menu typed "microphone": the setting row under its category in On this page, before any command',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'page-top',
    description:
      'Settings arriving on Recording & DAW at its defaults: the Settings heading with Search settings and the All / Changed / In this project filter, the category list with its three groups, and the Recording tool section with "Record with" (REAPER, Audacity, Built-in recorder) and its connection card, then the Microphone',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'recording-builtin',
    description:
      'Settings, Recording & DAW with the built-in recorder chosen after its confirm: "Built-in recorder. Recordings live in the app." is the checked radio and the connection card says nothing needs connecting',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'recording-sample-output-daw',
    description:
      'Settings, Recording & DAW with REAPER chosen: the Voice sample output row is Test sound with a "?" open, saying samples play on this computer’s default output and REAPER’s own audio device is not changed, and no choice',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'recording-sample-storage',
    description:
      'Settings, Recording & DAW with REAPER: the Voice sample storage row with In the project folder, In the DAW and Both all on and Both chosen, each with a line under it',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'recording-sample-storage-unavailable',
    description:
      'Settings, Recording & DAW with Audacity (?mockDaw=Audacity), which cannot keep a region: the Voice sample storage row with In the project folder chosen and In the DAW and Both off, each with its reason as a tooltip (hover or focus)',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'recording-sample-output-builtin',
    description:
      'Settings, Recording & DAW with the built-in recorder chosen on a computer with two named outputs: the Voice sample output row with Headphones chosen, Refresh the list, Test sound and what the choice changes',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'recording-sample-output-long-name',
    description:
      'Settings, Recording & DAW with the built-in recorder on a computer whose outputs have a very long name and an Arabic one with an emoji: the Voice sample output row with the long one chosen, kept inside its card at every width',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'recording-found',
    description:
      'Settings, Recording & DAW for a folder holding one .rpp that is not linked (?mockDawChoice=found): REAPER chosen, every engine listed with its state, "REAPER not linked", "Alice.rpp is in the project folder." and Link Alice.rpp',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'recording-several',
    description:
      'Settings, Recording & DAW for a folder holding two .rpp files and none linked (?mockDawChoice=several): "2 REAPER project files are in the project folder" and Choose a project file, no one-click link',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'recording-linked',
    description:
      'Settings, Recording & DAW after Link Alice.rpp: "REAPER linked: Alice.rpp" is not running (the "?" says "Start it here and it connects" and names the launcher switch as off), the bridge line, Change linked file and Start REAPER',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'recording-starting',
    description:
      'Settings, Recording & DAW while the app opens REAPER on the linked project (?mockDawChoice=starting): "Starting REAPER", "The app opened REAPER and connects on its own once REAPER has the project open. Opened 4 s ago." and the bridge line, no steps in REAPER',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
    ...FREEZES_THE_CLOCK,
  },
  {
    page: 'settings',
    state: 'recording-builtin-confirm',
    description:
      'Settings, Recording & DAW with REAPER linked and the Built-in recorder radio pressed: the "Stop recording with REAPER?" confirm saying where new takes go, that takes in REAPER stay there and stop being read, that the link is kept, with Keep REAPER and Switch to the built-in recorder',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'recording-not-installed',
    description:
      'Settings, Recording & DAW with REAPER chosen for an empty folder on a computer without it (?mockDawChoice=not-installed): "REAPER was not found on this computer" under its radio and "No REAPER project file is in the project folder yet"',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'recording-advanced',
    description:
      'Settings, Recording & DAW with Advanced open: the REAPER program path box (the Capabilities table moved to its own dialog, opened from App & updates and the audio engine panel)',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'recording-chapter-layout',
    description: 'Settings, Recording & DAW: the Chapter layout row under Chapter sync, Flat and Voice folders (the Engine panel switch, on its own row)',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'recording-chapter-voices',
    description:
      'Settings, Recording & DAW (?mockVoiceFolders=1): Sync chapters to tracks and the Voices row with a chapter folder’s voices and their characters',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'recording-new-chapter-folder',
    description:
      'Settings, Recording & DAW (?mockVoiceFolders=1): the New chapter folder row under Chapter sync, with the Narrator as always made and the voices (White Rabbit, Alice and Cheshire Cat) and Extras a new chapter folder is made with, all ticked as by default (#3748)',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'recording-reaper-path-invalid',
    description:
      'Settings, Recording & DAW, Advanced: a REAPER program path that does not end in reaper.exe is refused with an error toast "This is not the path to reaper.exe..." and the old value stays',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'speech',
    description:
      'Settings, Speech to text: the Transcription model row (All projects, with Override for this project), the Live engine and Live model rows of the Booth, and the Advanced group closed',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'speech-same-words',
    description: 'Settings, Speech to text, scrolled to Words treated as the same under Recording check: This project, Show the list and "No pairs" (#2808)',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'speech-costly-confirm',
    description:
      'Settings, Speech to text: choosing another Transcription model asks "Change the transcription model?" and says earlier checks are marked out of date, with Change model and Cancel',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'speech-advanced',
    description:
      'Settings, Speech to text with Advanced open: the Recording check rows (Look again with a larger model, First model, Larger model, Transcriptions at once, Recording check piece length) and, under Transcription, the Compare piece length',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'speech-odd-chunk-values',
    description:
      'Settings, Speech to text with Advanced open (?mockSettings=odd-chunk), scrolled to the Recording check piece length row: a hand-edited 240 s reads "240 s" and is marked Changed (the Compare piece length row above it holds "abc" and reads "abc (invalid)")',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'speech-coverage-chunk',
    description: 'Settings, Speech to text with Advanced open, scrolled to the Recording check piece length row at the end of the Recording check rows',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'speech-model-offer',
    description:
      'Settings, Speech to text where the chosen Transcription model is not on this computer (?mockAssets=missing): the row says "Not on this computer" and offers Download beside a link to Models & downloads',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'voice',
    description:
      'Settings, Voice & pronunciation: the Preview voice row offering Download for the voice that is not installed, the read-only "Preview voices are made by Piper" row (no control, no Reset), then the definitions source radios with the local dictionary and the online service states',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'voice-key-saved',
    description:
      'Settings, Voice & pronunciation, Advanced: the Merriam-Webster key row after a key was saved, showing Key saved with dots, Test key and Remove key',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'editing-checks',
    description:
      'Settings, Recording & DAW scrolled to Editing checks: the longest empty gap, leading silence and trailing silence, each a box in seconds, empty until chosen',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'models',
    description:
      'Settings, Models & downloads: the disk use panel, the Show filter, and the table of every model, voice and tool with its size, state, who uses it and the one action its state allows',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-downloading',
    description:
      'Settings, Models & downloads with the voice download already running when the page opened (?mockAssets=installing): real bytes, a percent and Cancel in its row',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-failed',
    description:
      'Settings, Models & downloads after a download failed (?mockAssets=download-fails): the reason in an error toast, with Retry and Dismiss in the row',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-needs-repair',
    description:
      'Settings, Models & downloads with a model that failed its check (?mockAssets=damaged): Needs repair (the reason in the hint of its badge), with Repair and Remove in its row',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-checking',
    description:
      'Settings, Models & downloads after Check the files on a transcription model, with a host that has not answered yet (?mockAssetsVerify=hangs): Checking the files in its row and the check button spinning, Remove hidden until it ends',
    // Driven per viewport so the scrolled-to row is in frame at each width.
    reloadPerViewport: true,
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-long-name',
    description:
      'Settings, Models & downloads with a transcription model whose name is long (?mockAssetNames=long): the name wraps in its cell and Check the files and Remove stay on the name line, inside the row at 390 px',
    // Driven per viewport so the scrolled-to row is in frame at each width.
    reloadPerViewport: true,
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-remove-confirm',
    description: 'Settings, Models & downloads: the danger confirm before a model is removed, with the settings that use it and what it frees',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-folder-asking',
    description:
      'Settings, Models & downloads: the question Change location asks on the Models folder row before the system folder dialog opens, with Cancel as the default',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-moving',
    description:
      'Settings, Models & downloads while the downloads are moved to another folder (?mockMove=copying): the work dialog with a progress bar, the bytes of both passes and Cancel',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-moved',
    description:
      'Settings, Models & downloads after a move (?mockMove=moved): the Models folder row marked Changed with the new folder, the reset button, and the old copy waiting with Delete old copy and Keep it',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-move-failed',
    description:
      'Settings, Models & downloads after a move failed (?mockMove=fails): the work dialog says the disk filled up and that the models are still where they were, with Close',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-remove-refused',
    description:
      'Settings, Models & downloads with the pointer on Remove of the only installed transcription model: it is off and its tooltip names the setting that needs it',
    // The tooltip is the capture: the pointer stays on the button, hovered afresh at each width.
    pointer: 'keep',
    reloadPerViewport: true,
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-empty',
    description:
      'Settings, Models & downloads with nothing downloaded yet (?mockAssets=missing): the "Nothing is downloaded yet" panel with Download the recommended set above the table',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-loading',
    description: 'Settings, Models & downloads while the list of downloads is still being read (?mockAssetsList=loading): the heading and placeholder rows',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'models-error',
    description:
      'Settings, Models & downloads when the list cannot be read (?mockAssetsList=fails): the toast "The list of models could not be read. The app keeps trying." with the reason and no button, after the app has tried twice more; Retry and Open the folder under the heading',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'delivery',
    description: "Settings, Delivery: this project's Delivery profile select with the limits of the chosen profile, and the Default profile for new projects",
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'delivery-profile-editor',
    description:
      "Settings, Delivery, Advanced: a duplicate of ACX open in the profile editor with its name, each file rule on or off, the numbers of a rule with a range beside ACX's, a changed peak marked Changed, and a fixed rule that can only be turned off",
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'delivery-profile-custom',
    description:
      'Settings, Delivery with the project judged against a custom profile (?mockDeliveryProfile=custom): the select names "My ACX, tighter peak" and the limits shown are its own',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'project',
    description:
      'Settings, Project: the Manuscript row (imported date and words, Replace manuscript…), then the Story Bible section with the language model, Entry types and Marks',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'project-unknown-speakers',
    description:
      'Settings, Project, the Unknown speakers section with the local model turned on: the switch, the model and the lines one run may take, each for this computer',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'project-unknown-speakers-no-model',
    description:
      'Settings, Project, the Unknown speakers section as the app ships (`?mockLocalModel=none`): the switch off beside "No local model is installed.", and the model and lines rows off with the same reason',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'project-type-colour',
    description:
      'Settings, Project scrolled to Entry types with the colour box of Place opened: a row of six swatches in a popover under the box, Blue ringed and checked',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'import-choose',
    description:
      'Settings, Project with Replace manuscript… pressed: step 1 of 2, "Choose your manuscript", with the drop zone, Choose a file… and the read-only note',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'manuscript',
    description: 'Settings, Project with Replace manuscript… pressed: the "Import Alice.docx" review dialog over the page, naming what a replace clears',
    sameAs: {
      of: 'production/import-confirm',
      reason: 'Both open the same Import confirm dialog, and CI found the two captures identical at these widths.',
      viewports: ['desktop', 'small-desktop', 'tablet'],
    },
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'marks-dialog',
    description: 'Settings, Project with Edit marks pressed on the Marks row: the Define how you mark up dialog over the page, a row per mark type',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'project-credits',
    description:
      "Settings, Project with Edit credits… open in the Credits row: the template library, this project's values with a live preview, and the retail sample range",
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'project-credits-chapter-announcement',
    description:
      'Settings, Project, Credits editor with a chapter announcement template selected (?mockCredits=extras): its body previews as "Chapter 1: Down the Rabbit-Hole." with "Shown for Chapter 1"',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'project-credits-retail-sample',
    description:
      'Settings, Project, Credits editor scrolled to Retail sample (?mockCredits=extras): the saved sample "Chapter 3, lines 1 to 3" with its words and length, the start and end pickers, Save sample and Clear sample',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'project-credits-retail-sample-refused',
    description:
      'Settings, Project, Credits editor, Retail sample: a range from Chapter 1 to Chapter 12 refused with "a retail sample can be at most 5 minutes..." and nothing saved',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'project-data-confirm',
    description:
      'Settings, Project, Advanced: the danger confirm "Clear this project\'s data?" opened from Clear derived data…, naming everything that goes and that settings stay',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'appearance',
    description:
      'Settings, Appearance & keys: the Theme radios (Match my system, Light, Dark), the Motion radios (Follow Windows, Reduce), the four reader rows (Reader font, Reader text size, Line spacing, Column width), Note colour and Zoom, then Shortcuts',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'help-open',
    description:
      'Settings, Recording & DAW: the "?" beside Record with pressed, its note "About Record with" open as a popover over the rows (the details a row keeps out of the page)',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'reader-text',
    description:
      'Settings, Appearance & keys scrolled to the reader rows: Reader font, Reader text size, Line spacing and Column width, each its own row, with the preview quote under Column width',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'booth-text-size',
    description: 'Settings, Appearance & keys scrolled to Booth text size: a slider from 24 to 72 px, 40 px by default, with its row in full view',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'story-bible-order',
    description:
      'Settings, Appearance & keys scrolled to Story Bible order under Look: a select of eight orders, Name, A to Z by default, with its row in full view',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'story-bible-order-changed',
    description: 'Settings, Appearance & keys at Story Bible order after Most mentioned is chosen: the select and its Reset button beside it, in full view',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'first-use-tips',
    description: 'Settings, App & updates scrolled to First-use tips under Tips: how many are dismissed and Show tips again, with its row in full view',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'first-use-tips-dismissed',
    description:
      'Settings, App & updates at First-use tips after the Script tip was dismissed: "1 dismissed" and an enabled Show tips again, with its row in full view',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'schedule-basis',
    description: 'Settings, Project scrolled to Schedule basis: Standard chosen, Your pace beside it, with its row in full view',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'schedule-basis-own',
    description: 'Settings, Project at Schedule basis with Your pace chosen: the row is marked Changed',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'category-reset',
    description: 'Settings, Appearance & keys with the theme changed: the category title line with Reset to defaults beside it, and the count in the list',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'editing-playback',
    description:
      'Settings, Appearance & keys scrolled to Editing playback under Listening: speed, volume, silence and the output device, with the row in full view',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'effects-cap',
    description:
      'Settings, Recording & DAW scrolled to Effects coverage cap under Effects: 10 % after Override for this project, with its own project box, the row in full view',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'wave-scroll-step',
    description:
      'Settings, Appearance & keys scrolled to the Editing section: Waveform arrow step, a slider from 15 to 30 seconds reading 20 s, with the rows around it',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'global-keyboard',
    description:
      'Settings, Appearance & keys scrolled to Shortcuts: every command grouped by scope (Global, Page, Booth), gestures as Kbd chips, a Find a shortcut box and Reset all to defaults',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'global-keyboard-recording',
    description:
      'Settings, Shortcuts: the recorder open inline under "Record or stop" after J is pressed: what Replace all keys would remove is named, Add / Replace all keys / Remove all keys / Reset to default / Cancel',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'global-keyboard-conflict',
    description:
      'Settings, Shortcuts: the recorder over "Next paragraph", → pressed and already bound to "Next word" (a real findConflicts page/page collision), the clash warning, Move it here / Replace all keys / Try another key / Cancel',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'app',
    description:
      'Settings, App & updates, nothing checked yet: the This version panel (the version, "Not checked yet.", Check for updates), Updates, Notifications and Diagnostics',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'app-capabilities',
    description:
      'Settings, App & updates, after "See what each tool can do" in the Capabilities row: the dialog with one row per capability (what it is for and where the app uses it, whether REAPER, Audacity 3, Audacity 4 and the built-in recorder do it, and what the linked tool reports now)',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'app-diagnostics',
    description:
      'Settings, App & updates with Advanced open: the Diagnostics section, with the Debug logging switch and the folder icon button beside it that opens the log folder (issue 2730)',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'app-log-folder-refused',
    description:
      'Settings, App & updates with Advanced open, after the host refused Reveal the log folder in the file manager (?mockLogFolder=refused): the error toast "The log folder could not be opened." and the folder button ready again (issue 2730)',
    ...REFLOW,
    ...TOAST_FADES_OUT,
  },
  {
    page: 'settings',
    state: 'about-update-available',
    description: 'Settings, App & updates with a newer release found (?mockUpdate=available): "Version 0.2.7 is available" with Download update',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'about-check-failed',
    description:
      'Settings, App & updates after a check that could not reach GitHub (?mockUpdate=failed): a Check failed badge and an error toast with no button',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'diagnostics-preview',
    description: 'Settings, App & updates: the diagnostics bundle preview dialog, with the files it holds, what it leaves out and the leak check',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'about-download-confirm',
    description: 'Settings, App & updates: the confirm before an update is downloaded (?mockUpdate=available)',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'about-download-progress',
    description: 'Settings, App & updates: the update download dialog with real bytes, 40 percent and Cancel (?mockUpdate=downloading)',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'about-download-failed',
    description: 'Settings, App & updates: the update download dialog after the checksum check failed (?mockUpdate=download-fails)',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'about-update-ready',
    description: 'Settings, App & updates with the update downloaded and checked, ready to install (?mockUpdate=ready)',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'about-install-confirm',
    description: 'Settings, App & updates: the confirm before the app replaces itself and restarts (?mockUpdate=ready)',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'about-installing',
    description:
      'Settings, App & updates: the blocking dialog while the app installs the update and restarts, with the cannot-be-cancelled notice (?mockUpdate=ready)',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'about-install-refused',
    description: 'Settings, App & updates after an install was refused because work is running (?mockUpdate=install-refused)',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'about-install-blocked',
    description:
      'Settings, App & updates where the app may not replace itself: why, and Show the downloaded file (?mockUpdate=install-blocked, after a download)',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'about-development-build',
    description: 'Settings, App & updates in a development build, which has no release to compare with (?mockUpdate=development)',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'speech-rules',
    description:
      'Settings, Speech to text scrolled to Recording check rules: the row for the rules a chapter is judged by, with its panel (Global / This project, the rule in one sentence and the fields no other row draws)',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'settings',
    state: 'speech-rules-navigate-away-confirm',
    description:
      'Settings, Speech to text with a change typed into the Recording check rules panel and another page pressed in the navigation: the Unsaved changes confirm with its three actions, over the page',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'credits-navigate-away-confirm',
    description:
      'Settings, Project with a credits template edited and not saved and another page pressed in the navigation: the Unsaved changes confirm names the credit template edit, with its three actions',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'credits-delete-confirm',
    description: 'Settings, Project with the credits editor open and Delete pressed: the question that names the template, with Cancel focused',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'key-navigate-away-confirm',
    description:
      'Settings, Voice & pronunciation with a Merriam-Webster key pasted and not saved and another page pressed in the navigation: the Unsaved changes confirm names the key, with its three actions',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'search-results',
    description:
      'Settings with "whisper" typed in Search settings: matching rows from several categories, each under its category with Show the whole category, and a count read aloud',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'search-empty',
    description: 'Settings with a search that matches nothing ("zzzz"): "No settings match “zzzz”" and the hint to try a word from a setting\'s name',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'filter-changed',
    description:
      'Settings with Show: Changed after one setting was changed from its default: only that row, under its category, marked Changed with its reset button',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'filter-changed-after-reset',
    description:
      'Settings with Show: Changed, two rows changed and Reset pressed on the first: it leaves the list and keyboard focus moves to the other row instead of the page body',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'filter-project',
    description: 'Settings with Show: In this project: the rows that belong to this project or that it overrides, grouped by category',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'deep-link',
    description:
      "Settings opened from the Booth's credits notice (/settings#credits): the Project category with the Credits row lit and scrolled into view, and Back to Booth beside the heading",
    ...REFLOW,
    ...FREEZES_THE_CLOCK,
  },
  {
    page: 'settings',
    state: 'folded-category-list',
    description:
      "Settings at a width where the category list folds: the Category button names the current category and its list is open below it with the three groups (wider, the list is always open and this is the page's top)",
    sameAs: {
      of: 'settings/page-top',
      reason: 'The category list folds only where the page is narrower than 760 px; wider, it is always open and this is the top of the page.',
      viewports: ['desktop', 'small-desktop'],
    },
    ...REFLOW,
    ...FOLDS_WITH_THE_PAGE_WIDTH,
  },
  {
    page: 'settings',
    state: 'loading',
    description: 'Settings while the settings file is still being read (?mockSettings=loading): the heading and four placeholder rows, nothing to change yet',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'unreadable',
    description:
      'Settings when the settings file cannot be read (?mockSettings=unreadable): the toast "Your settings could not be read. The app keeps trying." with no button, after the app has tried twice more, a Retry button beside the search, and the rows disabled',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'save-failed',
    description:
      'Settings after a change could not be saved (?mockSettings=save-fails): after a second try, a dialog names the setting and the reason, with Retry and Cancel, over the row that keeps the old value',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'no-project',
    description:
      'Settings opened from the project picker with no project open (?mockNoProject=1): Recording & DAW with "Record with" and the other project rows held back, each saying "Open a project to change this." with its control off, the Microphone and the other computer rows live, and Back to project picker beside the heading; no navigation rail',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'no-project-models',
    description:
      'Settings with no project open, Models & downloads: the list of speech models and voices with Download on each, as it is with a project open; nothing waits for a project',
    ...REFLOW,
  },
  {
    page: 'settings',
    state: 'override',
    description:
      'Settings, Project: a setting that belongs to both scopes overridden by the project (Build the Story Bible after import, Override for this project): "This project uses" with its own control, Use computer setting, and "overridden here" in the row\'s scope',
    ...REFLOW,
    ...KEEPS_DESKTOP_SCROLL,
  },
];
settingsStates.push(wholePage(settingsStates, 'page-top'));
