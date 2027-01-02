// #5001: with the Clean up drawer open, the toolbar over selected words and the bar at the foot stand in the part the drawer leaves free: every
// button of both can be pressed. #5000: End on the waveform, past the audio, leaves the keyboard on it, so Home goes back.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

const words = (page: Page) => page.locator('[data-script] [data-k][data-kind="w"]');

async function open(page: Page): Promise<void> {
  await page.goto('/editing/chapter-1?mockChapterLink=confirmed');
  await settlePage(page);
  await page.getByRole('group', { name: 'Waveform' }).waitFor();
}

/** Selects the word that ends furthest right among the first lines, and the one after it. */
async function selectAtTheRight(page: Page): Promise<void> {
  const index = await words(page).evaluateAll((all) => {
    const rights = all.slice(0, 60).map((word) => word.getBoundingClientRect().right);
    return rights.indexOf(Math.max(...rights));
  });
  await words(page).nth(index).click();
  await page.keyboard.press('Shift+ArrowRight');
}

/** The buttons of both bars that something else is drawn over. */
const covered = (page: Page) =>
  page.evaluate(() =>
    ['Selection', 'Playback and selection'].flatMap((name) => {
      const bar = document.querySelector(`[role="toolbar"][aria-label="${name}"]`);
      if (!bar) return [`${name}: not drawn`];
      return [...bar.querySelectorAll('button')]
        .filter((button) => {
          // In a small window the card and the script scroll: a button is pressable when scrolling reaches it with nothing over it.
          button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          const box = button.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return !hit || !button.contains(hit);
        })
        .map((button) => `${name}: ${button.getAttribute('aria-label') ?? button.textContent}`);
    }),
  );

// A press on a bar leaves the keyboard on the drawer that lies over the text itself, not on one of its buttons: Escape closes it and Tab stays in it.
for (const [bar, name] of [
  ['Playback and selection', 'Go to the previous word'],
  ['Playback and selection', 'Play the selection'],
  ['Selection', 'Play the selection'],
]) {
  test(`Editing: "${name}" on the ${bar} bar leaves the keyboard in the drawer, and Escape closes it`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 640 });
    await open(page);
    await selectAtTheRight(page);
    await page.locator('#drawertoggle').click();
    await expect(page.locator('#drawer')).toBeFocused();
    await page.locator(`[role="toolbar"][aria-label="${bar}"]`).getByRole('button', { name }).first().click();
    await expect(page.locator('#drawer')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#drawer')).toHaveCount(0);
  });
}

test('Editing: with the drawer over the text, Play on the bar and then Space pauses, and Tab goes on into the drawer', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await open(page);
  await words(page).nth(9).click();
  await page.locator('#drawertoggle').click();
  await expect(page.locator('#drawer')).toBeFocused();
  const transport = page.locator('[role="toolbar"][aria-label="Playback and selection"]');
  await transport.getByRole('button', { name: /^Play/ }).click();
  await expect(transport.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(transport.getByRole('button', { name: 'Pause' })).toHaveCount(0);
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('#drawer'))).toBe(true);
});

test('Editing: right after the drawer opens over the text Space plays, and on its chosen tab too, and Tab goes to its first control', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await open(page);
  await words(page).nth(9).click();
  await page.locator('#drawertoggle').click();
  await expect(page.locator('#drawer')).toBeFocused();
  const pause = page.locator('[role="toolbar"][aria-label="Playback and selection"]').getByRole('button', { name: 'Pause' });
  await page.keyboard.press('Space');
  await expect(pause).toBeVisible();
  await page.keyboard.press('Space');
  await expect(pause).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(page.locator('#drawerclose')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#drawer [role="tab"][aria-selected="true"]')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(pause).toBeVisible();
  await page.keyboard.press('Space');
  await expect(pause).toHaveCount(0);
});

test('Editing: "Takes of this line" with the drawer over the text shows takes that can be pressed', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 900 });
  await open(page);
  await words(page).nth(30).click();
  await page.keyboard.press('Shift+ArrowRight');
  await page.locator('#drawertoggle').click();
  await page
    .locator('[role="toolbar"][aria-label="Selection"]')
    .getByRole('button', { name: /Takes of/ })
    .click();
  await expect(page.locator('#drawer')).toHaveCount(0);
  await page.getByRole('button', { name: 'Play Take 2' }).click({ trial: true });
});

test('Editing: Escape on a button of a bar closes the drawer over the text', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await open(page);
  await selectAtTheRight(page);
  await page.locator('#drawertoggle').click();
  await page.locator('[role="toolbar"][aria-label="Playback and selection"]').getByRole('button', { name: 'Go to the next word' }).focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#drawer')).toHaveCount(0);
});

for (const size of [
  { width: 720, height: 450 },
  { width: 768, height: 512 },
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test(`Editing: every button of the selection's bars can be pressed with the drawer closed and open (${size.width})`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page);
    await selectAtTheRight(page);
    // A window this small has no room over the words before they are scrolled down; the drawer closed is not what is under test there.
    if (size.height > 600) await expect.poll(() => covered(page)).toEqual([]);
    await page.locator('#drawertoggle').click();
    await expect(page.locator('#drawer')).toBeVisible();
    await expect.poll(() => covered(page)).toEqual([]);
    await page.locator('#drawerclose').click();
    if (size.height > 600) await expect.poll(() => covered(page)).toEqual([]);
  });

  test(`Editing: End on the waveform keeps the keyboard, and Home goes back (${size.width})`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page);
    const waveform = page.getByRole('group', { name: 'Waveform' });
    await waveform.focus();
    await page.keyboard.press('End');
    await expect(waveform).toContainText('No audio to draw.');
    await expect(waveform).toBeFocused();
    await page.keyboard.press('Home');
    await expect(waveform).not.toContainText('No audio to draw.');
    await expect(waveform).toBeFocused();
  });
}

test('Editing: the timeline key still works from where opening it left the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await open(page);
  await page.keyboard.press('Control+Shift+C');
  await expect(page.locator('#drawer')).toBeFocused();
  await page.keyboard.press('s');
  await expect(page.locator('#drawer [role="tab"][aria-selected="true"]')).toHaveText(/Timeline/);
});
