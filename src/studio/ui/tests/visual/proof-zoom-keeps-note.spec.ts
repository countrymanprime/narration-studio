// Zoom on Proof's waveform is a look, not a choice: the selected note stays selected, with its pin in the window, at every step (#4683).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const selected = (page: Page) => page.locator('tr[aria-selected="true"]');
const zoom = (page: Page, name: 'Zoom in' | 'Zoom out') => page.getByRole('button', { name, exact: true });
/** The pressed mark on the waveform: the selected note's own pin, or the group of pins that holds it (#4799). */
const pressed = (page: Page) => page.locator('[data-pin][aria-pressed="true"], [data-cluster][aria-pressed="true"]');
/** A note with no time (—) has no pin to show. A group names the selected note it holds. */
const pinShown = async (page: Page, row: string) => {
  if (row.startsWith('—')) return;
  const time = row.split(/\s/)[0]!.replaceAll('.', '\\.');
  await expect(pressed(page)).toBeVisible();
  await expect(pressed(page)).toHaveAccessibleName(new RegExp(`(at ${time}$)|(${time} \\(selected\\))`));
};

async function zoomToTheEnd(page: Page, name: 'Zoom in' | 'Zoom out', press: (name: 'Zoom in' | 'Zoom out') => Promise<void>, row: string): Promise<void> {
  for (let step = 0; step < 8; step += 1) {
    if ((await zoom(page, name).getAttribute('aria-disabled')) === 'true') return;
    await press(name);
    expect(await selected(page).innerText()).toBe(row);
    await pinShown(page, row);
  }
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  for (const by of ['mouse', 'key'] as const) {
    test(`each note stays selected through every zoom step by ${by}, at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Proof');
      await expect(selected(page)).toBeAttached();
      const press = async (name: 'Zoom in' | 'Zoom out') => (by === 'mouse' ? zoom(page, name).click() : zoom(page, name).press('Enter'));
      const rows = page.locator('tbody tr[aria-selected]');
      expect(await rows.count()).toBeGreaterThan(1);
      // Counted at each turn: the list fills in as the chapter's checks are read.
      for (let index = 0; index < (await rows.count()); index += 1) {
        await rows.nth(index).click();
        const row = await selected(page).innerText();
        await pinShown(page, row);
        await zoomToTheEnd(page, 'Zoom in', press, row);
        await zoomToTheEnd(page, 'Zoom out', press, row);
      }
    });
  }
}

const panel = (page: Page) => page.locator('aside[aria-label="Note"]');
const edge = (page: Page, name: 'Window start' | 'Window end') => page.getByRole('slider', { name });

for (const [side, key, back] of [
  ['Window start', 'ArrowRight', 'ArrowLeft'],
  ['Window end', 'ArrowLeft', 'ArrowRight'],
] as const) {
  for (const by of ['key', 'mouse'] as const) {
    test(`${side} narrowed past the selected note by ${by} leaves it selected, and a decision marks it`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Proof');
      await expect(selected(page)).toBeAttached();
      const rows = page.locator('tbody tr[aria-selected]');
      // The note at 12.4 s from the start's side, the one at 31.9 s from the end's.
      const time = side === 'Window start' ? '00:00:12.400' : '00:00:31.900';
      await rows.filter({ hasText: time }).click();
      await expect(panel(page)).toContainText(time);
      const before = await edge(page, side).getAttribute('aria-valuenow');
      const steps = side === 'Window start' ? 3 : 6;
      if (by === 'key') {
        await edge(page, side).focus();
        for (let step = 0; step < steps; step += 1) await page.keyboard.press(key);
      } else {
        const handle = (await edge(page, side).boundingBox())!;
        const track = (await page.locator('[data-overview]').boundingBox())!;
        const to = Number(before) + (side === 'Window start' ? 20 : -35);
        const most = Number(await edge(page, 'Window end').getAttribute('aria-valuemax'));
        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
        await page.mouse.down();
        await page.mouse.move(track.x + (to / most) * track.width, handle.y + handle.height / 2, { steps: 4 });
        await page.mouse.up();
      }
      await expect(pressed(page)).toHaveCount(0);
      expect(await edge(page, side).getAttribute('aria-valuenow')).not.toBe(before);
      // The panel fills in as its takes are read, so what it shows is told by the note's time.
      await expect(panel(page)).toContainText(time);
      await page.locator('body').evaluate(() => (document.activeElement as HTMLElement).blur());
      await page.keyboard.press('p');
      await page.waitForTimeout(300);
      // It marks the note the panel showed: the whole list is brought back to read its row.
      await page.getByRole('button', { name: 'In view' }).click();
      await expect(rows.filter({ hasText: time })).toContainText(/pickup/i);
      await page.getByRole('button', { name: 'In view' }).click();
      if (by === 'key') {
        await edge(page, side).focus();
        for (let step = 0; step < steps; step += 1) await page.keyboard.press(back);
        await expect(page.locator('[data-pin], [data-cluster]')).not.toHaveCount(0);
      }
    });
  }
}
