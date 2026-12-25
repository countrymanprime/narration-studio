// The "No track" row goes once its characters are on a track: focus stays on that track's pencil, inside the audio engine panel (#4503).
import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { openEnginePanel } from './drivers/shared';

test('choosing a track for the missing speakers leaves focus on its pencil', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/?mockVoiceFolders=1');
  await settlePage(page);
  await openEnginePanel(page);
  const table = page.getByRole('table', { name: /^Voices of / });
  await table.getByRole('button', { name: /existing track$/ }).click();
  await page.getByRole('menuitem', { name: 'White Rabbit' }).click();
  const pencil = table.getByRole('button', { name: 'Choose who the White Rabbit track records' });
  await expect(pencil).toBeFocused();
  // The menu's own hand-back came after the pencil took focus: it must still be there once the menu has gone.
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(pencil).toBeFocused();
});

test('pressing Add with the track menu open ends on the new track, not back on the menu button', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/?mockVoiceFolders=1');
  await settlePage(page);
  await openEnginePanel(page);
  const table = page.getByRole('table', { name: /^Voices of / });
  await table.getByRole('button', { name: /existing track$/ }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await table.getByRole('button', { name: /^Add a track/ }).click();
  const pencil = table.getByRole('button', { name: 'Choose who the Alice track records' });
  await expect(pencil).toBeFocused();
  await page.waitForTimeout(300);
  await expect(pencil).toBeFocused();
});

test('a very long character name in the No track row stops before the row buttons', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/?mockVoiceFolders=1');
  await settlePage(page);
  await openEnginePanel(page);
  const row = page.getByRole('table', { name: /^Voices of / }).getByRole('row', { name: /No track/ });
  const tag = row.locator('[data-speaker-tag]');
  await expect(tag).toContainText('Alice');
  await tag.evaluate((element) => (element.firstElementChild!.textContent = 'Maximiliana Featherstonehaugh '.repeat(3)));
  await row.scrollIntoViewIfNeeded();
  const right = (await tag.boundingBox())!;
  const button = (await row.getByRole('button').first().boundingBox())!;
  expect(right.x + right.width).toBeLessThanOrEqual(button.x);
});
