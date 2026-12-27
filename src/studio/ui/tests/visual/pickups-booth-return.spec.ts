import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

type DawWindow = { __NARRATION_MOCK_DAW__: { refuseNextRecord(why: string, which: 'stop'): void } };

// #4386 item 4: Escape in the Booth, opened from Pickups, returns as Back does: the line selected, with the keyboard on it.
for (const [name, leave] of [
  ['Escape', 'Escape'],
  ['the browser’s Back', null],
] as const) {
  test(`Pickups / leaving the Booth by ${name} comes back to the line`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    const line = page.locator('tr[data-pk]').nth(2);
    const id = await line.getAttribute('data-pk');
    await line.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/booth|teleprompter/);
    await expect(page.locator('[data-booth-text] [data-word]').first()).toBeVisible();
    if (leave) await page.keyboard.press(leave);
    else await page.goBack();
    await expect(page).toHaveURL(/pickups/);
    const back = page.locator(`tr[data-pk="${id}"]`);
    await expect(back).toBeFocused();
    await expect(back).toHaveAttribute('aria-selected', 'true');
  });
}

test('Pickups / leaving a whole session by Escape comes back to the button that opened it', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  await page.locator('tr[data-pk]').first().waitFor();
  await page.locator('[data-pickup-session-open]').click();
  await expect(page.locator('[data-booth-text] [data-word]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/pickups/);
  await expect(page.locator('[data-pickup-session-open]')).toBeFocused();
});

test('Pickups / Forward to the Booth after coming back, then Escape, comes back again', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  await page.locator('tr[data-pk]').nth(2).focus();
  await page.keyboard.press('Enter');
  const words = page.locator('[data-booth-text] [data-word]').first();
  await expect(words).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/pickups/);
  await page.goForward();
  await expect(words).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/pickups/);
});

// Leaving with a take running asks once, stop or no stop, and then goes back to the line: the Back the Booth takes is the app's own, not asked about again.
for (const refused of [false, true]) {
  test(`Pickups / leaving a take by Escape asks once and comes back to the line${refused ? ', with the stop refused' : ''}`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    const line = page.locator('tr[data-pk]').nth(2);
    const id = await line.getAttribute('data-pk');
    await line.focus();
    await page.keyboard.press('Enter');
    const stop = page.getByRole('button', { name: /^Stop/ });
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop).toBeVisible();
    // A press within a second of the take starting is taken for the start's own.
    await page.waitForTimeout(1200);
    if (refused) await page.evaluate(() => (window as unknown as DawWindow).__NARRATION_MOCK_DAW__.refuseNextRecord('Disk full.', 'stop'));
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog');
    await question.getByRole('button', { name: /^Stop/ }).click();
    if (refused) {
      await expect(question).toContainText('Disk full.');
      await page.waitForTimeout(500);
      await question.getByRole('button', { name: 'Leave anyway' }).click();
    }
    const back = page.locator(`tr[data-pk="${id}"]`);
    await expect(back).toBeFocused();
    await expect(question).toHaveCount(0);
    // And it stays there: a Back the guard took for the narrator's own would put the Booth back and ask again.
    await page.waitForTimeout(800);
    await expect(question).toHaveCount(0);
    await expect(page).toHaveURL(/pickups/);
  });
}
