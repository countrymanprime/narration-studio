// A bookmark step from a chapter's title starts at that chapter, not at the first or last bookmark of the book (#4824).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

const chapter = (page: Page, number: number) => page.getByRole('button', { name: new RegExp(`Chapter: Chapter ${number}\\b`) });
const next = (page: Page) => page.getByRole('button', { name: 'Next chapter' }).click();
const previous = (page: Page) => page.getByRole('button', { name: 'Previous chapter' }).click();
const onTitle = (page: Page) => expect(page.locator('[data-booth-text] [data-heading="title"] [data-current]')).toHaveCount(1);

async function bookmarkFirstLine(page: Page): Promise<void> {
  const flags = page.locator('[data-booth-text] [data-bm]');
  const before = await flags.count();
  // Off the title first: ↓ steps a phrase.
  const titled = page.locator('[data-booth-text] [data-heading] [data-current]');
  for (let presses = 0; presses < 5 && (await titled.count()) > 0; presses += 1) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('b');
  await expect(flags).toHaveCount(before + 1);
}

test('from Chapter 2’s title, ] goes on to Chapter 3 and [ back to Chapter 1', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await bookmarkFirstLine(page);
  await next(page);
  await expect(chapter(page, 2)).toBeVisible();
  await next(page);
  await expect(chapter(page, 3)).toBeVisible();
  await bookmarkFirstLine(page);
  for (const [key, to] of [
    ['Alt+BracketRight', 3],
    ['Alt+BracketLeft', 1],
  ] as const) {
    // Back on Chapter 2, on its title, from Chapter 3 both times.
    await expect(chapter(page, 3)).toBeVisible();
    await previous(page);
    await expect(chapter(page, 2)).toBeVisible();
    await onTitle(page);
    await page.keyboard.press(key);
    await expect(chapter(page, to)).toBeVisible();
    await expect(page.getByText(/That was the (first|last) bookmark/)).toHaveCount(0);
  }
});

test('a step that goes round into another chapter still says so once that chapter is drawn', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await bookmarkFirstLine(page);
  await next(page);
  await expect(chapter(page, 2)).toBeVisible();
  await onTitle(page);
  await page.keyboard.press('Alt+BracketRight');
  await expect(chapter(page, 1)).toBeVisible();
  await boothChapterReady(page);
  await page.waitForTimeout(1000);
  await expect(page.locator('[data-toast-region]').getByText('That was the last bookmark: back to the first.').first()).toBeVisible();
});

const back = 'That was the last bookmark: back to the first.';
const on = 'That was the first bookmark: on to the last.';
const pick = async (page: Page, name: RegExp) => {
  await page.getByRole('button', { name: /^Chapter: / }).click();
  await page.getByRole('menuitemradio', { name }).or(page.getByRole('menuitem', { name })).first().click();
};

/** The chapter's text is up. (Only Chapter 1 has a recording ribbon to wait for.) */
const drawn = (page: Page) => page.locator('[data-booth-text] [data-current]').first().waitFor({ state: 'attached' });

/** A second on, with the next chapter drawn, the sentence is still there. */
async function stillSays(page: Page, sentence: string): Promise<void> {
  await drawn(page);
  await page.waitForTimeout(1000);
  await expect(page.locator('[data-toast-region]').getByText(sentence).first()).toBeVisible();
}

test('going round says so from a line of text and from both credits', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await bookmarkFirstLine(page);
  await next(page);
  await expect(chapter(page, 2)).toBeVisible();
  await next(page);
  await expect(chapter(page, 3)).toBeVisible();
  await bookmarkFirstLine(page);
  // On the bookmark in Chapter 3, the last: on goes round to Chapter 1, and back from there goes round again.
  await page.keyboard.press('Alt+BracketRight');
  await expect(chapter(page, 1)).toBeVisible();
  await stillSays(page, back);
  await page.keyboard.press('Alt+BracketLeft');
  await expect(chapter(page, 3)).toBeVisible();
  await stillSays(page, on);
  // A step that does not go round takes the sentence away.
  await page.keyboard.press('Alt+BracketLeft');
  await expect(chapter(page, 1)).toBeVisible();
  await expect(page.locator('[data-toast-region]').getByText(on)).toHaveCount(0);
  for (const [credits, key, to, sentence] of [
    [/Opening credits/i, 'Alt+BracketLeft', 3, on],
    [/Closing credits/i, 'Alt+BracketRight', 1, back],
  ] as const) {
    await pick(page, credits);
    await drawn(page);
    await page.keyboard.press(key);
    await expect(chapter(page, to)).toBeVisible();
    await stillSays(page, sentence);
  }
});
