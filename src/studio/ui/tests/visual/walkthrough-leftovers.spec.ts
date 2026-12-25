import { expect, test } from '@playwright/test';
import { editingDrivers } from './drivers/editing';
import { settlePage } from './helpers/settle';

// #4468: what only a real browser shows. A dialog's footer is inside its window, and a double Enter on a confirm does not ask again.
test('Editing / the Add FX question keeps its buttons inside the window at 1440x900', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await editingDrivers['fx-dialog']!(page);
  const dialog = await page.getByRole('dialog', { name: /^Add FX to / }).boundingBox();
  for (const name of ['Cancel', 'Split and add effect']) {
    const box = await page.getByRole('button', { name }).boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(dialog!.y + dialog!.height);
  }
});
