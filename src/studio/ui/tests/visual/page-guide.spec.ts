// The first-time guides (#5144): each page that shows its keys dims once, with a card by each place it explains.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

type Box = { x: number; y: number; width: number; height: number };
const meets = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const guide = (page: Page) => page.getByRole('dialog', { name: 'Guide for this page' });

const PAGES = [
  { name: 'Booth', cards: 3 },
  { name: 'Script', cards: 2 },
  { name: 'Editing', cards: 3 },
  { name: 'Proof', cards: 3 },
] as const;

async function open(page: Page, name: string): Promise<void> {
  await page.goto('/?mockGuide=1&mockChapterLink=confirmed');
  await settlePage(page);
  await goToPage(page, name);
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
])
  for (const { name, cards } of PAGES)
    test(`${name} at ${size.width}: the cards stand in the window, apart, and Got it closes them for good`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page, name);
      // In a small window Proof's decision buttons are below it, and their card is left out.
      await expect(guide(page).locator('[data-guide-card]')).toHaveCount(name === 'Proof' && size.height < 700 ? cards - 1 : cards);
      // Once settled, every card is placed.
      await expect(guide(page).locator('[data-guide-card]').last()).toBeVisible();
      await page.waitForTimeout(500);
      const boxes = await Promise.all((await guide(page).locator('[data-guide-card]').all()).map(async (card) => (await card.boundingBox())!));
      boxes.forEach((box, i) => {
        expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height, JSON.stringify(box)).toBe(true);
        for (const other of boxes.slice(i + 1)) expect(meets(box, other), JSON.stringify({ box, other })).toBe(false);
      });
      await guide(page).getByRole('button', { name: 'Got it' }).click();
      await expect(guide(page)).toHaveCount(0);
      // The Booth fills the window: Esc leaves it, for the Script, whose own guide is next.
      if (name === 'Booth') {
        await page.keyboard.press('Escape');
        await expect(guide(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(guide(page)).toHaveCount(0);
      }
      await goToPage(page, 'Production');
      await goToPage(page, name);
      await page.waitForTimeout(700);
      await expect(guide(page)).toHaveCount(0);
    });

test('Booth: the take key closes the guide and starts the take', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'Booth');
  await expect(guide(page)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(guide(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
});

test('Proof: Esc closes the guide, and the shortcuts sheet brings it back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'Proof');
  await expect(guide(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guide(page)).toHaveCount(0);
  await page.keyboard.press('Shift+Slash');
  await page.getByRole('button', { name: 'Show the guide for this page' }).click();
  await expect(guide(page)).toBeVisible();
});

const litCentre = async (page: Page, selector: string) => {
  const box = (await page.locator(selector).first().boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
};
async function booth(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'Booth');
  await expect(guide(page).locator('[data-guide-card]')).toHaveCount(3);
  await page.waitForTimeout(500);
}

test('Booth: a press on the lit Record button closes the guide and starts the take', async ({ page }) => {
  await booth(page);
  await page.mouse.click(...(await litCentre(page, '[data-keys-target="record"]')));
  await expect(guide(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
});

test('Booth: a press on the lit Keys button, or a held Alt, closes the guide and shows the keys', async ({ page }) => {
  await booth(page);
  await page.mouse.click(...(await litCentre(page, '[data-keys-button]')));
  await expect(guide(page)).toHaveCount(0);
  await expect(page.locator('[data-keys-layer]')).toBeVisible();

  await booth(page);
  await page.keyboard.down('Alt');
  await expect(guide(page)).toHaveCount(0);
  await expect(page.locator('[data-keys-layer]')).toBeVisible();
  await page.keyboard.up('Alt');
});

test('Booth: a press on the dimmed page only closes the guide, and every card holds its words', async ({ page }) => {
  await booth(page);
  for (const card of await guide(page).locator('[data-guide-card]').all())
    expect(await card.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  // Over a button the dim covers: the next chapter's.
  const next = page.getByRole('button', { name: 'Next chapter', includeHidden: true });
  const covered = (await next.boundingBox())!;
  await page.mouse.click(covered.x + covered.width / 2, covered.y + covered.height / 2);
  await expect(guide(page)).toHaveCount(0);
  // A press handed on acts a moment later: look after it would have.
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: /^Chapter: Chapter 1:/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-keys-layer]')).toHaveCount(0);
});

test('a key pressed before the guide can open keeps it for the next visit', async ({ page }) => {
  // Below the window at 960: the Script's guide would wait for the page to settle, and the narrator is already at work.
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/?mockGuide=1&mockChapterLink=confirmed');
  await settlePage(page);
  await page.evaluate(() => {
    new MutationObserver(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' }))).observe(document.body, { childList: true, subtree: true });
  });
  await goToPage(page, 'Proof');
  await page.waitForTimeout(1500);
  await expect(guide(page)).toHaveCount(0);
});

test('Editing with no words picked asks for them', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'Editing');
  await expect(guide(page)).toContainText('Pick words to work on them.');
  await expect(guide(page)).not.toContainText('The words you picked.');
});

test('at 150 % of the smallest window the shortcuts list offers no guide', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 427 });
  await page.goto('/script');
  await settlePage(page);
  await page.keyboard.press('Shift+Slash');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show the guide for this page' })).toHaveCount(0);
});

test('Proof: the keyboard is on the guide itself, and Tab goes to Got it and stays there', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'Proof');
  await expect(page.locator('[data-page-guide]')).toBeFocused();
  const gotIt = guide(page).getByRole('button', { name: 'Got it' });
  for (const key of ['Tab', 'Tab', 'Shift+Tab']) {
    await page.keyboard.press(key);
    // Past the last button a guard takes the keyboard for an instant and hands it back.
    await expect(gotIt, key).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(guide(page)).toHaveCount(0);
});

const opened = async (page: Page, name: 'Booth' | 'Script' | 'Editing' | 'Proof') => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, name);
  await expect(page.locator('[data-page-guide]')).toBeFocused();
};

test('Booth: an arrow closes the guide and moves the word', async ({ page }) => {
  await opened(page, 'Booth');
  const word = page.locator('[data-booth-text] [data-current]');
  const before = await word.boundingBox();
  await page.keyboard.press('ArrowRight');
  await expect(guide(page)).toHaveCount(0);
  await expect.poll(async () => (await word.boundingBox())!.x).not.toBe(before!.x);
});

test('Script: Shift and an arrow close the guide and select words', async ({ page }) => {
  await opened(page, 'Script');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(guide(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.getSelection()!.toString())).not.toBe('');
});

test('Proof: the first arrow closes the guide and moves to the next note', async ({ page }) => {
  await opened(page, 'Proof');
  const row = page.locator('tbody tr[data-row][aria-current="true"]');
  const first = await row.innerText();
  await page.keyboard.press('ArrowDown');
  await expect(guide(page)).toHaveCount(0);
  await expect.poll(() => row.innerText()).not.toBe(first);
});

test('Editing: the first Space closes the guide and plays, and a click on the lit word picks it', async ({ page }) => {
  await opened(page, 'Editing');
  await page.keyboard.press('Space');
  await expect(guide(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();

  await opened(page, 'Editing');
  // The word the card lights: the cursor's, else the first in view.
  const word = page.locator('[data-script] [data-k]').first();
  await expect(word).not.toHaveAttribute('data-cursor', '');
  const box = (await word.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(guide(page)).toHaveCount(0);
  // Picked: the cursor is on it, as after any click on a word.
  await expect(word).toHaveAttribute('data-cursor', '');
});

test('Booth: the shortcuts list offers no guide during a take', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'Booth');
  await expect(guide(page)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await page.waitForTimeout(1200);
  await page.keyboard.press('Shift+Slash');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show the guide for this page' })).toHaveCount(0);
});

test('Booth: a press that begins on the dim and ends on the lit Record starts nothing', async ({ page }) => {
  await booth(page);
  await page.mouse.move(900, 200);
  await page.mouse.down();
  await page.mouse.move(...(await litCentre(page, '[data-keys-target="record"]')));
  await page.mouse.up();
  await expect(guide(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
});

test('Editing: Space on a tabbed-to Got it only closes the guide', async ({ page }) => {
  await opened(page, 'Editing');
  await page.keyboard.press('Tab');
  await expect(guide(page).getByRole('button', { name: 'Got it' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(guide(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toHaveCount(0);
});

test('Booth: a take key on a tabbed-to Got it starts one take', async ({ page }) => {
  await opened(page, 'Booth');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(guide(page)).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
});

test('Script: a key only the Booth runs leaves the guide up', async ({ page }) => {
  await opened(page, 'Script');
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(500);
  await expect(guide(page)).toBeVisible();
});
