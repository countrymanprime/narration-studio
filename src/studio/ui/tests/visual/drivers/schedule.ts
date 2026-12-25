// How to reach each `schedule` state in STATE_CATALOG (see app.drivers.ts).
import { settlePage } from '../helpers/settle';
import { MOCK_DAY } from '../lib/pinnedDay';
import type { Page } from '@playwright/test';
import { type Driver, clickNav, clickVisible, confirmDialog, openWithoutManuscript } from './shared';
import { statuses } from '../helpers/toastQuery';

// Opens the Schedule through the rail, optionally booted with a mock seed (main.tsx), and waits until the plan has been read.
async function openSchedule(page: Parameters<Driver>[0], query = '', day: Date = MOCK_DAY): Promise<void> {
  await page.clock.install({ time: day });
  await page.goto(`/${query}`);
  await settlePage(page);
  await clickNav(page, 'Schedule');
  await page.getByRole('heading', { level: 2, name: 'Milestones' }).waitFor();
}

/**
 * Adds a milestone through the Add milestone dialog, then dismisses its "Milestone added." toast: toasts show one at a time, so that one would hold the slot for the next message (and, stacked over the table, hide the rows
 * a state is about, alignment audit XSH-10). With `dismissToast: false` it stays up, for a case that needs a toast on screen.
 */
export async function addMilestone(
  page: Page,
  name: string,
  { due = '2026-10-05', note, done = false, dismissToast = true }: { due?: string; note?: string; done?: boolean; dismissToast?: boolean } = {},
): Promise<void> {
  await clickVisible(page, 'button', 'Add milestone');
  const dialog = confirmDialog(page, /milestone/i);
  await dialog.waitFor();
  await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
  await dialog.getByRole('textbox', { name: 'Due' }).fill(due);
  if (note !== undefined) await dialog.getByRole('textbox', { name: 'Note' }).fill(note);
  if (done) await dialog.getByRole('checkbox', { name: 'Done' }).check();
  await dialog.getByRole('button', { name: 'Add milestone' }).click();
  await dialog.waitFor({ state: 'detached' });
  const added = statuses(page).getByText('Milestone added.');
  await added.waitFor();
  if (!dismissToast) return;
  await page.getByRole('button', { name: 'Dismiss message' }).click();
  await added.waitFor({ state: 'detached' });
}

export const scheduleDrivers: Record<string, Driver> = {
  // The plan never answers, so `openSchedule` (which waits for the Milestones heading) is not used. No date is drawn, so the clock is left alone.
  loading: async (page) => {
    await page.goto('/?mockPlan=loading');
    await settlePage(page);
    await clickNav(page, 'Schedule');
    await page.getByRole('group', { name: 'Loading the Schedule' }).waitFor();
  },
  // The shared chapter list cannot be read: the first reading fails, so the page is its error alert with Retry (the same path as a plan failure). Nothing is drawn but the alert.
  'chapters-load-failed': async (page) => {
    await page.goto('/?mockChapters=fails');
    await settlePage(page);
    await clickNav(page, 'Schedule');
    await page.getByText(/The schedule could not be read:/).waitFor();
    await page.getByRole('button', { name: 'Retry' }).waitFor();
  },
  'no-due-date': async (page) => {
    await openSchedule(page);
    await page.getByText('No due date set').first().waitFor();
  },
  'on-pace': async (page) => {
    await openSchedule(page, '?mockProduction=on-pace');
    await page.getByText(/days left/).waitFor();
  },
  'at-risk': async (page) => {
    await openSchedule(page, '?mockProduction=at-risk');
    await page.getByText(/days left/).waitFor();
  },
  'milestone-dialog': async (page) => {
    await openSchedule(page);
    await clickVisible(page, 'button', 'Add milestone');
    await confirmDialog(page, /milestone/i).waitFor();
  },
  'milestone-discard': async (page) => {
    await openSchedule(page);
    await clickVisible(page, 'button', 'Add milestone');
    const dialog = confirmDialog(page, /milestone/i);
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Proofer hand-off');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('alertdialog').waitFor();
  },
  overdue: async (page) => {
    // The seed moves to the day the app opens on, so it is opened on the mock's day and the clock then moves past its due date
    // (the page re-reads on its minute timer and moves "today" with it).
    await openSchedule(page, '?mockProduction=on-pace');
    await page.clock.setSystemTime(new Date(2026, 9, 20, 9, 0, 0));
    await page.clock.runFor(61_000);
    await page
      .getByText(/days overdue/)
      .first()
      .waitFor();
  },
  'long-text': async (page) => {
    await openSchedule(page, '?mockProduction=on-pace');
    const add = (name: string, note: string, due = '2026-10-02') => addMilestone(page, name, { note, due });
    await add('W'.repeat(200), 'a note');
    await add('تسليم الفصل الأول للمراجعة النهائية', 'ملاحظة');
    await add('🎙️ Final mix 🦎🍺 — 👨‍👩‍👧‍👦', '🍺');
    // One whose date has passed with the work not done: its status reads late, so the status badge is seen at its widest.
    await add('Chapter 1 retakes', 'late', '2026-09-01');
    await page.getByText('تسليم الفصل الأول للمراجعة النهائية').waitFor();
    // The state is about the table's long names, which sit below the chart and the side cards at every width: bring the table up.
    await page.getByRole('heading', { name: 'Milestones', exact: true }).evaluate((heading) => heading.scrollIntoView({ block: 'start' }));
  },
  'milestone-statuses': async (page) => {
    // A custom milestone whose date has passed ("Past due"), one still ahead (a dash) and a done one, beside the Final delivery status.
    await openSchedule(page, '?mockProduction=on-pace');
    const add = (name: string, due: string, done = false) => addMilestone(page, name, { due, done });
    await add('Retail sample', '2026-09-20');
    await add('Cover approved', '2026-09-10', true);
    await add('Press kit', '2026-10-05');
    await page.getByRole('img', { name: /^Past due by/ }).waitFor();
    await page.getByRole('heading', { name: 'Milestones', exact: true }).evaluate((heading) => heading.scrollIntoView({ block: 'start' }));
  },
  'no-manuscript': async (page) => {
    await openWithoutManuscript(page, 'Schedule');
  },
};
// The whole page of long-text: every custom milestone row in the window, at every width.
scheduleDrivers['long-text-whole-page'] = scheduleDrivers['long-text'];
// The whole page of on-pace (catalog/shared.ts: wholePage), driven the same way.
scheduleDrivers['whole-page'] = scheduleDrivers['on-pace'];
