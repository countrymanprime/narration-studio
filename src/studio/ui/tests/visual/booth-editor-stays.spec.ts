// A popup over the Booth's text: the side panel's drawer never leaves the keyboard behind itself (#4741), and a bookmark's editor stays where it
// opened while the text moves under a take (#4742).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

const toggle = (page: Page) => page.getByRole('button', { name: 'Toggle the side panel' });
const panel = (page: Page) => page.locator('#booth-side');
const editor = (page: Page) => page.getByRole('dialog', { name: 'Edit bookmark' });
const flag = (page: Page) => page.locator('[data-booth-text] [data-bm]');
const stop = (page: Page) => page.getByRole('button', { name: /^Stop/ });
const focusedTag = (page: Page) => page.evaluate(() => document.activeElement?.tagName);

async function openBooth(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
}

/** A bookmark on the word being read, its editor open with a label typed. */
async function typeInEditor(page: Page): Promise<void> {
  await page.keyboard.press('b');
  await flag(page).click();
  await editor(page).getByRole('textbox', { name: 'Label' }).fill('Typed');
}

for (const [width, height] of [
  [960, 640],
  [1100, 700],
  [1440, 900],
] as const) {
  test(`${width}: the panel's button over an open editor saves it and keeps the keyboard`, async ({ page }) => {
    await openBooth(page, width, height);
    // Beside the text the panel starts open: closed first, so the press below opens it.
    if (width > 1280) await toggle(page).click();
    await expect(panel(page)).toBeHidden();
    await typeInEditor(page);
    await toggle(page).click();
    await expect(panel(page)).toBeVisible();
    await expect(editor(page)).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();
    await expect(flag(page)).toHaveAccessibleName(/Typed/);
    await toggle(page).click();
    await expect(panel(page)).toBeHidden();
    await page.locator('main').focus();
    await page.keyboard.press('Space');
    await expect(stop(page)).toBeVisible();
  });
}

test('the panel’s button over an open speaker list keeps the keyboard', async ({ page }) => {
  await openBooth(page, 960, 640);
  const chip = page.locator('[data-speaker-chip]').first();
  await page.locator('[data-booth-text]').hover();
  // Looks back to the label with the wheel.
  for (let turns = 0; turns < 200; turns += 1) {
    const y = (await chip.boundingBox())!.y;
    if (y > 150 && y < 400) break;
    await page.mouse.wheel(0, y < 150 ? -200 : 200);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(600);
  await chip.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await toggle(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(toggle(page)).toBeFocused();
});

test('the panel’s button over the text’s right-click menu keeps the keyboard', async ({ page }) => {
  await openBooth(page, 960, 640);
  const button = (await toggle(page).boundingBox())!;
  const press = () => page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  await page.locator('[data-current]').click({ button: 'right' });
  await expect(page.getByRole('menu')).toBeVisible();
  // The first press outside an open menu may only close it; the next one is the button's.
  await press();
  await expect(page.getByRole('menu')).toHaveCount(0);
  if (await panel(page).isHidden()) await press();
  await expect(panel(page)).toBeVisible();
  await expect(toggle(page)).toBeFocused();
});

/** Whether the two boxes share any ground. */
const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('960: in a running take the editor stays where it opened, and closing it after its flag has gone leaves the keyboard on the page', async ({ page }) => {
  // The take has to run until ten lines of text have passed.
  test.setTimeout(90_000);
  await openBooth(page, 960, 640);
  await page.keyboard.press('Enter');
  await expect(stop(page)).toBeVisible();
  await typeInEditor(page);
  const at = (await editor(page).boundingBox())!;
  // The voice moves the text on until the flag has left the window.
  await expect.poll(async () => (await flag(page).boundingBox())!.y, { timeout: 60_000 }).toBeLessThan(0);
  expect(await editor(page).boundingBox()).toEqual(at);
  // Below the bar that holds the panel's button, and clear of Stop in the footer.
  const bar = (await toggle(page).boundingBox())!;
  expect(at.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(overlap(at, (await stop(page).boundingBox())!)).toBe(false);
  await expect(editor(page).getByRole('textbox', { name: 'Label' })).toHaveValue('Typed');
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(() => focusedTag(page)).toBe('MAIN');
  await expect(flag(page)).toHaveAccessibleName(/Typed/);
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /^Record$/ })).toBeVisible();
});

/** Whether the editor lies on the word being read. */
async function onTheWord(page: Page): Promise<boolean> {
  return overlap((await editor(page).boundingBox())!, (await page.locator('[data-current]').boundingBox())!);
}

for (const [width, height] of [
  [960, 640],
  [1100, 700],
  [1440, 900],
] as const) {
  test(`${width}: opened in a take, the editor stands above the word being read and under the top bar`, async ({ page }) => {
    test.setTimeout(90_000);
    await openBooth(page, width, height);
    await page.keyboard.press('Enter');
    await expect(stop(page)).toBeVisible();
    await page.waitForTimeout(2000);
    await typeInEditor(page);
    const at = (await editor(page).boundingBox())!;
    const text = (await page.locator('[data-booth-text]').boundingBox())!;
    expect(at.y).toBeGreaterThanOrEqual(text.y - 1);
    await expect(editor(page).getByRole('textbox', { name: 'Note' })).toBeInViewport({ ratio: 1 });
    // Judged in the page, on every frame: a read from the test finds the word and measures it in separate round trips, so it can measure a word already
    // read, moved up under the editor (#4846).
    const covered = await page.evaluate(
      () =>
        new Promise<string[]>((done) => {
          const seen: string[] = [];
          const until = performance.now() + 15_000;
          let words = 0;
          let last: Element | null = null;
          const frame = () => {
            const word = document.querySelector('[data-current]');
            const editorBox = document.querySelector('[role="dialog"]');
            if (!word || !editorBox) return done([word ? 'the editor went' : 'no word is being read']);
            if (word !== last) words += 1;
            last = word;
            const w = word.getBoundingClientRect();
            const e = editorBox.getBoundingClientRect();
            if (e.left < w.right && w.left < e.right && e.top < w.bottom && w.top < e.bottom) seen.push(`${word.textContent} at ${w.x},${w.y}`);
            if (performance.now() < until) requestAnimationFrame(frame);
            else done(words > 10 ? seen : [`the reading moved over ${words} words only`]);
          };
          requestAnimationFrame(frame);
        }),
    );
    expect(covered, `the editor ${JSON.stringify(at)} lies on the word being read`).toEqual([]);
  });
}

test('960: a take started under the open editor, not by Enter, closes it and keeps what was typed', async ({ page }) => {
  await openBooth(page, 960, 640);
  await typeInEditor(page);
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(stop(page)).toBeVisible();
  await expect(editor(page)).toHaveCount(0);
  await expect(flag(page)).toHaveAccessibleName(/Typed/);
});

test('a window made lower leaves the open editor under the top bar', async ({ page }) => {
  await openBooth(page, 1440, 900);
  await typeInEditor(page);
  await page.setViewportSize({ width: 1000, height: 560 });
  await expect.poll(async () => (await editor(page).boundingBox())!.y - (await page.locator('[data-booth-text]').boundingBox())!.y).toBeGreaterThanOrEqual(-1);
});

/** The take the narrator starts with Record in REAPER itself. */
const startInDaw = (page: Page) => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.startInDaw());

test('a take started in the DAW while the narrator types leaves the editor open, and Space types in it (#4796)', async ({ page }) => {
  await openBooth(page, 960, 640);
  await typeInEditor(page);
  const at = (await editor(page).boundingBox())!;
  await startInDaw(page);
  await expect(stop(page)).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Space');
  await page.keyboard.type('here');
  await expect(editor(page).getByRole('textbox', { name: 'Label' })).toHaveValue('Typed here');
  await expect(stop(page)).toBeVisible();
  expect(await editor(page).boundingBox()).toEqual(at);
});

test('a take started in the DAW with the app’s window not in front leaves the editor open above the line being read, and typing goes on (#4796)', async ({
  page,
}) => {
  await openBooth(page, 960, 640);
  await typeInEditor(page);
  // The narrator has gone to REAPER to press Record there.
  await page.evaluate(() => (document.hasFocus = () => false));
  await startInDaw(page);
  await expect(stop(page)).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => onTheWord(page)).toBe(false);
  const word = (await page.locator('[data-current]').boundingBox())!;
  await expect.poll(async () => (await editor(page).boundingBox())!.y + (await editor(page).boundingBox())!.height).toBeLessThanOrEqual(word.y);
  await page.keyboard.type(' on');
  await expect(editor(page).getByRole('textbox', { name: 'Label' })).toHaveValue('Typed on');
});

test('during the DAW’s take the editor says Enter saves, and Enter saves with no message while the take goes on (#4796)', async ({ page }) => {
  await openBooth(page, 960, 640);
  await typeInEditor(page);
  await startInDaw(page);
  await expect(stop(page)).toBeVisible({ timeout: 10_000 });
  await expect(editor(page)).not.toContainText('start or stop the take');
  await editor(page).getByRole('textbox', { name: 'Note' }).fill('breathe');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveCount(0);
  await expect(stop(page)).toBeVisible();
  await expect(page.getByText(/stop it in REAPER/)).toHaveCount(0);
  await flag(page).click();
  await expect(editor(page).getByRole('textbox', { name: 'Note' })).toHaveValue('breathe');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.stopInDaw());
  await expect(page.getByRole('button', { name: /^Record$/ })).toBeVisible({ timeout: 10_000 });
  await flag(page).click();
  await expect(editor(page)).toContainText('start or stop the take');
});

test('a take started from the app while the keyboard stays in the box closes the editor (#4796)', async ({ page }) => {
  await openBooth(page, 960, 640);
  await typeInEditor(page);
  // A pedal or a key of the app's own leaves the keyboard where it is.
  await page.getByRole('button', { name: /^Record$/ }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(stop(page)).toBeVisible();
  await expect(editor(page)).toHaveCount(0);
  await expect(flag(page)).toHaveAccessibleName(/Typed/);
});

for (const box of ['Label', 'Note'] as const) {
  test(`an Enter that confirms an input method’s word in ${box} leaves the editor open (#4796)`, async ({ page }) => {
    await openBooth(page, 960, 640);
    await typeInEditor(page);
    await startInDaw(page);
    await expect(stop(page)).toBeVisible({ timeout: 10_000 });
    const field = editor(page).getByRole('textbox', { name: box });
    await field.focus();
    await field.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true, bubbles: true, cancelable: true });
    await expect(editor(page)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(editor(page)).toHaveCount(0);
  });
}
