// A very long chapter or voice name ends in an ellipsis and keeps the list inside the window (#3838, #3954, #2878).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';
import { goToPage } from './drivers/shared';

const LONG = 'Verylongname '.repeat(200);

async function openVoiceFolders(page: Page): Promise<void> {
  await page.setViewportSize({ width: 320, height: 300 });
  await page.goto('/?mockVoiceFolders=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
}

// The mock's names are short, so the drawn text is swapped for a long one: what is measured is the layout around it.
const rename = (page: Page, from: string, to: string) =>
  page.evaluate(
    ([from, to]) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent === from) node.textContent = to!;
    },
    [from, to],
  );

test('a long voice name stays inside the voice button and its list at 320x300', async ({ page }) => {
  await openVoiceFolders(page);
  const button = page.getByRole('button', { name: /^Voice:/ });
  await expect(button).toContainText('Narrator');
  await rename(page, 'Narrator', LONG);
  const box = (await button.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await button.click();
  const list = page.getByRole('listbox', { name: 'Voices of this chapter' });
  await expect(list).toBeVisible();
  await rename(page, 'Narrator', LONG);
  expect(await list.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
});

test("the chapter list's notes stay inside the window at 320x300 and with a very long name", async ({ page }) => {
  await openVoiceFolders(page);
  await page.getByRole('button', { name: /^Chapter: / }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await menu
    .locator('[role="menuitemradio"] span')
    .first()
    .evaluate((element, name) => (element.textContent = name), LONG);
  const right = await menu.evaluate((element) =>
    Math.max(
      element.getBoundingClientRect().right,
      ...[...element.querySelectorAll('[data-chapter-detail]')].map((note) => note.getBoundingClientRect().right),
    ),
  );
  expect(right).toBeLessThanOrEqual(320);
});
