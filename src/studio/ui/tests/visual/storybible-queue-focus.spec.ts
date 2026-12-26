// Working through Needs verification by keyboard keeps the narrator's place (#4727).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 960, height: 640 } });

async function openQueue(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Story Bible');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('menuitemradio', { name: /Needs verification/ }).click();
  await page.keyboard.press('Escape');
  await page.locator('tr[data-loose]').first().waitFor();
}

const queueKeys = (page: Page) =>
  page.locator('tbody tr[data-row]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-loose') ?? row.getAttribute('data-entry-id')));

/** Presses `how` on every suggestion, by keyboard alone, and says where the keyboard stood after each. */
async function walk(page: Page, how: 'accept' | 'reject') {
  await page.locator('tr[data-loose]').first().focus();
  await page.keyboard.press('Enter');
  for (let step = 0; step < 20; step += 1) {
    const before = await queueKeys(page);
    if (before.length === 0) return;
    const suggestion = page.locator('[data-sug]').first();
    const id = await suggestion.getAttribute('data-sug');
    // The mock refuses one acceptance (a name another entry owns), so that one is rejected.
    const verb = how === 'accept' && (await suggestion.innerText()).includes('the Queen') ? 'reject' : how;
    const button = suggestion.locator(`[data-sug-${verb}]`);
    await button.focus();
    // A person's pause: a key pressed just after a removal is its echo, and presses nothing.
    await page.waitForTimeout(600);
    await page.keyboard.press('Enter');
    await expect(page.locator(`[data-sug="${id}"]`)).toHaveCount(0);
    const after = await queueKeys(page);
    if (after.length === 0) {
      await expect(page.locator('[data-queue-clear]')).toBeFocused();
    } else if (after.length === before.length) {
      // The same row has more to decide: the same button on the next suggestion, or the queue's row as it was.
      await expect(page.locator(`[data-sug-${verb}]:focus, [data-sug-reject]:focus`)).toHaveCount(1);
    } else {
      await expect(page.locator('tr[data-row]:focus')).toBeInViewport();
    }
    // A second Enter straight after decides nothing.
    await page.keyboard.press('Enter');
    await expect.poll(() => queueKeys(page)).toEqual(after);
  }
  throw new Error('the queue did not empty');
}

for (const how of ['accept', 'reject'] as const) {
  test(`${how} through the queue keeps the keyboard on what is next`, async ({ page }) => {
    await openQueue(page);
    await walk(page, how);
    expect(await queueKeys(page)).toEqual([]);
  });
}

test('removing filter chips hands the keyboard on, and the last goes to Filter', async ({ page }) => {
  await openQueue(page);
  await page.getByRole('button', { name: /^Filter/ }).click();
  await page.getByRole('menuitemradio', { name: 'None yet' }).click();
  await page.keyboard.press('Escape');
  const chips = page.locator('[data-row-remove="filter-chip"]');
  await expect(chips).toHaveCount(2);
  await chips.nth(0).focus();
  await page.keyboard.press('Enter');
  await expect(chips.nth(0)).toBeFocused();
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
});

test('Clear all goes to Filter', async ({ page }) => {
  await openQueue(page);
  await page.getByRole('button', { name: 'Clear all' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
});

test('a held Enter decides one suggestion only', async ({ page }) => {
  await openQueue(page);
  await page.locator('tr[data-loose]').first().focus();
  await page.keyboard.press('Enter');
  const before = await queueKeys(page);
  await page.locator('[data-sug-reject]').first().focus();
  for (let repeat = 0; repeat < 6; repeat += 1) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(120);
  }
  await page.keyboard.up('Enter');
  await expect.poll(async () => (await queueKeys(page)).length).toBe(before.length - 1);
});

test('removing the last chip goes to the chip before it, not to Clear all', async ({ page }) => {
  await openQueue(page);
  await page.getByRole('button', { name: /^Filter/ }).click();
  await page.getByRole('menuitemradio', { name: 'None yet' }).click();
  await page.keyboard.press('Escape');
  const chips = page.locator('[data-row-remove="filter-chip"]');
  await expect(chips).toHaveCount(2);
  await chips.nth(1).focus();
  await page.keyboard.press('Enter');
  await expect(chips.nth(0)).toBeFocused();
});

// Held text keeps the queue on the entry: the decision counts, nothing is asked, and the keyboard is back in the box (#4751).
for (const how of ['accept', 'reject'] as const) {
  test(`${how} of the last suggestion stays on an entry with unsaved text`, async ({ page }) => {
    await openQueue(page);
    await page.locator('tr[data-entry-id="white-rabbit"]').click();
    await page.getByRole('button', { name: 'Edit this entry' }).click();
    const box = page.getByRole('textbox', { name: 'Description' });
    await box.fill('Held text');
    const suggestions = page.locator('[data-sug]');
    for (let left = await suggestions.count(); left > 0; left -= 1) {
      const suggestion = suggestions.first();
      // The mock refuses one acceptance (a name another entry owns), so that one is rejected.
      const verb = how === 'accept' && (await suggestion.innerText()).includes('the Queen') ? 'reject' : how;
      await suggestion.locator(`[data-sug-${verb}]`).click();
      await expect(suggestions).toHaveCount(left - 1);
      await page.waitForTimeout(600);
    }
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(box).toHaveValue('Held text');
    await expect(box).toBeFocused();
    await expect(page.locator('tr[data-entry-id="white-rabbit"]')).toHaveCount(0);
  });
}

// The box typed in last may be gone or empty by then: the keyboard still goes to the text that is held (#4751).
test('a name added after the edit leaves the keyboard in the description', async ({ page }) => {
  await openQueue(page);
  await page.locator('tr[data-entry-id="white-rabbit"]').click();
  await page.getByRole('button', { name: 'Edit this entry' }).click();
  const box = page.getByRole('textbox', { name: 'Description' });
  await box.fill('Held text');
  const name = page.getByRole('textbox', { name: /Add a name/ });
  await name.fill('Bunny');
  await name.press('Enter');
  await expect(name).toHaveValue('');
  const suggestions = page.locator('[data-sug]');
  for (let left = await suggestions.count(); left > 0; left -= 1) {
    await page.locator('[data-sug-reject]').first().click();
    await expect(suggestions).toHaveCount(left - 1);
    await page.waitForTimeout(600);
  }
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('Held text');
});
