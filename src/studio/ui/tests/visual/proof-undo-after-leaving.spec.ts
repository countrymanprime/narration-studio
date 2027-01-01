// Undo of a decision made before Proof was left shows on the Proof that is open when it is pressed (#4949).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

const panel = (page: Page) => page.locator('aside[aria-label="Note"]');
const selected = (page: Page) => page.locator('section[aria-label="Notes"] tr[aria-current="true"]');
const defer = (page: Page) => panel(page).getByRole('button', { name: /^Defer/ });
const go = (page: Page, name: string) =>
  page
    .getByRole('navigation')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();

async function decide(page: Page): Promise<string> {
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  await panel(page).locator('[role="group"][aria-label="Resolution"]').waitFor();
  const note = (await selected(page).textContent())!;
  await defer(page).click();
  await expect(defer(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(selected(page)).not.toHaveText(note);
  return note;
}
/** Another note than the decided one is chosen, so the Undo has to go back to it. */
async function chooseAnother(page: Page): Promise<void> {
  const other = page.locator('section[aria-label="Notes"] tbody tr[data-row]', { hasText: '00:00:31.900' });
  await other.click();
  await expect(other).toHaveAttribute('aria-current', 'true');
}
async function undone(page: Page, note: string): Promise<void> {
  await expect(selected(page)).toHaveText(note);
  await expect(defer(page)).toHaveAttribute('aria-pressed', 'false');
}

test('Ctrl+Z after leaving Proof and coming back shows the note undecided and selected, and says so', async ({ page }) => {
  const note = await decide(page);
  await go(page, 'Script');
  await go(page, 'Proof');
  await chooseAnother(page);
  await page.keyboard.press('Control+z');
  await undone(page, note);
  await expect(page.getByText(/^Undone: /).first()).toBeAttached();
});

test('Ctrl+Z on another page takes the decision back, stays there, and Proof is right when opened', async ({ page }) => {
  const note = await decide(page);
  await go(page, 'Script');
  await page.keyboard.press('Control+z');
  await expect(page.getByText(/^Undone: /).first()).toBeAttached();
  await expect(page).toHaveURL(/\/script/);
  await go(page, 'Proof');
  await page
    .locator('section[aria-label="Notes"] tbody tr[data-row]', { hasText: note.slice(0, 8) })
    .first()
    .click();
  await expect(defer(page)).toHaveAttribute('aria-pressed', 'false');
});

test('Undo of a note in another chapter opens that chapter on it', async ({ page }) => {
  const note = await decide(page);
  await go(page, 'Script');
  await go(page, 'Proof');
  await expect(selected(page)).toHaveCount(1);
  await selected(page).click();
  // The chapter is drawn before the next press: one pressed while the row's chapter is still opening is lost.
  await expect(page.locator('[data-chapter-picker]')).toHaveAccessibleName(/^Chapter: Chapter 1:/);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-chapter-picker]')).toHaveAccessibleName(/^Chapter: Chapter 2:/);
  await expect(selected(page)).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(page).toHaveURL(/chapter=chapter-1/);
  await undone(page, note);
});

test('Undo after coming back asks first about a note typed on another finding', async ({ page }) => {
  const note = await decide(page);
  await go(page, 'Script');
  await go(page, 'Proof');
  await chooseAnother(page);
  await panel(page).getByRole('textbox', { name: 'Add a note' }).fill('typed and not saved');
  await panel(page).getByRole('textbox', { name: 'Add a note' }).blur();
  await page.keyboard.press('Control+z');
  await page.getByRole('alertdialog', { name: 'Unsaved changes' }).getByRole('button', { name: 'Discard & continue' }).click();
  await undone(page, note);
});
