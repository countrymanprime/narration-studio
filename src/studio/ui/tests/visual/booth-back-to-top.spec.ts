// #5039, #5048: back to the top of a chapter in one step, from the floating button, Home or the menus. It starts nothing, shifts no layout and can
// be taken back; the button is drawn only once the top has left the screen, never over words being read, and gives way to what is opened over the page.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

const record = (page: Page) => page.getByRole('button', { name: /^Record$/ });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });
const floating = (page: Page) => page.getByRole('button', { name: 'Back to top', exact: true });
const current = (page: Page) => page.locator('[data-booth-text] [data-state="cur"]').first().getAttribute('data-unit');
const box = async (locator: ReturnType<typeof floating>) => (await locator.boundingBox())!;
const starts = (page: Page) => page.evaluate(() => (window.__hostCalls ?? []).filter((call) => /^readAloudRecordStart/.test(call.name)).length);
const notice = (page: Page) => page.locator('[data-toast-text]', { hasText: 'At the top.' });

async function booth(page: Page, query = ''): Promise<void> {
  await page.goto(`/?mockCallLog=1${query}`);
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await expect(page.locator('[data-booth-text] [data-state="cur"]').first()).toBeVisible();
}

/** The mock's chapter opens where its recording ends, below the top: Home first. */
async function goToTheTop(page: Page): Promise<void> {
  await page.keyboard.press('Home');
  await expect(floating(page)).toBeHidden();
}

/** Steps down the chapter until its first paragraph has left the screen and the button shows. */
async function leaveTheTop(page: Page): Promise<void> {
  for (let i = 0; i < 40 && !(await floating(page).isVisible()); i++) await page.keyboard.press('ArrowDown');
  await expect(floating(page)).toBeVisible();
}

for (const width of [960, 1280, 1440]) {
  test(`at ${width} it floats at the lower right of the text once the top has gone, and Record does not move in a take`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await booth(page);
    await goToTheTop(page);
    const bar = await box(record(page));
    await leaveTheTop(page);
    expect((await box(record(page))).y, 'showing it moves nothing').toBe(bar.y);
    const text = await box(page.locator('[data-booth-text]'));
    const button = await box(floating(page));
    expect(text.x + text.width, 'the text stays in the window').toBeLessThanOrEqual(width);
    expect(Math.round(text.x + text.width - (button.x + button.width))).toBe(16);
    expect(Math.round(text.y + text.height - (button.y + button.height))).toBe(8);
    await floating(page).click();
    await expect(notice(page)).toBeVisible();
    await expect(floating(page)).toBeHidden();
    await record(page).click();
    await expect(stop(page)).toBeVisible();
    for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowDown');
    await expect(floating(page)).toHaveCount(0);
    expect((await box(stop(page))).y, 'the take keeps the controls where they were').toBe(bar.y);
  });
}

for (const [with_, query] of [
  ['voice folders at 1280', '&mockVoiceFolders=1'],
  ['a narrow window', ''],
] as const) {
  test(`Record stays at one height before and during a take with ${with_}`, async ({ page }) => {
    await page.setViewportSize(query ? { width: 1280, height: 700 } : { width: 960, height: 640 });
    await booth(page, query);
    const before = (await box(record(page))).y;
    await record(page).click();
    await expect(stop(page)).toBeVisible();
    expect((await box(stop(page))).y).toBe(before);
  });
}

// Menus, messages and dialogs place themselves; a box of each kind is put where the button stands, so the case does not depend on where they land.
for (const [kind, attribute] of [
  ['a menu', 'role="menu"'],
  ['an editor', 'data-popover-popup'],
] as const) {
  test(`it gives way to ${kind} that would lie on it and comes back`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 640 });
    await booth(page);
    await leaveTheTop(page);
    const at = await box(floating(page));
    await page.evaluate(
      ([attribute, x, y]) =>
        document.body.insertAdjacentHTML(
          'beforeend',
          `<div id="probe" ${attribute} style="position:fixed;left:${x}px;top:${y}px;width:80px;height:20px"></div>`,
        ),
      [attribute, at.x + 4, at.y + 4] as const,
    );
    await expect(floating(page)).toBeHidden();
    await page.evaluate(() => document.getElementById('probe')!.remove());
    await expect(floating(page)).toBeVisible();
  });
}

const text = (page: Page) => page.locator('[data-booth-text]');

test('it gives way to the word being read where it stands', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await booth(page);
  await leaveTheTop(page);
  const at = await box(floating(page));
  // The word itself is moved there; where the voice puts it depends on the text.
  await page.evaluate(
    ([x, y]) => {
      const word = document.querySelector<HTMLElement>('[data-booth-text] [data-current]')!;
      const was = word.getBoundingClientRect();
      Object.assign(word.style, { position: 'relative', left: `${x - was.x}px`, top: `${y - was.y}px` });
    },
    [at.x + 4, at.y + 4] as const,
  );
  await expect(floating(page)).toBeHidden();
});

test('it gives way to the focused control where it stands', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await booth(page);
  await leaveTheTop(page);
  const at = await box(floating(page));
  await page.evaluate(
    ([x, y]) => {
      document.body.insertAdjacentHTML('beforeend', `<button id="probe" style="position:fixed;left:${x}px;top:${y}px;width:80px;height:20px">x</button>`);
      document.getElementById('probe')!.focus();
    },
    [at.x + 4, at.y + 4] as const,
  );
  await expect(floating(page)).toBeHidden();
  await page.evaluate(() => document.getElementById('probe')!.blur());
  await expect(floating(page)).toBeVisible();
});

// The button goes with what its keys do: the keyboard must not fall to <body>.
for (const key of ['Home', 'Enter', 'Space'] as const) {
  test(`${key} with the keyboard on the button leaves it on the text`, async ({ page }) => {
    await booth(page);
    await leaveTheTop(page);
    await floating(page).focus();
    await page.keyboard.press(key);
    await expect(floating(page)).toBeHidden();
    await expect(text(page)).toBeFocused();
  });
}

test('a click on it leaves the keyboard on the text', async ({ page }) => {
  await booth(page);
  await leaveTheTop(page);
  await floating(page).click();
  await expect(floating(page)).toBeHidden();
  await expect(text(page)).toBeFocused();
});

test('Home takes the reading there, and Go back returns it without starting a take', async ({ page }) => {
  await booth(page);
  await leaveTheTop(page);
  const before = await current(page);
  await page.keyboard.press('Home');
  await expect(notice(page)).toBeVisible();
  expect(await current(page)).not.toBe(before);
  await page.getByRole('button', { name: 'Go back', exact: true }).click();
  await expect(notice(page)).toHaveCount(0);
  expect(await current(page)).toBe(before);
  expect(await starts(page)).toBe(0);
});

test('the right-click menu has it too', async ({ page }) => {
  await booth(page);
  await page.keyboard.press('ArrowDown');
  const before = await current(page);
  await page.locator('[data-booth-text]').click({ button: 'right', position: { x: 5, y: 5 } });
  await page.getByRole('menuitem', { name: 'Back to top' }).click();
  await expect(notice(page)).toBeVisible();
  expect(await current(page)).not.toBe(before);
});
