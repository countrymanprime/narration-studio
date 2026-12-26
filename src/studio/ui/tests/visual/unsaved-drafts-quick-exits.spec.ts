// Two exits pressed within the settle of a focused text box (40 ms) put one question, the first exit's, and the focus stays in it (#3613).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

test.use({ viewport: { width: 1440, height: 900 } });

type Exit = 'back' | 'nav';

async function startEntryEdit(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  // Two steps of history, so a second Back that was acted on would land a page further.
  await goToPage(page, 'Pickups');
  await goToPage(page, 'Production');
  await goToPage(page, 'Story Bible');
  await page.getByRole('button', { name: 'Edit this entry' }).click();
  await page.getByRole('textbox', { name: 'Description' }).fill('Typed but not saved.');
}

/** Both exits in one turn of the page, so neither waits for the other: what a quick pair of presses does at its closest. */
const press = (page: Page, exits: readonly Exit[]) =>
  page.evaluate((list) => {
    for (const exit of list) {
      if (exit === 'back')
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true, bubbles: true }),
        );
      else [...document.querySelectorAll<HTMLElement>('nav a, nav button')].find((item) => item.textContent?.trim().startsWith('Script'))!.click();
    }
  }, exits);

for (const [name, exits, lands] of [
  ['Back then the nav', ['back', 'nav'], 'Production'],
  ['the nav then Back', ['nav', 'back'], 'Script'],
  ['Back twice', ['back', 'back'], 'Production'],
] as const) {
  test(`${name} asks once, keeps the focus in the question and goes where the first exit went`, async ({ page }) => {
    await startEntryEdit(page);
    await press(page, exits);
    const question = page.getByRole('alertdialog');
    await expect(question).toHaveCount(1);
    // A focus fight shows as the focus leaving the question again and again: read it over a stretch, not once.
    for (let look = 0; look < 6; look += 1) {
      expect(await question.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
      await page.waitForTimeout(50);
    }
    await question.getByRole('button', { name: 'Discard & continue' }).click();
    await expect(page.getByRole('heading', { level: 1, name: lands })).toBeVisible();
    await page.waitForTimeout(300);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: lands })).toBeVisible();
  });
}
