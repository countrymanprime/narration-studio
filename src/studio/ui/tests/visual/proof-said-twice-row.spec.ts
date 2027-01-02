import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

// #5150: with Open in Editing in the row, a retake's sentence was left a column a few words wide and ran to seven lines.
const RETAKE = 'Read again after the last audio: “Alice opened the door and found that … loveliest garden you ever saw.”';

for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 640 },
]) {
  test(`a said-twice finding's sentence has its own line above its buttons at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?mockChapterLink=confirmed');
    await settlePage(page);
    await goToPage(page, 'Proof');
    await page.getByRole('button', { name: /^Chapter: .*\. Change chapter$/ }).click();
    await page.getByRole('menuitemradio', { name: /^Chapter 1(: | — |$)/ }).click();
    await page.getByRole('button', { name: /Show the findings/ }).click();
    const link = page.getByRole('link', { name: /^Open in Editing: Said twice/ });
    const row = page.getByRole('listitem').filter({ has: link });
    // The mock has no retake, so its sentence is put in the row's own text.
    const sentence = row.locator('> span').nth(2);
    await sentence.evaluate((element, text) => (element.textContent = text), RETAKE);
    const words = (await sentence.boundingBox())!;
    const lineHeight = await sentence.evaluate((element) => parseFloat(getComputedStyle(element).lineHeight));
    expect(words.height / lineHeight).toBeLessThanOrEqual(3);
    expect((await link.boundingBox())!.y).toBeGreaterThanOrEqual(words.y + words.height);
  });
}
