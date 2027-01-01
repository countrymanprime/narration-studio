// On Proof, after a question, an accepted finding or a deleted note, Space plays rather than pressing a button the narrator is not looking at (#4961).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

async function open(page: Page, size: { width: number; height: number }, url = '/proof?chapter=chapter-1'): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(url);
  await settlePage(page);
  await page.mouse.move(size.width - 60, size.height - 60);
}

const focused = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement;
    if (!at || at === document.body || at.tagName === 'MAIN') return 'page';
    if (at.tagName === 'TR' || at.tagName === 'LI') return 'row';
    return at.getAttribute('aria-label') ?? at.textContent?.trim().slice(0, 40) ?? at.tagName;
  });
const hearing = (page: Page) => page.getByRole('button', { name: /^Stop hearing/ });

/** Space plays, and the keyboard is where it says: nothing else is pressed. */
async function spacePlays(page: Page, where: string) {
  await expect.poll(() => focused(page)).toBe(where);
  await page.keyboard.press('Space');
  await expect(hearing(page)).toHaveCount(1);
}

/** The address changes before the view draws: until the chapter button says Chapter 2, a key is still the view being left's. */
const chapterTwoDrawn = (page: Page) => expect(page.getByRole('button', { name: /^Chapter: Chapter 2:/ })).toBeVisible();

/** Types a note without adding it, presses Next chapter, and gives the question time to take a fresh press. */
async function stepOverNote(page: Page, how: 'mouse' | 'keys') {
  await page.getByRole('textbox', { name: 'Add a note' }).fill('breath');
  const next = page.getByRole('button', { name: 'Next chapter', exact: true });
  if (how === 'keys') await next.press('Enter');
  else await next.click();
  await expect(page.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await page.waitForTimeout(900);
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test.describe(`${size.width}x${size.height}`, () => {
    for (const answer of ['Discard & continue', 'Save & continue']) {
      test(`${answer} with the mouse ends on the note’s row, and Space plays`, async ({ page }) => {
        await open(page, size);
        await stepOverNote(page, 'mouse');
        await page.getByRole('button', { name: answer }).click();
        await chapterTwoDrawn(page);
        await spacePlays(page, 'row');
      });
    }

    test('a step pressed and answered with the keyboard stays on the arrow', async ({ page }) => {
      await open(page, size);
      await stepOverNote(page, 'keys');
      await page.getByRole('button', { name: 'Discard & continue' }).press('Enter');
      await expect.poll(() => focused(page)).toBe('Next chapter');
    });

    // The step goes back to where the keyboard was before the question (#4947): a row to the new chapter's row, the page to the page.
    for (const [from, ends] of [
      ['a note’s row', 'row'],
      ['the page', 'page'],
    ] as const) {
      test(`an arrow key from ${from}, answered with the keyboard, ends on the new chapter’s ${ends}, and Space plays`, async ({ page }) => {
        await open(page, size);
        await page.getByRole('textbox', { name: 'Add a note' }).fill('breath');
        if (from === 'a note’s row') await page.locator('tr[data-row]').first().focus();
        else await page.evaluate(() => (document.activeElement as HTMLElement).blur());
        await page.keyboard.press('ArrowRight');
        await expect(page.getByRole('button', { name: 'Keep editing' })).toBeFocused();
        await page.waitForTimeout(900);
        await page.getByRole('button', { name: 'Discard & continue' }).press('Enter');
        await chapterTwoDrawn(page);
        await expect.poll(() => focused(page)).toBe(ends);
        // A press right after the answer is taken for part of it.
        await page.waitForTimeout(900);
        await spacePlays(page, ends);
      });
    }

    test('Keep editing goes back to the note being typed', async ({ page }) => {
      await open(page, size);
      await stepOverNote(page, 'mouse');
      await page.getByRole('button', { name: 'Keep editing' }).click();
      await expect(page.getByRole('textbox', { name: 'Add a note' })).toBeFocused();
    });

    test('Delete note with the mouse leaves the page the keyboard, and Space plays', async ({ page }) => {
      await open(page, size);
      await page.getByRole('textbox', { name: 'Add a note' }).fill('breath');
      await page.getByRole('button', { name: 'Add note', exact: true }).click();
      await page.getByRole('button', { name: 'Delete note' }).first().click();
      await expect(page.getByRole('button', { name: 'Delete note' })).toHaveCount(0);
      await spacePlays(page, 'page');
    });

    test('accepting the last finding with the mouse leaves the page the keyboard, and Space plays', async ({ page }) => {
      await open(page, size);
      await page.getByRole('button', { name: 'Show the findings' }).click();
      const accept = page.getByRole('button', { name: /^Accept / });
      await accept.first().click();
      await expect(accept).toHaveCount(0);
      await spacePlays(page, 'page');
    });

    test('a chapter picked on the strip: Space plays, and Tab goes into that chapter', async ({ page }) => {
      await open(page, size, '/proof');
      await page.locator('main button[aria-label^="Chapter 2:"]').click();
      await chapterTwoDrawn(page);
      await spacePlays(page, 'page');
      await page.keyboard.press('Tab');
      await expect.poll(() => focused(page)).toBe('Show the findings');
    });
  });
}

for (const answer of ['Discard & continue', 'Save & continue']) {
  test(`a strip chapter picked over a typed note: ${answer} ends off the chapter list, and Space plays`, async ({ page }) => {
    await open(page, { width: 1440, height: 900 }, '/proof');
    await page.getByRole('textbox', { name: 'Add a note' }).fill('breath');
    await page.locator('main button[aria-label^="Chapter 2:"]').click();
    await page.waitForTimeout(900);
    await page.getByRole('button', { name: answer }).click();
    await chapterTwoDrawn(page);
    await spacePlays(page, 'row');
  });
}
