// A press on the Booth's text that closes an open list or panel does nothing else: the reading place, where the next take starts, stays (#4664).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

test.use({ viewport: { width: 1440, height: 900 } });

const here = (page: Page) => page.locator('[data-booth-text] [data-state="cur"]').first().getAttribute('data-unit');

/** A point on a sentence on screen, away from the reading place and from any open popup. */
const farWord = (page: Page) =>
  page.evaluate(() => {
    const covered = (x: number, y: number) => !document.elementFromPoint(x, y)?.closest('[data-booth-text] [data-word]');
    for (const word of [...document.querySelectorAll('[data-booth-text] :is([data-state="next"],[data-state="done"]) [data-word]')].reverse()) {
      const box = word.getBoundingClientRect();
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      if (point.y > 150 && point.y < window.innerHeight - 150 && !covered(point.x, point.y)) return point;
    }
    throw new Error('no free word on screen');
  });

async function booth(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
}

const LAYERS: Record<string, (page: Page) => Promise<void>> = {
  'the speaker list': async (page) => {
    await page.locator('[data-speaker-chip]').first().focus();
    await page.keyboard.press('Shift+Enter');
  },
  'Text settings': (page) => page.getByRole('button', { name: 'Text settings' }).click(),
  'Record options': (page) => page.getByRole('button', { name: 'Record options' }).click(),
  'the chapter picker': (page) => page.getByRole('button', { name: /^Chapter: / }).click(),
  "a flag's dialog": async (page) => {
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Read to here' }).press('Enter');
    await page.getByRole('button', { name: /^Read to here/ }).click();
  },
};

const layer = (page: Page) => page.locator('[data-popover-popup], [role="menu"]');

for (const [name, open] of Object.entries(LAYERS)) {
  test(`a click on the text closes ${name} and leaves the place; the next one moves it`, async ({ page }) => {
    await booth(page);
    await open(page);
    await expect(layer(page)).toBeVisible();
    const before = await here(page);
    const at = await farWord(page);
    await page.mouse.click(at.x, at.y);
    await expect(layer(page)).toHaveCount(0);
    expect(await here(page)).toBe(before);
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => here(page)).not.toBe(before);
  });
}

test('a double click that closes a list leaves the place; a right click closes it and opens the word menu', async ({ page }) => {
  await booth(page);
  await LAYERS['Text settings']!(page);
  await expect(layer(page)).toBeVisible();
  const before = await here(page);
  const at = await farWord(page);
  await page.mouse.dblclick(at.x, at.y);
  await expect(layer(page)).toHaveCount(0);
  expect(await here(page)).toBe(before);
  await LAYERS['Text settings']!(page);
  await expect(layer(page)).toBeVisible();
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Read to here' })).toBeVisible();
  expect(await here(page)).toBe(before);
});

test('with the side panel a drawer, the press that closes it chooses no word', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await booth(page);
  await page.getByRole('button', { name: 'Side panel' }).click();
  await expect(page.locator('#booth-side')).toBeVisible();
  const before = await here(page);
  await page.mouse.click(200, 350);
  await expect(page.locator('#booth-side')).toBeHidden();
  expect(await here(page)).toBe(before);
});

// The press that closes a list never chooses a word, but a control set in the text still does its own job.
test('with Text settings open, a speaker label and a flag still open theirs in one click, and the place stays', async ({ page }) => {
  await booth(page);
  await LAYERS["a flag's dialog"]!(page);
  await page.keyboard.press('Escape');
  await expect(layer(page)).toHaveCount(0);
  const before = await here(page);
  for (const [control, label] of [
    [page.getByRole('button', { name: /^Read to here/ }), 'Edit stopping place'],
    [page.locator('[data-speaker-chip]').first(), 'Speaker'],
  ] as const) {
    // The label is far up the chapter, and closing a list opened on it from there puts the text back (#4665): read up to it by hand first.
    if (label === 'Speaker') {
      await page.locator('[data-booth-text]').hover();
      for (let turns = 0; turns < 200; turns += 1) {
        const top = await control.evaluate((chip) => chip.getBoundingClientRect().top);
        if (top > 200 && top < 600) break;
        await page.mouse.wheel(0, top < 200 ? -200 : 200);
        await page.waitForTimeout(30);
      }
      await page.waitForTimeout(600);
      await expect(control).toBeInViewport();
    }
    await LAYERS['Text settings']!(page);
    await expect(layer(page)).toBeVisible();
    await control.click();
    await expect(page.getByRole('dialog', { name: label })).toBeVisible();
    expect(await here(page)).toBe(before);
    await page.keyboard.press('Escape');
    await expect(layer(page)).toHaveCount(0);
  }
});

test('a triple click that closes the drawer chooses no word', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await booth(page);
  await page.getByRole('button', { name: 'Side panel' }).click();
  await expect(page.locator('#booth-side')).toBeVisible();
  const before = await here(page);
  const at = { x: 300, y: 450 };
  await page.mouse.click(at.x, at.y, { clickCount: 3, delay: 50 });
  await expect(page.locator('#booth-side')).toBeHidden();
  expect(await here(page)).toBe(before);
});
