// Proof: a decision picked in the jump menu leaves the keyboard on the selected note's row, and Add note says it saved (#4892).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

const rows = (page: Page) => page.locator('section[aria-label="Notes"] tbody tr[data-row]');
const selected = (page: Page) => page.locator('section[aria-label="Notes"] tr[aria-current="true"]');
const note = (page: Page) => page.getByRole('textbox', { name: 'Add a note' });
const said = (page: Page, sentence: string) => page.locator('[data-overlay-announcer]').filter({ hasText: sentence });

async function proof(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  await note(page).waitFor();
  await expect(rows(page)).toHaveCount(4);
}

/** Opens the jump menu from wherever the keyboard is and picks "Fine as read" with Enter. */
async function fineFromTheMenu(page: Page): Promise<void> {
  await page.keyboard.press('Control+k');
  await page.getByRole('dialog').getByRole('combobox').fill('Fine as read');
  await expect(page.getByRole('option', { name: /^Fine as read/ })).toBeVisible();
  await page.keyboard.press('Enter');
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  const at = `${size.width}x${size.height}`;

  test(`from a note's text box, the keyboard lands on the next note's row and Space plays it (${at})`, async ({ page }) => {
    await proof(page, size);
    await note(page).focus();
    await fineFromTheMenu(page);
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(selected(page)).toBeFocused();
    await expect(selected(page)).toBeInViewport();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^Stop hearing/ })).toBeVisible();
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'true');
  });

  test(`with To review on and nothing focused, the keyboard lands on the row (${at})`, async ({ page }) => {
    await proof(page, size);
    await page.getByRole('button', { name: /^To review/ }).click();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await fineFromTheMenu(page);
    await expect(rows(page)).toHaveCount(3);
    await expect(selected(page)).toBeFocused();
  });

  test(`on the last note in the list, the keyboard lands on its row (${at})`, async ({ page }) => {
    await proof(page, size);
    await rows(page).last().click();
    await fineFromTheMenu(page);
    await expect(rows(page).last()).toContainText('Fine as read');
    await expect(rows(page).last()).toBeFocused();
  });

  test(`a decision that empties the list gives the page the keyboard and says so (${at})`, async ({ page }) => {
    await proof(page, size);
    await page.getByRole('button', { name: /^To review/ }).click();
    for (let left = 4; left > 0; left -= 1) {
      await fineFromTheMenu(page);
      await expect(rows(page)).toHaveCount(left - 1);
      // A press in the moment after a saved decision is ignored (#3114).
      await page.waitForTimeout(500);
    }
    await expect(page.locator('main')).toBeFocused();
    await expect(said(page, 'No notes left in this list.')).toHaveCount(1);
  });

  test(`Discard & continue over a typed note leaves the keyboard on the row (${at})`, async ({ page }) => {
    await proof(page, size);
    await note(page).fill('Typed but not saved.');
    await fineFromTheMenu(page);
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard & continue' }).click();
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(selected(page)).toBeFocused();
  });

  test(`Save & continue says the note was added (${at})`, async ({ page }) => {
    await proof(page, size);
    await note(page).fill('Check the name.');
    await fineFromTheMenu(page);
    await page.getByRole('alertdialog').getByRole('button', { name: 'Save & continue' }).click();
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(selected(page)).toBeFocused();
    await expect(said(page, 'Note added.')).toHaveCount(1);
  });

  test(`Keep editing goes back to the text box (${at})`, async ({ page }) => {
    await proof(page, size);
    await note(page).fill('Typed but not saved.');
    await fineFromTheMenu(page);
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing' }).click();
    await expect(note(page)).toBeFocused();
    await expect(note(page)).toHaveValue('Typed but not saved.');
  });

  test(`the decision the note already has leaves the keyboard on its row (${at})`, async ({ page }) => {
    await proof(page, size);
    await fineFromTheMenu(page);
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'true');
    // A press in the moment after a saved decision is ignored (#3114).
    await page.waitForTimeout(500);
    await rows(page).first().click();
    await note(page).focus();
    await fineFromTheMenu(page);
    await expect(rows(page).first()).toBeFocused();
  });

  for (const way of ['the jump menu', 'its button'] as const) {
    test(`a decision from ${way} that is not saved says so where it is seen (${at})`, async ({ page }) => {
      await page.addInitScript(() => {
        (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
          findingsReview: async () => {
            throw new Error('the database is locked');
          },
        };
      });
      await proof(page, size);
      if (way === 'the jump menu') await fineFromTheMenu(page);
      else {
        await page.getByRole('button', { name: /^Fine as read/ }).focus();
        await page.keyboard.press('Enter');
      }
      const message = page.getByText('Not saved: the database is locked');
      // Once, in the floating message: the panel says nothing of it.
      await expect(message.filter({ visible: true })).toHaveCount(1);
      await expect(message.filter({ visible: true })).toBeInViewport();
      await expect(page.locator('aside[aria-label="Note"]').getByText('Not saved:')).toHaveCount(0);
      if (way === 'the jump menu') await expect(rows(page).first()).toBeFocused();
      await expect(rows(page).first()).toContainText('To review');
    });
  }

  test(`a saved decision takes down the message of one that was not, the decision the note already has too (${at})`, async ({ page }) => {
    await page.addInitScript(() => {
      const host = window as unknown as {
        __NARRATION_MOCK_BASE__: { findingsReview: (request: { status: string }) => Promise<unknown> };
        __NARRATION_MOCK_OVERRIDES__: Record<string, unknown>;
      };
      host.__NARRATION_MOCK_OVERRIDES__ = {
        findingsReview: async (request: { status: string }) => {
          if (request.status === 'dismissed') throw new Error('the database is locked');
          return host.__NARRATION_MOCK_BASE__.findingsReview(request);
        },
      };
    });
    await proof(page, size);
    const button = (name: RegExp) => page.getByRole('button', { name });
    const refused = page.getByText('Not saved: the database is locked').filter({ visible: true });
    await button(/^Defer/).click();
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'true');
    // A press in the moment after a saved decision is ignored (#3114).
    await page.waitForTimeout(500);
    await rows(page).first().click();
    await button(/^Fine as read/).click();
    await expect(refused).toHaveCount(1);
    await button(/^Defer/).click();
    await expect(refused).toHaveCount(0);
  });

  test(`Add note says it saved (${at})`, async ({ page }) => {
    await proof(page, size);
    await note(page).fill('Check the name.');
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(said(page, 'Note added.')).toHaveCount(1);
  });
}
