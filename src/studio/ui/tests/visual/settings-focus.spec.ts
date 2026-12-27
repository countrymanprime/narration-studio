// The keyboard after a Settings action: a button whose work is out stays on the keyboard, and one that replaces itself hands it on (#4864).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { ECHO_WINDOW_MS } from '../../src/components/primitives/echoGuard';
import { openAdvanced, openSettings } from './drivers/shared';

test.use({ viewport: { width: 960, height: 400 } });
test.setTimeout(60_000);

async function openPane(page: Page, pane: string): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await openSettings(page, pane);
  await openAdvanced(page);
}

test('a refused Duplicate keeps the keyboard on the button, and Enter asks again', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__DUPLICATES__ = 0;
    w.__NARRATION_MOCK_OVERRIDES__ = {
      deliveryDuplicateProfile: () => {
        w.__DUPLICATES__ = Number(w.__DUPLICATES__) + 1;
        return new Promise((_, reject) => setTimeout(() => reject(new Error('The profiles file is read-only.')), 300));
      },
    };
  });
  await openPane(page, 'Delivery');
  const duplicate = page.getByRole('button', { name: /^Duplicate ACX/ });
  await duplicate.focus();
  for (const press of [1, 2]) {
    // Duplicate drops the second press of a double press; the second one here is a press of its own.
    if (press > 1) await page.waitForTimeout(ECHO_WINDOW_MS + 20);
    await page.keyboard.press('Enter');
    await expect(duplicate).toHaveAttribute('aria-busy', 'true');
    await expect(duplicate).toBeFocused();
    await expect(duplicate).not.toHaveAttribute('aria-busy');
    await expect(duplicate).toBeFocused();
    expect(await page.evaluate(() => (window as unknown as Record<string, number>).__DUPLICATES__)).toBe(press);
  }
});

test('a saved dictionary key leaves the keyboard on Test key, and Remove key on the key box', async ({ page }) => {
  await openPane(page, 'Voice & pronunciation');
  const box = page.getByRole('textbox', { name: 'Merriam-Webster key' });
  await box.fill('0b5c1a3e-7d2f-4e6a-9c8b-2f1e0d9c8b7a');
  await page.getByRole('button', { name: 'Save key' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Test key' })).toBeFocused();
  await page.getByRole('button', { name: 'Remove key' }).focus();
  await page.keyboard.press('Enter');
  await expect(box).toBeFocused();
});

test('a double Enter presses nothing on what comes in', async ({ page }) => {
  await openPane(page, 'Voice & pronunciation');
  const box = page.getByRole('textbox', { name: 'Merriam-Webster key' });
  await box.fill('0b5c1a3e-7d2f-4e6a-9c8b-2f1e0d9c8b7a');
  await page.getByRole('button', { name: 'Save key' }).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Test key' })).toBeFocused();
  await expect(page.getByText(/^(The key works|The key is saved)/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove key' }).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await expect(box).toBeFocused();
  await expect(page.getByText('Type or paste your key first.')).toHaveCount(0);
});

/** Duplicates ACX, then deletes the copy by keyboard up to the question's Delete profile. */
async function askToDeleteACopy(page: Page): Promise<void> {
  await openPane(page, 'Delivery');
  await page.getByRole('button', { name: /^Duplicate ACX/ }).click();
  await page.getByRole('button', { name: /^Delete .*copy/ }).focus();
  await page.keyboard.press('Enter');
  const question = page.getByRole('alertdialog');
  // The question takes the keyboard as it opens: only after that is a focus of our own kept.
  await expect.poll(() => question.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
  // And holds off a press made as soon as it opens.
  await page.waitForTimeout(600);
  await question.getByRole('button', { name: 'Delete profile' }).focus();
  await page.keyboard.press('Enter');
}

test('a double Enter on Delete profile leaves the keyboard on Duplicate and copies nothing', async ({ page }) => {
  await askToDeleteACopy(page);
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Duplicate ACX/ })).toBeFocused();
  await expect(page.getByRole('button', { name: /^Delete .*copy/ })).toHaveCount(0);
});

test('a second Enter on the busy Save key and Remove key changes nothing about where the keyboard ends', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __NARRATION_MOCK_OVERRIDES__?: unknown; __NARRATION_MOCK_BASE__?: Record<string, (key?: string) => Promise<void>> };
    const slow = (name: string) => (key?: string) => new Promise((resolve) => setTimeout(resolve, 500)).then(() => w.__NARRATION_MOCK_BASE__![name]!(key));
    w.__NARRATION_MOCK_OVERRIDES__ = {
      pronunciationOnlineKeySet: slow('pronunciationOnlineKeySet'),
      pronunciationOnlineKeyClear: slow('pronunciationOnlineKeyClear'),
    };
  });
  await openPane(page, 'Voice & pronunciation');
  const box = page.getByRole('textbox', { name: 'Merriam-Webster key' });
  await box.fill('0b5c1a3e-7d2f-4e6a-9c8b-2f1e0d9c8b7a');
  for (const [name, after] of [
    ['Save key', page.getByRole('button', { name: 'Test key' })],
    ['Remove key', box],
  ] as const) {
    await page.getByRole('button', { name }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(after).toBeFocused();
  }
});

test('after Link the keyboard is on Start REAPER', async ({ page }) => {
  await page.goto('/?mockDawChoice=found');
  await settlePage(page);
  await openSettings(page, 'Recording & DAW');
  await page.getByRole('button', { name: /^Link / }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Start REAPER' })).toBeFocused();
});
