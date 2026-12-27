import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4395: with the keyboard on a row's button, Down scrolled the page, and a Remove scrolled out of sight could still be pressed. A checked line's
// removal has no Undo. Only a browser lays the list out, so only here is a button out of sight.
for (const size of [
  { width: 1440, height: 420 },
  { width: 960, height: 420 },
]) {
  const at = `${size.width}x${size.height}`;

  test(`Pickups / the line keys move from a row's button, and a Remove out of sight is shown before it is pressed (${at})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/pickups');
    await settlePage(page);
    const rows = page.locator('tr[data-pk]');
    const count = await rows.count();
    await rows
      .first()
      .getByRole('button', { name: /^Mark recorded/ })
      .focus();
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toBeFocused();

    const remove = rows.first().getByRole('button', { name: /^Remove from pickups/ });
    await remove.focus();
    await page.mouse.move(size.width / 2, size.height / 2);
    await page.mouse.wheel(0, 4000);
    await expect(remove).not.toBeInViewport();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(90);
    await page.keyboard.press('Enter');
    await expect(rows.first()).toBeInViewport({ ratio: 0.9 });
    await expect(rows).toHaveCount(count);
    // Past the double-press window (`ECHO_WINDOW_MS`, 500 ms).
    await page.waitForTimeout(600);
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(count - 1);
  });

  // The title and headings stay stuck over the rows scrolled past them, where the card is wide enough for headings.
  if (size.width < 1440) continue;
  test(`Pickups / a Remove under the stuck headings is shown first (${at})`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: 500 });
    // Thirty lines, so there is room to scroll the first one under the headings.
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown> & { __NARRATION_MOCK_BASE__?: { pickupsList: () => Promise<{ pickups: object[] }> } };
      w.__NARRATION_MOCK_OVERRIDES__ = {
        pickupsRemove: async () => {
          w.removes = ((w.removes as number | undefined) ?? 0) + 1;
          return (w.__NARRATION_MOCK_OVERRIDES__ as { pickupsList: () => Promise<unknown> }).pickupsList();
        },
        pickupsList: async () => {
          const list = await w.__NARRATION_MOCK_BASE__!.pickupsList();
          return { ...list, pickups: Array.from({ length: 30 }, (_, i) => ({ ...list.pickups[0], id: `you:many-${i}`, time: i, done: false })) };
        },
      };
    });
    await page.goto('/pickups');
    await settlePage(page);
    const rows = page.locator('tr[data-pk]');
    const removes = () => page.evaluate(() => (window as unknown as { removes?: number }).removes ?? 0);
    const remove = rows.first().getByRole('button', { name: /^Remove from pickups/ });
    const heading = page.getByRole('columnheader', { name: 'Time' });
    /** Scrolls the page until the first line's Remove is half under the column headings. */
    const underHeadings = async () => {
      const by = (await remove.boundingBox())!.y + 18 - ((await heading.boundingBox())!.y + (await heading.boundingBox())!.height);
      await remove.evaluate((element, by) => {
        let area = element.parentElement!;
        while (area.parentElement && !/(auto|scroll)/.test(getComputedStyle(area).overflowY)) area = area.parentElement;
        area.scrollTop += by;
      }, by);
    };

    await remove.focus();
    await underHeadings();
    const before = (await remove.boundingBox())!.y;
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await remove.boundingBox())!.y).toBeGreaterThan(before);
    expect(await removes()).toBe(0);

    await expect(page.locator('[data-overlay-announcer]')).toContainText('is in view now');
    // In sight now, the same key removes: the guard did not just swallow Remove.
    await page.waitForTimeout(600);
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect.poll(removes).toBe(1);
  });
}
