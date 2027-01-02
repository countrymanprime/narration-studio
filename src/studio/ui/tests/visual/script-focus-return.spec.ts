// Script by keyboard: a triple click marks its line (#4621), Tab from a message keeps the reading place (#4623), a held B types nothing and the
// credits refuse a bookmark calmly (#4624), and the Booth, the chapter drawer, the panel and the credits dialog give the keyboard back to the text (#4625).
import { expect, test, type Page } from '@playwright/test';
import { selectReaderWord } from './drivers/shared';

const reader = (page: Page) => page.getByRole('region', { name: /^Script reader/ });
const scrolled = (page: Page) => page.evaluate(() => Math.round(document.querySelector('[data-reader]')!.parentElement!.scrollTop));
const lineFocused = (page: Page) => expect(reader(page).locator('[data-para]:focus')).toHaveCount(1);

async function open(page: Page, path = '/script'): Promise<void> {
  await page.goto(path);
  await expect(page.locator('[data-para="p-10"]')).toBeAttached({ timeout: 15_000 });
  if (path.includes('mockGuide')) await expect(page.getByRole('button', { name: 'Got it' })).toBeVisible();
  else await reader(page).focus();
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(400);
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
])
  test.describe(`at ${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    for (const which of ['a line', 'the last line of a chapter'])
      test(`a triple click on ${which} brings the toolbar, and Mark marks that line`, async ({ page }) => {
        await open(page);
        const rows = reader(page).locator('[data-para][data-ch="chapter-1"] p[data-pid]');
        const line = which === 'a line' ? reader(page).locator('p[data-pid="p-2"]') : rows.last();
        const words = (await line.textContent())!.trim();
        await line.scrollIntoViewIfNeeded();
        await line.click({ clickCount: 3, position: { x: 300, y: 10 } });
        const tools = page.getByRole('toolbar', { name: 'Selection tools' });
        await tools.getByRole('button', { name: 'Mark', exact: true }).press('Enter');
        await page.getByRole('menuitem').first().press('Enter');
        const composer = page.getByRole('dialog', { name: /^Mark/ });
        await expect(composer).toContainText(words.slice(0, 20));
        await composer.getByRole('textbox').press('Control+Enter');
        // The mark runs from the line's first word to its last, over however many spans the line's names split it into.
        await expect.poll(async () => (await line.locator('[data-a]').allTextContents()).join('')).toBe(words);
      });

    for (const far of [0, 7])
      test(`Tab goes past a message, ${far ? 'far into the book' : 'near its start'}, and the text stays where it is`, async ({ page }) => {
        await open(page);
        for (let i = 0; i < far; i++) await page.keyboard.press('Alt+ArrowDown');
        await page.waitForTimeout(600);
        await reader(page).focus();
        await page.keyboard.press('b');
        await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
        await page.keyboard.press('Escape');
        // Once the editor has gone: pressed before then, Tab starts from the editor and never meets the far control the message would try.
        await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeHidden();
        await page.waitForTimeout(500);
        const before = await scrolled(page);
        // Until focus is out of both the text and the message: no control comes up twice on the way, which a circle would.
        const seen: string[] = [];
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press('Tab');
          await page.waitForTimeout(100);
          expect(await scrolled(page)).toBe(before);
          await expect(page.locator(':focus')).toBeInViewport();
          const at = await page.evaluate(() => {
            const el = document.activeElement as HTMLElement;
            el.dataset.seen ??= String(Math.random());
            return { id: el.dataset.seen, inside: el.closest('#reader, [data-toast-region]') !== null };
          });
          if (!at.inside) return;
          expect(seen).not.toContain(at.id);
          seen.push(at.id);
        }
        throw new Error('Tab never left the text and the message');
      });

    test('a held B types nothing into the new bookmark, and a fresh press types', async ({ page }) => {
      await open(page);
      await page.keyboard.down('b');
      const note = page.getByRole('textbox', { name: 'Note' });
      await expect(note).toBeFocused();
      for (let i = 0; i < 6; i++) await page.keyboard.down('b');
      await page.keyboard.up('b');
      await expect(note).toHaveValue('');
      await page.keyboard.press('b');
      await expect(note).toHaveValue('b');
    });

    test('B on the closing credits says they cannot be bookmarked', async ({ page }) => {
      await open(page);
      for (let i = 0; i < 12; i++) await page.keyboard.press('Alt+ArrowDown');
      await expect(page.getByRole('heading', { name: 'Closing credits' })).toBeFocused();
      await page.keyboard.press('b');
      await expect(page.getByText('The credits cannot be bookmarked.').first()).toBeVisible();
      await expect(page.getByText(/not in the manuscript/)).toHaveCount(0);
    });

    test('back from the Booth the keyboard is on the line in view', async ({ page }) => {
      await open(page);
      await page.getByRole('button', { name: 'Record in Booth' }).nth(1).press('Enter');
      await expect(page).toHaveURL(/\/booth/);
      await page.waitForTimeout(500);
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/\/script$/);
      await lineFocused(page);
      await expect(page.locator(':focus')).toBeInViewport({ ratio: 0.01 });
    });

    for (const kind of ['Opening', 'Closing'])
      test(`back from the Booth with the ${kind.toLowerCase()} credits in view, the keyboard is in the reader`, async ({ page }) => {
        await open(page);
        await reader(page).press(kind === 'Opening' ? 'Home' : 'End');
        await page.getByRole('button', { name: `Record ${kind} credits in Booth` }).press('Enter');
        await expect(page).toHaveURL(/\/booth/);
        await page.waitForTimeout(500);
        await page.keyboard.press('Escape');
        await expect(page).toHaveURL(/\/script$/);
        await expect(reader(page)).toBeFocused();
      });

    test('Not now in the credits dialog leaves the keyboard on a Fill in', async ({ page }) => {
      await open(page);
      await page.getByRole('button', { name: 'Fill in' }).first().press('Enter');
      await expect(page.getByRole('dialog', { name: 'Set up the credits' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Fill in' }).first()).toBeFocused();
    });

    test('a panel the jump menu opened gives the keyboard back to the text', async ({ page }) => {
      await open(page);
      await page.keyboard.press('Control+KeyK');
      await page.getByRole('combobox').first().fill('White Rabbit');
      await page
        .getByRole('option', { name: /White Rabbit/ })
        .first()
        .press('Enter');
      await page.waitForTimeout(900);
      const before = await scrolled(page);
      await page.keyboard.press('Escape');
      await expect(reader(page)).toBeFocused();
      expect(await scrolled(page)).toBe(before);
    });
  });

// What the tip, a deleted bookmark and the popovers leave the keyboard on (#4640, #3853).
test.describe('by keyboard at 960x640', () => {
  test.use({ viewport: { width: 960, height: 640 } });

  const editor = (page: Page) => page.getByRole('dialog', { name: 'Edit bookmark' });
  const popup = (page: Page) => page.locator('[data-popover-popup]');
  const insidePopup = (page: Page) => page.evaluate(() => document.activeElement!.closest('[data-popover-popup]') !== null);
  /** What Tab or Shift+Tab goes through, by name, for one more press than the popup has stops. */
  const round = async (page: Page, key: string, presses: number) => {
    const seen: string[] = [];
    for (let i = 0; i < presses; i++) {
      await page.keyboard.press(key);
      expect(await insidePopup(page)).toBe(true);
      seen.push(await page.evaluate(() => document.activeElement!.getAttribute('aria-label') ?? document.activeElement!.getAttribute('placeholder') ?? ''));
    }
    return seen;
  };

  test('Got it puts the keyboard on the line in view, and the text stays', async ({ page }) => {
    await open(page, '/script?mockGuide=1');
    const before = await scrolled(page);
    await page.getByRole('button', { name: 'Got it' }).press('Enter');
    await lineFocused(page);
    expect(await scrolled(page)).toBe(before);
  });

  test('Delete bookmark puts the keyboard on the line, and the text stays', async ({ page }) => {
    await open(page);
    await page.keyboard.press('b');
    await expect(editor(page)).toBeVisible();
    const before = await scrolled(page);
    await page.getByRole('button', { name: 'Delete bookmark' }).press('Enter');
    await lineFocused(page);
    expect(await scrolled(page)).toBe(before);
  });

  test('a Tab pressed straight after Delete bookmark goes on from the line', async ({ page }) => {
    await open(page);
    await page.keyboard.press('b');
    await expect(editor(page)).toBeVisible();
    await page.getByRole('button', { name: 'Delete bookmark' }).press('Enter');
    await expect(editor(page)).toBeHidden();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).not.toBeFocused();
    await expect(page.locator('body')).not.toBeFocused();
  });

  for (const message of [true, false])
    test(`Tab and Shift+Tab go round the bookmark editor, ${message ? 'with a message up' : 'with none'}`, async ({ page }) => {
      await open(page);
      await page.keyboard.press('b');
      await expect(editor(page)).toBeVisible();
      if (!message) {
        // Dismissing it closes the editor too, as a press outside: the bookmark's mark opens it again.
        await page.getByRole('button', { name: 'Dismiss message' }).click();
        await expect(editor(page)).toBeHidden();
        await page.getByRole('button', { name: /^Bookmark:/ }).press('Enter');
      }
      await expect(page.getByRole('textbox', { name: 'Note' })).toBeFocused();
      expect(await round(page, 'Tab', 4)).toEqual(['Delete bookmark', 'Label', 'Note', 'Delete bookmark']);
      expect(await round(page, 'Shift+Tab', 3)).toEqual(['Note', 'Label', 'Delete bookmark']);
    });

  for (const [name, start] of [
    ['the speaker picker', (page: Page) => page.locator('[data-chip]').first().press('Enter')],
    ['Text settings', (page: Page) => page.getByRole('button', { name: /^Text settings/ }).press('Enter')],
  ] as const)
    test(`Tab and Shift+Tab stay inside ${name}, and Escape closes it`, async ({ page }) => {
      await open(page);
      await start(page);
      await expect(popup(page)).toBeVisible();
      await page.waitForTimeout(300);
      await round(page, 'Tab', 8);
      await round(page, 'Shift+Tab', 8);
      await page.keyboard.press('Escape');
      await expect(popup(page)).toBeHidden();
    });
});

test('a help note has no control, so Tab closes it and goes on, and Shift+Tab goes back past its button', async ({ page }) => {
  await page.goto('/settings');
  const help = page.getByRole('button', { name: /^About / }).nth(1);
  const note = page.locator('[data-popover-popup]');
  await help.press('Enter');
  // The key waits for the focus to be in the note: pressed as soon as it shows, it would leave from the button.
  await expect(note).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(note).toBeHidden();
  await expect(help).not.toBeFocused();
  await expect(page.locator('body')).not.toBeFocused();
  await help.press('Enter');
  await expect(note).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(help).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(note).toBeHidden();
  await expect(help).not.toBeFocused();
});

test.describe('a delete says so, with an Undo that brings it back (#4677)', () => {
  test.use({ viewport: { width: 960, height: 640 } });
  const toast = (page: Page, text: string) => page.locator('[data-toast-region] [data-toast-text]', { hasText: text });

  for (const from of ['editor', 'menu'])
    test(`from the ${from}: the one message is "Bookmark deleted.", and its Undo keeps the label and the keyboard on the line`, async ({ page }) => {
      await open(page);
      await page.keyboard.press('b');
      const editor = page.getByRole('dialog', { name: 'Edit bookmark' });
      await editor.getByRole('textbox', { name: 'Label' }).fill('Roses');
      await expect(toast(page, 'Bookmark added.')).toBeVisible();
      if (from === 'editor') await page.getByRole('button', { name: 'Delete bookmark' }).press('Enter');
      else {
        await page.keyboard.press('Escape');
        await page.locator('[data-reader] [data-bm]').first().press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Delete bookmark' }).click();
      }
      await expect(toast(page, 'Bookmark deleted.')).toBeVisible();
      await expect(toast(page, 'Bookmark added.')).toHaveCount(0);
      await lineFocused(page);
      await page.locator('[data-toast-region]').getByRole('button', { name: 'Undo' }).click();
      await expect(page.locator('[data-reader] [data-bm]')).toHaveCount(1);
      await expect(toast(page, 'Bookmark deleted.')).toHaveCount(0);
      await lineFocused(page);
      await page.locator('[data-reader] [data-bm]').click();
      await expect(editor.getByRole('textbox', { name: 'Label' })).toHaveValue('Roses');
    });
});

for (const field of ['Label', 'Note'])
  test(`a bookmark deleted by the mouse while typing in ${field} comes back with what was typed`, async ({ page }) => {
    await open(page);
    await page.keyboard.press('b');
    const editor = page.getByRole('dialog', { name: 'Edit bookmark' });
    await editor.getByRole('textbox', { name: field }).fill('Typed just now');
    await page.getByRole('button', { name: 'Delete bookmark' }).click();
    await page.locator('[data-toast-region]').getByRole('button', { name: 'Undo' }).click();
    await page.locator('[data-reader] [data-bm]').click();
    await expect(editor.getByRole('textbox', { name: field })).toHaveValue('Typed just now');
  });

test.describe('an undo by key is seen, and works from an untouched box (#4694, #4695)', () => {
  test.use({ viewport: { width: 960, height: 640 } });
  const messages = (page: Page) => page.locator('[data-toast-region] [data-toast-text]');

  test("Ctrl+Z in the new bookmark's untouched note takes it away, says so once and leaves the keyboard on the line", async ({ page }) => {
    await open(page);
    await page.keyboard.press('b');
    await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(page.locator('[data-reader] [data-bm]')).toHaveCount(0);
    await expect(messages(page)).toHaveText([/^Undone: Added the bookmark “.+”$/]);
    await lineFocused(page);
    await page.keyboard.press('Control+z');
    await expect(messages(page)).toHaveText(['Nothing to undo']);
  });

  for (const on of ['Type list', 'reply box'])
    test(`an undone mark whose ${on} has the keyboard leaves it on the mark's line`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page);
      await selectReaderWord(page, 'Rabbit');
      await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Word stress' }).click();
      await page
        .getByRole('dialog', { name: /^Mark / })
        .getByRole('button', { name: /^(Add|Save|Mark)/ })
        .last()
        .click();
      const rail = page.locator('section[aria-label="Words, Story Bible and marks"]').first();
      await rail.getByRole('tab', { name: 'Notes', exact: true }).click();
      const card = rail.locator('[data-mark]').last();
      if (on === 'Type list') await card.getByRole('combobox', { name: 'Type' }).focus();
      else await card.getByRole('textbox').first().focus();
      await page.keyboard.press('Control+z');
      await expect(messages(page)).toHaveText(['Undone: Marked “Rabbit” as Word stress']);
      await lineFocused(page);
    });

  test("a mark's change of type, then two undos from its Type list, leaves the keyboard on its line", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    await selectReaderWord(page, 'Rabbit');
    await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Word stress' }).click();
    await page
      .getByRole('dialog', { name: /^Mark / })
      .getByRole('button', { name: /^(Add|Save|Mark)/ })
      .last()
      .click();
    const rail = page.locator('section[aria-label="Words, Story Bible and marks"]').first();
    await rail.getByRole('tab', { name: 'Notes', exact: true }).click();
    const type = rail.locator('[data-mark]').last().getByRole('combobox', { name: 'Type' });
    await type.focus();
    await type.selectOption({ label: 'Pace' });
    await expect(type).toHaveValue(/pace/i);
    await type.focus();
    await page.keyboard.press('Control+z');
    await expect(messages(page)).toHaveText(['Undone: Changed the mark on “Rabbit” to Pace']);
    await page.keyboard.press('Control+z');
    await expect(messages(page)).toHaveText(['Undone: Marked “Rabbit” as Word stress']);
    await lineFocused(page);
  });

  test('a box that was typed in keeps the key', async ({ page }) => {
    await open(page);
    await page.keyboard.press('b');
    const note = page.getByRole('dialog', { name: 'Edit bookmark' }).getByRole('textbox', { name: 'Note' });
    await note.pressSequentially('kept');
    await page.keyboard.press('Control+z');
    await expect(page.locator('[data-reader] [data-bm]')).toHaveCount(1);
  });
});

test.describe('in a tiny window the line that gets the keyboard is in sight (#4678)', () => {
  test.use({ viewport: { width: 320, height: 300 } });
  const inSight = (page: Page) =>
    page.evaluate(() => {
      const el = document.activeElement!;
      const view = el.closest('[data-tab-in-view]')!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return el === el.closest('[data-tab-in-view]') || (box.top < view.bottom && box.bottom > view.top);
    });

  // No guide is drawn in a window this small, so there is no Got it to press.
  test('after Delete bookmark', async ({ page }) => {
    await page.goto('/script');
    await expect(page.locator('[data-para="p-10"]')).toBeAttached({ timeout: 15_000 });
    await reader(page).focus();
    await page.keyboard.press('PageDown');
    await page.waitForTimeout(400);
    await page.keyboard.press('b');
    await page.getByRole('button', { name: 'Delete bookmark' }).press('Enter');
    await expect(page.locator('[data-reader] [data-bm]')).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(await inSight(page)).toBe(true);
  });
});

test.describe('where the chapter list is a drawer', () => {
  test.use({ viewport: { width: 960, height: 640 } });

  test('a press outside the drawer closes it and gives the keyboard back to what opened it', async ({ page }) => {
    await open(page);
    const button = page.getByRole('button', { name: /^Chapters/ });
    await button.press('Enter');
    await page.waitForTimeout(400);
    await page.mouse.click(800, 400);
    await expect(button).toBeFocused();
  });

  test('choosing a chapter puts the keyboard on its heading', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: /^Chapters/ }).press('Enter');
    await page.waitForTimeout(400);
    await page
      .getByRole('list', { name: 'Chapters' })
      .getByRole('button', { name: /Pool of Tears/ })
      .press('Enter');
    await expect(reader(page).getByRole('heading', { name: /Pool of Tears/ })).toBeFocused();
  });
});
