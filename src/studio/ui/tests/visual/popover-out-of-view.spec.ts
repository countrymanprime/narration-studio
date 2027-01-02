// A popover that keeps itself in the window and opens from a row in a list closes once its control is wholly out of view (#3903): left open, the
// colour swatches stood over other rows with nothing saying which type they belonged to, and a pick still applied.
import { expect, test, type Page } from '@playwright/test';
import { openSettings, showSettingsRow } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1300, height: 900 } });

const swatches = (page: Page) => page.getByRole('radiogroup', { name: 'Colour for Place' });
const box = (page: Page) => page.getByRole('button', { name: /^Colour for Place: / });

async function openSwatches(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await openSettings(page, 'Project');
  await showSettingsRow(page, 'project.types');
  await box(page).click();
  await expect(swatches(page)).toBeVisible();
}

test('the colour swatches close when a resize takes their box out of the window', async ({ page }) => {
  await openSwatches(page);
  await page.setViewportSize({ width: 360, height: 500 });
  await expect(swatches(page)).toBeHidden();
});

test('the colour swatches close when a scroll takes their box out of view, and the page stays where it was scrolled to', async ({ page }) => {
  await openSwatches(page);
  await page.mouse.move(700, 800);
  await page.mouse.wheel(0, 4000);
  await expect(swatches(page)).toBeHidden();
  // The keyboard goes back to the colour box, and the page is not scrolled back to it.
  await expect(box(page)).toBeFocused();
  await expect(box(page)).not.toBeInViewport();
});

test('a small scroll that leaves the box in view keeps the swatches open', async ({ page }) => {
  await openSwatches(page);
  await page.mouse.move(700, 800);
  await page.mouse.wheel(0, 20);
  await expect(box(page)).toBeInViewport();
  await expect(swatches(page)).toBeVisible();
});
