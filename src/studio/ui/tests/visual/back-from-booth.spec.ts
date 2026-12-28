// Back from the Booth returns a page to where it was (#4946). The Booth draws without the shell, so the shell's scroller is taken off the page and drawn
// anew on the way back; the places are kept above it.
import { expect, test, type Page } from '@playwright/test';
import { goToPage, openProofChapter } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

test.setTimeout(60_000);

// Proof scrolls in the shell, Script's reader in a box of its own. Editing keeps the word the cursor is on, not a scroll position (#4090): below.
const pages: [string, string, (page: Page) => Promise<unknown>][] = [
  ['Proof', 'main > div.overflow-y-auto', (page) => goToPage(page, 'Proof')],
  ['a Proof chapter', 'main > div.overflow-y-auto', (page) => openProofChapter(page)],
  ['Script', 'main div.overflow-y-auto:not(.p-\\[var\\(--page-gutter\\)\\])', (page) => goToPage(page, 'Script')],
];

for (const [width, height] of [
  [960, 640],
  // Short, so that Proof has something to scroll in the mock book.
  [1440, 560],
] as const) {
  for (const [name, selector, open] of pages) {
    for (const chapterStep of [false, true]) {
      test(`Back from the Booth puts ${name} back where it was at ${width}${chapterStep ? ', after the Booth changed chapter' : ''}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto('/');
        await settlePage(page);
        await open(page);
        const scroller = page.locator(selector).first();
        const top = () => scroller.evaluate((el) => Math.round(el.scrollTop));
        // Scrolled as far as 400 px, or to the foot of a shorter page; the wheel is the narrator's own, so nothing holds the page elsewhere.
        await page.waitForTimeout(500);
        const start = await top();
        await scroller.hover();
        await page.mouse.wheel(0, 400);
        await expect.poll(top).toBeGreaterThan(start);
        await page.waitForTimeout(300);
        const was = await top();
        await goToPage(page, 'Booth');
        await boothChapterReady(page);
        if (chapterStep) {
          const chapter = page.getByRole('button', { name: /^Chapter: .*Change chapter/ });
          const before = await chapter.textContent();
          await page.getByRole('button', { name: 'Next chapter' }).click();
          await expect(chapter).not.toHaveText(before!);
        }
        await page.goBack();
        await expect.poll(top).toBe(was);
        // And it stays there once the page has filled.
        await page.waitForTimeout(500);
        expect(await top()).toBe(was);
      });
    }
  }
}

for (const [width, height] of [
  [960, 640],
  [1440, 900],
] as const) {
  test(`Back from the Booth puts Editing back on its word at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/?mockChapterLink=confirmed');
    await settlePage(page);
    await goToPage(page, 'Editing');
    const script = page.getByRole('textbox', { name: 'Script with what was heard' });
    const words = script.locator('[data-k][data-kind="w"]');
    await words.first().waitFor();
    const word = words.nth(Math.round((await words.count()) / 2));
    await word.scrollIntoViewIfNeeded();
    await word.click();
    const key = await word.getAttribute('data-k');
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    await page.goBack();
    const back = script.locator(`[data-k="${key}"]`);
    await expect(back).toBeInViewport();
    await expect(script).toHaveAttribute('aria-activedescendant', (await back.getAttribute('id'))!);
  });
}
