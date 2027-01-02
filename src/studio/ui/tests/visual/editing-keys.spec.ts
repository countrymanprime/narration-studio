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

async function open(page: Page, { selected }: { selected: boolean }): Promise<void> {
  await page.goto('/?mockChapterLink=confirmed');
  await settlePage(page);
  await goToPage(page, 'Editing');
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

/** The app's 150 % zoom of the smallest window is a page this size (a browser's zoom is not the test browser's to press). */
const ZOOMED = { width: 640, height: 427 };

test('at 150 % zoom no label lies on a button of the bar', async ({ page }) => {
  await page.setViewportSize(ZOOMED);
  for (const selected of [false, true]) {
    await open(page, { selected });
    await expect(page.locator('[data-keys-layer] [data-key-label="hint-help.shortcuts"]')).toBeVisible();
    expect(await onButtons(page)).toBe(0);
  }
});

test('a shown key does what its label says with Alt held, both ways of "Select words"', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { selected: false });
  await page.keyboard.press('Escape');
  const picked = () => page.locator('[data-bar-summary] b').textContent();
  await page.keyboard.down('Alt');
  await expect(page.locator('[data-keys-layer]')).toBeVisible();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(picked).toBe('2 words');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(picked).toBe('1 word');
  await page.keyboard.up('Alt');
});

// The labels and the keys under them arrive together: a key pressed the moment a label shows was read with its Alt, and did nothing.
test('a shown key pressed the instant the labels appear does what they say', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { selected: false });
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-keys-layer]')).toHaveCount(0);
  // Pressed from inside the page, before anything else can run after the labels are drawn.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[data-keys-layer]')) return;
      observer.disconnect();
      const press = { key: 'ArrowRight', code: 'ArrowRight', altKey: true, shiftKey: true, bubbles: true, cancelable: true };
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', press));
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await page.keyboard.down('Alt');
  await expect.poll(() => page.locator('[data-bar-summary] b').textContent()).toBe('2 words');
  await page.keyboard.up('Alt');
});

test("the takes' keys stand by the line's takes button only while it is in view", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { selected: false });
  const row = page.locator('[data-keys-beside]');
  await expect(row).toBeVisible();
  await page.locator('[data-script]').evaluate((script) => script.scrollTo({ top: script.scrollHeight }));
  await expect(row).toBeHidden();
});

test('a press of Keys leaves the keyboard where it was', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { selected: false });
  await page.keyboard.press('Escape');
  await page.locator('[data-script]').focus();
  await page.getByRole('button', { name: 'Keys', exact: true }).click();
  await expect(page.locator('[data-script]')).toBeFocused();
});

test('at 960 wide the chapter keys cover no button of the header, and with the drawer over the script Keys is off', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await open(page, { selected: false });
  const covered = await page.evaluate(() => {
    const chip = document.querySelector('[data-keys-span] [data-key-label]')!.getBoundingClientRect();
    return [...document.querySelectorAll('header button')]
      .map((button) => button.getBoundingClientRect())
      .filter((b) => chip.right > b.left && chip.left < b.right && chip.bottom > b.top && chip.top < b.bottom).length;
  });
  expect(covered).toBe(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+C');
  await expect(page.getByRole('button', { name: 'Keys', exact: true })).toHaveAttribute('aria-disabled', 'true');
  // Nor does a held Alt draw them over the drawer.
  await page.keyboard.down('Alt');
  await page.waitForTimeout(700);
  await expect(page.locator('[data-keys-layer]')).toHaveCount(0);
  await page.keyboard.up('Alt');
});

test('with words picked at the top of the text, where the toolbar has no room over it, the five keys are on the bar', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await open(page, { selected: true });
  await page.keyboard.press('Escape');
  await page.locator('[data-script] [data-cursor]').evaluate((word) => word.scrollIntoView({ block: 'start' }));
  await page.getByRole('button', { name: 'Keys', exact: true }).click();
  for (const word of ACTIONS)
    await expect.poll(async () => (await chips(page)).filter((chip) => chip.word === word && chip.onBar).length, { message: word }).toBe(1);
});

test('with the cursor on the lowest line in view the five keys are still on the bottom bar', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await open(page, { selected: false });
  await page.keyboard.press('Escape');
  await page.locator('[data-script] [data-cursor]').evaluate((word) => word.scrollIntoView({ block: 'end' }));
  await page.getByRole('button', { name: 'Keys', exact: true }).click();
  for (const word of ACTIONS)
    await expect.poll(async () => (await chips(page)).filter((chip) => chip.word === word && chip.onBar).length, { message: word }).toBe(1);
});

test('at 150 % zoom every label keeps its words inside its box', async ({ page }) => {
  await page.setViewportSize(ZOOMED);
  await open(page, { selected: false });
  const spilling = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-keys-layer] [data-key-label]')]
      .filter((label) => getComputedStyle(label).visibility !== 'hidden')
      .filter((label) => label.scrollHeight > label.clientHeight + 1 || label.scrollWidth > label.clientWidth + 1)
      .map((label) => label.textContent),
  );
  expect(spilling).toEqual([]);
});
