import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #4090 item 4: a chapter comes back on the word the cursor was on, in sight, however far down it is. Only a browser lays the script out: the
// paragraphs out of sight have a guessed height until they are drawn, and a place near the end once set the waveform redrawing for ever.

const script = (page: Page) => page.getByRole('textbox', { name: 'Script with what was heard' });
const cursor = (page: Page) =>
  script(page).evaluate((box) => {
    const word = document.getElementById(box.getAttribute('aria-activedescendant') ?? '');
    const at = word?.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    return { key: word?.getAttribute('data-k') ?? null, inSight: !!at && at.top >= view.top && at.bottom <= view.bottom };
  });

const away = {
  Proof: async (page: Page) => {
    await goToPage(page, 'Proof');
    await goToPage(page, 'Editing');
  },
  'Next and Previous': async (page: Page) => {
    await page.getByRole('button', { name: /^Next chapter/ }).click();
    await expect(page.getByRole('button', { name: /^Chapter: Chapter 2/ })).toBeVisible();
    await page.getByRole('button', { name: /^Previous chapter/ }).click();
  },
};

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  for (const [route, go] of Object.entries(away)) {
    // In the middle, near the end, and the last word.
    for (const where of [0.5, 0.92, 1]) {
      test(`Editing keeps the word at ${where} of the chapter in sight by ${route} / ${size.width}`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setViewportSize(size);
        await page.goto('/?mockChapterLink=confirmed');
        await settlePage(page);
        await goToPage(page, 'Editing');
        const words = script(page).locator('[data-k][data-kind="w"]');
        await words.first().waitFor();
        const word = words.nth(Math.round(((await words.count()) - 1) * where));
        await word.scrollIntoViewIfNeeded();
        await word.click();
        const { key } = await cursor(page);
        await go(page);
        await expect.poll(() => cursor(page)).toEqual({ key, inSight: true });
        // The keys go on from it, and it stays in sight.
        await script(page).focus();
        await page.keyboard.press('ArrowLeft');
        await expect.poll(async () => (await cursor(page)).inSight).toBe(true);
        await expect(page.getByText('Something went wrong')).toHaveCount(0);
        expect(errors).toEqual([]);
      });
    }
  }
}
