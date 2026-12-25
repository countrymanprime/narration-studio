// The second click of a double click on the control that raised a question lands on whatever of it opened under the pointer (#4027). The browser counts it
// (`detail` 2), which a jsdom test only imitates, so the real thing is pressed here: the nav item raises "Unsaved changes", and a second click of the same
// count is made where "Discard & continue" opened.
import { expect, test } from '@playwright/test';
import { clickNav, confirmDialog, openSettings } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1440, height: 900 } });

test('the second click of the count that raised a question presses none of its buttons', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await openSettings(page, 'Project');
  await page.getByRole('button', { name: /^Edit credits/ }).click();
  const body = page.getByRole('textbox', { name: 'Body' });
  await expect(body).not.toHaveValue('');
  await body.fill('Typed but not saved.');
  await clickNav(page, 'Production');
  const question = confirmDialog(page, 'Unsaved changes');
  const discard = question.getByRole('button', { name: 'Discard & continue' });
  await discard.hover();
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await expect(question).toBeVisible();
  // A click of its own answers it.
  await discard.click();
  await expect(question).toBeHidden();
});
