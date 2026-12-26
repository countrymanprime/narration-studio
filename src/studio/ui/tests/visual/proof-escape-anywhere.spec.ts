// Escape leaves Proof's chapter from any control, unless something of the control's own is open (#4023).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1440, height: 900 } });

async function openChapter(page: Page): Promise<void> {
  await page.goto('/proof?chapter=chapter-1&mockChapterLink=confirmed');
  await settlePage(page);
  await page.getByText('Recording check', { exact: true }).waitFor({ timeout: 20_000 });
}
const allChapters = (page: Page) => page.getByText('Open notes, by chapter');

for (const [name, control] of [
  ['a waveform slider', (page: Page) => page.getByRole('slider', { name: 'Window start' })],
  ['the sort list', (page: Page) => page.getByRole('combobox', { name: 'Sort notes' })],
  ['the type list', (page: Page) => page.getByRole('combobox', { name: 'Type of finding' })],
  ['the empty decision note', (page: Page) => page.getByRole('textbox', { name: /Note with the decision/ })],
  ['the empty note box', (page: Page) => page.getByRole('textbox', { name: 'Add a note' })],
] as const) {
  test(`Escape from ${name} goes back to All chapters`, async ({ page }) => {
    await openChapter(page);
    await control(page).focus();
    await page.keyboard.press('Escape');
    await expect(allChapters(page)).toBeVisible();
  });
}

// The decision's note is kept with its finding (#4761), so leaving asks nothing and it is there on coming back.
test('Escape from a typed decision note leaves, and the note is there on coming back', async ({ page }) => {
  await openChapter(page);
  const note = page.getByRole('textbox', { name: /Note with the decision/ });
  await note.fill('Held note.');
  await page.keyboard.press('Escape');
  await expect(allChapters(page)).toBeVisible();
  // Out of the box, or the arrow would only move the caret.
  const picker = page.getByRole('button', { name: /^Chapter: .*\. Change chapter$/ });
  await picker.focus();
  await page.keyboard.press('ArrowRight');
  await expect(picker).toContainText('Chapter 1');
  await expect(note).toHaveValue('Held note.');
});

test('Escape with a reply typed asks first, and Keep editing keeps it', async ({ page }) => {
  await openChapter(page);
  const reply = page.getByRole('textbox', { name: 'Add a note' });
  await reply.fill('Held reply.');
  await page.keyboard.press('Escape');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^Keep editing/ })
    .click();
  await expect(reply).toHaveValue('Held reply.');
  await expect(allChapters(page)).toHaveCount(0);
});

// The two quick presses of #4023: a step straight after Escape opens the chapter just left, not the one after it.
test('a step pressed with Escape opens the chapter last looked at', async ({ page }) => {
  await openChapter(page);
  await page.getByRole('button', { name: 'Compare with the script' }).focus();
  await page.evaluate(() => {
    for (const key of ['Escape', 'ArrowRight']) document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true }));
  });
  await expect(page.getByRole('button', { name: /^Chapter: .*\. Change chapter$/ })).toContainText('Chapter 1');
  await expect(allChapters(page)).toHaveCount(0);
});

test('Escape over a half typed vocabulary term clears the box and stays, and the next one leaves', async ({ page }) => {
  await openChapter(page);
  await page.getByRole('button', { name: 'Compare with the script' }).click();
  const term = page.getByRole('textbox', { name: 'Add a vocabulary term' });
  await term.fill('Cheshire');
  await page.keyboard.press('Escape');
  await expect(term).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Remove Cheshire' })).toHaveCount(0);
  await expect(allChapters(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(allChapters(page)).toBeVisible();
});

test('the Escape of an input method composing leaves nothing', async ({ page }) => {
  await openChapter(page);
  const note = page.getByRole('textbox', { name: /Note with the decision/ });
  await note.focus();
  await note.dispatchEvent('keydown', { key: 'Escape', code: 'Escape', isComposing: true, bubbles: true });
  await page.waitForTimeout(300);
  await expect(allChapters(page)).toHaveCount(0);
});

test('after Discard & continue from the reply box the keyboard is on the chapter stepper', async ({ page }) => {
  await openChapter(page);
  await page.getByRole('textbox', { name: 'Add a note' }).fill('Dropped reply.');
  await page.keyboard.press('Escape');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^Discard/ })
    .click();
  await expect(allChapters(page)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Chapter: .*\. Change chapter$/ })).toBeFocused();
});
