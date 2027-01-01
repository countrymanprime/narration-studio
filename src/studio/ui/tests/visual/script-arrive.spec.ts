// Arriving at a line in the Script (#4473): a link, a bookmark and a search line all bring the line into view, mark it for a moment and put the
// keyboard on it, and the header names it until the narrator scrolls. Each test starts from a fresh mount of a 40-chapter book, near its end.
import { expect, test, type Page } from '@playwright/test';
import { clickNav } from './drivers/shared';

const reader = (page: Page) => page.getByRole('region', { name: /^Script reader/ });
const line = (page: Page, id: string) => page.locator(`[data-para="${id}"]`);
const heading = (page: Page) => page.getByRole('region', { name: 'Reader' }).locator('b').first();

/** Lands on the second line of chapter 40 (book-wide index 79) from a fresh mount. */
async function landOnLastLine(page: Page): Promise<void> {
  await page.goto('/script?mockChapters=40#p79');
  await expect(line(page, 'p-80')).toBeFocused({ timeout: 15_000 });
}

async function expectArrived(page: Page, id: string, chapter: number, paragraph: number): Promise<void> {
  await expect(line(page, id)).toBeFocused({ timeout: 10_000 });
  await expect(line(page, id)).toHaveClass(/\bflash\b/);
  await expect(line(page, id)).toBeInViewport();
  await expect(heading(page)).toContainText(`Chapter ${chapter}`);
  await expect(heading(page).locator('xpath=following-sibling::div')).toHaveText(`¶ ${paragraph} of 2`);
}

/** Adds a bookmark on a line by selecting its first word and pressing B, then closes the editor it opens. */
async function bookmarkLine(page: Page, id: string): Promise<void> {
  await line(page, id)
    .locator('p')
    .dblclick({ position: { x: 10, y: 10 } });
  await page.keyboard.press('b');
  await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeHidden();
}

/** Leaves the Script and comes back, so the page mounts afresh; the mock keeps its bookmarks in memory. */
async function remount(page: Page): Promise<void> {
  await clickNav(page, 'Proof');
  await expect(reader(page)).toBeHidden();
  await clickNav(page, 'Script');
  await expect(reader(page)).toBeVisible();
}

test.use({ viewport: { width: 1440, height: 900 } });

test('a link: the line is marked and focused, the header names it until the narrator scrolls, and Tab goes on from it', async ({ page }) => {
  await landOnLastLine(page);
  await expectArrived(page, 'p-80', 40, 2);
  await expect(line(page, 'p-80')).not.toHaveClass(/\bflash\b/, { timeout: 5_000 });
  await expect(line(page, 'p-80')).toBeFocused();
  await page.keyboard.press('Tab');
  const followsTheLine = await page.evaluate(() => {
    const row = document.querySelector('[data-para="p-80"]')!;
    const focused = document.activeElement!;
    return row.contains(focused) || Boolean(row.compareDocumentPosition(focused) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(followsTheLine, 'Tab goes on from the line, not to the top of the page').toBe(true);
  // Near the top: the focused control's hint can lie over the reader's middle.
  await reader(page).hover({ position: { x: 20, y: 20 } });
  await page.mouse.wheel(0, -2000);
  await expect(heading(page)).not.toContainText('Chapter 40');
});

test('a bookmark chosen from a fresh mount arrives the same way', async ({ page }) => {
  await landOnLastLine(page);
  await bookmarkLine(page, 'p-80');
  await remount(page);
  await page.keyboard.press('Control+KeyK');
  await page.getByRole('combobox', { name: 'Jump menu' }).fill('Bookmark:');
  await page
    .getByRole('option', { name: /^Bookmark: / })
    .first()
    .click();
  await expectArrived(page, 'p-80', 40, 2);
});

test('the same search line chosen twice arrives twice', async ({ page }) => {
  await landOnLastLine(page);
  const words = (await line(page, 'p-80').locator('p').innerText()).slice(-30);
  const choose = async (): Promise<void> => {
    await page.keyboard.press('Control+KeyK');
    await page.getByRole('combobox', { name: 'Jump menu' }).fill(words);
    await page.getByRole('option', { name: /Chapter 40 · ¶ 2/ }).click();
  };
  await remount(page);
  await choose();
  await expect(line(page, 'p-80')).toBeFocused({ timeout: 10_000 });
  await expect(line(page, 'p-80')).not.toHaveClass(/\bflash\b/, { timeout: 5_000 });
  await reader(page).hover();
  await page.mouse.wheel(0, -2000);
  await choose();
  await expect(line(page, 'p-80')).toBeFocused();
  await expect(line(page, 'p-80')).toHaveClass(/\bflash\b/);
  await expect(line(page, 'p-80')).toBeInViewport();
});

test('next and previous bookmark step from the line the header names', async ({ page }) => {
  await page.goto('/script?mockChapters=40#p8');
  await expect(line(page, 'p-9')).toBeFocused({ timeout: 15_000 });
  await bookmarkLine(page, 'p-9');
  await page
    .getByRole('list', { name: 'Chapters' })
    .getByRole('button', { name: /Chapter 30\b/ })
    .click();
  await expect(line(page, 'p-59')).toBeVisible();
  await bookmarkLine(page, 'p-59');
  await page
    .getByRole('list', { name: 'Chapters' })
    .getByRole('button', { name: /Chapter 30\b/ })
    .click();
  await page.keyboard.press('Alt+BracketLeft');
  await expectArrived(page, 'p-9', 5, 1);
  // Straight after a jump the header names the bookmark's line, so the keys walk the list.
  await page.keyboard.press('Alt+BracketRight');
  await expectArrived(page, 'p-59', 30, 1);
  // Gone elsewhere since: from chapter 2, the next one is the bookmark in chapter 5, not the one after the last visited.
  await page
    .getByRole('list', { name: 'Chapters' })
    .getByRole('button', { name: /Chapter 2\b/ })
    .click();
  await expect(heading(page)).toContainText('Chapter 2:');
  await page.keyboard.press('Alt+BracketRight');
  await expectArrived(page, 'p-9', 5, 1);
});

test('a reader under 120 px tall still shows the line a bookmark lands on', async ({ page }) => {
  await landOnLastLine(page);
  await bookmarkLine(page, 'p-80');
  await page
    .getByRole('list', { name: 'Chapters' })
    .getByRole('button', { name: /Chapter 2\b/ })
    .click();
  await page.setViewportSize({ width: 960, height: 260 });
  const height = await reader(page).evaluate((element) => element.clientHeight);
  expect(height, 'the reader is low enough for this to test anything').toBeLessThan(120);
  await page.keyboard.press('Alt+BracketRight');
  await expect(line(page, 'p-80')).toBeFocused({ timeout: 10_000 });
  // The bookmark's own line of words, under the paragraph's padding.
  const top = await line(page, 'p-80')
    .locator('p')
    .evaluate((text) => text.getBoundingClientRect().top - text.closest('[role="region"]')!.getBoundingClientRect().top);
  expect(Math.abs(top), 'the line is at the top edge').toBeLessThan(8);
});

test('B bookmarks the line arrived at, then the line the header names after a scroll', async ({ page }) => {
  await landOnLastLine(page);
  const addAndRead = async (): Promise<string> => {
    await page.keyboard.press('b');
    const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
    await expect(dialog).toBeVisible();
    const words = await dialog.innerText();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    return words;
  };
  const arrived = (await line(page, 'p-80').locator('p').innerText()).slice(0, 20);
  expect(await addAndRead()).toContain(arrived);
  await reader(page).hover();
  // Scrolled until an earlier chapter is named. The first wheel after arriving at the very end of the book can be spent on the rows being
  // measured (it is whenever the closing credits card has no token strip, as with a book whose credits are filled in).
  await expect(async () => {
    await page.mouse.wheel(0, -1500);
    await expect(heading(page)).toHaveText(/^Chapter [1-3]?\d\b/, { timeout: 1_000 });
  }).toPass();
  // The line the header now names, by its chapter and its place in it.
  const chapter = Number((await heading(page).innerText()).match(/Chapter (\d+)/)![1]);
  const paragraph = Number((await heading(page).locator('xpath=following-sibling::div').innerText()).match(/¶ (\d+)/)![1]);
  const named = line(page, `p-${(chapter - 1) * 2 + paragraph}`).locator('p');
  expect(await addAndRead()).toContain((await named.innerText()).slice(0, 20));
});

test('the jump menu opened on the line and closed with Escape leaves the keyboard on it', async ({ page }) => {
  await landOnLastLine(page);
  await page.keyboard.press('Control+KeyK');
  await expect(page.getByRole('combobox', { name: 'Jump menu' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(line(page, 'p-80')).toBeFocused();
});

test('Right on the line arrived at changes the prep state, and the same line chosen twice at once pulses again', async ({ page }) => {
  await landOnLastLine(page);
  const chapter = page.getByRole('list', { name: 'Chapters' }).getByRole('button', { name: /Chapter 40\b/ });
  const before = await chapter.innerHTML();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => chapter.innerHTML()).not.toBe(before);

  const words = (await line(page, 'p-80').locator('p').innerText()).slice(-30);
  const choose = async (): Promise<void> => {
    await page.keyboard.press('Control+KeyK');
    await page.getByRole('combobox', { name: 'Jump menu' }).fill(words);
    await page.getByRole('option', { name: /Chapter 40 · ¶ 2/ }).click();
  };
  await choose();
  await expect(line(page, 'p-80')).toHaveClass(/\bflash\b/);
  await page.waitForTimeout(900);
  await choose();
  await expect.poll(() => line(page, 'p-80').evaluate((row) => row.getAnimations().some((animation) => Number(animation.currentTime) < 600))).toBe(true);
});

test('B ignores a selection scrolled out of sight', async ({ page }) => {
  await page.goto('/script?mockChapters=40#p8');
  await expect(line(page, 'p-9')).toBeFocused({ timeout: 15_000 });
  await line(page, 'p-9')
    .locator('p')
    .dblclick({ position: { x: 10, y: 10 } });
  await page
    .getByRole('list', { name: 'Chapters' })
    .getByRole('button', { name: /Chapter 30\b/ })
    .click();
  await expect(heading(page)).toContainText('Chapter 30');
  await page.keyboard.press('b');
  const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText((await line(page, 'p-59').locator('p').innerText()).slice(0, 20));
});

test('B ignores a selection whose words are out of sight while the end of its paragraph still shows', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto('/script');
  const long = line(page, 'p-10');
  await expect(long).toBeAttached({ timeout: 15_000 });
  await long.evaluate((row) => row.scrollIntoView({ block: 'start' }));
  await long.locator('p').dblclick({ position: { x: 10, y: 10 } });
  const hidden = await long.evaluate((row) => {
    const view = row.closest('[role="region"]')!;
    view.scrollTop += row.getBoundingClientRect().bottom - view.getBoundingClientRect().top - 60;
    return { height: row.getBoundingClientRect().height, words: row.querySelector('p')!.textContent!.slice(0, 20) };
  });
  expect(hidden.height, 'the paragraph is tall enough for this to test anything').toBeGreaterThan(120);
  await expect(heading(page).locator('xpath=following-sibling::div')).toHaveText(/¶ 11 of/);
  await page.keyboard.press('b');
  const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText(hidden.words);
});

// The bookmark can land on a line that starts above the reader: its ribbon and editor must come into view, not take the keyboard off screen.
for (const tail of [60, 150, 300])
  for (const selected of [true, false])
    test(`B with ${tail} px of a tall paragraph showing${selected ? ' and a hidden selection' : ''} opens the editor in view`, async ({ page }) => {
      await page.setViewportSize({ width: 1100, height: 800 });
      await page.goto('/script');
      const long = line(page, 'p-10');
      await expect(long).toBeAttached({ timeout: 15_000 });
      await long.evaluate((row) => row.scrollIntoView({ block: 'start' }));
      if (selected) await long.locator('p').dblclick({ position: { x: 10, y: 10 } });
      // A real wheel turn first: until the narrator has touched it, the reader holds the place it opened at.
      await reader(page).hover();
      await page.mouse.wheel(0, 1);
      await long.evaluate((row, shown) => {
        const view = row.closest('[role="region"]')!;
        view.scrollTop += row.getBoundingClientRect().bottom - view.getBoundingClientRect().top - shown;
      }, tail);
      await page.keyboard.press('b');
      const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
      await expect(dialog).toBeInViewport({ ratio: 1 });
      await expect(page.locator('[data-para] [data-bm]')).toBeInViewport();
    });

test('B after coming back to the page, before the reader is touched, opens the editor in view', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto('/script');
  const long = line(page, 'p-10');
  await expect(long).toBeAttached({ timeout: 15_000 });
  await reader(page).hover();
  await page.mouse.wheel(0, 1);
  await long.evaluate((row) => {
    const view = row.closest('[role="region"]')!;
    view.scrollTop += row.getBoundingClientRect().bottom - view.getBoundingClientRect().top - 150;
  });
  // The place is saved a moment after a scroll, or as the page is left.
  await remount(page);
  await expect(long).toBeInViewport();
  await page.keyboard.press('b');
  await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeInViewport({ ratio: 1 });
  await expect(page.locator('[data-para] [data-bm]')).toBeInViewport();
});
