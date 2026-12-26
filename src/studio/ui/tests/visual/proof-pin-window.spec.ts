// The waveform and the selected note (#4763): a pin press never scrolls the page, and a button beside the times brings the window back to the note.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const back = (page: Page) => page.getByRole('button', { name: /^Show the selected note/ });
const windowLabel = (page: Page) => page.locator('[data-window-label]');
const pins = (page: Page) => page.locator('[data-pin], [data-cluster]');
/** How far the page has scrolled, whatever box of it scrolls. */
const scrolled = (page: Page) =>
  page.evaluate(() =>
    Math.round(
      [...document.querySelectorAll('main, main *')].reduce((sum, el) => (el.matches('[data-notes-scroll]') ? sum : sum + el.scrollTop), window.scrollY),
    ),
  );

async function openProof(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await page.locator('tbody tr[aria-selected]', { hasText: '00:00:12.400' }).click();
  await expect(pins(page).first()).toBeVisible();
}

for (const [width, height] of [
  [1100, 700],
  [960, 640],
] as const) {
  test(`${width}: a press on a pin leaves the waveform where it was`, async ({ page }) => {
    await openProof(page, width, height);
    // Wider, so the window holds several pins, and some stand together.
    for (let presses = 0; presses < 8; presses += 1) await page.getByRole('button', { name: 'Zoom out' }).click({ force: true });
    const count = await pins(page).count();
    expect(count).toBeGreaterThan(1);
    for (let index = count - 1; index >= 0; index -= 1) {
      const pin = pins(page).nth(index);
      await pin.scrollIntoViewIfNeeded();
      const before = await scrolled(page);
      const at = (await pin.boundingBox())!.y;
      // Its left edge: a neighbour's press area lies over its middle.
      await pin.click({ position: { x: 3, y: 12 } });
      await page.waitForTimeout(300);
      expect(await scrolled(page), `pin ${index}`).toBe(before);
      expect((await pins(page).nth(0).boundingBox())!.y).toBe(at);
    }
  });

  for (const [side, key, arrow] of [
    ['earlier', 'ArrowRight', '←'],
    ['later', 'ArrowLeft', '→'],
  ] as const) {
    test(`${width}: a window moved off a ${side} note has a button that brings it back`, async ({ page }) => {
      await openProof(page, width, height);
      // A later note has room before it for the window to move to.
      if (side === 'later') await page.locator('tbody tr[aria-selected]', { hasText: '00:00:31.900' }).click();
      for (let presses = 0; presses < 6; presses += 1) await page.getByRole('button', { name: 'Zoom in' }).click({ force: true });
      await expect(back(page)).toHaveCount(0);
      const length = async () => {
        const [from, to] = (await windowLabel(page).textContent())!.split('–').map((t) => t.split(':').reduce((sum, part) => sum * 60 + Number(part), 0));
        return Math.round(to! - from!);
      };
      // Away from the note without choosing another. Earlier: on to a part with no timed notes. Later: every other note is before it, and
      // moving onto one selects it, unless text not sent holds the note (#4761).
      if (side === 'later') await page.locator('aside[aria-label="Note"]').getByRole('textbox', { name: 'Add a note' }).fill('half a thought');
      const slider = page.getByRole('slider', { name: 'Window', exact: true });
      await slider.focus();
      for (let presses = 0; presses < 60 && (await back(page).count()) === 0; presses += 1) await page.keyboard.press(key);
      await expect(back(page)).toHaveAccessibleName(new RegExp(`${side}, \\d\\d:\\d\\d:\\d\\d\\.\\d{3}$`));
      await expect(back(page)).toContainText(arrow);
      const was = await length();
      const before = await scrolled(page);
      await back(page).press('Enter');
      await expect(back(page)).toHaveCount(0);
      expect(await scrolled(page)).toBe(before);
      expect(await length()).toBe(was);
      await expect(page.locator('[data-pin][aria-pressed="true"], [data-cluster]').first()).toBeFocused();
    });
  }
}
