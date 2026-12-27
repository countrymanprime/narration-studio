// #4898: a test that pressed Space the moment the Booth was drawn was ignored as the click-through of the nav's click (#4268), about half the time on a page
// clock at 70%. `goToPage` now returns after that window; this holds it to that.
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { slowPageClock } from './helpers/startGuard';

test.use({ viewport: { width: 1440, height: 900 } });

test('Space as soon as the Booth has been gone to starts a take, on a slowed page clock too', async ({ page }) => {
  await slowPageClock(page);
  await page.goto('/');
  await settlePage(page);
  // There and back once first: it is the return to a Booth already drawn that is quick enough to be caught.
  await goToPage(page, 'Booth');
  await page.keyboard.press('Escape');
  await page.getByRole('heading', { level: 1, name: 'Script' }).waitFor();
  await page.evaluate(() =>
    window.addEventListener('click', () => ((window as unknown as { __clicked: number }).__clicked = Date.now()), { capture: true, once: true }),
  );
  await goToPage(page, 'Booth');
  // Past the 80 ms the app counts as the click's own gesture, with room to spare.
  expect(await page.evaluate(() => Date.now() - (window as unknown as { __clicked: number }).__clicked)).toBeGreaterThan(100);
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 8000 });
});
