// The keyboard around the Booth's bookmarks and side panel: where focus goes when the drawer closes (#4709) or a flag is deleted and brought back
// (#4686), and what a bookmark's editor says of its keys (#4708).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

test.use({ viewport: { width: 960, height: 640 } });

const focused = (page: Page) => page.evaluate(() => (document.activeElement?.matches('[data-bm]') ? 'flag' : document.activeElement?.tagName));
const textAt = (page: Page) => page.evaluate(() => Math.round(document.querySelector('[data-current]')!.getBoundingClientRect().top));
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Edit bookmark' });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop/ });

async function openBooth(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
}

/** A bookmark on the word being read, its flag focused by keyboard. */
async function focusFlag(page: Page, count = 1): Promise<void> {
  await page.keyboard.press('b');
  await expect(page.locator('[data-booth-text] [data-bm]')).toHaveCount(count);
  for (let presses = 0; presses < 40; presses += 1) {
    await page.keyboard.press('Tab');
    if ((await focused(page)) === 'flag') return;
  }
  throw new Error('Tab never reached the flag');
}

test('Escape from inside the side drawer leaves the keyboard on the page, and Enter starts a take', async ({ page }) => {
  await openBooth(page);
  const before = await textAt(page);
  await page.getByRole('button', { name: 'Toggle the side panel' }).click();
  await page.locator('#booth-side').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#booth-side')).toBeHidden();
  expect(await focused(page)).toBe('MAIN');
  expect(await textAt(page)).toBe(before);
  await page.keyboard.press('Enter');
  await expect(stop(page)).toBeVisible();
});

test('a window made narrower closes the panel without losing the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBooth(page);
  await page.locator('#booth-side').focus();
  await page.setViewportSize({ width: 960, height: 640 });
  await expect(page.locator('#booth-side')).toBeHidden();
  await expect.poll(() => focused(page)).toBe('MAIN');
});

test('a press outside the drawer gives the keyboard to what was pressed', async ({ page }) => {
  await openBooth(page);
  await page.getByRole('button', { name: 'Toggle the side panel' }).click();
  await page.locator('#booth-side').focus();
  await page.getByRole('button', { name: 'Record options' }).click();
  await expect(page.locator('#booth-side')).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Record options' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Record options' })).toBeFocused();
});

test('the editor says what the take key and Shift+Enter do, and Delete names its key', async ({ page }) => {
  await openBooth(page);
  await focusFlag(page);
  await page.keyboard.press('Shift+Enter');
  await expect(dialog(page)).toHaveAccessibleDescription(/Save, and start or stop the take.*New line in Note/s);
  await expect(dialog(page)).not.toContainText('Space');
  await expect(dialog(page)).not.toContainText('Num Enter');
  // Two lines of one form: the words start at the same place, each beside its keys.
  const words = await Promise.all(
    ['Save, and start or stop the take', 'New line in Note'].map((line) => dialog(page).getByText(line, { exact: true }).boundingBox()),
  );
  expect(Math.abs(words[0]!.x - words[1]!.x)).toBeLessThan(1);
  const box = (await dialog(page).boundingBox())!;
  const record = (await page.getByRole('button', { name: /^Record$/ }).boundingBox())!;
  expect(box.y + box.height <= record.y || box.x >= record.x + record.width || box.x + box.width <= record.x).toBe(true);
  await page.keyboard.type('one');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('two');
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('one\ntwo');
  expect(await dialog(page).boundingBox()).toEqual(box);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(dialog(page).getByRole('button', { name: 'Delete bookmark' })).toHaveAttribute('aria-keyshortcuts', 'Shift+Enter');
  // Every keyboard visit draws the hint, the first one too.
  const hint = page.getByRole('tooltip', { name: 'Delete bookmark (Shift+Enter)' });
  for (let visit = 1; visit <= 4; visit += 1) {
    await expect(hint, `visit ${visit}`).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(hint).toBeHidden();
    await page.keyboard.press('Shift+Tab');
  }
});

test('Enter in the note saves it and starts the take', async ({ page }) => {
  await openBooth(page);
  await focusFlag(page);
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('slow down');
  await page.keyboard.press('Enter');
  await expect(stop(page)).toBeVisible();
  await expect(page.locator('[data-booth-text] [data-bm]')).toHaveAttribute('aria-label', /slow down/);
});

for (const how of ['its editor', 'its menu'] as const) {
  test(`deleted from ${how}, the keyboard goes to the page; Undo gives it back to the flag; Enter still starts a take`, async ({ page }) => {
    await openBooth(page);
    await focusFlag(page);
    const before = await textAt(page);
    if (how === 'its editor') {
      await page.keyboard.press('Shift+Enter');
      await dialog(page).getByRole('button', { name: 'Delete bookmark' }).press('Shift+Enter');
    } else {
      await page.keyboard.press('Shift+F10');
      await page.getByRole('menuitem', { name: 'Delete bookmark' }).press('Enter');
    }
    await expect(page.locator('[data-booth-text] [data-bm]')).toHaveCount(0);
    await expect.poll(() => focused(page)).toBe('MAIN');
    const message = page.locator('[data-toast-stack]').filter({ hasText: 'Bookmark deleted.' });
    await expect(message.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-keyshortcuts', /Control\+Z/);
    await page.keyboard.press('Control+z');
    await expect(page.locator('[data-booth-text] [data-bm]')).toHaveCount(1);
    await expect.poll(() => focused(page)).toBe('flag');
    expect(await textAt(page)).toBe(before);
    // An Enter right after one that chose a menu row is that press's echo (#4262): this is a press of its own.
    await page.waitForTimeout(1_200);
    await page.keyboard.press('Enter');
    await expect(stop(page)).toBeVisible();
  });
}

test('Undo pressed on the message brings the flag and the keyboard back', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openBooth(page);
  await focusFlag(page);
  await page.keyboard.press('Shift+Enter');
  await dialog(page).getByRole('button', { name: 'Delete bookmark' }).click();
  await page.locator('[data-toast-stack]').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('[data-booth-text] [data-bm]')).toHaveCount(1);
  await expect.poll(() => focused(page)).toBe('flag');
  expect(errors).toEqual([]);
});

test('undoing "Bookmark added" from its flag leaves the keyboard on the page', async ({ page }) => {
  await openBooth(page);
  await focusFlag(page);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-booth-text] [data-bm]')).toHaveCount(0);
  await expect.poll(() => focused(page)).toBe('MAIN');
});

test('deleted during a take, the keyboard is on the page: Space stops the take and Tab goes on in the Booth', async ({ page }) => {
  await openBooth(page);
  await page.keyboard.press('Space');
  await expect(stop(page)).toBeVisible();
  await focusFlag(page);
  await page.keyboard.press('Shift+Enter');
  await dialog(page).getByRole('button', { name: 'Delete bookmark' }).press('Shift+Enter');
  await expect(page.locator('[data-booth-text] [data-bm]')).toHaveCount(0);
  await expect.poll(() => focused(page)).toBe('MAIN');
  // A take key within a second of the start is the start's echo (#3633): this is a press of its own.
  await page.waitForTimeout(1_200);
  await page.keyboard.press('Space');
  await expect(stop(page)).toBeHidden();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('main') && document.activeElement !== document.body)).toBe(true);
});

test('a double press of Delete opens no other bookmark, and a new mark on the same word is not taken for an Undo', async ({ page }) => {
  // Tall enough that both flags stand clear of the fades.
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBooth(page);
  // Two flags, so there is a next one for the keyboard to land on.
  await page.keyboard.press('b');
  await page.keyboard.press('ArrowDown');
  await focusFlag(page, 2);
  await page.keyboard.press('Shift+Enter');
  await dialog(page).getByRole('button', { name: 'Delete bookmark' }).focus();
  await page.keyboard.press('Shift+Enter');
  await page.waitForTimeout(90);
  await page.keyboard.press('Shift+Enter');
  await page.waitForTimeout(600);
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('[data-booth-text] [data-bm]')).toHaveCount(1);
  expect(await focused(page)).toBe('flag');
  // A mark made again on the deleted one's word is new, not its Undo: the keyboard stays where it is.
  await page.locator('[data-booth-text] [data-bm]').evaluate((flag: HTMLElement) => flag.blur());
  const elsewhere = await focused(page);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('b');
  await page.waitForTimeout(500);
  expect(await focused(page)).toBe(elsewhere);
});
