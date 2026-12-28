// Stepping chapters with the pointer held still (#4631): opening a chapter never scrolls the page, so the arrows stay under the pointer and every click lands.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const picker = (page: Page) => page.getByRole('button', { name: /^Chapter: / });

/** Clicks `name`'s own first place until the book ends that way; answers how many chapters it moved. */
async function stepThrough(page: Page, name: 'Next chapter' | 'Previous chapter', at: { x: number; y: number }): Promise<number> {
  const arrow = page.getByRole('button', { name });
  let moved = 0;
  while ((await arrow.getAttribute('aria-disabled')) !== 'true') {
    const before = (await picker(page).getAttribute('aria-label'))!;
    await page.mouse.click(at.x, at.y);
    await expect(picker(page), `click ${moved + 1} on ${name} landed`).not.toHaveAttribute('aria-label', before);
    moved += 1;
  }
  return moved;
}

const centre = async (page: Page, name: string) => {
  const box = (await page.getByRole('button', { name }).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

for (const size of [
  { width: 960, height: 640 },
  { width: 1200, height: 700 },
  { width: 1440, height: 900 },
]) {
  for (const name of ['Proof', 'Master & QC'] as const) {
    test(`every click lands stepping through the book on ${name} at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, name);
      // Master & QC draws the bar once a chapter's row is chosen; Proof opens on All chapters.
      if (name === 'Master & QC') await page.locator('tr[data-row]').first().click();
      else await page.getByRole('button', { name: 'Next chapter' }).click();
      await expect(picker(page)).toBeVisible();
      const next = await centre(page, 'Next chapter');
      expect(await stepThrough(page, 'Next chapter', next)).toBeGreaterThan(0);
      const previous = await centre(page, 'Previous chapter');
      expect(await stepThrough(page, 'Previous chapter', previous)).toBeGreaterThan(1);
    });
  }
}

test('Down in the Proof notes list still brings the selected note into view', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  const rows = page.locator('tr[data-row]');
  await rows.first().focus();
  const count = await rows.count();
  for (let i = 1; i < count; i += 1) await page.keyboard.press('ArrowDown');
  await expect(page.locator('tr[aria-current="true"]')).toBeInViewport();
});

// A link to a chapter's row shows it once; stepping away and back keeps the page still, and leaving the page works.
test('Master & QC opened by a link can be stepped and left', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 500 });
  await page.goto('/master#file=chapter-9');
  await settlePage(page);
  await expect(picker(page)).toBeVisible();
  const next = page.getByRole('button', { name: 'Next chapter' });
  const top = async () => Math.round((await next.boundingBox())!.y);
  await page.evaluate(() => document.querySelectorAll('*').forEach((el) => el.scrollTop && (el.scrollTop = 0)));
  const at = await top();
  await next.click();
  await page.getByRole('button', { name: 'Previous chapter' }).click();
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 9/);
  expect(await top()).toBe(at);
  await goToPage(page, 'Script');
});

// Opening a chapter leaves the note below a small window: a decision key shows it first, and only the next press marks it.
for (const { width, height, presses } of [
  { width: 960, height: 640, presses: 2 },
  { width: 1280, height: 720, presses: 1 },
]) {
  test(`W at ${width}x${height} marks the note only once it or its panel is on screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Proof');
    await page.getByRole('button', { name: 'Next chapter' }).click();
    await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 1/);
    const row = page.locator('tr[aria-current="true"]');
    await expect(row).toBeAttached();
    const marked = page.locator('[data-toast-text]', { hasText: /Fine as read/i });
    for (let press = 1; press < presses; press += 1) {
      await page.keyboard.press('w');
      await expect(row).toBeInViewport();
      await expect(marked).toHaveCount(0);
    }
    await page.keyboard.press('w');
    await expect(marked).toHaveCount(1);
  });
}

// A step replaces what Editing draws for the chapter round its bar: focus stays on the control that was used, and the chapter dialog is left to its mark (#4643).
const dialogs = (page: Page) => page.getByRole('dialog').or(page.getByRole('alertdialog'));

async function openEditing(page: Page) {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Editing');
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 1:/);
}

test('Editing: Next chapter by keyboard moves three chapters, and a choice in the list keeps the picker', async ({ page }) => {
  await openEditing(page);
  const next = page.getByRole('button', { name: 'Next chapter' });
  await next.focus();
  for (const n of [2, 3, 4]) {
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveAttribute('aria-label', new RegExp(`Chapter ${n}:`));
    await expect(next).toBeFocused();
  }
  await expect(page.locator('[data-overlay-announcer]')).toHaveText(/^Chapter 4:/);
  await expect(dialogs(page)).toHaveCount(0);
  await picker(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 5:/);
  await expect(picker(page)).toBeFocused();
});

test('Editing at 960x640: every click lands through the chapters with no track, and no dialog opens', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await openEditing(page);
  const next = await centre(page, 'Next chapter');
  expect(await stepThrough(page, 'Next chapter', next)).toBeGreaterThan(5);
  await expect(page.locator('#noaudio')).toBeVisible();
  // The arrow was clicked, so the keyboard is the page's and Space plays (#4932); it kept it before.
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body || document.activeElement?.tagName === 'MAIN')).toBe(true);
  await expect(dialogs(page)).toHaveCount(0);
});

test('Editing opened on a chapter with no track still asks', async ({ page }) => {
  await page.goto('/editing/chapter-4');
  await expect(dialogs(page)).toContainText('is not linked to a track');
});

// On a narrow window the bar has a line of its own from the start and nothing above it comes and goes, so three clicks at one point all land (#4645).
for (const name of ['Proof', 'Pickups'] as const) {
  for (const size of [
    { width: 360, height: 500 },
    { width: 560, height: 640 },
  ]) {
    test(`${name} at ${size.width}x${size.height} takes three clicks at one point from All chapters on`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, name);
      await expect(picker(page)).toHaveAttribute('aria-label', /All chapters/);
      await page.getByRole('button', { name: 'Next chapter' }).scrollIntoViewIfNeeded();
      const at = await centre(page, 'Next chapter');
      // Pickups steps from the chapter of the line on screen (#4395), and the mock's first line is in Chapter 3; Proof starts at the first chapter.
      const first = name === 'Pickups' ? 4 : 1;
      for (const n of [first, first + 1, first + 2]) {
        await page.mouse.click(at.x, at.y);
        await expect(picker(page)).toHaveAttribute('aria-label', new RegExp(`Chapter ${n}:`));
      }
    });
  }
}

test('Master & QC says the chapter for an arrow, not for a row of the table', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Master & QC');
  const announcer = page.locator('[data-overlay-announcer]');
  await page.locator('tr[data-row]').first().click();
  await page.keyboard.press('ArrowDown');
  await expect(picker(page)).toBeVisible();
  await page.waitForTimeout(800);
  await expect(announcer).not.toHaveText(/^Chapter/);
  await page.getByRole('button', { name: 'Next chapter' }).click();
  await expect(announcer).toHaveText(/^Chapter/);
});

// The chapter keys step wherever the keyboard is, and three quick presses move three chapters (#4703, #4704).
test('Master & QC: Alt+Down from a chapter arrow or the list button steps and never scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Master & QC');
  await page.locator('tr[data-row]').first().click();
  const next = page.getByRole('button', { name: 'Next chapter' });
  await next.click();
  const top = async () => Math.round((await next.boundingBox())!.y);
  const at = await top();
  const label = () => picker(page).getAttribute('aria-label');
  for (const [key, on] of [
    ['Alt+ArrowDown', next],
    ['Alt+ArrowDown', next],
    ['Alt+ArrowUp', next],
    ['Alt+ArrowDown', picker(page)],
  ] as const) {
    await on.focus();
    const before = await label();
    await page.keyboard.press(key);
    await expect(picker(page)).not.toHaveAttribute('aria-label', before!);
    await expect(on).toBeFocused();
    await expect(page.getByRole('menu')).toHaveCount(0);
    expect(await top()).toBe(at);
  }
});

test('Editing: three quick presses of Alt+Down move three chapters', async ({ page }) => {
  await openEditing(page);
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Alt+ArrowDown');
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 4:/);
});

// A page that does not step with Alt and an arrow keeps the chord as a way into the list, and it never scrolls (#4703).
for (const name of ['Proof', 'Booth'] as const) {
  test(`${name}: Alt+Down on the list button opens the list and does not scroll`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 640 });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, name);
    // Proof opens on All chapters: the bar is the same either way.
    await picker(page).focus();
    const top = async () => Math.round((await picker(page).boundingBox())!.y);
    const at = await top();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(page.getByRole('menu')).toBeVisible();
    expect(await top()).toBe(at);
  });
}

test('Master & QC: on the retail sample row Alt+Down does not scroll, and Alt+Up goes back to the last chapter', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Master & QC');
  const row = page.locator('tr[data-row]').last();
  await row.click();
  await row.focus();
  const top = async () => Math.round((await row.boundingBox())!.y);
  const at = await top();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(row).toHaveAttribute('aria-selected', 'true');
  expect(await top()).toBe(at);
  await page.keyboard.press('Alt+ArrowUp');
  await expect(picker(page)).toBeVisible();
  await expect(row).toHaveAttribute('aria-selected', 'false');
});

// A note pressed in All chapters is shown once: stepping away from its chapter and back keeps the page still (#4673 with #4631).
test('after pressing a note, stepping away and back keeps the arrows where they are', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await page.locator('tr[data-row]').first().click();
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 1/);
  await page.evaluate(() => document.querySelectorAll('*').forEach((el) => el.scrollTop && (el.scrollTop = 0)));
  const previous = page.getByRole('button', { name: 'Previous chapter' });
  const at = (await previous.boundingBox())!.y;
  await page.getByRole('button', { name: 'Next chapter' }).click();
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 2/);
  await previous.click();
  await expect(picker(page)).toHaveAttribute('aria-label', /Chapter 1/);
  expect((await previous.boundingBox())!.y).toBe(at);
});
