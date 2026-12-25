// The `pickups` rows of STATE_CATALOG: the rebuilt Pickups page (see state-catalog.ts), in the order they are captured.
import type { StateEntry } from '../lib/types';
import { REFLOW, TOAST_FADES_OUT } from './shared';

export const pickupsStates: StateEntry[] = [
  {
    page: 'pickups',
    state: 'daw-off-closed',
    description:
      'Pickups with the DAW not connected (?mockDaw=Audacity), after the dialog that opens by itself was closed with its X - the "not connected" toast, with its Show details, reopens it; nothing is drawn in the list header',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'list',
    description:
      'Pickups, all chapters (research mock): the head with the chapter stepper, Check recordings and Add a pickup by hand, the lines grouped by chapter with include, time, type, line, source and status, and the Pickup session panel with Open N in Booth',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'show-where',
    description:
      'Pickups, all chapters, the line at 00:07:31 from a note selected: under it In the script with its paragraph between the paragraphs before and after, Fine, not a pickup and Go to the note in Proof',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'scoped',
    description: 'Pickups narrowed to Chapter 1 in the stepper: "No pickups for this chapter", the session panel counting none',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'session-left-out',
    description: 'Pickups with one line left out of the session (its box cleared): the session panel counts one line fewer',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'add-popover',
    description: 'Pickups with Add a pickup by hand open: the time in the recording and the line to re-record',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'add-popover-empty',
    description:
      'Pickups with Add a pickup by hand submitted empty: "Type the line first." once, under the line box, no toast, and the time box showing its hh:mm:ss hint',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'add-popover-too-long',
    description:
      'Pickups with Add a pickup by hand submitted with a 505-character line: "A line can be at most 500 characters." once, under the line box, no toast; the Chapter list above the time box',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'add-popover-leave',
    description:
      'Pickups left by the navigation with a line typed in Add a pickup: the popover closed, and "Save or discard the pickup you are adding before leaving?" asked',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'add-popover-refused',
    description:
      'Pickups after Save & continue on a line with no time: still on Pickups, the form shown again with "Type the time like 00:05:12." under the time box',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'markers-partial-toast',
    description:
      'Pickups after Add 3 as markers (the button counts only the lines with a place) with one line added by hand (it has no place in the recording): the toast says "Pickup markers for 3 of 4 lines are in REAPER. 1 line has no place in the recording yet and was left out."',
    ...REFLOW,
    ...TOAST_FADES_OUT,
  },
  {
    page: 'pickups',
    state: 'empty',
    description: 'Pickups after every line is removed: "No pickups queued", the way to Proof, and an empty session',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'no-manuscript',
    description:
      'Pickups with no manuscript imported (?mockNoManuscript=1): the page asks for the manuscript, the rail shows no count, and nothing moves to Production',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'marked-recorded',
    description: 'Pickups after Mark recorded on a line: its status reads Recorded with "Not in the DAW yet" under it, and the session counts one line fewer',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'unreadable',
    description:
      'Pickups with the host unable to read the list (?mockPickupList=unreadable): the reason and Retry, not "No pickups queued"; the session panel counts none',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'loading',
    description:
      'Pickups while the list is still being read (?mockPickupList=loading): the page title, chapter stepper and header buttons, and grey blocks where the table rows will be, with one polite "Reading the pickup list…" status; the Pickup session panel beside it shows blocks for Lines and Length, and no "no pickups yet" line',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'saved-project',
    description:
      'Pickups with REAPER not answering (?mockLiveTracks=saved): the "Saved project" mark stands in the list header beside Check recordings, its hint says the tracks are the saved file\'s and when they were read',
    ...REFLOW,
  },
  {
    page: 'pickups',
    state: 'markers-not-linked',
    description:
      'Pickups with no REAPER project file linked (?mockNoDaw=1): Add N as markers is off, its tooltip and screen-reader description say "Link a REAPER project (.rpp) file to add markers.", the same ask as the top bar badge, and the session card does not grow',
    ...REFLOW,
  },
];
