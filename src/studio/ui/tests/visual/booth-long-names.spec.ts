// A very long chapter or voice name ends in an ellipsis and keeps the list inside the window (#3838, #3954, #2878).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';
import { goToPage, openEnginePanel } from './drivers/shared';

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

const LONG_CHARACTER = 'Maximiliana Featherstonehaugh '.repeat(6);

async function openAt1440(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?mockVoiceFolders=1');
  await settlePage(page);
}

test('a long character name keeps the side panel row and its play button inside the window', async ({ page }) => {
  await openAt1440(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(page.locator('[data-speaker="Alice"]')).toBeVisible();
  await rename(page, 'Alice', LONG_CHARACTER);
  // The tag stays one line, not a tall oval.
  expect((await page.locator('[data-speaker="Alice"] > *').boundingBox())!.height).toBeLessThan(40);
  const right = await page
    .locator('[data-speaker]')
    .first()
    .evaluate((chip) => {
      const row = chip.closest('[data-voice-key]')?.parentElement ?? chip.parentElement!.parentElement!;
      return Math.max(...[...row.querySelectorAll('button')].map((button) => button.getBoundingClientRect().right));
    });
  expect(right).toBeLessThanOrEqual(1440);
  await rename(page, LONG_CHARACTER, 'M'.repeat(90));
  const unbroken = await page.locator('[data-speaker="Alice"]').evaluate((chip) => {
    const row = chip.parentElement!.parentElement!;
    return Math.max(...[...row.querySelectorAll('button')].map((button) => button.getBoundingClientRect().right));
  });
  expect(unbroken).toBeLessThanOrEqual(1440);
});

test('a long character tag on the Voices card stops before the switch', async ({ page }) => {
  await openAt1440(page);
  await openEnginePanel(page);
  const table = page.getByRole('table', { name: /^Voices of / });
  const row = table.getByRole('row', { name: /Extras/ });
  await row.scrollIntoViewIfNeeded();
  await rename(page, 'Hatter', LONG_CHARACTER);
  const tag = (await row.locator('[data-speaker-tag]').first().boundingBox())!;
  const toggle = (await row.getByRole('switch').boundingBox())!;
  expect(tag.x + tag.width).toBeLessThanOrEqual(toggle.x);
});

test('a long character name stays inside the voice list', async ({ page }) => {
  await openVoiceFolders(page);
  await page.getByRole('button', { name: /^Voice:/ }).click();
  const list = page.getByRole('listbox', { name: 'Voices of this chapter' });
  await expect(list.getByRole('option', { name: /Alice/ })).toBeVisible();
  await rename(page, 'Alice', 'M'.repeat(400));
  expect(await list.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
});
