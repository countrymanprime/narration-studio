// A focused slider keeps only the keys it uses; every other plain key is the page's (#4762).
import { expect, test, type Page } from '@playwright/test';
import { editingDrivers } from './drivers/editing';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const windowLabel = (page: Page) => page.locator('[data-window-label]');
const sliders = ['Window', 'Window start', 'Window end'] as const;

async function proof(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await page.locator('tbody tr[aria-selected]', { hasText: '00:00:12.400' }).click();
  for (let presses = 0; presses < 2; presses += 1) await page.getByRole('button', { name: 'Zoom out' }).click({ force: true });
}

for (const name of sliders) {
  test(`Proof: P decides and Space hears from the ${name} handle`, async ({ page }) => {
    await proof(page);
    await page.getByRole('slider', { name, exact: true }).focus();
    await page.keyboard.press('p');
    // The decision moves on to the next note, so the row is read by its time.
    await expect(page.locator('tbody tr', { hasText: '00:00:12.400' })).toContainText('Needs pickup');
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^(Stop|Pause)/ }).first()).toBeVisible();
  });

  test(`Proof: the ${name} handle keeps the arrows, Home, End and the Page keys, and the page does not scroll`, async ({ page }) => {
    await proof(page);
    const slider = page.getByRole('slider', { name, exact: true });
    await slider.focus();
    // From the top: at its end, a page made shorter by the next note (no takes to draw) is moved up by the browser.
    await slider.evaluate((el) => {
      for (let box = el.parentElement; box; box = box.parentElement) box.scrollTop = 0;
    });
    const scrolled = () => page.evaluate(() => [...document.querySelectorAll('main, main *')].reduce((sum, el) => sum + el.scrollTop, window.scrollY));
    const before = await scrolled();
    const now = () => slider.getAttribute('aria-valuenow');
    for (const key of ['End', 'Home', 'PageUp', 'ArrowRight', 'Shift+ArrowRight', 'PageDown', 'ArrowLeft', 'ArrowUp', 'ArrowDown'])
      await page.keyboard.press(key);
    await page.keyboard.press('Home');
    expect(Number(await now())).toBe(Number(await slider.getAttribute('aria-valuemin')));
    await page.keyboard.press('End');
    expect(Number(await now())).toBe(Number(await slider.getAttribute('aria-valuemax')));
    await expect(windowLabel(page)).toBeVisible();
    expect(await scrolled()).toBe(before);
    await expect(page.locator('tbody tr[aria-selected="true"]')).toHaveCount(1);
  });
}

// Space is left out: in the Booth it is the take key, which wins over an open popover (#4175).
test('a letter on a slider in an open popover never reaches the page behind', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await page.getByRole('button', { name: 'Text settings' }).click();
  const size = page.getByRole('slider', { name: /size/i }).first();
  await size.focus();
  await page.keyboard.press('b');
  await expect(page.locator('[data-booth-text] [data-bm]')).toHaveCount(0);
});

for (const name of ['Start of range', 'End of range']) {
  test(`Editing: a letter and Space on the ${name} handle are the page’s`, async ({ page }) => {
    // Wide enough for the timeline to stand under the script.
    await page.setViewportSize({ width: 1440, height: 900 });
    await editingDrivers.range!(page);
    const handle = page.getByRole('slider', { name });
    const timeline = page.locator('#timeline');
    await handle.focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^(Stop|Pause)/ }).first()).toBeVisible();
    await handle.focus();
    // S shows or hides the timeline, from a handle too.
    await page.keyboard.press('s');
    await expect(timeline).toBeVisible();
  });
}

for (const name of ['Start of range', 'End of range']) {
  test(`Editing: the ${name} handle answers the arrows, Home, End and the Page keys`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await editingDrivers.range!(page);
    const handle = page.getByRole('slider', { name });
    await handle.focus();
    const now = async () => Number(await handle.getAttribute('aria-valuenow'));
    await page.keyboard.press('Home');
    // The value is said to the thousandth of a second; the limit is not rounded.
    await expect.poll(now).toBeCloseTo(Number(await handle.getAttribute('aria-valuemin')), 2);
    for (const key of ['ArrowUp', 'PageUp', 'ArrowRight']) {
      const before = await now();
      await page.keyboard.press(key);
      await expect.poll(now, key).toBeGreaterThan(before);
    }
    await page.keyboard.press('End');
    await expect.poll(now).toBeCloseTo(Number(await handle.getAttribute('aria-valuemax')), 2);
    for (const key of ['ArrowDown', 'PageDown', 'ArrowLeft']) {
      const before = await now();
      await page.keyboard.press(key);
      await expect.poll(now, key).toBeLessThan(before);
    }
  });
}
