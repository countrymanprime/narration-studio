import { expect, test } from '@playwright/test';
import { openSettings } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #4232: the recorder grows as its prompt goes in and again with a clash, under a row that can be near the window's foot.
test('the shortcut recorder stays wholly in a 960x600 window as it grows', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto('/');
  await settlePage(page);
  await openSettings(page, 'Appearance & keys');
  const change = page.getByRole('button', { name: 'Change the shortcut for Next paragraph' });
  // At the foot of the window, where the box has the least room.
  await change.evaluate((button) => button.scrollIntoView({ block: 'end' }));
  await change.focus();
  await page.keyboard.press('Enter');
  const box = page.locator('[data-gesture-recorder]');
  await expect(box.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
  await expect(box).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('ArrowRight');
  await expect(box.getByRole('button', { name: 'Try another key' })).toBeInViewport({ ratio: 1 });
  await expect(box).toBeInViewport({ ratio: 1 });
});

test('Reset all to defaults keeps the focus while it saves and after it goes off', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await openSettings(page, 'Appearance & keys');
  await page.getByRole('button', { name: 'Change the shortcut for Next paragraph' }).click();
  await page.keyboard.press('j');
  await page.getByRole('button', { name: 'Replace all keys' }).click();
  const resetAll = page.getByRole('button', { name: 'Reset all to defaults' });
  await resetAll.focus();
  await page.keyboard.press('Enter');
  await expect(resetAll).toHaveAttribute('aria-disabled', 'true');
  await expect(resetAll).toBeFocused();
});

// A blank spot in the card focuses the settings row (tabindex -1), which is no control: a pedal still records.
test('a click on blank space in the card leaves the recorder recording', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await openSettings(page, 'Appearance & keys');
  await page.getByRole('button', { name: 'Change the shortcut for Next paragraph' }).click();
  await page.getByText('These apply to every project.').click();
  await page.keyboard.press('F7');
  await expect(page.locator('[data-gesture-recorder]').getByRole('status')).toContainText('F7 pressed');
});

// #4421: the box grows and shrinks with its keys, and each change's message replaces the last, gone once a recorder opens.
test('removing a key keeps the box in a 960x600 window, with one message that a new recorder takes down', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto('/');
  await settlePage(page);
  await openSettings(page, 'Appearance & keys');
  await page.getByRole('button', { name: 'Change the shortcut for Record or stop' }).click();
  const box = page.locator('[data-gesture-recorder]');
  await box.getByRole('button', { name: 'Remove Num Enter' }).click();
  await expect(box.getByRole('button', { name: 'Remove Num Enter' })).toHaveCount(0);
  await expect(box).toBeInViewport({ ratio: 1 });
  await box.getByRole('button', { name: 'Remove Enter' }).click();
  await expect(box.getByRole('button', { name: 'Remove Enter' })).toHaveCount(0);
  await expect(box).toBeInViewport({ ratio: 1 });
  await expect(page.locator('[data-toast-region]').getByRole('button', { name: 'Undo', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Change the shortcut for Next paragraph' }).click();
  await expect(page.locator('[data-toast-region]').getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
});

// Opening a row below an open recorder closes that one: the clicked row must not move from under the mouse.
test('the row clicked stays where it is when an open recorder above it closes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await settlePage(page);
  await openSettings(page, 'Appearance & keys');
  await page.getByRole('button', { name: 'Change the shortcut for Record or stop' }).click();
  const lower = page.getByRole('button', { name: /^Change the shortcut for Roll again/ });
  await lower.evaluate((button) => button.scrollIntoView({ block: 'center' }));
  const before = (await lower.boundingBox())!.y;
  await lower.click();
  await expect(page.getByRole('group', { name: 'Change "Roll again"' })).toBeInViewport({ ratio: 1 });
  expect(Math.abs((await lower.boundingBox())!.y - before)).toBeLessThan(2);
});
