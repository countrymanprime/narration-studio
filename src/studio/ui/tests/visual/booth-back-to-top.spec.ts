// #5039, #5144: back to the top of a chapter in one step, from the button the keys bring, Home or the right-click menu. It starts nothing and shifts no layout; the button is drawn only with the keys and once the top has left the screen.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

const record = (page: Page) => page.getByRole('button', { name: /^Record$/ });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });
const floating = (page: Page) => page.getByRole('button', { name: 'Back to top', exact: true });
const current = (page: Page) => page.locator('[data-booth-text] [data-state="cur"]').first().getAttribute('data-unit');
const box = async (locator: ReturnType<typeof floating>) => (await locator.boundingBox())!;
const starts = (page: Page) => page.evaluate(() => (window.__hostCalls ?? []).filter((call) => /^readAloudRecordStart/.test(call.name)).length);
const line = (page: Page) => page.locator('[data-record-place]');
const keys = (page: Page) => page.getByRole('button', { name: 'Keys', exact: true });

async function booth(page: Page, query = ''): Promise<void> {
  await page.goto(`/?mockCallLog=1${query}`);
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await expect(page.locator('[data-booth-text] [data-state="cur"]').first()).toBeVisible();
}

/** Steps down the chapter until its first paragraph has left the screen, then keeps the keys shown. */
async function keysBelowTheTop(page: Page): Promise<void> {
  await keys(page).click();
  for (let i = 0; i < 40 && !(await floating(page).isVisible()); i++) await page.keyboard.press('ArrowDown');
  await expect(floating(page)).toBeVisible();
}

for (const width of [960, 1280, 1440]) {
  test(`at ${width} it stands at the top of the text with the keys only, and moves nothing`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await booth(page);
    const bar = await box(record(page));
    await expect(floating(page)).toHaveCount(0);
    await keysBelowTheTop(page);
    expect((await box(record(page))).y, 'showing it moves nothing').toBe(bar.y);
    const text = await box(page.locator('[data-booth-text]'));
    const button = await box(floating(page));
    expect(button.y - text.y).toBeLessThan(16);
    expect(Math.abs(button.x + button.width / 2 - (text.x + text.width / 2)), 'in the middle').toBeLessThan(text.width / 4);
    await floating(page).click();
    await expect(floating(page)).toHaveCount(0);
    await expect(line(page)).toBeVisible();
    await expect(page.locator('[data-booth-text]')).toBeFocused();
    await record(page).click();
    await expect(stop(page)).toBeVisible();
    await expect(keys(page)).toHaveCount(0);
    expect((await box(stop(page))).y, 'the take keeps the controls where they were').toBe(bar.y);
  });
}

for (const [width, height] of [
  [960, 640],
  [1280, 800],
  [1440, 900],
] as const) {
  test(`at ${width}x${height} no label lies on the line being read, the one after it, or another label`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await booth(page);
    await keys(page).click();
    const found = await page.evaluate(() => {
      const shown = (el: Element) => getComputedStyle(el).visibility !== 'hidden';
      const labels = [...document.querySelectorAll('[data-key-label]')].filter(shown).map((el) => el.getBoundingClientRect());
      const word = document.querySelector('[data-booth-text] [data-current]')!;
      const at = word.getBoundingClientRect();
      const height = parseFloat(getComputedStyle(word.closest('[data-paragraph]')!).lineHeight);
      const touches = (a: DOMRect, top: number, bottom: number) => a.bottom > top && a.top < bottom;
      const onLines = labels.filter((label) => touches(label, at.top, at.top + 2 * height - 4)).length;
      const onEachOther = labels.filter((a, i) => labels.some((b, j) => j > i && a.right > b.left && a.left < b.right && touches(a, b.top, b.bottom))).length;
      return { count: labels.length, onLines, onEachOther };
    });
    expect(found.count).toBeGreaterThan(8);
    expect(found).toMatchObject({ onLines: 0, onEachOther: 0 });
  });
}

for (const [width, height] of [
  [960, 640],
  [1440, 900],
] as const) {
  test(`at ${width}x${height} a folder of voices labels its button, and a label left out leaves no line`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await booth(page, '&mockVoiceFolders=1');
    await keys(page).click();
    await expect(page.locator('[data-keys-for*="voice"] [data-key-label]')).toBeVisible();
    await expect(page.locator('[data-keys-for*="record"] [data-key-label]')).not.toContainText('Num Enter');
  });
}

test('with the line being read scrolled out of view the row by it is left out, and Back to top stays', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await booth(page);
  await keysBelowTheTop(page);
  await page.locator('[data-booth-text]').hover();
  await page.mouse.wheel(0, 900);
  await expect(page.locator('[data-keys-line]')).toBeHidden();
  await expect(floating(page)).toBeVisible();
});

test('with the side panel over the text nothing shows, and Keys says why', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await booth(page);
  await page.getByRole('button', { name: /side panel/i }).click();
  await expect(keys(page)).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.down('Alt');
  await page.waitForTimeout(600);
  await expect(page.locator('[data-keys-layer]')).toHaveCount(0);
  await page.keyboard.up('Alt');
});

test('holding Alt shows the keys and letting go takes them away; a key shown does its own job with Alt down', async ({ page }) => {
  await booth(page);
  const before = await current(page);
  await page.keyboard.down('Alt');
  await expect(page.locator('[data-keys-layer]')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => current(page)).not.toBe(before);
  await page.keyboard.up('Alt');
  await expect(page.locator('[data-keys-layer]')).toHaveCount(0);
});

for (const [width, query] of [
  [1280, '&mockVoiceFolders=1'],
  [960, ''],
] as const) {
  test(`Record stays at one height before and during a take at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await booth(page, query);
    const before = (await box(record(page))).y;
    await record(page).click();
    await expect(stop(page)).toBeVisible();
    expect((await box(stop(page))).y).toBe(before);
  });
}

test('Home takes the reading there and says so beside Record; End goes back to where the recording ends, and neither starts a take', async ({ page }) => {
  await booth(page);
  const opened = await current(page);
  await page.keyboard.press('Home');
  await expect(line(page)).toHaveText('Records over, from the top');
  await page.keyboard.press('End');
  await expect(line(page)).toHaveCount(0);
  expect(await current(page)).toBe(opened);
  expect(await starts(page)).toBe(0);
});

test('the right-click menu has it too', async ({ page }) => {
  await booth(page);
  await page.keyboard.press('ArrowDown');
  const before = await current(page);
  await page.locator('[data-booth-text]').click({ button: 'right', position: { x: 5, y: 5 } });
  await page.getByRole('menuitem', { name: 'Back to top' }).click();
  await expect(line(page)).toBeVisible();
  expect(await current(page)).not.toBe(before);
});

test('no label lies under a message, and a label keeps its line or loses both', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await booth(page);
  await keys(page).click();
  const record = page.locator('[data-keys-for*="record"]');
  const label = record.locator('[data-key-label]');
  await expect(label).toBeVisible();
  const at = (await label.boundingBox())!;
  await page.evaluate(
    ([x, y, w, h]) =>
      document.body.insertAdjacentHTML(
        'beforeend',
        `<div id="probe" data-toast-stack><div style="position:fixed;left:${x}px;top:${y}px;width:${w}px;height:${h}px"></div></div>`,
      ),
    [at.x, at.y, at.width, at.height] as const,
  );
  // It moves a row away, or is left out with its line.
  await expect
    .poll(async () => {
      const now = await label.boundingBox();
      if (!(await label.isVisible())) return (await record.locator('[data-keys-pointer]').isVisible()) ? 'a line with no label' : 'clear';
      return now && now.y + now.height > at.y && now.y < at.y + at.height ? 'under the message' : 'clear';
    })
    .toBe('clear');
});
