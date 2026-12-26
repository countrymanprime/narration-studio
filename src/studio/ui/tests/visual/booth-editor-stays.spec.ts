// A popup over the Booth's text: the side panel's drawer never leaves the keyboard behind itself (#4741), and a bookmark's editor stays where it
// opened while the text moves under a take (#4742).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

const toggle = (page: Page) => page.getByRole('button', { name: 'Toggle the side panel' });
const panel = (page: Page) => page.locator('#booth-side');
const editor = (page: Page) => page.getByRole('dialog', { name: 'Edit bookmark' });
const flag = (page: Page) => page.locator('[data-booth-text] [data-bm]');
const stop = (page: Page) => page.getByRole('button', { name: /^Stop/ });
const focusedTag = (page: Page) => page.evaluate(() => document.activeElement?.tagName);

async function openBooth(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
}

/** A bookmark on the word being read, its editor open with a label typed. */
async function typeInEditor(page: Page): Promise<void> {
  await page.keyboard.press('b');
  await flag(page).click();
  await editor(page).getByRole('textbox', { name: 'Label' }).fill('Typed');
}

for (const [width, height] of [
  [960, 640],
  [1100, 700],
  [1440, 900],
] as const) {
  test(`${width}: the panel's button over an open editor saves it and keeps the keyboard`, async ({ page }) => {
    await openBooth(page, width, height);
    // Beside the text the panel starts open: closed first, so the press below opens it.
    if (width > 1280) await toggle(page).click();
    await expect(panel(page)).toBeHidden();
    await typeInEditor(page);
    await toggle(page).click();
    await expect(panel(page)).toBeVisible();
    await expect(editor(page)).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();
    await expect(flag(page)).toHaveAccessibleName(/Typed/);
    await toggle(page).click();
    await expect(panel(page)).toBeHidden();
    await page.locator('main').focus();
    await page.keyboard.press('Space');
    await expect(stop(page)).toBeVisible();
  });
}

test('the panel’s button over an open speaker list keeps the keyboard', async ({ page }) => {
  await openBooth(page, 960, 640);
  const chip = page.locator('[data-speaker-chip]').first();
  await page.locator('[data-booth-text]').hover();
  // Looks back to the label with the wheel.
  for (let turns = 0; turns < 200; turns += 1) {
    const y = (await chip.boundingBox())!.y;
    if (y > 150 && y < 400) break;
    await page.mouse.wheel(0, y < 150 ? -200 : 200);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(600);
  await chip.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await toggle(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(toggle(page)).toBeFocused();
});

test('the panel’s button over the text’s right-click menu keeps the keyboard', async ({ page }) => {
  await openBooth(page, 960, 640);
  const button = (await toggle(page).boundingBox())!;
  const press = () => page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  await page.locator('[data-current]').click({ button: 'right' });
  await expect(page.getByRole('menu')).toBeVisible();
  // The first press outside an open menu may only close it; the next one is the button's.
  await press();
  await expect(page.getByRole('menu')).toHaveCount(0);
  if (await panel(page).isHidden()) await press();
  await expect(panel(page)).toBeVisible();
  await expect(toggle(page)).toBeFocused();
});

/** Whether the two boxes share any ground. */
const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('960: in a running take the editor stays where it opened, and closing it after its flag has gone leaves the keyboard on the page', async ({ page }) => {
  // The take has to run until ten lines of text have passed.
  test.setTimeout(90_000);
  await openBooth(page, 960, 640);
  await page.keyboard.press('Enter');
  await expect(stop(page)).toBeVisible();
  await typeInEditor(page);
  const at = (await editor(page).boundingBox())!;
  // The voice moves the text on until the flag has left the window.
  await expect.poll(async () => (await flag(page).boundingBox())!.y, { timeout: 60_000 }).toBeLessThan(0);
  expect(await editor(page).boundingBox()).toEqual(at);
  // Below the bar that holds the panel's button, and clear of Stop in the footer.
  const bar = (await toggle(page).boundingBox())!;
  expect(at.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(overlap(at, (await stop(page).boundingBox())!)).toBe(false);
  await expect(editor(page).getByRole('textbox', { name: 'Label' })).toHaveValue('Typed');
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(() => focusedTag(page)).toBe('MAIN');
  await expect(flag(page)).toHaveAccessibleName(/Typed/);
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /^Record$/ })).toBeVisible();
});
