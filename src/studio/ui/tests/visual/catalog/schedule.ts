// The `schedule` rows of STATE_CATALOG (see state-catalog.ts), in the order they are captured.
import type { StateEntry } from '../lib/types';
import { REFLOW } from './shared';
import { wholePage } from './shared';

export const scheduleStates: StateEntry[] = [
  {
    page: 'schedule',
    state: 'chapters-load-failed',
    description:
      'Schedule when the shared chapter list could not be read (?mockChapters=fails): the Schedule title, then the same alert and Retry as when the plan fails, "The schedule could not be read:" with the read\'s own sentence, and no schedule drawn',
  },
  {
    page: 'schedule',
    state: 'no-due-date',
    reloadPerViewport: true,
    description: 'Schedule before a due date is set - the heading says so, the verdict and the milestone table with nothing dated',
  },
  {
    page: 'schedule',
    state: 'on-pace',
    reloadPerViewport: true,
    ...REFLOW,
    description:
      'Schedule with a due date the pace meets (?mockProduction=on-pace) - the verdict, how the book pays, the work left worked out and the milestones',
  },
  {
    page: 'schedule',
    state: 'at-risk',
    reloadPerViewport: true,
    description:
      'Schedule with a due date the pace misses (?mockProduction=at-risk) - the Behind verdict (the seed name is older than the wording) and the work left worked out',
  },
  {
    page: 'schedule',
    state: 'milestone-dialog',
    reloadPerViewport: true,
    description: 'Schedule with the Add milestone dialog open',
  },
  {
    page: 'schedule',
    state: 'milestone-discard',
    reloadPerViewport: true,
    description: 'Schedule with Cancel pressed on Add milestone after typing a name: "Discard the new milestone?" asked over the dialog',
  },
  {
    page: 'schedule',
    state: 'overdue',
    reloadPerViewport: true,
    description:
      'Schedule six days after the due date (?mockProduction=on-pace, the page clock moved on) - "6 days overdue" in the header, Behind in the verdict with no pace of Infinity',
  },
  {
    page: 'schedule',
    state: 'long-text',
    reloadPerViewport: true,
    description:
      'Schedule with milestones named in a 200-character word, in right-to-left text and with emoji, and a late one - the table wraps them and does not widen the page',
    ...REFLOW,
  },
  {
    page: 'schedule',
    state: 'milestone-statuses',
    reloadPerViewport: true,
    description:
      'Schedule milestones after three adds (?mockProduction=on-pace, the table brought up): a custom milestone whose date has passed reads "Past due", a done one reads Done, a custom one ahead reads a dash, and Final delivery reads its estimate',
    ...REFLOW,
  },
  {
    page: 'schedule',
    state: 'no-manuscript',
    description:
      'Schedule with no manuscript imported (?mockNoManuscript=1): the page asks for the manuscript, with no estimates left over from an earlier one',
  },
  {
    page: 'schedule',
    state: 'loading',
    description:
      'Schedule while the plan is still being read (?mockPlan=loading): the page title, a block for its due-date line and verdict, a chart block, two panel blocks and the milestones block, with one polite "Loading the schedule…" status',
  },
];
scheduleStates.push(wholePage(scheduleStates, 'on-pace', ['desktop']));
// The long-text rows seen whole (`fullPage`) at 390, 768, 1024 and 1440 px, so the stacked or scrolling milestone table is in the picture.
scheduleStates.push({ ...wholePage(scheduleStates, 'long-text'), state: 'long-text-whole-page' });
