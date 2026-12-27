// On Editing and Proof a click on a tool gives the keyboard back, so Space plays rather than pressing the tool again (#4932).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

async function open(page: Page, url: string, size = { width: 1440, height: 900 }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(url);
  await settlePage(page);
  // Some browser builds start with the pointer at the top left, over the icon rail, which opens over the page's buttons.
  await page.mouse.move(size.width - 60, size.height - 60);
}

const focused = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement;
    if (!at || at === document.body || at.tagName === 'MAIN') return 'page';
    return at.getAttribute('aria-label') ?? at.textContent?.trim().slice(0, 40) ?? at.tagName;
  });

/** Waits out the moves a click sets off, then says where the keyboard is. */
async function after(page: Page): Promise<string> {
  await page.waitForTimeout(400);
  return focused(page);
}

const EDITING = ['Zoom in', 'Scroll the waveform forward', 'Next chapter'] as const;
const PROOF = ['Zoom in', 'Next chapter'] as const;

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  const at = `${size.width}x${size.height}`;
  for (const [path, names] of [
    ['/editing/chapter-1', EDITING],
    ['/proof?chapter=chapter-1', PROOF],
  ] as const) {
    for (const name of names) {
      test(`${path}: after a click on ${name} the page has the keyboard (${at})`, async ({ page }) => {
        await open(page, path, size);
        await page.getByRole('button', { name, exact: true }).first().click();
        expect(await after(page)).toBe('page');
      });
      test(`${path}: Enter on ${name} leaves the keyboard on it (${at})`, async ({ page }) => {
        await open(page, path, size);
        await page.getByRole('button', { name, exact: true }).first().focus();
        await page.keyboard.press('Enter');
        expect(await after(page)).toBe(name);
      });
    }
  }
}

test('Proof: type in Add a note, click a zoom button, type on: the text goes on at the same place', async ({ page }) => {
  await open(page, '/proof?chapter=chapter-1');
  const note = page.getByRole('textbox', { name: 'Add a note' });
  await note.fill('helo');
  await note.press('ArrowLeft');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(note).toBeFocused();
  await page.keyboard.type('l');
  await expect(note).toHaveValue('hello');
});

for (const to of ['Editing', 'Proof'] as const) {
  test(`${to}: arriving by the navigation leaves the keyboard on the page`, async ({ page }) => {
    await open(page, '/');
    await goToPage(page, to);
    expect(await after(page)).toBe('page');
  });
}

test('the Booth is not part of it: a click leaves its button the keyboard', async ({ page }) => {
  await open(page, '/booth');
  await page.getByRole('button', { name: 'Next chapter' }).click();
  await page.waitForTimeout(400);
  expect(await focused(page)).not.toBe('page');
});

/** Editing plays: its transport says Pause. */
const playing = (page: Page) => page.getByRole('button', { name: /^Pause/ });

for (const name of [
  'Zoom in',
  'Zoom out',
  'Scroll the waveform forward',
  'Go to the previous word',
  'Go to the next word',
  'Silence output',
  /^3 takes/,
] as const) {
  test(`Editing: click ${name}, press Space: it plays`, async ({ page }) => {
    await open(page, '/editing/chapter-1');
    await page
      .getByRole('button', { name, exact: typeof name === 'string' })
      .first()
      .click();
    expect(await after(page)).toBe('page');
    await page.keyboard.press('Space');
    await expect(playing(page).first()).toBeVisible();
  });
}

test('Editing: Tab to Delete, click Zoom in, press Space: it plays and nothing is deleted', async ({ page }) => {
  await open(page, '/editing/chapter-1');
  await page.getByRole('button', { name: /^Delete words/ }).focus();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  expect(await after(page)).toBe('page');
  await page.keyboard.press('Space');
  await expect(playing(page).first()).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

for (const name of [/^Hear it/, /^To review/, 'Zoom in'] as const) {
  test(`Proof: click ${name}, press Space: it plays`, async ({ page }) => {
    await open(page, '/proof?chapter=chapter-1');
    await page
      .getByRole('button', { name, exact: typeof name === 'string' })
      .first()
      .click();
    expect(await after(page)).toBe('page');
    await page.keyboard.press('Space');
    // Space after a click on Hear it stops what that click started; after the others it starts it.
    await expect(page.getByRole('button', { name: /^Stop hearing/ })).toHaveCount(String(name).includes('Hear') ? 0 : 1);
  });
}

test('Editing: a chapter picked from the list with the mouse leaves the page the keyboard; with the keyboard, the list button', async ({ page }) => {
  await open(page, '/editing/chapter-1');
  const picker = page.getByRole('button', { name: /^Chapter: / });
  await picker.click();
  await page.getByRole('menuitemradio', { name: /Chapter 2/ }).click();
  expect(await after(page)).toBe('page');
  await picker.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitemradio', { name: /Chapter 1\b/ }).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await expect(picker).toBeFocused();
});

// A finger's click comes after its release, and only then takes the keyboard.
test.describe('with a finger', () => {
  test.use({ hasTouch: true });

  for (const [path, names] of [
    ['/editing/chapter-1', ['Zoom in', 'Zoom out', 'Scroll the waveform forward', 'Zoom in', 'Next chapter']],
    ['/proof?chapter=chapter-1', ['Zoom in', 'Zoom out', 'Zoom in', 'Next chapter']],
  ] as const) {
    test(`${path}: after each of several taps the page has the keyboard`, async ({ page }) => {
      await open(page, path);
      for (const name of names) {
        await page.getByRole('button', { name, exact: true }).first().tap();
        expect(await after(page), name).toBe('page');
      }
    });
  }
});

test('Editing: Play the selection goes with its bar, and the keyboard goes back to the script', async ({ page }) => {
  await open(page, '/editing/chapter-1');
  const words = page.locator('[data-k]');
  await words.nth(30).click();
  await words.nth(33).click({ modifiers: ['Shift'] });
  const before = await focused(page);
  const play = page.getByRole('toolbar', { name: 'Selection', exact: true }).getByRole('button', { name: 'Play the selection' });
  await play.click();
  await expect(play).toHaveCount(0);
  expect(await after(page)).toBe(before);
});

const where = (page: Page) =>
  page
    .evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim().slice(0, 40))
    // The chapter list is named for the chapter on screen.
    .then((name) => name?.replace(/^Chapter: .*/, 'Chapter list'));

for (const name of ['Next chapter', 'Scroll the waveform forward', 'Zoom in'] as const) {
  test(`Editing: click ${name}, then Tab goes on from it`, async ({ page }) => {
    await open(page, '/editing/chapter-1');
    const button = page.getByRole('button', { name, exact: true }).first();
    await button.focus();
    await page.keyboard.press('Tab');
    const next = await where(page);
    await button.click();
    expect(await after(page)).toBe('page');
    await page.keyboard.press('Tab');
    expect(await where(page)).toBe(next);
  });
}

test('Proof: from an empty Add a note, click Next chapter, press Space: it plays and no list opens', async ({ page }) => {
  await open(page, '/proof?chapter=chapter-1');
  await page.getByRole('textbox', { name: 'Add a note' }).click();
  await page.getByRole('button', { name: 'Next chapter', exact: true }).click();
  expect(await after(page)).toBe('page');
  await page.keyboard.press('Space');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Stop hearing/ })).toHaveCount(1);
  expect(await after(page)).toBe('page');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /^Stop hearing/ })).toHaveCount(0);
});

for (const [from, name] of [
  [4, 'Previous chapter'],
  [6, 'Next chapter'],
] as const) {
  test(`Proof: ${name} to a chapter with no notes leaves the page the keyboard, not the chapter list`, async ({ page }) => {
    await open(page, `/proof?chapter=chapter-${from}`);
    const arrow = page.getByRole('button', { name, exact: true });
    await arrow.click();
    await page.waitForTimeout(600);
    expect(await after(page)).toBe('page');
    await page.keyboard.press('Tab');
    const went = await where(page);
    await arrow.focus();
    await page.keyboard.press('Tab');
    expect(went).toBe(await where(page));
  });
}
