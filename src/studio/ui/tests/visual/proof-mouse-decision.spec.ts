// After a mouse press that moves to another note, the keyboard is on that note's row, so Space plays it; a press made with the keyboard stays where it is (#4858).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const rows = (page: Page) => page.locator('section[aria-label="Notes"] tbody tr[data-row]');
const selected = (page: Page) => page.locator('section[aria-label="Notes"] tr[aria-selected="true"]');
const decision = (page: Page, name: string) => page.getByRole('group', { name: 'Resolution' }).getByRole('button', { name: new RegExp(`^${name}`) });
const hearing = (page: Page) => page.getByRole('button', { name: /^Stop hearing/ });
const scrolled = (page: Page) => page.evaluate(() => [...document.querySelectorAll('main, main *')].reduce((sum, el) => sum + el.scrollTop, window.scrollY));

async function proof(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await page.locator('tbody tr[aria-selected]', { hasText: '00:00:12.400' }).click();
}

/** Space plays the selected note and decides nothing: it is still to review, and still the selected one. */
async function spacePlays(page: Page): Promise<void> {
  const now = await selected(page).innerText();
  await page.keyboard.press('Space');
  await expect(hearing(page)).toBeVisible();
  expect(await selected(page).innerText()).toBe(now);
  await expect(selected(page)).toContainText('To review');
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  const at = `${size.width}x${size.height}`;

  for (const name of ['Needs pickup', 'Fix in edit', 'Fine as read', 'Defer']) {
    test(`after ${name} by mouse, Space plays the next note (${at})`, async ({ page }) => {
      await proof(page, size);
      const decided = await selected(page).innerText();
      await decision(page, name).click();
      await expect.poll(() => selected(page).innerText()).not.toBe(decided);
      await expect(selected(page)).toBeFocused();
      expect(await selected(page).evaluate((el) => el.matches(':focus-visible'))).toBe(false);
      await spacePlays(page);
    });
  }

  test(`after a decision made with Enter, the keyboard stays on the button (${at})`, async ({ page }) => {
    await proof(page, size);
    const decided = await selected(page).innerText();
    await decision(page, 'Defer').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => selected(page).innerText()).not.toBe(decided);
    await expect(decision(page, 'Defer')).toBeFocused();
  });

  test(`after Undo by mouse, Space plays the note that came back (${at})`, async ({ page }) => {
    await proof(page, size);
    const decided = (await selected(page).innerText()).split('\t')[0];
    await decision(page, 'Defer').click();
    await expect.poll(() => selected(page).innerText()).not.toContain(decided);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => selected(page).innerText()).toContain(decided);
    await expect(selected(page)).toBeFocused();
    await spacePlays(page);
  });

  test(`the Inspector's Next note by mouse leaves the keyboard on the new note's row (${at})`, async ({ page }) => {
    await proof(page, size);
    const before = await selected(page).innerText();
    await page.getByRole('button', { name: 'Next note' }).click();
    await expect.poll(() => selected(page).innerText()).not.toBe(before);
    await expect(selected(page)).toBeFocused();
  });

  test(`a decision on the last note leaves the keyboard on its row (${at})`, async ({ page }) => {
    await proof(page, size);
    await rows(page).last().click();
    await decision(page, 'Defer').click();
    await expect(selected(page)).toContainText('Defer');
    await expect(selected(page)).toBeFocused();
  });

  test(`a chapter chosen from the list by mouse leaves the keyboard on its selected note (${at})`, async ({ page }) => {
    await proof(page, size);
    await page.locator('[data-chapter-picker]').click();
    await page.getByRole('menuitemradio', { name: /All chapters/ }).click();
    await expect(selected(page)).toBeFocused();
    const before = await selected(page).innerText();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => selected(page).innerText()).not.toBe(before);
  });
}

test('the page does not scroll for the keyboard going to the row', async ({ page }) => {
  // Stacked: the list is a page above the Note panel, so focusing a row the ordinary way would carry the page up to it.
  await proof(page, { width: 960, height: 640 });
  await page.getByRole('button', { name: 'Next note' }).scrollIntoViewIfNeeded();
  const before = await scrolled(page);
  await page.getByRole('button', { name: 'Next note' }).click();
  await expect(selected(page)).toBeFocused();
  expect(await scrolled(page)).toBe(before);
});

test('a decision that first asks about typed text: Keep editing goes back to it', async ({ page }) => {
  await proof(page, { width: 1440, height: 900 });
  const box = page.getByRole('textbox', { name: 'Add a note' });
  await box.fill('Say it slower');
  await decision(page, 'Defer').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing' }).click();
  await expect(box).toBeFocused();
});

test('after Discard & continue, the keyboard is on the newly selected note, and Space plays it', async ({ page }) => {
  await proof(page, { width: 1440, height: 900 });
  const decided = await selected(page).innerText();
  await page.getByRole('textbox', { name: 'Add a note' }).fill('Say it slower');
  await decision(page, 'Defer').click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /Discard/ })
    .click();
  await expect.poll(() => selected(page).innerText()).not.toBe(decided);
  await expect(selected(page)).toBeFocused();
  await spacePlays(page);
});

for (const way of ['the mouse', 'Enter']) {
  test(`after Defer from a row's menu with ${way}, the keyboard is on the newly selected note`, async ({ page }) => {
    await proof(page, { width: 1440, height: 900 });
    const decided = await selected(page).innerText();
    await selected(page).click({ button: 'right' });
    const item = page.getByRole('menuitem', { name: /^Defer/ });
    if (way === 'Enter') {
      await item.focus();
      await page.keyboard.press('Enter');
    } else await item.click();
    await expect.poll(() => selected(page).innerText()).not.toBe(decided);
    await expect(selected(page)).toBeFocused();
    await spacePlays(page);
  });
}

const chooseFromList = async (page: Page, name: RegExp) => {
  await page.locator('[data-chapter-picker]').click();
  await page.getByRole('menuitemradio', { name }).click();
};

test('a chapter with no notes, chosen by mouse, gives the page the keyboard: Space does not reopen the list', async ({ page }) => {
  await proof(page, { width: 1440, height: 900 });
  await chooseFromList(page, /Opening credits/);
  await expect(page.locator('main')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('menuitemradio')).toHaveCount(0);
});

test('a chapter chosen by mouse that first asks about typed text ends on its selected note', async ({ page }) => {
  await proof(page, { width: 1440, height: 900 });
  await page.getByRole('textbox', { name: 'Add a note' }).fill('Say it slower');
  await chooseFromList(page, /^Chapter 2/);
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /Discard/ })
    .click();
  await expect(selected(page)).toBeFocused();
});

test('deferring the only note left to review gives the page the keyboard', async ({ page }) => {
  await proof(page, { width: 1440, height: 900 });
  await chooseFromList(page, /^Chapter 2/);
  await page.getByRole('button', { name: /^Decided/ }).click();
  await page.getByRole('button', { name: 'Reopen' }).click();
  await expect(page.locator('main')).toBeFocused();
});

test('Next note by mouse with typed text ends on the new note after Discard', async ({ page }) => {
  await proof(page, { width: 1440, height: 900 });
  const before = await selected(page).innerText();
  await page.getByRole('textbox', { name: 'Add a note' }).fill('Say it slower');
  await page.getByRole('button', { name: 'Next note' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /Discard/ })
    .click();
  await expect.poll(() => selected(page).innerText()).not.toBe(before);
  await expect(selected(page)).toBeFocused();
});
