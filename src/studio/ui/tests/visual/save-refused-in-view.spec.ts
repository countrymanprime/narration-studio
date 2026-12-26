// A failed Save & continue brings the field at fault into view, marked (#4634): a type name already taken, on a long Settings page.
import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { clickNav } from './drivers/shared';

test.use({ viewport: { width: 960, height: 640 } });

test('a refused new type is on screen, marked, with the reason said', async ({ page }) => {
  await page.goto('/settings#category-project');
  await settlePage(page);
  const box = page.getByRole('textbox', { name: 'New type' });
  await box.fill('Place');
  await box.evaluate((element) => {
    let scroller = element.parentElement;
    while (scroller && scroller.scrollHeight <= scroller.clientHeight) scroller = scroller.parentElement;
    (element as HTMLElement).blur();
    scroller?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  });
  await expect(box).not.toBeInViewport();
  await clickNav(page, 'Production');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Save & continue' }).click();
  await expect(page.getByText(/new type “.*Place.*” did not save: /).first()).toBeVisible();
  await expect(box).toBeInViewport();
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  await expect(box).toBeFocused();
});
