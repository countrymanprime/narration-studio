// A toast follows the narrator (#3706, #3857, #3850, #4295): it goes with the page whose read it is about, a stack under the narrator's pointer stays, and a key held on its
// button presses nothing behind it.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { raiseToast } from './helpers/raiseToast';
import { settlePage } from './helpers/settle';
import { projectDrivers } from './drivers/project';

const region = (page: Page) => page.locator('[data-toast-region]');
const drawn = (page: Page, text: string | RegExp) => region(page).locator('[data-toast-text]', { hasText: text });

/** Puts the pointer on a button of a toast with a move, as a hand does. */
async function restOn(page: Page, button: ReturnType<Page['locator']>): Promise<void> {
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 - 3, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

test('the same message raised again under a resting pointer is held (#3706)', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'Said twice.', 'Undo', 'info');
  await restOn(page, drawn(page, 'Said twice.').locator('xpath=..').getByRole('button', { name: 'Undo' }));
  await raiseToast(page, 'Said twice.', 'Undo', 'info');
  await page.waitForTimeout(6_500);
  await expect(drawn(page, 'Said twice.')).toBeVisible();
});

test('the toast that slides under a resting pointer when the one there goes is held (#3706)', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'The one below.', null, 'info');
  await raiseToast(page, 'The one above.', null, 'info');
  // The stack stands on its bottom edge, so the toast above comes down to where the pointer is.
  const dismiss = drawn(page, 'The one below.').locator('xpath=..').getByRole('button', { name: 'Dismiss message' });
  await restOn(page, dismiss);
  await page.mouse.down();
  await page.mouse.up();
  await expect(drawn(page, 'The one below.')).toHaveCount(0);
  await page.waitForTimeout(6_500);
  await expect(drawn(page, 'The one above.')).toBeVisible();
});

test("Enter held on a toast's Undo undoes once and presses nothing else (#3706)", async ({ page }) => {
  await projectDrivers['picker-removed']!(page);
  await region(page).getByRole('button', { name: 'Undo' }).focus();
  await page.keyboard.down('Enter');
  for (let i = 0; i < 30; i += 1) {
    await page.waitForTimeout(50);
    // A second down of a key that is already down is its auto-repeat.
    await page.keyboard.down('Enter');
  }
  await page.keyboard.up('Enter');
  await expect(page.getByRole('button', { name: /^Remove .* from recent projects/ })).toHaveCount(2);
  await expect(page.getByText('No recent projects yet.')).toHaveCount(0);
});

test('the same message said again keeps its button, so a press that began before it still lands (#4295)', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'Said twice.');
  await restOn(page, region(page).getByRole('button', { name: 'Retry' }));
  await page.mouse.down();
  await raiseToast(page, 'Said twice.');
  await page.mouse.up();
  // The press ran the action, which takes the toast away; a lost press leaves it.
  await expect(drawn(page, 'Said twice.')).toHaveCount(0);
});

test('the same message said again comes in again, so a second press is answered (#4295)', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await raiseToast(page, 'Said twice.');
  // The animations of the stack that start from here on, by name.
  await page.evaluate(() => {
    const w = window as unknown as { __started: string[] };
    w.__started = [];
    document.addEventListener('animationstart', (event) => w.__started.push(event.animationName));
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => ((window as unknown as { __started: string[] }).__started.length = 0));
  await raiseToast(page, 'Said twice.');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __started: string[] }).__started)).toContain('toast-in');
});

for (const [start, sentence] of [
  ['/master?mockProfileRead=fails', /delivery profile/],
  ['/script?mockCuesRead=fails', /speaks|cues/],
] as const) {
  test(`${start}: the failed read's toast goes with its page (#3857)`, async ({ page }) => {
    await page.goto(start);
    await expect(drawn(page, sentence)).toBeVisible();
    await goToPage(page, 'Production');
    await expect(drawn(page, sentence)).toHaveCount(0);
  });
}

for (const [start, sentence, button] of [
  ['/master?mockProfileRead=fails', /delivery profile/, 'Read the delivery profile again'],
  ['/script?mockCuesRead=fails', /speaks|cues/, 'Read again what could not be read'],
] as const) {
  test(`${start}: the message goes after its 20 s and the page keeps a way to read again (#3850)`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 700 });
    await page.goto(start);
    await expect(drawn(page, sentence)).toBeVisible();
    await expect(drawn(page, sentence)).toHaveCount(0, { timeout: 25_000 });
    await page.getByRole('button', { name: button }).click();
    await expect(drawn(page, sentence)).toBeVisible();
    // The way to read again is on screen and whole in a narrow window.
    await expect(page.getByRole('button', { name: button })).toBeInViewport({ ratio: 1 });
  });
}

// A Retry that says the same message keeps its button: the mouse must not leave the keyboard on it, where it would hold the toast for good (#4295).
test('a mouse press on Retry that fails again leaves no focus on the toast', async ({ page }) => {
  await page.goto('/script?mockCuesRead=fails');
  const retry = page.locator('[data-toast-region]').getByRole('button', { name: 'Retry' });
  await retry.click();
  await expect(retry).toBeVisible();
  await page.mouse.move(5, 5);
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-toast-region]'))).toBe(false);
});
