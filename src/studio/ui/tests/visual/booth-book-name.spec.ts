// The book's name in the Booth bar (#4099) sits after the chapter controls: starting a take takes room from the name, never moves a control.
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { boothChapterReady } from './helpers/viewTop';
import { pastStartGuard } from './helpers/startGuard';

test('Previous chapter does not move when a take starts, at 960 wide with a book name', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(page.locator('[data-booth-side-keep] [title]').filter({ hasText: 'Project:' })).toBeVisible();
  const previous = page.getByRole('button', { name: 'Previous chapter' });
  const idle = await previous.boundingBox();
  await pastStartGuard(page);
  await page.keyboard.press('Space');
  await expect(page.getByText('REC', { exact: true })).toBeVisible();
  expect((await previous.boundingBox())?.x).toBe(idle?.x);
});
