// Proof with the keyboard or a screen reader: the narrator keeps their place and is told which note is current (#4867).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

const rows = (page: Page) => page.locator('section[aria-label="Notes"] tbody tr[data-row]');
const selected = (page: Page) => page.locator('section[aria-label="Notes"] tr[aria-current="true"]');
const panel = (page: Page) => page.locator('aside[aria-label="Note"]');
const decision = (page: Page, name: string) => panel(page).getByRole('button', { name: new RegExp(`^${name}`) });
/** A live region that says exactly this. */
const said = (page: Page, sentence: string) => page.locator('[role="status"], [aria-live]').filter({ hasText: sentence });

async function proof(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  await panel(page).locator('[role="group"][aria-label="Resolution"]').waitFor();
  await expect(rows(page)).toHaveCount(4);
}

/** Records every sentence the page's polite region is given from now on, and reads them back. */
async function listen(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    const region = document.querySelector('[data-overlay-announcer]')!;
    new MutationObserver(() => heard.push(region.textContent ?? '')).observe(region, { childList: true, characterData: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { heard: string[] }).heard);
}

/** Proof with the keyboard on a decision and the page's clock stopped: answers the "Next note:" sentences heard since. */
async function held(page: Page, size: { width: number; height: number }): Promise<() => Promise<string[]>> {
  await page.clock.install();
  await proof(page, size);
  await decision(page, 'Defer').focus();
  const heard = await listen(page);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000));
  return async () => (await heard()).filter((text) => text.startsWith('Next note:'));
}

async function enter(page: Page, name: string): Promise<void> {
  await decision(page, name).focus();
  await page.keyboard.press('Enter');
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  const at = `${size.width}x${size.height}`;

  test(`Next note at the end stays where it is, off with its reason, and keeps the keyboard (${at})`, async ({ page }) => {
    await proof(page, size);
    const next = page.getByRole('button', { name: 'Next note' });
    await next.focus();
    for (let presses = 0; presses < 5; presses += 1) {
      await page.keyboard.press('Enter');
      // The panel is drawn again for the next note: the keyboard is back on its Next before the next press.
      await expect(next).toBeFocused();
    }
    await expect(rows(page).last()).toHaveAttribute('aria-current', 'true');
    await expect(next).toBeFocused();
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    await expect(next).toHaveAccessibleDescription('This is the last note.');
  });

  test(`a decision with the keyboard says which note is current now (${at})`, async ({ page }) => {
    await proof(page, size);
    await enter(page, 'Defer');
    await expect(said(page, 'Next note: misread, 00:00:12.400.')).toHaveCount(1);
    await expect(page.getByText('Next note: misread, 00:00:12.400.')).not.toBeInViewport();
  });

  test(`a decision on the last note says it is the last (${at})`, async ({ page }) => {
    await proof(page, size);
    await rows(page).last().click();
    await enter(page, 'Defer');
    await expect(said(page, 'This is the last note in the list.')).toHaveCount(1);
  });

  test(`a decision that empties the list gives the page the keyboard and says so (${at})`, async ({ page }) => {
    await proof(page, size);
    await page.getByRole('button', { name: /^To review/ }).click();
    for (let left = 4; left > 0; left -= 1) {
      await enter(page, 'Defer');
      await expect(rows(page)).toHaveCount(left - 1);
      // A press in the moment after a saved decision is taken for its second half (#3114).
      await page.waitForTimeout(500);
    }
    await expect(page.locator('main')).toBeFocused();
    await expect(said(page, 'No notes left in this list.')).toHaveCount(1);
  });

  test(`a note key says where it went from a button, and nothing from a row (${at})`, async ({ page }) => {
    await proof(page, size);
    await decision(page, 'Defer').focus();
    await page.keyboard.press('j');
    await expect(said(page, 'Next note: misread, 00:00:12.400.')).toHaveCount(1);
    await selected(page).focus();
    await page.keyboard.press('j');
    await expect(rows(page).nth(2)).toHaveAttribute('aria-current', 'true');
    await expect(said(page, '00:00:31.900')).toHaveCount(0);
  });

  test(`a chapter or a filter that empties the list after a decision says nothing of it (${at})`, async ({ page }) => {
    await proof(page, size);
    await enter(page, 'Defer');
    await expect(said(page, 'Next note:')).toHaveCount(1);
    await page.getByRole('button', { name: /^Pickups \d/ }).click();
    await expect(rows(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    await expect(said(page, 'No notes left in this list.')).toHaveCount(0);
  });

  test(`another chapter opened from the page after a decision says nothing of an empty list (${at})`, async ({ page }) => {
    await proof(page, size);
    await enter(page, 'Defer');
    await expect(said(page, 'Next note:')).toHaveCount(1);
    await page.locator('main').focus();
    // Every sentence, not only the one left standing: a later one would hide a false one.
    const heard = await listen(page);
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/chapter=chapter-2/);
    await page.waitForTimeout(300);
    expect(await heard()).not.toContain('No notes left in this list.');
  });

  // #4919: a note key's move is said when the key comes up. The page's clock is the test's, so a press is as long as the test says however loaded the runner.
  for (const [how, gaps] of [
    ['its first repeat after 500 ms', [500, 33]],
    ['repeats 150 ms apart', [150, 150]],
  ] as const) {
    test(`a held note key says only where it stops, when it comes up, with ${how} (${at})`, async ({ page }) => {
      const heard = await held(page, size);
      for (const [press, gap] of [0, ...gaps].entries()) {
        await page.clock.runFor(gap);
        await page.keyboard.down('j');
        await expect(rows(page).nth(press + 1)).toHaveAttribute('aria-current', 'true');
      }
      await page.clock.runFor(150);
      expect(await heard()).toEqual([]);
      await page.keyboard.up('j');
      await page.clock.runFor(100);
      expect(await heard()).toEqual(['Next note: pronunciation, “White Rabbit”.']);
      await page.clock.runFor(2000);
      expect(await heard()).toHaveLength(1);
    });
  }

  test(`a tapped note key says its note as it comes up (${at})`, async ({ page }) => {
    const heard = await held(page, size);
    await page.keyboard.press('j');
    await page.clock.runFor(50);
    expect(await heard()).toEqual(['Next note: misread, 00:00:12.400.']);
  });

  test(`a note key held as the window loses the keyboard says its note then, and not again (${at})`, async ({ page }) => {
    const heard = await held(page, size);
    await page.keyboard.down('j');
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'true');
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.clock.runFor(50);
    expect(await heard()).toHaveLength(1);
    await page.keyboard.up('j');
    await page.clock.runFor(2000);
    expect(await heard()).toHaveLength(1);
  });

  // Review of #4926: the decision on the last note speaks for it; the key's own sentence must not follow.
  test(`a decision on the last note with its key still down adds no second sentence (${at})`, async ({ page }) => {
    const heard = await held(page, size);
    for (let press = 0; press < 3; press += 1) {
      await page.keyboard.down('j');
      await expect(rows(page).nth(press + 1)).toHaveAttribute('aria-current', 'true');
    }
    await page.keyboard.press('d');
    await expect(page.locator('[data-toast-stack]')).toBeVisible();
    await page.clock.runFor(200);
    await page.keyboard.up('j');
    await page.clock.runFor(2000);
    expect(await heard()).toEqual([]);
  });

  // Review of #4926: a saved decision that changes nothing steps nowhere, so the row it lands on is what speaks.
  test(`the decision a note already has, picked while a note key is down, drops that key's sentence (${at})`, async ({ page }) => {
    await held(page, size);
    // Every sentence, so the "Previous note:" one counts too.
    const heard = await listen(page);
    const fine = async () => {
      await page.getByRole('button', { name: /Jump to or run/ }).click();
      await page.getByRole('dialog').getByRole('combobox').fill('Fine as read');
      await page.getByRole('option', { name: /^Fine as read/ }).click();
      await page.clock.runFor(200);
    };
    await fine();
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'true');
    await page.clock.runFor(2000);
    await page.locator('main').focus();
    await page.keyboard.down('k');
    await expect(rows(page).first()).toHaveAttribute('aria-current', 'true');
    await fine();
    await expect(selected(page)).toBeFocused();
    await page.keyboard.up('k');
    await page.clock.runFor(2000);
    expect((await heard()).filter((text) => text.startsWith('Previous note:'))).toEqual([]);
  });

  test(`a note key whose release never comes is said a second after the last move (${at})`, async ({ page }) => {
    const heard = await held(page, size);
    await page.keyboard.down('j');
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'true');
    await page.clock.runFor(900);
    expect(await heard()).toEqual([]);
    await page.clock.runFor(200);
    expect(await heard()).toHaveLength(1);
  });

  test(`Reopen under Decided keeps the keyboard on Reopen and names the next note (${at})`, async ({ page }) => {
    await proof(page, size);
    await enter(page, 'Defer');
    await page.waitForTimeout(500);
    await enter(page, 'Defer');
    await page.getByRole('button', { name: /^Decided/ }).click();
    await expect(rows(page)).toHaveCount(2);
    const reopen = panel(page).getByRole('button', { name: 'Reopen' });
    // A press in the moment after a saved decision is ignored (#3114).
    await page.waitForTimeout(500);
    await reopen.focus();
    // The note reopened leaves "Decided", and the other one, chosen by the list, is the one left.
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(1);
    await expect(said(page, 'Next note: misread, 00:00:12.400.')).toHaveCount(1);
    await expect(reopen).toBeFocused();
  });

  test(`the same sentence is said again (${at})`, async ({ page }) => {
    await proof(page, size);
    await rows(page).last().click();
    await enter(page, 'Defer');
    const region = said(page, 'This is the last note in the list.').first();
    await expect(region).toBeAttached();
    const once = await region.textContent();
    await page.waitForTimeout(500);
    await enter(page, 'Fine as read');
    await expect.poll(() => region.textContent()).not.toBe(once);
    await expect(region).toContainText('This is the last note in the list.');
  });

  test(`Reopen with the keyboard goes to Hear it, and Enter plays the note (${at})`, async ({ page }) => {
    await proof(page, size);
    await enter(page, 'Defer');
    await rows(page).first().click();
    await panel(page).getByRole('button', { name: 'Reopen' }).focus();
    await page.keyboard.press('Enter');
    await expect(panel(page).getByRole('button', { name: /^Hear it/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(panel(page).getByRole('button', { name: /^Stop hearing/ })).toBeVisible();
    await expect(selected(page)).toContainText('To review');
  });

  test(`Fine as read picked in the jump menu with the mouse leaves the keyboard on the note's row (${at})`, async ({ page }) => {
    await proof(page, size);
    await page.getByRole('button', { name: /Jump to or run/ }).click();
    await page.getByRole('dialog').getByRole('textbox').or(page.getByRole('dialog').getByRole('combobox')).first().fill('Fine as read');
    await page.getByRole('option', { name: /^Fine as read/ }).click();
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(selected(page)).toBeFocused();
  });

  test(`a press dragged off a decision button decides nothing and gives the keyboard back (${at})`, async ({ page }) => {
    await proof(page, size);
    await rows(page).first().focus();
    const button = decision(page, 'Defer');
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 60, box.y - 60);
    await page.mouse.up();
    await expect(rows(page).first()).toBeFocused();
    await expect(rows(page).first()).toContainText('To review');
  });
}
