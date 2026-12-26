// A filter or Find in notes never leaves a decision key on a note the list does not show (#4672), and a note the narrator chose is in view when its chapter opens (#4673).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const selected = (page: Page) => page.locator('tr[aria-selected="true"]');
const marked = (page: Page) => page.locator('[data-toast-text]', { hasText: /Fine as read/i });
const panelTime = (page: Page) => page.locator('aside[aria-label="Note"]').innerText();

async function proof(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await expect(selected(page)).toBeAttached();
}

async function find(page: Page, words: string): Promise<void> {
  await page.getByRole('button', { name: 'Find in notes' }).press('Enter');
  await page.keyboard.type(words);
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test.describe(`${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    test('a find that hides the selected note selects the first listed one, and clearing it goes back', async ({ page }) => {
      await proof(page);
      const before = await selected(page).innerText();
      await find(page, 'dear');
      await expect(selected(page)).toContainText('dear');
      await page.keyboard.press('Escape');
      await expect(selected(page)).toHaveText(before, { useInnerText: true });
    });

    test('with nothing listed no note is selected and W marks nothing', async ({ page }) => {
      await proof(page);
      await find(page, 'zzzz');
      await expect(selected(page)).toHaveCount(0);
      await expect(page.getByText('Choose a note to see what was heard.')).toBeVisible();
      await page.keyboard.press('Tab');
      await page.keyboard.press('w');
      await expect(marked(page)).toHaveCount(0);
    });

    test('text typed in the Note panel stays when a chip hides its note, and W then only selects a listed one', async ({ page }) => {
      await proof(page);
      const note = page.locator('aside[aria-label="Note"]').getByRole('textbox', { name: 'Add a note' });
      await note.fill('keep me');
      const time = await panelTime(page);
      await find(page, 'dear');
      await page.waitForTimeout(600);
      await expect(note).toHaveValue('keep me');
      expect(await panelTime(page)).toBe(time);
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      // The key on a note that is not listed marks nothing: it goes to the first listed one, asking about the text first.
      await page.getByRole('button', { name: 'Find in notes' }).focus();
      await page.keyboard.press('w');
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await expect(marked(page)).toHaveCount(0);
    });

    test('after a decision on a listed note, clearing the find does not go back', async ({ page }) => {
      await proof(page);
      const before = await selected(page).innerText();
      await find(page, 'dear');
      await expect(selected(page)).toContainText('dear');
      await page.keyboard.press('Tab');
      await page.keyboard.press('w');
      await expect(marked(page)).toHaveCount(1);
      await page.getByRole('button', { name: 'Find in notes' }).press('Enter');
      await page.keyboard.press('Escape');
      await expect(selected(page)).not.toHaveText(before, { useInnerText: true });
    });
  });
}

test('a note pressed far down All chapters, and an address naming chapter and note, show its row', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 });
  await proof(page);
  await page.locator('tr[data-row]').last().click();
  await expect(page.getByRole('button', { name: /^Chapter: Chapter/ })).toBeVisible();
  await expect(selected(page)).toBeInViewport();
  await page.goto('/proof?chapter=chapter-1&finding=2b3c4d5e6f708192a3b4c5d6');
  await settlePage(page);
  await page.waitForTimeout(1500);
  await expect(selected(page)).toBeInViewport();
});
