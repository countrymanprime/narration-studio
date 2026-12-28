// A keyboard narrator presses a control that goes away or switches itself off. Focus must not fall to the page, where the next key is one of the
// page's single-key commands and changes the work (#4493).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { boothDrivers } from './drivers/booth';
import { editingDrivers } from './drivers/editing';
import { proofDrivers } from './drivers/proof';
import { settlePage } from './helpers/settle';

const lost = (page: Page) => page.evaluate(() => !document.activeElement || document.activeElement === document.body);

test('Proof: after Add note the next word goes into the note box and decides nothing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await proofDrivers.default(page);
  const inspector = page.getByRole('complementary', { name: 'Note' });
  const thread = inspector.getByRole('region', { name: 'Notes on this finding' });
  const box = thread.getByRole('textbox', { name: 'Add a note' });
  const decisions = () => inspector.locator('[aria-pressed="true"]').allTextContents();
  const before = await decisions();

  await box.fill('Check the stress.');
  await thread.getByRole('button', { name: 'Add note' }).focus();
  await page.keyboard.down('Enter');
  await expect(thread.locator('[data-message]').filter({ hasText: 'Check the stress.' })).toHaveCount(1);
  await expect(box).toBeFocused();
  // The press that added the note is still down: its repeat types nothing.
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(box).toHaveValue('');
  await page.keyboard.type('pew');
  await expect(box).toHaveValue('pew');
  expect(await decisions()).toEqual(before);

  // The same for an edit: Save goes with the editor.
  await box.fill('');
  const message = thread.locator('[data-message]').filter({ hasText: 'Check the stress.' });
  await message.getByRole('button', { name: 'Edit this note' }).focus();
  await page.keyboard.press('Enter');
  await thread.getByRole('textbox', { name: 'Edit note' }).fill('Check the vowel.');
  await thread.getByRole('button', { name: 'Save the note' }).focus();
  await page.keyboard.press('Enter');
  await expect(thread.locator('[data-message]').filter({ hasText: 'Check the vowel.' }).getByRole('button', { name: 'Edit this note' })).toBeFocused();
});

const script = (page: Page) => page.locator('[data-script]');
const takeChips = (page: Page) => page.locator('[data-tchip]').allTextContents();

async function expectAtScriptAndEnterKeepsNothingNew(page: Page): Promise<void> {
  await expect(script(page)).toBeFocused();
  expect(await lost(page)).toBe(false);
  const before = await takeChips(page);
  await page.keyboard.press('Enter');
  await settlePage(page);
  expect(await takeChips(page)).toEqual(before);
  await expect(page.getByText(/The other takes are still there/)).toHaveCount(0);
}

test.describe('Editing: after the last effect is removed, focus is on the script', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await editingDrivers['drawer-effects-inspector'](page);
  });

  test('from the inspector', async ({ page }) => {
    const remove = page.getByRole('button', { name: 'Remove this effect' });
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-wfx]')).toHaveCount(1);
    expect(await lost(page)).toBe(false);
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-wfx]')).toHaveCount(0);
    await expectAtScriptAndEnterKeepsNothingNew(page);
  });

  test('from the list of effects on words', async ({ page }) => {
    const rows = page.getByRole('region', { name: 'Effects on words' }).getByRole('button', { name: 'Remove the effect' });
    await rows.first().focus();
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toBeFocused();
    // A second press inside the echo window removes nothing (#4466).
    await page.waitForTimeout(600);
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(0);
    await expectAtScriptAndEnterKeepsNothingNew(page);
  });

  test('from the marker in the script', async ({ page }) => {
    const marker = script(page)
      .getByRole('button', { name: /Options$/ })
      .first();
    await marker.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Remove the effect' }).focus();
    await page.keyboard.press('Enter');
    await expect(script(page).getByRole('button', { name: /Options$/ })).toHaveCount(1);
    await expectAtScriptAndEnterKeepsNothingNew(page);
  });
});

test('Editing, the drawer over the text: the last effect removed from it leaves focus on its Effects tab, which takes no page key', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await editingDrivers['drawer-effects-inspector'](page);
  const remove = page.getByRole('button', { name: 'Remove this effect' });
  for (const left of [1, 0]) {
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-wfx]')).toHaveCount(left);
  }
  await expect(page.locator('#drawer').getByRole('tab', { name: /^Effects/ })).toBeFocused();
});

test('Editing: a press outside the marker’s open menu keeps focus where it was pressed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await editingDrivers['drawer-effects-inspector'](page);
  await script(page)
    .getByRole('button', { name: /Options$/ })
    .first()
    .click();
  await page.getByRole('menu').waitFor();
  const toggle = page.getByRole('button', { name: 'Clean up and effects' });
  await toggle.focus();
  await toggle.press('Shift');
  await page.locator('[data-drawer-outside], h1').first().click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(
    script(page)
      .getByRole('button', { name: /Options$/ })
      .first(),
  ).not.toBeFocused();
});

test('Editing, a slow REAPER: a word clicked while the effect comes off keeps the cursor', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await editingDrivers['drawer-effects-inspector'](page);
  await page.evaluate(() => (window as unknown as { __NARRATION_MOCK_DAW_LATENCY__: (d: string) => void }).__NARRATION_MOCK_DAW_LATENCY__('3s'));
  await script(page)
    .getByRole('button', { name: /Options$/ })
    .first()
    .click();
  await page.getByRole('menuitem', { name: 'Remove the effect' }).click();
  await expect(page.getByText(/Taking the effect off/).first()).toBeVisible();
  await script(page).locator('[data-k="p-1:12"]').click();
  await expect(script(page).getByRole('button', { name: /Options$/ })).toHaveCount(1, { timeout: 10000 });
  await settlePage(page);
  await expect(script(page)).toHaveAttribute('aria-activedescendant', 'w-p-1:12');
});

// The rest of the class (#4513): each control that vanishes or switches off when pressed, pressed by key. Focus must be somewhere after it.
test.describe('no press leaves focus on the page', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  async function start(page: Page, driver: (page: Page) => Promise<void>): Promise<void> {
    await page.goto('/');
    await settlePage(page);
    await driver(page);
  }
  async function press(page: Page, target: Locator): Promise<void> {
    await target.focus();
    await expect(target).toBeFocused();
    await page.keyboard.press('Enter');
  }
  const kept = async (page: Page) => {
    await settlePage(page);
    await expect.poll(() => lost(page)).toBe(false);
  };

  async function expectLettersDecideNothing(page: Page): Promise<void> {
    const pressed = () => page.getByRole('complementary', { name: 'Note' }).locator('[aria-pressed="true"]').allTextContents();
    const before = await pressed();
    await page.keyboard.type('pewd');
    await settlePage(page);
    expect(await pressed()).toEqual(before);
    await expect(page.getByText(/^Saved|Needs pickup\. |Fine as read\. /)).toHaveCount(0);
  }

  for (const answer of ['Accept', 'Ignore']) {
    test(`Proof: ${answer} on the check card moves to the next finding's`, async ({ page }) => {
      await start(page, proofDrivers['check-findings']);
      const buttons = page.locator('[data-findings]').getByRole('button', { name: new RegExp(`^${answer} `) });
      const count = await buttons.count();
      await press(page, buttons.first());
      await expect(buttons).toHaveCount(count - 1);
      if (count > 1) await expect(buttons.first()).toBeFocused();
      else await kept(page);
      await expectLettersDecideNothing(page);
    });
  }

  test('Proof: Start comparison, Cancel, New comparison and Review last run', async ({ page }) => {
    test.setTimeout(120_000);
    await start(page, proofDrivers['compare-open']);
    const compare = page.getByRole('region', { name: 'Compare' });
    await press(page, compare.getByRole('button', { name: 'Start comparison' }));
    await compare.getByRole('button', { name: 'Cancel' }).waitFor();
    await kept(page);
    await press(page, compare.getByRole('button', { name: 'Cancel' }));
    await compare.getByRole('button', { name: 'Start comparison' }).waitFor();
    await kept(page);
    await press(page, compare.getByRole('button', { name: 'Start comparison' }));
    // The mock's comparison runs to its end by itself.
    await compare.getByRole('button', { name: 'New comparison' }).waitFor({ timeout: 60_000 });
    await kept(page);
    // Export keeps the keyboard while it runs and once nothing is left to export (#3318): never natively disabled.
    const exporting = compare.getByRole('button', { name: /^Export/ });
    await press(page, exporting);
    await expect(compare.getByRole('button', { name: 'Export 0 markers' })).toHaveAttribute('aria-disabled', 'true', { timeout: 60_000 });
    await expect(exporting).toBeFocused();
    await press(page, compare.getByRole('button', { name: 'New comparison' }));
    await compare.getByRole('button', { name: 'Start comparison' }).waitFor();
    await kept(page);
    await press(page, compare.getByRole('button', { name: 'Review last run' }));
    await compare.getByRole('button', { name: 'New comparison' }).waitFor();
    await kept(page);
  });

  test('Proof: a comparison that finishes after the narrator has pressed elsewhere takes no focus', async ({ page }) => {
    test.setTimeout(120_000);
    await start(page, proofDrivers['compare-open']);
    const compare = page.getByRole('region', { name: 'Compare' });
    await press(page, compare.getByRole('button', { name: 'Start comparison' }));
    await compare.getByRole('button', { name: 'Cancel' }).waitFor();
    await page.locator('h1').first().click();
    await compare.getByRole('button', { name: 'New comparison' }).waitFor({ timeout: 60_000 });
    await settlePage(page);
    expect(await page.getByRole('region', { name: 'Compare', exact: true }).evaluate((panel) => panel.contains(document.activeElement))).toBe(false);
  });

  test('Proof: Clear filters', async ({ page }) => {
    await start(page, proofDrivers['find-open']);
    const list = page.getByRole('region', { name: 'Notes', exact: true });
    await list.getByPlaceholder('Find in notes').fill('no such words');
    await press(page, list.getByRole('button', { name: 'Clear filters' }));
    await expect(list.locator('tbody tr[data-row][tabindex="0"]')).toBeFocused();
    await expectLettersDecideNothing(page);
  });

  test('Editing: accepting from a flag card goes to the script', async ({ page }) => {
    await start(page, editingDrivers['flag-card']);
    await press(page, page.locator('[data-flagcard]').getByRole('button', { name: /^(It is right, accept|Keep this addition)$/ }));
    await expect(page.locator('[data-flagcard]')).toHaveCount(0);
    await expect(script(page)).toBeFocused();
  });

  test('Editing: Check again for the DAW’s FX', async ({ page }) => {
    await start(page, editingDrivers['drawer-effects']);
    const again = page.locator('[data-projectfx]').getByRole('button', { name: 'Check again' });
    await press(page, again);
    await kept(page);
    await expect(again).toBeFocused();
  });

  test('Editing: Choose in the DAW, then Cancel', async ({ page }) => {
    await start(page, editingDrivers['drawer-effects-choose']);
    const panel = page.getByRole('group', { name: 'Choosing in REAPER' });
    await press(page, panel.getByRole('button', { name: 'Cancel' }));
    await expect(panel).toHaveCount(0);
    await kept(page);
    await press(page, page.getByRole('button', { name: 'Choose in REAPER…' }));
    await expect(panel).toBeVisible();
    await kept(page);
  });

  test('Editing: adding another narrator goes to the narrator list, by button or by Enter in the name box', async ({ page }) => {
    await start(page, editingDrivers['replace-dialog']);
    const dialog = page.getByRole('dialog');
    const name = dialog.getByRole('textbox', { name: 'Name another narrator' });
    await name.fill('Ada Reader');
    await press(page, dialog.getByRole('button', { name: 'Add', exact: true }));
    await expect(dialog.getByRole('combobox', { name: 'Other narrator' })).toBeFocused();
    await name.fill('Bo Reader');
    await name.press('Enter');
    await expect(dialog.getByRole('combobox', { name: 'Other narrator' })).toBeFocused();
  });

  test('Booth: Dismiss moves to the next suspected line’s, then to the heading', async ({ page }) => {
    await start(page, boothDrivers['suspected-second-listen']);
    const dismiss = page.locator('#booth-side').getByRole('button', { name: /^Dismiss: / });
    let left = await dismiss.count();
    while (left > 0) {
      // In the Booth Enter records, whatever has focus; Shift+Enter presses the focused control.
      await dismiss.first().focus();
      await page.keyboard.press('Shift+Enter');
      left -= 1;
      await expect(dismiss).toHaveCount(left);
      await kept(page);
      // A second press inside the echo window removes nothing (#4466).
      await page.waitForTimeout(600);
    }
    await expect(page.getByRole('heading', { name: /^Suspected/ })).toBeFocused();
  });
});
