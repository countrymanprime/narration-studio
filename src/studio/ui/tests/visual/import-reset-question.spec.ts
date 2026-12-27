// The reset the page did not know of is asked in a question of its own, over the review, and Enter does not answer it unread (#4922).
import { expect, test } from '@playwright/test';

for (const size of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'small', width: 960, height: 640 },
]) {
  test(`Import / a manuscript the page did not know of is asked about, and nothing is reset by Enter / ${size.name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/production?mockNoManuscript=1&mockUnseenManuscript=1');
    await page.getByRole('button', { name: 'Import manuscript' }).first().click();
    await page.getByRole('button', { name: 'Choose a file…' }).click();
    const review = page.getByRole('alertdialog', { name: /^Import Alice\./ });
    const confirm = review.getByRole('button', { name: 'Import', exact: true });
    await confirm.focus();
    await page.keyboard.press('Enter');
    const question = page.getByRole('alertdialog', { name: 'Replace the manuscript?' });
    await expect(question.getByRole('button', { name: 'Keep the current manuscript' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(question).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(confirm).toBeFocused();
    await expect(review).toBeVisible();

    await page.keyboard.press('Enter');
    await question.getByRole('button', { name: 'Replace and reset' }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });
}
