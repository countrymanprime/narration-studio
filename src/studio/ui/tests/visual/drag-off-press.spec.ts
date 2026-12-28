// A mouse press dragged off a button does nothing and gives the keyboard back to where it was, on every page (#4891).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

async function open(page: Page, url: string): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url);
  await settlePage(page);
}

/** Presses on the control, drags well off it and lets go. */
async function dragOff(page: Page, control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  const box = (await control.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 200, box.y + box.height + 200, { steps: 4 });
  await page.mouse.up();
}

const onPage = (page: Page) => page.evaluate(() => document.activeElement === document.body);

const PAGES = [
  { name: 'Proof', url: '/proof?chapter=chapter-1', button: (page: Page) => page.getByRole('button', { name: /^Show in REAPER/ }) },
  { name: 'Editing', url: '/editing/chapter-1', button: (page: Page) => page.getByRole('button', { name: 'Next chapter' }) },
  { name: 'the Booth', url: '/booth', button: (page: Page) => page.getByRole('button', { name: 'Next chapter' }) },
  { name: 'Settings', url: '/settings', button: (page: Page) => page.getByRole('button', { name: 'Test connection' }) },
] as const;

for (const at of PAGES) {
  test(`${at.name}: with nothing focused, the page keeps the keyboard`, async ({ page }) => {
    await open(page, at.url);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await dragOff(page, at.button(page));
    await expect.poll(() => onPage(page)).toBe(true);
  });
}

test('Proof: typing in a note, a press dragged off, and typing on lands in the note at the same place', async ({ page }) => {
  await open(page, '/proof?chapter=chapter-1');
  const note = page.getByRole('textbox', { name: 'Add a note' });
  await note.fill('helo');
  await note.press('ArrowLeft');
  await dragOff(page, page.getByRole('button', { name: /^Show in REAPER/ }));
  await expect(note).toBeFocused();
  await page.keyboard.type('l w');
  await expect(note).toHaveValue('hell wo');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('Settings: the keyboard goes back to the search box', async ({ page }) => {
  await open(page, '/settings');
  const search = page.getByRole('textbox', { name: 'Search settings' }).or(page.getByRole('searchbox', { name: 'Search settings' }));
  await search.focus();
  await dragOff(page, page.getByRole('button', { name: 'Recording & DAW' }));
  await expect(search).toBeFocused();
});

// Where Space plays, a scroll arrow gives the keyboard back once let go (#4932 point 5, which replaces the arrows' exception of #4891).
test('Editing: a waveform arrow held and then dragged off leaves the page the keyboard', async ({ page }) => {
  await open(page, '/editing/chapter-1');
  const arrow = page.locator('#wavedock').getByRole('button', { name: 'Scroll the waveform forward' });
  await dragOff(page, arrow);
  await expect.poll(() => onPage(page)).toBe(true);
});

/** Presses a menu button until its menu is open, then lets go well clear of it: a release on one of its rows picks it. */
async function dragOffMenu(page: Page, button: Locator): Promise<void> {
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.getByRole('menu')).toHaveCount(1);
  await page.mouse.move(box.x - 150, box.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('menu')).toHaveCount(0);
}

test('Editing: a menu opened and closed again by the same press leaves the page the keyboard', async ({ page }) => {
  await open(page, '/editing/chapter-1');
  await dragOffMenu(page, page.getByRole('button', { name: /^DAW tools/ }));
  await expect.poll(() => onPage(page)).toBe(true);
});

test('Proof: with text in a note, DAW tools pressed and dragged off, and typing on lands in the note', async ({ page }) => {
  await open(page, '/proof?chapter=chapter-1');
  const note = page.getByRole('textbox', { name: 'Add a note' });
  await note.fill('note');
  await dragOffMenu(page, page.getByRole('button', { name: /^DAW tools/ }));
  await expect(note).toBeFocused();
  await page.keyboard.type('w');
  await expect(note).toHaveValue('notew');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

const settingsSearch = (page: Page) => page.getByLabel('Search settings');

test('Settings: the words of a radio pressed and dragged off give the keyboard back', async ({ page }) => {
  await open(page, '/settings');
  await settingsSearch(page).focus();
  const words = page
    .locator('label')
    .filter({ hasText: /^Audacity/ })
    .first();
  await dragOff(page, words);
  await expect(settingsSearch(page)).toBeFocused();
});

test('Settings: a section summary pressed and dragged off gives the keyboard back', async ({ page }) => {
  await open(page, '/settings?mockDaw=Audacity');
  await settingsSearch(page).focus();
  await dragOff(page, page.locator('summary', { hasText: 'Set up Audacity' }).first());
  await expect(settingsSearch(page)).toBeFocused();
});

test('dragging off and back before letting go is a click', async ({ page }) => {
  await open(page, '/proof?chapter=chapter-1');
  const button = page.getByRole('button', { name: /^Defer/ });
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 100, box.y - 100);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.up();
  await expect(page.locator('section[aria-label="Notes"] tbody tr[data-row]').nth(1)).toHaveAttribute('aria-current', 'true');
});
