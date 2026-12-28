// #4913: a question whose answer never comes can be left after 10 s, by its button, the header's Close and Escape, and the keyboard goes back to what opened it.
import { expect, test } from '@playwright/test';
import { goToPage, openAdvanced } from './drivers/shared';

const WAYS = ['the button', 'the header’s Close', 'Escape'] as const;

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  for (const way of WAYS) {
    test(`an unanswered question is left by ${way} at ${size.width}x${size.height}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(size);
      await page.goto('/?mockHoldEdits=1');
      await goToPage(page, 'Settings');
      await page.getByRole('button', { name: 'Project', exact: true }).click();
      await openAdvanced(page);
      const opener = page.getByRole('button', { name: 'Delete Story Bible data…' });
      await opener.click();
      const question = page.getByRole('alertdialog');
      await question.getByRole('button', { name: 'Delete Story Bible data', exact: true }).click();
      await expect(question.getByRole('button', { name: 'Cancel' })).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(question).toBeVisible();
      await expect(question.getByText('This is taking longer than it should. You can close this; it may still finish.')).toBeVisible({ timeout: 15_000 });
      const closes = question.getByRole('button', { name: 'Close', exact: true });
      await expect(closes).toHaveCount(2);
      await expect(closes.last()).toBeInViewport();
      if (way === 'Escape') await page.keyboard.press('Escape');
      else await (way === 'the button' ? closes.last() : closes.first()).click();
      await expect(question).toHaveCount(0);
      await expect(opener).toBeFocused();
    });
  }
}
