// After a chapter step the keyboard stays where its keys were, and a chapter opened again shows the note last chosen there (#4947).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

const rows = (page: Page) => page.locator('section[aria-label="Notes"] tbody tr[data-row]');
const selected = (page: Page) => page.locator('section[aria-label="Notes"] tr[aria-current="true"]');
const picker = (page: Page) => page.locator('[data-chapter-picker]');
const chapter = (page: Page, n: number) => expect(page).toHaveURL(new RegExp(`chapter=chapter-${n}(&|$)`));
const onThePage = (page: Page) => expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toMatch(/^(MAIN|BODY)$/);

async function proof(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  await page.locator('aside[aria-label="Note"] [role="group"][aria-label="Resolution"]').waitFor();
  await expect(rows(page)).toHaveCount(4);
}
/** The chapter is drawn: the address changes a moment before the page does. */
const drawn = (page: Page, n: number) => expect(picker(page)).toHaveAccessibleName(new RegExp(`^Chapter: Chapter ${n}:`));
/** Steps and waits until the chapter's notes are drawn. */
async function step(page: Page, key: 'ArrowRight' | 'ArrowLeft', to: number): Promise<void> {
  await page.keyboard.press(key);
  await drawn(page, to);
  await expect(selected(page)).toHaveCount(1);
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  const at = `${size.width}x${size.height}`;

  test(`from a row, the next chapter's selected row has the keyboard and ↓ moves on (${at})`, async ({ page }) => {
    await proof(page, size);
    await rows(page).nth(1).click();
    await expect(rows(page).nth(1)).toBeFocused();
    await step(page, 'ArrowRight', 2);
    await expect(selected(page)).toBeFocused();
    await step(page, 'ArrowLeft', 1);
    await expect(selected(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(rows(page).nth(2)).toHaveAttribute('aria-current', 'true');
    await expect(rows(page).nth(2)).toBeFocused();
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test(`from the page, the page keeps the keyboard and Space opens no list (${at})`, async ({ page }) => {
    await proof(page, size);
    await step(page, 'ArrowRight', 2);
    await onThePage(page);
    await page.waitForTimeout(400);
    await onThePage(page);
    await page.keyboard.press('Space');
    await expect(page.locator('aside[aria-label="Note"] button[aria-label^="Stop hearing"]')).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test(`a chapter picked in the jump menu from a row gives its selected row the keyboard (${at})`, async ({ page }) => {
    await proof(page, size);
    await rows(page).nth(1).click();
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').or(page.getByRole('textbox')).first().fill('next chapter');
    await page
      .getByRole('option', { name: /Next chapter/ })
      .first()
      .click();
    await drawn(page, 2);
    await expect(selected(page)).toBeFocused();
  });

  test(`a slider that goes away with the chapter leaves the chapter list's button the keyboard (${at})`, async ({ page }) => {
    await proof(page, size);
    await page.getByRole('slider').first().focus();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Open notes, by chapter')).toBeVisible();
    await expect(picker(page)).toBeFocused();
  });

  test(`a chapter opened again selects the note last chosen there (${at})`, async ({ page }) => {
    await proof(page, size);
    await rows(page).nth(2).click();
    await step(page, 'ArrowRight', 2);
    await step(page, 'ArrowLeft', 1);
    await expect(rows(page).nth(2)).toHaveAttribute('aria-current', 'true');
    await expect(rows(page).nth(2)).toBeFocused();
  });

  test(`Escape to All chapters keeps a row's keyboard on the selected row, and the page's on the page (${at})`, async ({ page }) => {
    await proof(page, size);
    await rows(page).nth(1).click();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Open notes, by chapter')).toBeVisible();
    await expect(selected(page)).toBeFocused();

    await proof(page, size);
    await page.keyboard.press('Escape');
    await expect(page.getByText('Open notes, by chapter')).toBeVisible();
    await page.waitForTimeout(400);
    await onThePage(page);
  });

  test(`→ from a row in All chapters leaves the chapter's selected row on screen (${at})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/proof');
    await settlePage(page);
    await page.keyboard.press('Escape');
    await expect(page.getByText('Open notes, by chapter')).toBeVisible();
    await rows(page).first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(rows(page).nth(1)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await drawn(page, 1);
    await expect(selected(page)).toBeFocused();
    await page.waitForTimeout(800);
    await expect(selected(page)).toBeInViewport({ ratio: 1 });
  });

  for (const answer of ['clicked', 'pressed with Enter']) {
    for (const from of ['a row', 'the page']) {
      test(`a step from ${from}, its Unsaved changes answer ${answer}, keeps the keyboard's place (${at})`, async ({ page }) => {
        await proof(page, size);
        const box = page.getByRole('textbox', { name: 'Add a note' });
        await box.fill('Typed and not saved.');
        if (from === 'a row') await selected(page).focus();
        else await box.blur();
        await page.keyboard.press('ArrowRight');
        const discard = page.getByRole('alertdialog', { name: 'Unsaved changes' }).getByRole('button', { name: 'Discard & continue' });
        if (answer === 'clicked') await discard.click();
        else await discard.press('Enter');
        await drawn(page, 2);
        await page.waitForTimeout(600);
        if (from === 'a row') await expect(selected(page)).toBeFocused();
        else await onThePage(page);
      });
    }
  }

  test(`a step with the keyboard on a chapter arrow leaves it there (${at})`, async ({ page }) => {
    await proof(page, size);
    const next = page.getByRole('button', { name: /^Next chapter/ });
    await next.focus();
    await page.keyboard.press('Enter');
    await chapter(page, 2);
    await page.waitForTimeout(400);
    await expect(next).toBeFocused();
    await expect(picker(page)).not.toBeFocused();
  });

  test(`a tile pressed with Enter gives its chapter's selected row the keyboard (${at})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/proof');
    await settlePage(page);
    await page
      .getByRole('button', { name: /Escape to All chapters|All chapters/ })
      .first()
      .waitFor();
    await page.keyboard.press('Escape');
    const tile = page.getByRole('button', { name: /Chapter 1\b.*open/ }).first();
    await tile.focus();
    // The chapter list's button never has it on the way, so a screen reader says the row and not the list.
    await page.evaluate(() =>
      document.addEventListener('focusin', (event) => {
        if ((event.target as Element).matches('[data-chapter-picker]')) Object.assign(window, { pickerFocused: true });
      }),
    );
    await page.keyboard.press('Enter');
    await chapter(page, 1);
    await expect(selected(page)).toBeFocused();
    expect(await page.evaluate(() => 'pickerFocused' in window)).toBe(false);
  });

  test(`a second step straight after the first, from a row, ends on the last chapter's row (${at})`, async ({ page }) => {
    await proof(page, size);
    await rows(page).first().click();
    await page.keyboard.press('ArrowRight');
    // Pressed again as soon as the chapter is drawn, before its notes are waited for.
    await drawn(page, 2);
    await page.keyboard.press('ArrowRight');
    await drawn(page, 3);
    await page.waitForTimeout(600);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            !!document.activeElement?.closest('section[aria-label="Notes"] tr[aria-current="true"]') ||
            (document.activeElement?.tagName === 'MAIN' && !document.querySelector('section[aria-label="Notes"] tr[data-row]')),
        ),
      )
      .toBe(true);
  });
}
