// Speaker labels by keyboard. Tab visits only what can be read where the text stands and never moves it (#4665), and a focused label names the key that
// presses it (#4666). A label the reading has since left is shown before its list opens (#3970).
import { expect, test, type Page } from '@playwright/test';
import { boothDrivers } from './drivers/booth';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

const onScreen = (page: Page, selector: string) =>
  page.evaluate((css) => {
    const box = document.querySelector(css)?.getBoundingClientRect();
    if (!box) return null;
    return box.top >= 0 && box.bottom <= window.innerHeight && box.left >= 0 && box.right <= window.innerWidth;
  }, selector);

const wordInBox = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector('[data-booth-text]')?.getBoundingClientRect();
    const word = document.querySelector('[data-current]')?.getBoundingClientRect();
    return !!box && !!word && word.top >= box.top && word.bottom <= box.bottom;
  });

const chips = '[data-speaker-chip]';
const tops = (page: Page) => page.evaluate(() => Math.round(document.querySelector('[data-current]')!.getBoundingClientRect().top));
const focusedInText = (page: Page) =>
  page.evaluate(() => {
    const focused = document.activeElement as HTMLElement;
    const area = document.querySelector('[data-booth-text]')!.getBoundingClientRect();
    const at = focused.getBoundingClientRect();
    if (!focused.closest('[data-booth-text]')) return 'outside';
    return at.top >= area.top + 90 && at.bottom <= area.bottom - 90 ? 'readable' : 'hidden';
  });

async function openBooth(page: Page, size = { width: 960, height: 640 }) {
  await page.setViewportSize(size);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect.poll(() => wordInBox(page)).toBe(true);
}

// Where the reading stands at the end of the chapter, every label above is out of sight: Tab goes past the text and leaves it where it is (#4665).
for (const key of ['Tab', 'Shift+Tab'] as const) {
  test(`${key} through the page stops only on labels in sight and never moves the text`, async ({ page }) => {
    await openBooth(page);
    await page.keyboard.press('Control+End');
    await page.waitForTimeout(800);
    const before = await tops(page);
    let chipsSeen = 0;
    for (let presses = 0; presses < 40; presses += 1) {
      await page.keyboard.press(key);
      expect(await focusedInText(page), `press ${presses + 1}`).not.toBe('hidden');
      if (await page.evaluate(() => document.activeElement?.hasAttribute('data-speaker-chip'))) chipsSeen += 1;
    }
    await page.waitForTimeout(500);
    expect(await tops(page), `${chipsSeen} labels stopped on`).toBe(before);
  });
}

/** Looks back to the first label with the wheel, which leaves the reading place where it is. */
async function readToChip(page: Page) {
  const place = () =>
    page.evaluate((css) => {
      const area = document.querySelector('[data-booth-text]')!.getBoundingClientRect();
      const at = document.querySelector(css)!.getBoundingClientRect();
      return at.bottom < area.top + 90 ? 'above' : at.top > area.bottom - 90 ? 'below' : 'in';
    }, chips);
  await page.locator('[data-booth-text]').hover();
  for (let turns = 0; turns < 200; turns += 1) {
    const where = await place();
    if (where === 'in') break;
    await page.mouse.wheel(0, where === 'above' ? -200 : 200);
    await page.waitForTimeout(30);
  }
  await page.mouse.move(0, 0);
  await page.waitForTimeout(600);
  expect(await place()).toBe('in');
}

async function tabTo(page: Page, attribute: string) {
  for (let presses = 0; presses < 40; presses += 1) {
    await page.keyboard.press('Tab');
    if (await page.evaluate((name) => document.activeElement?.hasAttribute(name), attribute)) return;
  }
  throw new Error(`no control with ${attribute} was reached`);
}

async function tabToChip(page: Page) {
  for (let presses = 0; presses < 40; presses += 1) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.activeElement?.hasAttribute('data-speaker-chip'))) return;
  }
  throw new Error('no label in sight was reached');
}

test('a label in sight takes Tab, says its key in a hint, and Enter stays the take key', async ({ page }) => {
  await openBooth(page, { width: 1440, height: 900 });
  await readToChip(page);
  const before = await tops(page);
  await tabToChip(page);
  const chip = page.locator(`${chips}:focus`);
  await expect(chip).toHaveAttribute('aria-keyshortcuts', 'Shift+Enter');
  const hint = page.getByRole('tooltip', { name: 'Change speaker (Shift+Enter)' });
  await expect(hint).toBeVisible();
  const [hintBox, chipBox] = [await hint.boundingBox(), await chip.boundingBox()];
  expect(hintBox!.y + hintBox!.height).toBeLessThanOrEqual(chipBox!.y);
  expect(await tops(page)).toBe(before);
  await page.keyboard.press('Shift+Enter');
  const list = page.getByRole('dialog', { name: 'Speaker' });
  await expect(list).toBeVisible();
  await expect(hint).toBeHidden();
  await expect.poll(() => onScreen(page, '[data-popover-popup]'), { timeout: 3_000 }).toBe(true);
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(page.locator(`${chips}:focus`)).toHaveCount(1);
  expect(await tops(page)).toBe(before);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Stop/ })).toBeVisible();
  await expect(page.getByRole('tooltip', { name: /Change speaker/ })).toBeHidden();
});

test('the mouse resting on a label shows no hint', async ({ page }) => {
  await openBooth(page, { width: 1440, height: 900 });
  await readToChip(page);
  await page.locator(chips).first().hover();
  await page.waitForTimeout(1_500);
  await expect(page.getByRole('tooltip', { name: /Change speaker/ })).toHaveCount(0);
});

const currentTop = (page: Page) => page.evaluate(() => Math.round(document.querySelector('[data-current]')!.getBoundingClientRect().top));

/** Whether the focused or open label is clear of both fades. */
const readableChip = (page: Page) =>
  page.evaluate((css) => {
    const area = document.querySelector('[data-booth-text]')!.getBoundingClientRect();
    const at = document.querySelector(css)!.getBoundingClientRect();
    return at.top >= area.top + 90 && at.bottom <= area.bottom - 90;
  }, chips);

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test(`pressing a focused label the reading has left shows it where it can be read, then opens its list, at ${size.width}x${size.height}`, async ({
    page,
  }) => {
    await openBooth(page, size);
    await readToChip(page);
    await tabToChip(page);
    // The view goes back towards the reading place, from under the focused label.
    await page.locator('[data-booth-text]').hover();
    await page.mouse.wheel(0, 20_000);
    await page.mouse.move(0, 0);
    await expect.poll(() => focusedInText(page)).toBe('hidden');
    await page.waitForTimeout(600);
    const before = await currentTop(page);
    await page.keyboard.press('Shift+Enter');
    const list = page.getByRole('dialog', { name: 'Speaker' });
    await expect(list).toBeVisible();
    await expect.poll(() => readableChip(page), { timeout: 3_000 }).toBe(true);
    await expect.poll(() => onScreen(page, '[data-popover-popup]'), { timeout: 3_000 }).toBe(true);
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    // Closing what the press opened puts the text back where it was, with the focus still on the label and no hint over the header (#4665).
    await expect.poll(() => currentTop(page)).toBe(before);
    await expect(page.locator(`${chips}:focus`)).toHaveCount(1);
    await expect(page.getByRole('tooltip', { name: /Change speaker/ })).toBeHidden();
  });
}

// A take brings the word being read back into the text box, however the view was moved away from it (#4264).
for (const [how, away] of [
  [
    'the wheel',
    async (page: Page) => {
      await page.locator('[data-booth-text]').hover();
      await page.mouse.wheel(0, 2_000);
    },
  ],
] as const) {
  test(`Record brings the word being read back after ${how} took the view away`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 600 });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    await expect.poll(() => wordInBox(page)).toBe(true);
    await away(page);
    await expect.poll(() => wordInBox(page)).toBe(false);
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect.poll(() => wordInBox(page), { timeout: 5_000 }).toBe(true);
    // And it stays there while the take runs.
    await page.waitForTimeout(1_500);
    expect(await wordInBox(page)).toBe(true);
  });
}

test('a bookmark flag reached by Tab names the key that opens it', async ({ page }) => {
  await openBooth(page, { width: 1440, height: 900 });
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Bookmark here' }).click();
  const flag = page.locator('[data-booth-text] [data-bm]').first();
  await expect(flag).toBeVisible();
  for (let presses = 0; presses < 60; presses += 1) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.activeElement?.hasAttribute('data-bm'))) break;
  }
  await expect(page.locator('[data-bm]:focus')).toHaveAttribute('aria-keyshortcuts', 'Shift+Enter');
  await expect(page.getByRole('tooltip', { name: /\(Shift\+Enter\)$/ })).toBeVisible();
  await page.keyboard.press('Shift+Enter');
  await expect(page.getByRole('dialog', { name: /bookmark/i })).toBeVisible();
});

test('the flag hint names the key for the keyboard only', async ({ page }) => {
  await openBooth(page);
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Bookmark here' }).click();
  await page.locator('[data-booth-text] [data-bm]').first().hover();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await expect(page.getByRole('tooltip')).not.toContainText('Shift+Enter');
});

test('Tab passes by a flag behind the side panel', async ({ page }) => {
  await openBooth(page);
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Bookmark here' }).click();
  await page.getByRole('button', { name: 'Side panel' }).click();
  await expect(page.locator('#booth-side')).toBeVisible();
  for (let presses = 0; presses < 40; presses += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-bm'))).toBe(false);
  }
});

test('a note under a paragraph starts its own line at a narrow width', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await boothDrivers['marked-note'](page);
  const lefts = await page.evaluate(() => {
    const note = document.querySelector('[data-booth-text] [data-note]')!;
    return [note.getBoundingClientRect().left, note.closest('[data-paragraph]')!.getBoundingClientRect().left];
  });
  expect(Math.abs(lefts[0] - lefts[1])).toBeLessThan(2);
});

// A focus moved on from inside another focus event left the button it passed with its hint up for good.
test('a hint goes when its button loses focus, after Tab has passed the text both ways', async ({ page }) => {
  await openBooth(page);
  await page.getByRole('button', { name: 'Text settings' }).focus();
  await page.keyboard.press('Shift');
  for (const key of ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) await page.keyboard.press(key);
  await expect(page.getByRole('button', { name: 'Text settings' })).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveCount(1);
});

// A busy machine handles a press late: the Tab's own move of focus still counts as one, so it stops on no label out of sight (#4665). Each key press is
// held for 80 ms here, which is what a loaded runner did of its own.
test('on a busy page a Tab still passes the labels out of sight and leaves the text where it is', async ({ page }) => {
  await openBooth(page);
  const textAt = () => page.evaluate(() => document.querySelector('[data-booth-text] > *')!.getBoundingClientRect().top);
  const before = await textAt();
  await page.getByRole('button', { name: 'Text settings' }).focus();
  await page.evaluate(() =>
    window.addEventListener(
      'keydown',
      () => {
        const from = performance.now();
        while (performance.now() - from < 80);
      },
      true,
    ),
  );
  for (const key of ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) await page.keyboard.press(key);
  await expect(page.getByRole('button', { name: 'Text settings' })).toBeFocused();
  expect(await textAt()).toBe(before);
});

test('a scroll of the narrator’s own while the list is open wins over going back', async ({ page }) => {
  await openBooth(page);
  await readToChip(page);
  await tabToChip(page);
  await page.locator('[data-booth-text]').hover();
  await page.mouse.wheel(0, 20_000);
  await page.mouse.move(0, 0);
  await expect.poll(() => focusedInText(page)).toBe('hidden');
  await page.waitForTimeout(600);
  const before = await currentTop(page);
  await page.keyboard.press('Shift+Enter');
  await expect(page.getByRole('dialog', { name: 'Speaker' })).toBeVisible();
  await page.mouse.move(100, 300);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(500);
  const scrolled = await currentTop(page);
  expect(scrolled).not.toBe(before);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  expect(await currentTop(page)).toBe(scrolled);
});

/** The text at the top of the view: the first paragraph reaching into it, and how far its top is from the view's. */
const topText = (page: Page) =>
  page.evaluate(() => {
    const top = document.querySelector('[data-booth-text]')!.getBoundingClientRect().top;
    const first = [...document.querySelectorAll('[data-booth-text] [data-paragraph]')].find((p) => p.getBoundingClientRect().bottom > top)!;
    return [first.getAttribute('data-paragraph'), Math.round((first.getBoundingClientRect().top - top) / 4)];
  });

test('a note pressed from out of sight gives the view back when the side panel closes', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await boothDrivers['marked-note'](page);
  await page.keyboard.press('Escape');
  await expect(page.locator('#booth-side')).toBeHidden();
  await page.locator('[data-booth-text] [data-note]').evaluate((note: HTMLElement) => note.focus({ preventScroll: true }));
  await page.locator('[data-booth-text]').hover();
  await page.mouse.wheel(0, 2_000);
  await page.mouse.move(0, 0);
  await expect.poll(() => focusedInText(page)).toBe('hidden');
  await page.waitForTimeout(600);
  const before = await topText(page);
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('#booth-side')).toBeVisible();
  await expect.poll(() => topText(page)).not.toEqual(before);
  await page.keyboard.press('Escape');
  await expect(page.locator('#booth-side')).toBeHidden();
  // The same text at the top, within a few pixels: paragraphs drawn on the way take their real heights.
  await expect.poll(async () => (await topText(page))[0]).toBe(before[0]);
  expect(Math.abs(Number((await topText(page))[1]) - Number(before[1]))).toBeLessThan(5);
});

test('during a take, pressing a label the reading has left still shows it first, with no hint', async ({ page }) => {
  await openBooth(page);
  await readToChip(page);
  await tabToChip(page);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Stop/ })).toBeVisible();
  await page.locator('[data-booth-text]').hover();
  await page.mouse.wheel(0, 2_000);
  await page.mouse.move(0, 0);
  await expect.poll(() => focusedInText(page)).toBe('hidden');
  await page.keyboard.press('Shift+Enter');
  await expect(page.getByRole('dialog', { name: 'Speaker' })).toBeVisible();
  await expect.poll(() => readableChip(page), { timeout: 3_000 }).toBe(true);
  await expect(page.getByRole('tooltip', { name: /Change speaker/ })).toHaveCount(0);
});

test('with the side panel beside the text, pressing a far note leaves the text where it is', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boothDrivers['marked-note'](page);
  await page.locator('[data-booth-text] [data-note]').evaluate((note: HTMLElement) => note.focus({ preventScroll: true }));
  await page.locator('[data-booth-text]').hover();
  await page.mouse.wheel(0, 2_000);
  await page.mouse.move(0, 0);
  await expect.poll(() => focusedInText(page)).toBe('hidden');
  await page.waitForTimeout(600);
  const before = await topText(page);
  await page.keyboard.press('Shift+Enter');
  await page.waitForTimeout(700);
  expect(await topText(page)).toEqual(before);
});

test('during a take, a bookmark flag shows no hint, by keyboard or under the mouse', async ({ page }) => {
  await openBooth(page, { width: 1440, height: 900 });
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Bookmark here' }).click();
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(page.getByRole('button', { name: /^Stop/ })).toBeVisible();
  for (let presses = 0; presses < 40; presses += 1) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.activeElement?.hasAttribute('data-bm'))) break;
  }
  await expect(page.locator('[data-bm]:focus')).toHaveCount(1);
  await page.waitForTimeout(500);
  await expect(page.locator('[role="tooltip"]')).toHaveCount(0);
  await page.locator('[data-booth-text] [data-bm]').first().hover();
  await page.waitForTimeout(1_500);
  await expect(page.locator('[role="tooltip"]')).toHaveCount(0);
});

// A flag on the line being read is shown exactly at the reading place, which is no reason to forget where the narrator had scrolled to.
for (const [how, change] of [
  [
    'closed after a note is typed',
    async (page: Page) => {
      await page.keyboard.type('slow down');
      await page.keyboard.press('Escape');
    },
  ],
  [
    'closed by deleting the bookmark',
    async (page: Page) => {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /Delete/ })
        .click();
    },
  ],
] as const) {
  test(`the view comes back when a flag’s editor is ${how}`, async ({ page }) => {
    await openBooth(page, { width: 1440, height: 900 });
    await page.keyboard.press('b');
    await tabTo(page, 'data-bm');
    await page.locator('[data-booth-text]').hover();
    await page.mouse.wheel(0, 1_200);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(600);
    const before = await topText(page);
    await page.keyboard.press('Shift+Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect.poll(() => topText(page)).not.toEqual(before);
    await change(page);
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect.poll(async () => (await topText(page))[0]).toBe(before[0]);
    expect(Math.abs(Number((await topText(page))[1]) - Number(before[1]))).toBeLessThan(5);
  });
}
