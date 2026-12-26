// A change of the text's size or width keeps the place being read (#4676): on the Script the paragraph the header names, on the Booth the word being
// read or, scrolled away, the top of the view. Each goes from the smallest to the largest choice and back, far into the text, and is looked at again
// a second later.
import { expect, test, type Locator, type Page } from '@playwright/test';

const STEPS = ['End', 'Home', 'ArrowRight', 'End', 'Home'] as const;
/** How far a held place may move: rounding of a fractional layout. */
const SLACK_PX = 3;

test.use({ reducedMotion: 'reduce' });

/** Steps every slider of Text settings through its ends, and holds `place` to `was` after each step, at once and a second later. */
async function throughEverySize(page: Page, place: () => Promise<number>, was: number): Promise<void> {
  await page.getByRole('button', { name: /text settings/i }).click();
  const sliders = page.getByRole('slider');
  await expect(sliders.first()).toBeVisible();
  for (let i = 0; i < (await sliders.count()); i += 1) {
    for (const key of STEPS) {
      await sliders.nth(i).press(key);
      await expect.poll(async () => Math.abs((await place()) - was)).toBeLessThanOrEqual(SLACK_PX);
    }
    await page.waitForTimeout(1_000);
    expect(Math.abs((await place()) - was)).toBeLessThanOrEqual(SLACK_PX);
  }
}

const topOf = (target: Locator) => async () => (await target.boundingBox())!.y;

for (const viewport of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('Script keeps the line being read', async ({ page }) => {
      await page.goto('/script');
      const reader = page.getByRole('region', { name: /^Script reader/ });
      await expect(reader.locator('[data-para]').first()).toBeVisible({ timeout: 15_000 });
      const box = (await reader.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 3_137);
      await page.waitForTimeout(500);
      // The line being read: where the paragraph the header names starts, or, when it starts above the reader, the letter at the reader's top edge.
      const place = await reader.evaluateHandle((root) => {
        const view = root.getBoundingClientRect();
        const row = [...root.querySelectorAll<HTMLElement>('[data-para]')].filter((item) => item.getBoundingClientRect().top - view.top <= 80).at(-1)!;
        const text = row.querySelector('p')!;
        if (row.getBoundingClientRect().top >= view.top) return { top: () => text.getBoundingClientRect().top };
        const letter = document.caretRangeFromPoint(text.getBoundingClientRect().left + 2, view.top + 8)!;
        letter.setEnd(letter.startContainer, letter.startOffset + 1);
        return { top: () => letter.getClientRects()[0]!.top };
      });
      const top = () => place.evaluate((held) => held.top());
      await throughEverySize(page, top, await top());
    });

    test('Booth keeps the word being read', async ({ page }) => {
      await page.goto('/booth');
      const words = page.locator('[data-paragraph] [data-word]');
      await expect(words.first()).toBeVisible({ timeout: 20_000 });
      const word = words.nth(Math.floor((await words.count()) * 0.7));
      await word.dispatchEvent('click');
      await expect(word).toBeInViewport();
      await page.waitForTimeout(500);
      await throughEverySize(page, topOf(word), await topOf(word)());
    });

    test('Booth, scrolled away, keeps the top of the view', async ({ page }) => {
      await page.goto('/booth');
      const words = page.locator('[data-paragraph] [data-word]');
      await expect(words.first()).toBeVisible({ timeout: 20_000 });
      await words.nth(Math.floor((await words.count()) * 0.7)).dispatchEvent('click');
      await page.mouse.move(viewport.width / 2, viewport.height / 2);
      await page.mouse.wheel(0, -1_500);
      await page.waitForTimeout(500);
      // How far into the paragraph at the top of the text's box the top edge is, in hundredths (a share, so a taller paragraph is the same place).
      const at = await page.evaluate(() => {
        const paragraphs = [...document.querySelectorAll<HTMLElement>('[data-paragraph]')];
        const top = paragraphs[0]!.parentElement!.parentElement!.getBoundingClientRect().top;
        return paragraphs.findIndex((item) => item.getBoundingClientRect().bottom > top + 1);
      });
      const share = () =>
        page.evaluate((index) => {
          const paragraphs = [...document.querySelectorAll<HTMLElement>('[data-paragraph]')];
          const top = paragraphs[0]!.parentElement!.parentElement!.getBoundingClientRect().top;
          const box = paragraphs[index]!.getBoundingClientRect();
          return (100 * (top - box.top)) / box.height;
        }, at);
      await throughEverySize(page, share, await share());
    });
  });
}
