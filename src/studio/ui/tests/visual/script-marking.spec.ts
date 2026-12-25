// Marking the Script by keyboard, and the findings beside it (#4382): words are selected with Shift and the arrows, the toolbar and menu are reachable,
// focus comes back to the words, Find lists bookmarks and rings the current match, and Ctrl+Enter saves a note.
import { expect, test, type Page } from '@playwright/test';

const reader = (page: Page) => page.getByRole('region', { name: /^Script reader/ });
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Selection tools' });
const selected = (page: Page) => page.evaluate(() => getSelection()!.toString());

/** The reader, scrolled to the second chapter's text and focused, by keyboard alone from there on. */
async function open(page: Page): Promise<void> {
  await page.goto('/script');
  await expect(page.locator('[data-para="p-10"]')).toBeAttached({ timeout: 15_000 });
  await reader(page).focus();
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(400);
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
])
  test.describe(`at ${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    test('Shift and the arrows select words on screen, move and drop the selection, and change no prep state', async ({ page }) => {
      await open(page);
      const chapters = page.getByRole('list', { name: 'Chapters', includeHidden: true });
      const before = await chapters.innerHTML();
      await page.keyboard.press('Shift+ArrowRight');
      const first = await selected(page);
      expect(first).toMatch(/^\S+$/);
      await expect(toolbar(page)).toBeInViewport();
      await page.keyboard.press('Shift+ArrowRight');
      const two = await selected(page);
      expect(two.startsWith(first) && two.length > first.length).toBe(true);
      await page.keyboard.press('Shift+ArrowLeft');
      expect(await selected(page)).toBe(first);
      await page.keyboard.press('ArrowRight');
      expect(await selected(page)).not.toBe(first);
      await page.keyboard.press('ArrowLeft');
      expect(await selected(page)).toBe(first);
      expect(await chapters.innerHTML()).toBe(before);
      await page.keyboard.press('Escape');
      expect(await selected(page)).toBe('');
      await expect(toolbar(page)).toBeHidden();
    });

    for (const key of ['Enter', 'Tab'])
      test(`${key} reaches the selection toolbar, and Escape there goes back to the words`, async ({ page }) => {
        await open(page);
        await page.keyboard.press('Shift+ArrowRight');
        const word = await selected(page);
        await page.keyboard.press(key);
        await expect(toolbar(page).locator(':focus')).toHaveCount(1);
        await page.keyboard.press('Escape');
        await expect(reader(page).locator('[data-para]:focus')).toHaveCount(1);
        expect(await selected(page)).toBe(word);
      });

    test('three words are marked from a search match and reading goes on from them, with no prep state changed', async ({ page }) => {
      await open(page);
      const chapters = page.getByRole('list', { name: 'Chapters', includeHidden: true });
      await page.keyboard.press('Control+KeyF');
      await expect(page.getByRole('combobox').first()).toBeFocused();
      await page.keyboard.type('Alice was');
      await page
        .getByRole('option', { name: /Alice was/ })
        .first()
        .press('Enter');
      await expect(page.locator('.a-find-cur').first()).toBeInViewport();
      // An Enter straight after the one that answered the jump menu is taken for its echo (`dialogClosed.ts`); no narrator is this fast.
      await page.waitForTimeout(600);
      const before = await chapters.innerHTML();
      await page.keyboard.press('Shift+ArrowRight');
      expect(await selected(page)).toBe('Alice was');
      await page.keyboard.press('Shift+ArrowRight');
      const words = await selected(page);
      expect(words).toMatch(/^Alice was \S+/);
      await page.keyboard.press('Shift+F10');
      await page.getByRole('menuitem', { name: 'Mark as' }).focus();
      await page.keyboard.press('ArrowRight');
      // The submenu takes focus once it has opened.
      await expect(page.getByRole('menu').last().getByRole('menuitem').first()).toBeFocused();
      await page.keyboard.press('Enter');
      const composer = page.getByRole('dialog', { name: /^Mark/ });
      await expect(composer).toBeVisible();
      await page.keyboard.press('Control+Enter');
      await expect(composer).toBeHidden();
      await expect(reader(page).locator('[data-para]:focus')).toHaveCount(1);
      await expect.poll(() => selected(page)).toBe(words);
      expect(await chapters.innerHTML()).toBe(before);
    });

    test('Look up from the toolbar, and back to the words', async ({ page }) => {
      await open(page);
      await page.keyboard.press('Shift+ArrowRight');
      const word = await selected(page);
      await page.keyboard.press('Enter');
      const lookUp = toolbar(page).getByRole('button', { name: /^Look up/ });
      for (let i = 0; i < 8 && !(await lookUp.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
      await page.keyboard.press('Escape');
      await expect.poll(() => selected(page)).toBe(word);
      await expect(reader(page).locator('[data-para]:focus')).toHaveCount(1);
    });

    test('a note is made by keyboard alone: Mark, Ctrl+Enter saves, and focus is back on the line', async ({ page }) => {
      await open(page);
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.getByRole('menuitem').first().waitFor();
      await page.keyboard.press('Enter');
      const composer = page.getByRole('dialog', { name: /^Mark/ });
      await expect(composer).toBeVisible();
      await composer.getByRole('textbox').focus();
      await page.keyboard.type('Say it softly');
      await page.keyboard.press('Control+Enter');
      await expect(composer).toBeHidden();
      await expect(reader(page).locator('[data-para]:focus')).toHaveCount(1);
    });

    test('Ctrl+F with "bookmark" lists the bookmarks', async ({ page }) => {
      await open(page);
      await page.keyboard.press('b');
      await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeHidden();
      await page.keyboard.press('Control+KeyF');
      await expect(page.getByRole('combobox').first()).toBeFocused();
      await page.keyboard.type('bookmark');
      await expect(page.getByRole('option').first()).toBeVisible();
      await expect(page.getByText('Nothing matches')).toHaveCount(0);
    });

    test('no plain arrow changes a prep state while any text is highlighted', async ({ page }) => {
      await open(page);
      const chapters = page.getByRole('list', { name: 'Chapters', includeHidden: true });
      const line = reader(page).locator('p[data-pid="p-10"]');
      const before = await chapters.innerHTML();
      // A triple click (the whole line, no toolbar), everything, and a range over two paragraphs.
      const routes = [
        () => line.click({ clickCount: 3 }),
        () => page.keyboard.press('Control+KeyA'),
        () =>
          line.evaluate((el) => {
            const next = el.ownerDocument.querySelector('p[data-pid="p-11"]')!;
            getSelection()!.setBaseAndExtent(el, 0, next, next.childNodes.length);
          }),
      ];
      for (const highlight of routes) {
        await reader(page).focus();
        await highlight();
        expect((await selected(page)).length).toBeGreaterThan(0);
        await reader(page).evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(300);
        expect(await chapters.innerHTML()).toBe(before);
        await page.evaluate(() => getSelection()!.removeAllRanges());
      }
    });

    test('closing the menu opened by Shift+F10 gives the keyboard back to the line', async ({ page }) => {
      await open(page);
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
      await expect(reader(page).locator('[data-para]:focus')).toHaveCount(1);
      const line = await reader(page).locator('[data-para]:focus').getAttribute('data-para');
      await page.keyboard.press('Shift+F10');
      await expect(page.getByRole('menuitem', { name: 'Mark as' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(reader(page).locator(`[data-para="${line}"]`)).toBeFocused();
    });

    test('from a chapter heading, Shift and Right select the first words under it', async ({ page }) => {
      await open(page);
      await page.keyboard.press('Alt+ArrowDown');
      await page.waitForTimeout(400);
      await page.keyboard.press('Shift+ArrowRight');
      await expect.poll(() => selected(page)).toMatch(/^\S+$/);
    });

    test('after F3 the next Shift and Right start at the current match', async ({ page }) => {
      await open(page);
      await page.keyboard.press('Control+KeyF');
      await page.keyboard.type('Alice was');
      await page
        .getByRole('option', { name: /Alice was/ })
        .first()
        .press('Enter');
      await page.keyboard.press('Shift+ArrowRight');
      await expect.poll(() => selected(page)).toBe('Alice was');
      for (let i = 0; i < 3; i++) await page.keyboard.press('F3');
      await page.waitForTimeout(500);
      await page.keyboard.press('Shift+ArrowRight');
      await expect(page.locator('.a-find-cur').first()).toBeInViewport();
    });

    test('B with words selected takes the toolbar away with them', async ({ page }) => {
      await open(page);
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('b');
      await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
      await expect(toolbar(page)).toBeHidden();
    });

    test('the whole jump menu lists a bookmark once', async ({ page }) => {
      await open(page);
      await page.keyboard.press('b');
      await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeHidden();
      await page.keyboard.press('Control+KeyK');
      await expect(page.getByRole('combobox').first()).toBeFocused();
      await page.keyboard.type('bookmark');
      await expect(page.getByRole('option', { name: /^Bookmark: / })).toBeVisible();
      await expect(page.getByRole('option', { name: /chapter 1/i })).toHaveCount(1);
    });

    test('the current search match has a ring', async ({ page }) => {
      await open(page);
      await page.keyboard.press('Control+KeyF');
      await page.keyboard.type('Alice was');
      await page
        .getByRole('option', { name: /Alice was/ })
        .first()
        .click();
      const current = page.locator('.a-find-cur').first();
      await expect(current).toHaveCSS('outline-style', 'solid');
      await expect(current).toHaveCSS('outline-width', '2px');
    });
  });
