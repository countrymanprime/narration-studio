// The `editing` rows of STATE_CATALOG (see state-catalog.ts), in the order they are captured: the Editing page (the research mock's
// `pages/Editing.tsx`) at `/editing`, which replaced Proof's chapter workspace (SN-E9). Chapter 1 is linked to its track with
// `?mockChapterLink=confirmed`, so its words carry the times they were heard at; the mock REAPER answers, so every edit it
// builds is on.
import type { StateEntry } from '../lib/types';
import { KEEPS_DESKTOP_SCROLL, POPUP_ANCHORED_AT_FIRST_WIDTH, REFLOW, TOAST_FADES_OUT } from './shared';

export const editingStates: StateEntry[] = [
  {
    page: 'editing',
    state: 'flag-card',
    description:
      'Editing, a flagged word’s card open under its line - Hear the word, It is right accept, Mark for pickup and the Add marker icon button, the one every page has (#2830)',
  },
  {
    page: 'editing',
    state: 'jump-menu',
    description:
      'Editing, the jump menu typed "selected" with no words selected: the selection actions listed under On this page, each off with "Select some words in the script first."',
  },
  {
    page: 'editing',
    state: 'keys',
    description:
      "Editing with three words selected and the keys shown by the Keys button (#5144): each button's key over it, in the selection toolbar and the bar, and the rest by the line and along the edges of the script",
  },
  {
    page: 'editing',
    state: 'default',
    ...REFLOW,
    description:
      'Editing, Chapter 1 linked to its track - the header with the chapter step and the legend, the script with each line’s takes chip and time, the one waveform docked above the bar, the bar and the key hints',
  },
  {
    page: 'editing',
    state: 'credits-opening',
    description:
      "Editing, the Opening credits opened by their address like any chapter with no track linked to them - the dialog that asks for the credits' track, with every track of the project to pick from and Create a new track",
  },
  {
    page: 'editing',
    state: 'selection',
    description:
      'Editing, four words selected - the floating toolbar under them, the bar naming "4 words" with their times, and their band on the waveform docked above the bar',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
  },
  {
    page: 'editing',
    state: 'range',
    description:
      'Editing, a range drawn on the docked waveform with an edge inside a word and the view zoomed in once - the handles, the arrows at its ends (no scrollbar), the partial word and the sub-word preview',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
  },
  {
    page: 'editing',
    state: 'wave-scrolled',
    description:
      'Editing, the docked waveform dragged with the right button to the next line - the script marks the line now on screen in the waveform and brings it into view, the cursor stays where it was',
  },
  {
    page: 'editing',
    state: 'wave-menu',
    description:
      'Editing, a right click on the docked waveform without a drag - its own menu: play from that moment, put the cursor on the word there, select the line, zoom and show the whole line or recording',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
  },
  {
    page: 'editing',
    state: 'output-popover',
    description:
      'Editing, the Output button pressed - the popover over the bar with the speed, the volume, the output device and the DAW’s monitor level, and the silence button beside it',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
  },
  {
    page: 'editing',
    state: 'output-no-outputs',
    description:
      'Editing, the Output popover on a computer whose audio system will not list its outputs - only the system default, with Check again (it says why in a toast when pressed)',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
  },
  {
    page: 'editing',
    state: 'delete-dialog',
    description: 'Editing, Delete on four selected words - the question names how many words and their audio go, and what the DAW will do',
  },
  {
    page: 'editing',
    state: 'daw-tools-menu',
    description:
      'Editing, the DAW tools icon button in the header opened on a linked chapter - the Structure heading over Prepare chapter render and Create chapter regions, both live',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
  },
  {
    page: 'editing',
    state: 'daw-tools-menu-audacity',
    description: 'Editing, the DAW tools menu on a project that records in Audacity - both entries stay, off, each saying what Audacity cannot do',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
  },
  {
    page: 'editing',
    state: 'fx-menu',
    description: 'Editing, Add FX on four selected words - the menu of the DAW’s FX chains',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
  },
  {
    page: 'editing',
    state: 'word-menu-fx',
    description: 'Editing, right-click on four selected words with Add FX open - the word menu with its submenu of the DAW’s FX chains',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
    // The pointer rests on the Add FX row, which is what holds its submenu open: moved away, the submenu closes before the shot.
    pointer: 'keep',
  },
  {
    page: 'editing',
    state: 'drawer-effects-inspector',
    // The FX in the DAW section says when the DAW last answered, which is a different clock time on every run.
    mask: ['[data-projectfx-read]'],
    description: 'Editing, the Effects tab with two effects on words - the inspector with Previous and Next effect and Show in REAPER',
  },
  {
    page: 'editing',
    state: 'fx-dialog',
    description: 'Editing, an FX chain chosen for four words - the question names the chain and how the item is split around the words',
  },
  {
    page: 'editing',
    state: 'voice-sample-dialog',
    description:
      'Editing, Voice sample on four selected words - the character chosen from the chapter’s speakers, the words with Play range, the label and note, Make primary and Save sample',
  },
  {
    page: 'editing',
    state: 'voice-sample-dialog-unread',
    description:
      'Editing, Voice sample when the settings cannot be read (?mockSettings=unreadable): the dialog still opens, says in its note that it could not read where samples are kept, and shows the project folder as where the sample will be kept',
  },
  {
    page: 'editing',
    state: 'voice-sample-refused',
    description:
      'Editing, Voice sample on a word that was said and is not in the script - the dialog says in one sentence that the words were not heard, with Play range and Save sample off',
  },
  {
    page: 'editing',
    state: 'voice-sample-saved',
    description:
      'Editing, a voice sample saved from four selected words - the dialog closed and the toast says whom it was saved for, with Undo for ten seconds',
    ...TOAST_FADES_OUT,
  },
  {
    page: 'editing',
    state: 'voice-sample-mark',
    description:
      'Editing, a voice sample saved from four selected words - the dot after the last word of the range, with its accessible name naming the character and what was saved',
    ...TOAST_FADES_OUT,
  },
  {
    page: 'editing',
    state: 'voice-sample-mark-open',
    description: 'Editing, the dot after a marked range opened - the character, its length and a play control under the dot, with Open in Story Bible',
    ...TOAST_FADES_OUT,
  },
  {
    page: 'editing',
    state: 'replace-dialog',
    description:
      "Editing, Replace with another narrator's audio on four selected words - the other narrator named, a file of theirs added, their stretch on its ruler, and the host's plan: the loudness against the project's target, the level change and how far the later audio moves",
  },
  {
    page: 'editing',
    state: 'replace-dialog-removable',
    description:
      "Editing, Replace with another narrator's audio - Jon Doe, named by mistake and with no files, chosen under Other narrator: the remove button beside the list is on (#2737)",
  },
  {
    page: 'editing',
    state: 'replace-dialog-removed',
    description:
      "Editing, Replace with another narrator's audio - Jon Doe just removed: Eric Leach is left on the list, nobody is chosen (the list reads Choose the other narrator), Add a file of theirs is off and the list has the focus (#2737)",
  },
  {
    page: 'editing',
    state: 'replace-dialog-long-name',
    description:
      "Editing, Replace with another narrator's audio - a narrator with an 80-character name (the host's longest) chosen: the list ends in an ellipsis and the remove button stays inside the dialog, at every width down to 390 px (#2737)",
    // The driver checks the button's place at each width, so it runs on a fresh load at each.
    extraViewports: REFLOW.extraViewports,
    reloadPerViewport: true,
  },
  {
    page: 'editing',
    state: 'replace-mark-open',
    description:
      "Editing, four words replaced with another narrator's audio - the narrator's name after the last word, opened: their stretch, the level change and Put my audio back",
    ...TOAST_FADES_OUT,
  },
  {
    page: 'editing',
    state: 'read-twice',
    description:
      'Editing, Chapter 1 linked, the next flag key stepped to words said again: their Read twice card says the recording reads the line twice and offers Stack as 2 takes, Hear both reads, Leave in place and Delete second read',
  },
  {
    page: 'editing',
    state: 'takes-open',
    description: 'Editing, the first line’s takes opened under it - the suggested take with the steps that would make it surer and each take’s evidence',
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'editing',
    state: 'takes-footer',
    description: 'Editing, the first line’s takes opened and scrolled to their footer - Show in REAPER beside the take actions (#2826)',
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'editing',
    state: 'suggestion-step',
    description: 'Editing, Normalise pressed in the suggestion’s steps - the question lists the takes it would bring to the same level',
  },
  {
    page: 'editing',
    state: 'drawer-cleanup',
    description: 'Editing, the drawer open on Clean up - what was found in the chapter and the findings by operation',
  },
  {
    page: 'editing',
    state: 'drawer-cleanup-levels',
    description: 'Editing, the drawer on Clean up scrolled to Match levels… under the findings, the action the editing check panel has too (#2827)',
    sameAs: {
      of: 'editing/drawer-cleanup',
      reason:
        'With no strip kept for a toast (#4227) the drawer at 768x1024 is tall enough to show Match levels… without scrolling, so the picture is the plain Clean up drawer.',
      viewports: ['tablet'],
    },
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'editing',
    state: 'drawer-cleanup-repair',
    description: 'Editing, the drawer on Clean up with Clicks chosen - Repair in REAPER beside Apply, its menu open on Repair with Cleanup tools',
    ...POPUP_ANCHORED_AT_FIRST_WIDTH,
  },
  {
    page: 'editing',
    state: 'drawer-effects',
    // The FX in the DAW section says when the DAW last answered, which is a different clock time on every run.
    mask: ['[data-projectfx-read]'],
    description:
      "Editing, the drawer on Effects - the effects on words, the FX in the linked DAW now (every track's and the master's, with Check again) and adding one",
  },
  {
    page: 'editing',
    state: 'drawer-effects-daw-unread',
    description:
      'Editing, the drawer on Effects with a DAW that is not connected (?mockReaper=standalone) - the FX in the DAW section says why it could not be read, with no list and its Check again',
  },
  {
    page: 'editing',
    state: 'drawer-effects-chains',
    // Driven at each size: the driver scrolls the starred chain into view, which a short window needs and a tall one does not.
    reloadPerViewport: true,
    // The FX in the DAW section says when the DAW last answered, which is a different clock time on every run.
    mask: ['[data-projectfx-read]'],
    description:
      'Editing, the drawer on Effects with a DAW that lists its chains, one starred - each chain with a Favourite button, the starred chain moved first and its button pressed',
  },
  {
    page: 'editing',
    state: 'drawer-effects-choose',
    // The FX in the DAW section says when the DAW last answered, which is a different clock time on every run.
    mask: ['[data-projectfx-read]'],
    description:
      "Editing, the drawer on Effects after Choose in REAPER… (#2251) - REAPER's FX window is open for the selected words, and the panel says what REAPER has chosen there, with Keep it, Cancel and Check again",
  },
  {
    page: 'editing',
    state: 'drawer-timeline',
    // The driver opens the strip from 1360 px and the drawer's Timeline tab below it: a 1440 load resized to 1024 keeps neither
    // (alignment audit R3ED-1), so each width loads and drives afresh.
    reloadPerViewport: true,
    description:
      'Editing, the drawer on Timeline (the strip does not fit beside the text at these widths) - the takes of the line the cursor is on, one lane each, with the waveform docked above the bar',
  },
  {
    page: 'editing',
    state: 'never-checked',
    description:
      'Editing on Chapter 7, never checked - the alignment of a chapter never checked carries the chapter’s paragraphs and nothing heard (the host’s as well as the mock’s), so the script reads plain; the fixture also leaves Chapter 7 without a track, so the header shows the mark for that and the bar stays',
  },
  {
    page: 'editing',
    state: 'unlinked',
    description:
      'Editing on Chapter 1 with no track linked (?mockChapterLink=none) - the dialog that opens by itself names the chapter, lists the tracks the host found with the best match chosen, and offers Link track and Check again; behind it the legend says "No audio to edit" and the script reads plain with no word boxed "not read"',
  },
  {
    page: 'editing',
    state: 'unsaved-take',
    description:
      'Editing on Chapter 1 whose track is not in the saved project while REAPER holds unsaved changes (?mockChapterLink=missing&mockDawUnsaved=1) - the header’s mark opens a dialog that says a recording may be waiting in REAPER and offers Save in REAPER and read beside Read again; the script reads plain',
  },
  {
    page: 'editing',
    state: 'newer-take',
    description:
      'Editing on a linked chapter with audio while REAPER holds a take recorded since the last save (?mockNewerTake=1) - the header’s Unsaved audio mark opens a dialog that says REAPER has audio that is not saved yet, with Save in REAPER and read beside Read again; the script and waveform show the saved audio behind it',
  },
  {
    page: 'editing',
    state: 'empty-folder',
    description:
      'Editing on Chapter 1 linked to a folder of voice tracks, none holding audio (?mockEmptyTracks=1&mockVoiceFolders=1) - nothing is unsaved and no voice track holds audio: the mark’s dialog keeps its record instruction and offers Save in REAPER and read beside Read again',
  },
  {
    page: 'editing',
    state: 'unsaved-take-refused',
    description:
      'The same dialog after Save in REAPER and read was clicked on a project that was never saved (?mockDawUnsaved=never-saved) - an error toast gives the refusal sentence and the dialog keeps its button, ready again; nothing was saved',
  },
  {
    page: 'editing',
    state: 'saved-project',
    description: 'Editing on Chapter 1 with REAPER not answering (?mockLiveTracks=saved) - the "Saved project" mark in the header beside the DAW chip',
  },
  {
    page: 'editing',
    state: 'missing-dialog',
    description:
      'Editing on Chapter 1 whose linked track is not in the project (?mockChapterLink=missing) - the dialog\'s footer says "Waiting for Chapter 1 to be linked to a track that is in the project", not the unlinked sentence',
  },
  {
    page: 'editing',
    state: 'unlinked-closed',
    description:
      'Editing on Chapter 1 with no track linked, after the dialog was closed with its X - the quiet "Not linked to a track" mark stands in the header and reopens it',
  },
  {
    page: 'editing',
    state: 'daw-off',
    description:
      "Editing with the DAW not connected (?mockDaw=Audacity) - the dialog with the host's reason, what still works, when it last checked, Start and Check again; the edit actions wait",
  },
  {
    page: 'editing',
    state: 'daw-off-closed',
    description:
      'Editing with the DAW not connected, after the dialog was closed with its X - the "not connected" toast, with its Show details, reopens it; nothing is drawn in the header',
  },
  {
    page: 'editing',
    state: 'no-manuscript',
    description: 'Editing with no manuscript imported - the page asks for one, with Import manuscript',
  },
  {
    page: 'editing',
    state: 'loading',
    description:
      'Editing while the chapters are still being read (?mockChapters=loading): the page\'s own header (the title, a block where the chapter stepper will be, the strip and Clean up and effects buttons) and the script\'s three paragraphs as grey blocks, with one polite "Reading the chapters…" status',
  },
  {
    page: 'editing',
    state: 'load-failed',
    description:
      'Editing when the chapters cannot be read (?mockChapters=fails): the Editing title and "This page could not be loaded" with the read\'s own sentence as an alert and a Retry button that reads the chapters again; no skeleton left behind',
  },
  {
    page: 'editing',
    state: 'chapter-load-failed',
    description:
      'Editing when one chapter cannot be read (?mockChapterRead=fails): the header and chapter stepper stay and, under them, "This page could not be loaded" with the read\'s own sentence as an alert and a Retry button that reads the chapter again; no skeleton left behind',
  },
  {
    page: 'editing',
    state: 'address-checking',
    description:
      'Editing opened from a link to a chapter the list does not have, while the list is read once more (?mockChapters=reread-hangs, at /editing/gone): the Editing title and a block where the chapter stepper will be, then the script\'s three paragraphs as grey blocks, with one polite "Checking this link…" status',
  },
];
