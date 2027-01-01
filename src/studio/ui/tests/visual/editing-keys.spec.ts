// #5144: Editing's keys where they act. The selection's keys are on the black toolbar, and without it on the bottom bar, all of them; nothing of
// the layer lies on a button of the bar.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const ACTIONS = ['Play', 'Add FX', 'Mute', 'Voice', 'Delete'];
const SIZES = [
  { width: 960, height: 640 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
];

async function open(page: Page, { selected, zoom = 0 }: { selected: boolean; zoom?: number }): Promise<void> {
  await page.goto('/?mockChapterLink=confirmed');
  await settlePage(page);
  await goToPage(page, 'Editing');
  for (let step = 0; step < zoom; step += 1) await page.keyboard.press('Control+Equal');
  await page.locator('[data-script] [data-k][data-kind="w"]').nth(60).click();
  if (selected) await page.keyboard.press('Shift+ArrowRight');
  await page.getByRole('button', { name: 'Keys', exact: true }).click();
  await expect(page.locator('[data-keys-layer]')).toBeVisible();
}

/** The words of the chips drawn, and where each stands: over the black toolbar or over the bottom bar. */
const chips = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector('[aria-label="Playback and selection"]')!.getBoundingClientRect();
    return [...document.querySelectorAll('[data-keys-group]')]
      .filter((chip) => getComputedStyle(chip).visibility !== 'hidden')
      .map((chip) => {
        const line = chip.querySelector('[data-keys-pointer]')!.getBoundingClientRect();
        return { word: chip.querySelector('[data-key-label]')!.lastElementChild!.textContent!, onBar: line.bottom >= bar.top };
      });
  });

/** How many labels lie on a button of the bottom bar. */
const onButtons = (page: Page) =>
  page.evaluate(() => {
    const buttons = [...document.querySelectorAll('[aria-label="Playback and selection"] button')].map((button) => button.getBoundingClientRect());
    return [...document.querySelectorAll('[data-keys-layer] [data-key-label]')]
      .filter((label) => getComputedStyle(label).visibility !== 'hidden')
      .map((label) => label.getBoundingClientRect())
      .filter((a) => buttons.some((b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom)).length;
  });

for (const size of SIZES) {
  test.describe(`${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    test('with only a cursor the five keys are all on the bottom bar', async ({ page }) => {
      await open(page, { selected: false });
      for (const word of ACTIONS)
        await expect.poll(async () => (await chips(page)).filter((chip) => chip.word === word && chip.onBar).length, { message: word }).toBe(1);
      expect(await onButtons(page)).toBe(0);
    });

    test('with words picked the five keys are all on the black toolbar', async ({ page }) => {
      await open(page, { selected: true });
      for (const word of ACTIONS)
        await expect.poll(async () => (await chips(page)).filter((chip) => chip.word === word && !chip.onBar).length, { message: word }).toBe(1);
      expect(await onButtons(page)).toBe(0);
    });
  });
}

test('at 150 % text no label lies on a button of the bar', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  for (const selected of [false, true]) {
    await open(page, { selected, zoom: 5 });
    await expect(page.locator('[data-keys-layer] [data-key-label="hint-help.shortcuts"]')).toBeVisible();
    expect(await onButtons(page)).toBe(0);
  }
});
