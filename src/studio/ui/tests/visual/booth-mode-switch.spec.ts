// Ctrl+Alt+Space in the Booth (#3445, #3744; it was Alt+Space, which Windows keeps for the window menu): the main button switches to its other mode and starts it at once, by the same press as Record and Cold read. From
// Record it starts a cold read, from Cold read a take; nothing new while either runs or while a popup has the keyboard; a held chord starts once.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';
import { goToPage } from './drivers/shared';
import { pastStartGuard } from './helpers/startGuard';

const record = (page: Page) => page.getByRole('button', { name: /^Record$/ });
// A take shows REC; a cold read's main button also reads Stop, so Stop alone does not tell them apart.
const stop = (page: Page) => page.getByText('REC', { exact: true });
const coldRunning = (page: Page) => page.getByText('Mic on · cold read', { exact: true });

async function openBooth(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(record(page)).toBeEnabled();
}

async function chooseColdRead(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Record options' }).click();
  await page.getByRole('radio', { name: 'Cold read' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Cold read' })).toBeVisible();
  // The popover hands focus back to its trigger a frame or more after it closes. A chord pressed before that finds focus on <body>, releases nothing, and the
  // late hand-back then lands on Record options: the settled state is the one every test below starts from (the label above shows at the pick, not at the close).
  await expect(page.getByRole('button', { name: 'Record options' })).toBeFocused();
  // The radio just clicked has left the page with the popover; a key within 80 ms of that click (echoGuard.ts SAME_GESTURE_MS) is read as part of it and starts nothing (#4268, #4279).
  // Playwright's click, Escape and checks can fall inside that window, so wait past it as booth-keys.spec.ts does after the same pick.
  await pastStartGuard(page);
}

/** Enter and Space after the switch are Record's: focus must be on the page, not on a control that keeps them. */
const onThePage = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return !el || el === document.body || el.tagName === 'MAIN';
  });

test.describe('Ctrl+Alt+Space switches the main button and starts it', () => {
  test('from Record: the button turns to Cold read and a cold read starts; Space then stops it', async ({ page }) => {
    await openBooth(page);
    await page.keyboard.press('Control+Alt+Space');
    await expect(coldRunning(page)).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
    expect(await onThePage(page)).toBe(true);
    await page.keyboard.press('Space');
    await expect(coldRunning(page)).toHaveCount(0);
    // The mode stays Cold read after it stops: the main button says so.
    await expect(page.getByRole('button', { name: 'Cold read' })).toBeVisible();
  });

  test('from Cold read: the button turns to Record and a take starts; Space then stops it', async ({ page }) => {
    await openBooth(page);
    await chooseColdRead(page);
    await page.keyboard.press('Control+Alt+Space');
    await expect(stop(page)).toBeVisible();
    await expect(coldRunning(page)).toHaveCount(0);
    expect(await onThePage(page)).toBe(true);
    await pastStartGuard(page);
    await page.keyboard.press('Space');
    await expect(stop(page)).toHaveCount(0);
    await expect(record(page)).toBeVisible();
  });

  test('during a take it does nothing new: the take goes on and the mode stays Record', async ({ page }) => {
    await openBooth(page);
    await page.keyboard.press('Space');
    await expect(stop(page)).toBeVisible();
    await page.keyboard.press('Control+Alt+Space');
    await page.waitForTimeout(500);
    await expect(stop(page)).toBeVisible();
    await expect(coldRunning(page)).toHaveCount(0);
  });

  test('during a cold read it does nothing new: the cold read goes on and no take starts', async ({ page }) => {
    await openBooth(page);
    await page.keyboard.press('Control+Alt+Space');
    await expect(coldRunning(page)).toBeVisible();
    await page.keyboard.press('Control+Alt+Space');
    await page.waitForTimeout(500);
    await expect(coldRunning(page)).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
  });

  test('with Record options focused it starts the take and frees focus, so Enter then stops it', async ({ page }) => {
    await openBooth(page);
    await chooseColdRead(page);
    await expect(page.getByRole('button', { name: 'Record options' })).toBeFocused();
    await page.keyboard.press('Control+Alt+Space');
    await expect(stop(page)).toBeVisible();
    expect(await onThePage(page)).toBe(true);
    await pastStartGuard(page);
    await page.keyboard.press('Enter');
    await expect(stop(page)).toHaveCount(0);
  });

  // Alt+Space is the window menu's (#3744): the Booth does not use it, so a press of it starts nothing.
  test('Alt+Space is not the switch: it starts nothing and the mode stays', async ({ page }) => {
    await openBooth(page);
    await page.keyboard.press('Alt+Space');
    await page.waitForTimeout(500);
    await expect(stop(page)).toHaveCount(0);
    await expect(coldRunning(page)).toHaveCount(0);
    await expect(record(page)).toBeVisible();
  });

  test('the footer keeps the room it had: no Ctrl+Alt+Space hint, two rows at most at 1280', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openBooth(page);
    const hints = page.locator('#bkeys');
    await expect(hints).toBeVisible();
    await expect(hints).not.toContainText('Switch mode');
    // Two rows, idle as in a take, so Record does not move when a take starts or stops (#5030, #5048).
    expect(await hints.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(65);
  });

  test('the shortcut sheet lists the key', async ({ page }) => {
    await openBooth(page);
    await page.keyboard.press('Shift+Slash');
    await expect(page.getByRole('dialog').getByText('Switch between Record and Cold read, and start')).toBeVisible();
  });

  test('a held chord starts once', async ({ page }) => {
    await openBooth(page);
    await chooseColdRead(page);
    await page.keyboard.down('Control');
    await page.keyboard.down('Alt');
    await page.keyboard.down('Space');
    for (let i = 0; i < 10; i++) await page.keyboard.down('Space');
    await page.keyboard.up('Space');
    await page.keyboard.up('Alt');
    await page.keyboard.up('Control');
    await expect(stop(page)).toBeVisible();
    await page.waitForTimeout(500);
    await expect(stop(page)).toBeVisible();
  });

  // The owner rule (#4175): a take key beats an open popup, and Ctrl+Alt+Space is a take key (it starts the take's other mode). It closes the popover, as Escape would, and starts the cold read.
  // This case said the popover kept the keyboard and nothing started; that was the rule before the owner's.
  test('with a popover open it closes the popover and starts the other mode', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: 'Record options' }).click();
    const popover = page.getByRole('dialog', { name: 'Record options' });
    await expect(popover).toBeVisible();
    await page.keyboard.press('Control+Alt+Space');
    await expect(coldRunning(page)).toBeVisible();
    await expect(popover).toBeHidden();
    await expect(stop(page)).toHaveCount(0);
  });

  test('the keydown is handled, so nothing is left for the window to act on', async ({ page }) => {
    await openBooth(page);
    const prevented = await page.evaluate(() => {
      const event = new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, altKey: true, bubbles: true, cancelable: true });
      document.querySelector('main')?.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(prevented).toBe(true);
  });
});
