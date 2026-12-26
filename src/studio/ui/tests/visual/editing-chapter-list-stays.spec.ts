// #4712: Editing's chapter bar is one element from "Reading the chapter…" to the page, so a chapter list opened during the read stays open on its line.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

type Held = { release: () => void; fail: () => void };
const held = (page: Page, how: keyof Held) => page.evaluate((h) => (window as unknown as { __read: Held }).__read[h](), how);
const picker = (page: Page) => page.getByRole('button', { name: /^Chapter: / });
const dialogs = (page: Page) => page.getByRole('dialog').or(page.getByRole('alertdialog'));
const highlighted = (page: Page) => page.locator('[data-chapter-list] [data-highlighted]');

/** Editing with every chapter's lines held until the test releases or fails them. */
async function openHeld(page: Page, url: string): Promise<void> {
  await page.addInitScript(() => {
    type Read = (...args: unknown[]) => Promise<unknown>;
    const w = window as unknown as { __read: Held; __NARRATION_MOCK_BASE__: Record<string, Read>; __NARRATION_MOCK_OVERRIDES__: Record<string, Read> };
    const gate = new Promise<void>((release, reject) => {
      w.__read = { release, fail: () => reject(new Error('The chapter file is locked.')) };
    });
    gate.catch(() => {});
    w.__NARRATION_MOCK_OVERRIDES__ = { workspaceAlignment: (...args) => gate.then(() => w.__NARRATION_MOCK_BASE__.workspaceAlignment!(...args)) };
  });
  await page.goto(url);
  await settlePage(page);
  await goToPage(page, 'Editing');
  await expect(page.getByText('Reading the chapter…')).toBeAttached();
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 1:/);
}

/** Opens the list from the keyboard and moves two lines down, to Chapter 3; answers the bar as it was then. */
async function openListAtChapter3(page: Page) {
  const bar = await page.getByRole('group', { name: 'Chapter', exact: true }).elementHandle();
  await picker(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(highlighted(page)).toContainText('Chapter 3');
  return bar!;
}

async function listStillOpenAndGoes(page: Page, bar: Awaited<ReturnType<typeof openListAtChapter3>>) {
  await expect(highlighted(page)).toContainText('Chapter 3');
  await expect(highlighted(page)).toBeFocused();
  await expect(dialogs(page)).toHaveCount(0);
  expect(await bar.evaluate((el) => el.isConnected)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 3:/);
  await expect(picker(page)).toBeFocused();
  // Another chapter is the same bar too.
  expect(await bar.evaluate((el) => el.isConnected)).toBe(true);
}

for (const [how, url] of [
  ['linked', '/'],
  ['not linked', '/?mockChapterLink=none'],
] as const) {
  test(`an open chapter list stays on its line when a ${how} chapter's read lands`, async ({ page }) => {
    await openHeld(page, url);
    const bar = await openListAtChapter3(page);
    await held(page, 'release');
    await page.getByRole('textbox', { name: 'Script with what was heard', includeHidden: true }).waitFor({ state: 'attached' });
    if (how === 'not linked') await page.locator('#noaudio').waitFor({ state: 'attached' });
    // Past the wait a closed popup is given before a held question opens.
    await page.waitForTimeout(500);
    await listStillOpenAndGoes(page, bar);
  });
}

test('closing the list after the read leaves the not-linked chapter its mark, with the keyboard on the picker', async ({ page }) => {
  await openHeld(page, '/?mockChapterLink=none');
  await openListAtChapter3(page);
  await held(page, 'release');
  await page.locator('#noaudio').waitFor({ state: 'attached' });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(dialogs(page)).toHaveCount(0);
  await expect(picker(page)).toBeFocused();
});

test("an open chapter list stays when the chapter's read fails", async ({ page }) => {
  await openHeld(page, '/');
  const bar = await openListAtChapter3(page);
  await held(page, 'fail');
  await page.getByRole('button', { name: 'Retry', includeHidden: true }).waitFor({ state: 'attached' });
  await listStillOpenAndGoes(page, bar);
});

// A press elsewhere leaves the keyboard on nothing in particular, so the question held back by the open list is asked then, as after any popup (#4702).
test('a press on blank header space closes the list, and the not-linked dialog then opens', async ({ page }) => {
  await openHeld(page, '/?mockChapterLink=none');
  await openListAtChapter3(page);
  await held(page, 'release');
  await page.locator('#noaudio').waitFor({ state: 'attached' });
  await page.waitForTimeout(500);
  await expect(dialogs(page)).toHaveCount(0);
  const title = (await page.getByRole('heading', { level: 1, name: 'Editing' }).boundingBox())!;
  await page.mouse.click(title.x + title.width / 2, title.y + title.height / 2);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(dialogs(page)).toContainText('is not linked to a track');
});
