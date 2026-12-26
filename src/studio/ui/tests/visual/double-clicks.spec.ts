import { expect, test, type Locator, type Page } from '@playwright/test';
import { boardRow, goToPage, openBooth, openMaster, openProduction } from './drivers/shared';
import { settlePage } from './helpers/settle';

// A held Enter or a second click acts once, and never on what the first one uncovered (#4610, #4611, #4612, #4618, #4619): real events, which synthetic ones cannot show.
async function open(page: Page, name: Parameters<typeof goToPage>[1]) {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, name);
}

/** How many clicks reach the page while `run` happens: a stopped second click never gets past the window. */
async function clicksDuring(page: Page, run: () => Promise<void>): Promise<number> {
  await page.evaluate(() => {
    const seen = window as unknown as { clicks: number; counting?: boolean };
    seen.clicks = 0;
    if (!seen.counting) document.addEventListener('click', () => (seen.clicks += 1), true);
    seen.counting = true;
  });
  await run();
  await page.waitForTimeout(300);
  return page.evaluate(() => (window as unknown as { clicks: number }).clicks);
}

const twice = (target: Locator) => target.dblclick({ delay: 30 });

test('Story Bible / a double click on a Sort item over a row presses only the item', async ({ page }) => {
  await open(page, 'Story Bible');
  await page.getByRole('button', { name: /^Sort: / }).click();
  const item = page.getByRole('menuitemradio', { name: 'Most mentioned' });
  await item.waitFor();
  expect(await clicksDuring(page, () => twice(item))).toBe(1);
  await expect(page.getByRole('button', { name: 'Sort: Most mentioned' })).toBeVisible();
  // A separate click a moment later works at once.
  expect(await clicksDuring(page, () => page.getByRole('button', { name: /^Sort: / }).click())).toBe(1);
});

test('Production / a double click on a right-click menu item presses only the item', async ({ page }) => {
  await openProduction(page);
  await boardRow(page, /^Chapter 1\b/)
    .getByRole('cell')
    .first()
    .click({ button: 'right' });
  const item = page.getByRole('menuitem', { name: 'Set status: Recording' });
  await item.waitFor();
  expect(await clicksDuring(page, () => twice(item))).toBe(1);
});

test('Story Bible / a double click on Clear filters presses nothing behind it', async ({ page }) => {
  await open(page, 'Story Bible');
  await page
    .getByRole('searchbox')
    .or(page.getByRole('textbox', { name: /search/i }))
    .first()
    .fill('zzzz');
  const clear = page.getByRole('button', { name: 'Clear filters' });
  await clear.waitFor();
  expect(await clicksDuring(page, () => twice(clear))).toBe(1);
});

test('Master & QC / a double click on Choose files starts no job', async ({ page }) => {
  // Tall, so the table needs no scrolling into view and the header stays under the pointer.
  await page.setViewportSize({ width: 1280, height: 2400 });
  await page.goto('/');
  await settlePage(page);
  await openMaster(page);
  const panel = page.getByRole('region', { name: 'Master to spec' });
  const choose = panel.getByRole('button', { name: 'Choose files to master…' });
  // At its right end, where "Master & encode" takes its place once the picker has answered: then the second click of the same double click.
  await choose.scrollIntoViewIfNeeded();
  const box = (await choose.boundingBox())!;
  await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2);
  await expect(panel.getByRole('button', { name: 'Master & encode' })).toBeVisible();
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await expect(panel.getByRole('table', { name: 'Files to export' })).toBeVisible();
  await page.waitForTimeout(600);
  // Counted once, not retried: the mock's job is over in a few seconds, and a retry would wait it out.
  expect(await page.getByRole('dialog').or(page.getByRole('alertdialog')).count()).toBe(0);
  expect(await panel.getByRole('button', { name: 'Cancel' }).count()).toBe(0);
});

test('Pickups / a double click on Mark recorded, and on Mark open again, is one change', async ({ page }) => {
  await open(page, 'Pickups');
  const recorded = page.getByRole('button', { name: 'Mark recorded' });
  const reopen = page.getByRole('button', { name: 'Mark open again' });
  await recorded.first().waitFor();
  const [open0, done0] = [await recorded.count(), await reopen.count()];
  await twice(recorded.first());
  await page.waitForTimeout(600);
  await expect(recorded).toHaveCount(open0 - 1);
  await expect(reopen).toHaveCount(done0 + 1);
  await twice(reopen.first());
  await page.waitForTimeout(600);
  await expect(recorded).toHaveCount(open0);
  await expect(reopen).toHaveCount(done0);
});

test('Booth / a double click on a word, or past the end of a line, chooses that word', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await openBooth(page);
  const current = page.locator('[data-booth-text] [data-current]');
  await current.waitFor();
  const words = page.locator('[data-booth-text] p[data-paragraph]:not([data-heading]) [data-word]');
  // A word well below the reading line, so the text moves under the pointer after the first click.
  const at = await words.evaluateAll((all) => all.findIndex((word) => word.getBoundingClientRect().top > window.innerHeight * 0.7));
  const far = words.nth(at);
  const text = await far.textContent();
  const box = (await far.boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2, { delay: 30 });
  await page.waitForTimeout(800);
  await expect(current).toHaveText(text!);
  // The space past the end of a line that is on screen, below the reading line.
  const end = await page.locator('[data-booth-text] p[data-paragraph]:not([data-heading])').evaluateAll((all) => {
    for (const p of all) {
      const words = [...p.querySelectorAll('[data-word]')];
      const right = p.getBoundingClientRect().right;
      for (const [i, word] of words.entries()) {
        const box = word.getBoundingClientRect();
        // The last word of a line, with room after it.
        const next = words[i + 1]?.getBoundingClientRect();
        if (next && Math.abs(next.top - box.top) < box.height / 2) continue;
        if (box.top > window.innerHeight * 0.45 && box.bottom < window.innerHeight * 0.85 && right - box.right > 8)
          return { x: right - 3, y: box.top + box.height / 2, word: word.textContent };
      }
    }
    return null;
  });
  expect(end).not.toBeNull();
  await page.mouse.dblclick(end!.x, end!.y, { delay: 30 });
  await page.waitForTimeout(800);
  await expect(current).toHaveText(end!.word!);
});

test('Story Bible / a held Enter on Rescan rescans once', async ({ page }) => {
  await open(page, 'Story Bible');
  await page.getByRole('table', { name: 'Story Bible entries' }).locator('[data-entry-id]').filter({ hasText: 'Alice' }).first().click();
  const rescan = page.getByRole('button', { name: 'Rescan occurrences' });
  await rescan.focus();
  const clicks = await clicksDuring(page, async () => {
    // A key already down sends `repeat` keydowns.
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.down('Enter');
      await page.waitForTimeout(100);
    }
    await page.keyboard.up('Enter');
  });
  expect(clicks).toBe(1);
  expect(await clicksDuring(page, () => page.keyboard.press('Enter'))).toBe(1);
});

/** Real clicks of one run, as fast as a narrator steps: the system counts them 1, 2, 3 and on. */
async function quickly(page: Page, target: Locator, times: number) {
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let clickCount = 1; clickCount <= times; clickCount += 1) {
    await page.mouse.down({ clickCount });
    await page.mouse.up({ clickCount });
    await page.waitForTimeout(130);
  }
}

// A stepping arrow is drawn again by its own step: it must not count as a button that went away.
test('Booth / five quick clicks on Next chapter end on Chapter 5', async ({ page }) => {
  // Wide enough for the header to leave the arrow where it is, whatever the chapter is called.
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'Booth');
  await page.locator('[data-booth-text] [data-current]').waitFor();
  await quickly(page, page.getByRole('button', { name: 'Next chapter' }), 5);
  await expect(page.getByRole('button', { name: /^Chapter: Chapter 5\b.*Change chapter$/ })).toBeVisible();
});

test('Proof / three quick clicks on Next note end on the fourth note', async ({ page }) => {
  await open(page, 'Proof');
  const rows = page.getByRole('region', { name: 'Notes' }).locator('tr[data-row]');
  await rows.first().waitFor();
  await quickly(page, page.getByRole('button', { name: 'Next note' }), 3);
  await expect(rows.nth(3)).toHaveAttribute('aria-selected', 'true');
});

// A shut drawer is still on screen while it slides out: the second click must not land on the text behind it (#4650).
for (const delay of [30, 150]) {
  test(`Script / a double click on a chapter in the drawer, ${delay} ms apart, selects nothing`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 640 });
    await open(page, 'Script');
    await page.getByRole('button', { name: 'Chapters', exact: true }).click();
    const row = page.locator('[data-panel="chapters"] button[data-jump]').nth(2);
    // The drawer has slid in once focus is in it.
    await expect(page.locator('[data-panel="chapters"] button:focus')).toHaveCount(1);
    await row.dblclick({ delay });
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => String(getSelection()))).toBe('');
    await expect(page.locator('#reader h2:focus')).toHaveCount(1);
    await expect(page.locator('[data-script-columns]')).not.toHaveAttribute('data-drawer');
  });
}

test('Script / a double click on Close in the side drawer opens and selects nothing', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await open(page, 'Script');
  await page.getByRole('button', { name: 'Words, Story Bible and marks' }).click();
  await page.waitForTimeout(400);
  const close = page.locator('[data-panel="rail"]').getByRole('button', { name: 'Close' });
  expect(await clicksDuring(page, () => twice(close))).toBe(1);
  expect(await page.evaluate(() => String(getSelection()))).toBe('');
  await expect(page.locator('[data-script-columns]')).not.toHaveAttribute('data-drawer');
});
