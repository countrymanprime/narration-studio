import { expect, test, type Page } from '@playwright/test';
import { settleFrames, settlePage } from './helpers/settle';

// #4395: from All chapters, Next and Previous chapter went to the chapter last filtered, not the one on screen, and a jump menu pick narrowed the list.
// Which line is on screen is a matter of layout, so only a browser can say.
const CHAPTERS = ['chapter-1', 'chapter-2', 'chapter-3'];

/** Twenty lines in each of three chapters, so the list is longer than the window. */
async function open(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.addInitScript((chapters) => {
    const w = window as unknown as Record<string, unknown> & { __NARRATION_MOCK_BASE__?: { pickupsList: () => Promise<{ pickups: object[] }> } };
    w.__NARRATION_MOCK_OVERRIDES__ = {
      pickupsList: async () => {
        const list = await w.__NARRATION_MOCK_BASE__!.pickupsList();
        const pickups = chapters.flatMap((chapterId, c) =>
          Array.from({ length: 20 }, (_, i) => ({
            ...list.pickups[0],
            id: `you:${c}-${i}`,
            chapterId,
            time: i,
            done: false,
            script: `Chapter ${c + 1} line ${i}`,
          })),
        );
        return { ...list, pickups };
      },
    };
  }, CHAPTERS);
  await page.goto('/pickups');
  await settlePage(page);
}
const chapterButton = (page: Page) => page.getByRole('button', { name: /^Chapter: / });
const row = (page: Page, text: string) => page.locator('tr[data-pk]', { hasText: new RegExp(`${text}(?!\\d)`) });
async function every(page: Page) {
  await chapterButton(page).click();
  await page.getByRole('menuitemradio', { name: /All chapters/ }).click();
  await expect(chapterButton(page)).toContainText('All chapters');
}
async function pick(page: Page, text: string) {
  await page.getByRole('button', { name: /Jump to or run/ }).click();
  await page.getByRole('dialog').getByRole('combobox').fill(text);
  await page.getByRole('option', { name: new RegExp(`${text}(?!\\d)`) }).click();
}

for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 640 },
]) {
  const at = `${size.width}x${size.height}`;

  test(`Pickups / a step from All chapters starts at the line on screen (${at})`, async ({ page }) => {
    await open(page, size);
    for (const [direction, chapter] of [
      ['Next chapter', 'Chapter 3'],
      ['Previous chapter', 'Chapter 1'],
    ] as const) {
      // The middle chapter scrolled to, with nothing selected in sight.
      await row(page, 'Chapter 2 line 10').evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await settleFrames(page);
      await page.getByRole('button', { name: direction }).click();
      await expect(chapterButton(page)).toContainText(chapter);
      await every(page);
    }
    for (const [direction, chapter] of [
      ['Next chapter', 'Chapter 3'],
      ['Previous chapter', 'Chapter 1'],
    ] as const) {
      // A selected line in sight wins over the first line in sight, which is one of chapter 1's here.
      await row(page, 'Chapter 2 line 0').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await row(page, 'Chapter 2 line 0').click();
      await page.getByRole('button', { name: direction }).click();
      await expect(chapterButton(page)).toContainText(chapter);
      await every(page);
    }
    for (const [direction, chapter] of [
      ['Next chapter', 'Chapter 2'],
      ['Previous chapter', 'Opening credits'],
    ] as const) {
      // A selected line out of sight does not: chapter 3's is selected, and the step starts from chapter 1's first lines.
      await row(page, 'Chapter 3 line 10').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await row(page, 'Chapter 3 line 10').click();
      await row(page, 'Chapter 1 line 0').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await settleFrames(page);
      await page.getByRole('button', { name: direction }).click();
      await expect(chapterButton(page)).toContainText(chapter);
      await every(page);
    }
  });

  test(`Pickups / Alt and an arrow from a line keeps the keyboard in the list (${at})`, async ({ page }) => {
    await open(page, size);
    await chapterButton(page).click();
    await page.getByRole('menuitemradio', { name: /^Chapter 1:/ }).click();
    await row(page, 'Chapter 1 line 4').click();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(chapterButton(page)).toContainText('Chapter 2');
    await expect(row(page, 'Chapter 2 line 0')).toBeFocused();
    // Chapter 4 has no lines here: the list's region takes the keyboard.
    await page.keyboard.press('Alt+ArrowDown');
    await expect(row(page, 'Chapter 3 line 0')).toBeFocused();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(page.getByRole('region', { name: 'Pickups', exact: true })).toBeFocused();
  });

  // Where the column headings are stuck, a line behind them is not on screen.
  if (size.width >= 1440)
    test(`Pickups / a line behind the stuck headings is not the one a step starts from (${at})`, async ({ page }) => {
      await open(page, size);
      const last = row(page, 'Chapter 1 line 19');
      await last.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const heads = (await page.getByRole('columnheader', { name: 'Time' }).boundingBox())!;
      // All but the last few pixels of chapter 1's last line go under the headings, so chapter 2's first line is the first in sight.
      const box = (await last.boundingBox())!;
      await last.evaluate(
        (el, by) => {
          let area = el.parentElement!;
          while (area.parentElement && !/(auto|scroll)/.test(getComputedStyle(area).overflowY)) area = area.parentElement;
          area.scrollTop += by;
        },
        box.y + box.height - (heads.y + heads.height) - 0.5,
      );
      await settleFrames(page);
      await page.getByRole('button', { name: 'Next chapter' }).click();
      await expect(chapterButton(page)).toContainText('Chapter 3');
    });

  test(`Pickups / a jump menu pick leaves every chapter listed, and goes to the line's chapter from another (${at})`, async ({ page }) => {
    await open(page, size);
    await pick(page, 'Chapter 3 line 15');
    await expect(row(page, 'Chapter 3 line 15')).toBeFocused();
    await expect(row(page, 'Chapter 3 line 15')).toHaveAttribute('aria-current', 'true');
    await expect(row(page, 'Chapter 3 line 15')).toBeInViewport({ ratio: 0.9 });
    await expect(chapterButton(page)).toContainText('All chapters');

    await chapterButton(page).click();
    await page.getByRole('menuitemradio', { name: /^Chapter 1:/ }).click();
    await pick(page, 'Chapter 2 line 12');
    await expect(chapterButton(page)).toContainText('Chapter 2');
    await expect(row(page, 'Chapter 2 line 12')).toBeFocused();
    await expect(row(page, 'Chapter 2 line 12')).toBeInViewport({ ratio: 0.9 });

    await pick(page, 'Chapter 2 line 3');
    await expect(chapterButton(page)).toContainText('Chapter 2');
    await expect(row(page, 'Chapter 2 line 3')).toBeFocused();
    await expect(row(page, 'Chapter 2 line 3')).toHaveAttribute('aria-current', 'true');
    await expect(row(page, 'Chapter 2 line 3')).toBeInViewport({ ratio: 0.9 });
  });
}
