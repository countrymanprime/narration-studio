// #4908: a double click on a group of the jump menu opened it and, with its second click, chose the row drawn where the pointer was: on Proof that
// marked the note "Needs pickup". The second click now does nothing; a separate click a moment later chooses as before.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1440, height: 900 } });

const menu = (page: Page) => page.getByRole('combobox', { name: 'Jump menu' });
const options = (page: Page) => page.getByRole('listbox', { name: 'Jump menu results' }).getByRole('option');
/** A group's row: it says how many it holds and that it opens. */
const groups = (page: Page) => options(page).filter({ hasText: '›' });

async function open(page: Page): Promise<void> {
  await page.keyboard.press('Control+KeyK');
  await menu(page).waitFor();
}

/** Two clicks of one double click at the row's place, `gap` ms apart: the second lands on whatever is there by then. */
async function doubleClickAt(page: Page, row: Locator, gap: number): Promise<void> {
  const box = (await row.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  if (gap) await page.waitForTimeout(gap);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
}

for (const gap of [0, 100, 200]) {
  test(`a double click on any group, ${gap} ms apart, only opens it`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Proof');
    await open(page);
    const names = await groups(page).allInnerTexts();
    expect(names.length).toBeGreaterThan(2);
    for (const [index] of names.entries()) {
      await doubleClickAt(page, groups(page).nth(index), gap);
      // Still open, on the group: its way back is listed and nothing ran.
      await expect(options(page).filter({ hasText: '‹ ' })).toBeVisible();
      // A separate click chooses at once: back to the top.
      await page.waitForTimeout(600);
      await options(page).filter({ hasText: '‹ ' }).click();
      await expect(groups(page)).toHaveCount(names.length);
      await page.waitForTimeout(600);
    }
  });
}

test('a double click on the way back only goes back', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await open(page);
  const count = await groups(page).count();
  await groups(page).first().click();
  await page.waitForTimeout(600);
  await doubleClickAt(page, options(page).filter({ hasText: '‹ ' }), 100);
  await expect(groups(page)).toHaveCount(count);
});
