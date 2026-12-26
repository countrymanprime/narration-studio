// Stepping chapters with the pointer held still (#4631): opening a chapter never scrolls the page, so the arrows stay under the pointer and every click lands.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const picker = (page: Page) => page.getByRole('button', { name: /^Chapter: / });

/** Clicks `name`'s own first place until the book ends that way; answers how many chapters it moved. */
async function stepThrough(page: Page, name: 'Next chapter' | 'Previous chapter', at: { x: number; y: number }): Promise<number> {
  const arrow = page.getByRole('button', { name });
  let moved = 0;
  while ((await arrow.getAttribute('aria-disabled')) !== 'true') {
    const before = (await picker(page).getAttribute('aria-label'))!;
    await page.mouse.click(at.x, at.y);
    await expect(picker(page), `click ${moved + 1} on ${name} landed`).not.toHaveAttribute('aria-label', before);
    moved += 1;
  }
  return moved;
}

const centre = async (page: Page, name: string) => {
  const box = (await page.getByRole('button', { name }).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

for (const size of [
  { width: 960, height: 640 },
  { width: 1200, height: 700 },
  { width: 1440, height: 900 },
]) {
  for (const name of ['Proof', 'Master & QC'] as const) {
    test(`every click lands stepping through the book on ${name} at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, name);
      // Master & QC draws the bar once a chapter's row is chosen; Proof opens on All chapters.
      if (name === 'Master & QC') await page.locator('tr[data-row]').first().click();
      else await page.getByRole('button', { name: 'Next chapter' }).click();
      await expect(picker(page)).toBeVisible();
      const next = await centre(page, 'Next chapter');
      expect(await stepThrough(page, 'Next chapter', next)).toBeGreaterThan(0);
      const previous = await centre(page, 'Previous chapter');
      expect(await stepThrough(page, 'Previous chapter', previous)).toBeGreaterThan(1);
    });
  }
}

test('Down in the Proof notes list still brings the selected note into view', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  const rows = page.locator('tr[data-row]');
  await rows.first().focus();
  const count = await rows.count();
  for (let i = 1; i < count; i += 1) await page.keyboard.press('ArrowDown');
  await expect(page.locator('tr[aria-selected="true"]')).toBeInViewport();
});

// A link to a chapter's row shows it once; stepping away and back keeps the page still, and leaving the page works.
test('Master & QC opened by a link can be stepped and left', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 500 });
  await page.goto('/master#file=chapter-9');
  await settlePage(page);
  await expect(picker(page)).toBeVisible();
  const next = page.getByRole('button', { name: 'Next chapter' });
  const top = async () => Math.round((await next.boundingBox())!.y);
  await page.evaluate(() => document.querySelectorAll('*').forEach((el) => el.scrollTop && (el.scrollTop = 0)));
  const at = await top();
  await next.click();
  await page.getByRole('button', { name: 'Previous chapter' }).click();
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 9/);
  expect(await top()).toBe(at);
  await goToPage(page, 'Script');
});

// Opening a chapter leaves the note below a small window: a decision key shows it first, and only the next press marks it.
for (const { width, height, presses } of [
  { width: 960, height: 640, presses: 2 },
  { width: 1280, height: 720, presses: 1 },
]) {
  test(`W at ${width}x${height} marks the note only once it or its panel is on screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Proof');
    await page.getByRole('button', { name: 'Next chapter' }).click();
    await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 1/);
    const row = page.locator('tr[aria-selected="true"]');
    await expect(row).toBeAttached();
    const marked = page.locator('[data-toast-text]', { hasText: /Fine as read/i });
    for (let press = 1; press < presses; press += 1) {
      await page.keyboard.press('w');
      await expect(row).toBeInViewport();
      await expect(marked).toHaveCount(0);
    }
    await page.keyboard.press('w');
    await expect(marked).toHaveCount(1);
  });
}

// A note pressed in All chapters is shown once: stepping away from its chapter and back keeps the page still (#4673 with #4631).
test('after pressing a note, stepping away and back keeps the arrows where they are', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await page.locator('tr[data-row]').first().click();
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 1/);
  await page.evaluate(() => document.querySelectorAll('*').forEach((el) => el.scrollTop && (el.scrollTop = 0)));
  const previous = page.getByRole('button', { name: 'Previous chapter' });
  const at = (await previous.boundingBox())!.y;
  await page.getByRole('button', { name: 'Next chapter' }).click();
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 2/);
  await previous.click();
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 1/);
  expect((await previous.boundingBox())!.y).toBe(at);
});
