// A held note key walks the notes list and the page stays where it is; a held decision key decides once (#4857).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

const rows = (page: Page) => page.locator('section[aria-label="Notes"] tbody tr[data-row]');
const selected = (page: Page) => page.locator('section[aria-label="Notes"] tr[aria-selected="true"]');

async function proof(page: Page): Promise<void> {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  await page.locator('aside[aria-label="Note"] [role="group"][aria-label="Resolution"]').waitFor();
  await expect(rows(page)).toHaveCount(4);
  await rows(page).first().click();
}

/** Keys pressed and held: every `down` after the first is a repeat. */
async function hold(page: Page, key: string, times: number): Promise<void> {
  for (let i = 0; i < times; i += 1) await page.keyboard.down(key);
  await page.keyboard.up(key);
}

test('holding ↓ on a row walks to the last note with the keyboard, and no press is left to scroll the page', async ({ page }) => {
  await proof(page);
  // Heard after the app's own listeners: a press the app did not take would go on to scroll the page.
  await page.evaluate(() =>
    window.addEventListener('keydown', (event) => ((window as unknown as { taken: boolean[] }).taken ??= []).push(event.defaultPrevented)),
  );
  await hold(page, 'ArrowDown', 20);
  await expect(rows(page).last()).toHaveAttribute('aria-selected', 'true');
  await expect(selected(page)).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as { taken: boolean[] }).taken)).toEqual(Array(20).fill(true));
});

test('holding D decides one note', async ({ page }) => {
  await proof(page);
  await hold(page, 'd', 10);
  await expect(page.locator('section[aria-label="Notes"] tbody tr[data-row]', { hasText: 'Defer' })).toHaveCount(1);
});

test('after Keep editing refuses a note key, typing in Find in notes stays there and decides nothing', async ({ page }) => {
  await proof(page);
  await rows(page).nth(1).click();
  const note = page.getByRole('textbox', { name: 'Add a note' });
  await note.fill('Say it slower');
  await rows(page).nth(1).focus();
  await page.keyboard.press('j');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing' }).click();
  await note.fill('');
  await page.getByRole('button', { name: 'Find in notes' }).click();
  const find = page.getByRole('textbox', { name: 'Find in notes' });
  await find.pressSequentially('liceA');
  // The find pause, then the selection follows the list.
  await expect(selected(page)).toContainText('liceA');
  await find.pressSequentially('wp');
  await expect(find).toHaveValue('liceAwp');
  await expect(find).toBeFocused();
});

test('a held note key with typed text asks once', async ({ page }) => {
  await proof(page);
  await page.getByRole('textbox', { name: 'Add a note' }).fill('Say it slower');
  await selected(page).focus();
  await hold(page, 'ArrowDown', 10);
  await expect(page.getByRole('alertdialog')).toHaveCount(1);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});
