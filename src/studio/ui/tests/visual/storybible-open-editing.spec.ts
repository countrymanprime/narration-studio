// "Open Editing" on an entry with no voice sample goes to a chapter the character is in, not wherever Editing was left (#4144).
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test('Open Editing opens the first chapter the character appears in', async ({ page }) => {
  await page.goto('/?mockVoiceSamples=bible');
  await settlePage(page);
  await goToPage(page, 'Story Bible');
  await page.getByRole('row').filter({ hasText: 'Caterpillar' }).first().click();
  const appears = page.getByRole('button', { name: /^Go to / }).first();
  const chapter = (await appears.getAttribute('aria-label'))!.replace(/^Go to /, '');
  await page.getByRole('button', { name: 'Open Editing' }).click();
  await expect(page).toHaveURL(/#\/editing|\/editing/);
  expect(chapter).not.toContain('Chapter 1:');
  await expect(page.getByRole('main')).toContainText(chapter.split(': ').at(-1)!);
  await page.screenshot({ path: test.info().outputPath('editing.png') });
});
