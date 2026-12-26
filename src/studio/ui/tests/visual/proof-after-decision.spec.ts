import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4446: what is left on screen, on focus and in the messages after a decision, a Reopen or an Undo on Proof.
test.use({ viewport: { width: 1440, height: 900 } });

const heading = (page: Page) => page.locator('aside[aria-label="Note"] h2');
const rows = (page: Page) => page.locator('section[aria-label="Notes"] tbody tr');
const messages = (page: Page) => page.getByRole('region', { name: 'Messages' });
const decision = (page: Page, name: string) => page.getByRole('group', { name: 'Resolution' }).getByRole('button', { name });

async function proof(page: Page): Promise<void> {
  await page.goto('/proof');
  await settlePage(page);
}

test('Reopen stays on the note, and only the newest decision is in the message', async ({ page }) => {
  await proof(page);
  const first = await heading(page).innerText();
  await decision(page, 'Defer').click();
  await expect(heading(page)).not.toHaveText(first);
  const second = await heading(page).innerText();
  // A press right after a saved decision is ignored as the second half of a double press (#3114).
  await page.waitForTimeout(900);
  await decision(page, 'Fine as read').click();
  await expect(messages(page)).toContainText(`${second} · Fine as read`);
  await expect(messages(page)).not.toContainText(`${first} · Defer`);
  await rows(page).filter({ hasText: first }).first().click();
  await expect(heading(page)).toHaveText(first);
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: 'Reopen' }).click();
  await expect(messages(page)).toContainText(`${first} · To review`);
  await expect(heading(page)).toHaveText(first);
});

test('a note without a time is named by its words in the message', async ({ page }) => {
  await proof(page);
  await rows(page).filter({ hasText: 'White Rabbit' }).filter({ hasText: '—' }).first().click();
  await decision(page, 'Defer').click();
  await expect(messages(page)).toContainText('White Rabbit · Defer');
  await expect(messages(page)).not.toContainText('— ·');
});

test('Undo from the message by keyboard goes back to the decision button, on the note it was taken from', async ({ page }) => {
  await proof(page);
  const first = await heading(page).innerText();
  await decision(page, 'Defer').press('Enter');
  await expect(heading(page)).not.toHaveText(first);
  await page.keyboard.press('F6');
  await expect(messages(page).getByRole('button', { name: 'Undo' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText(first);
  await expect(decision(page, 'Defer')).toBeFocused();
});

test('Undo from the message with the keyboard on a row goes back to the undone note’s row', async ({ page }) => {
  await proof(page);
  const notes = page.locator('section[aria-label="Notes"] tbody tr[data-row]');
  await notes.first().click();
  // The press opens the note's chapter, whose notes are read again: decide once they are the list (#4814).
  await expect(page).toHaveURL(/chapter=chapter-1/);
  await expect(notes).toHaveCount(4);
  const first = await heading(page).innerText();
  await expect(notes.first()).toBeFocused();
  await expect(decision(page, 'Fine as read')).toBeEnabled();
  await page.keyboard.press('w');
  await expect(heading(page)).not.toHaveText(first);
  await expect(notes.nth(1)).toBeFocused();
  await page.keyboard.press('F6');
  await expect(messages(page).getByRole('button', { name: 'Undo' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText(first);
  await expect(notes.first()).toBeFocused();
});

for (const size of [
  { width: 960, height: 600 },
  { width: 1024, height: 700 },
]) {
  test(`deciding with W from a take leaves the next note's focused control in view at ${size.width} x ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await proof(page);
    const take = page.getByRole('button', { name: /Play Take 1/ }).first();
    for (let at = 0; (await take.count()) === 0; at += 1) await rows(page).nth(at).click();
    const before = await heading(page).innerText();
    await take.focus();
    await page.keyboard.press('w');
    await expect(heading(page)).not.toHaveText(before);
    // In view is the topmost thing at its own middle: not under the shortcut bar or the pinned decision buttons.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const at = document.activeElement!;
          const box = at.getBoundingClientRect();
          return at !== document.body && at.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
        }),
      )
      .toBe(true);
  });
}
