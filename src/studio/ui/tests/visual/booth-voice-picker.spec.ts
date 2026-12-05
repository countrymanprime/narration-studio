// The Booth's voice picker in a short window (#4209): the line that names the pick key (Shift+Enter, because Enter is the take key) must not take the rows' room.
// A search list keeps at least one whole row on screen and nothing past the popup's bottom edge; the line is dropped from the picture and stays in the page as the box's description.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';
import { goToPage } from './drivers/shared';

const SIZES = [
  { width: 320, height: 300 },
  { width: 360, height: 500 },
  { width: 480, height: 360 },
  { width: 800, height: 500 },
  { width: 960, height: 400 },
  { width: 1440, height: 900 },
] as const;

async function openVoicePicker(page: Page): Promise<void> {
  await page.goto('/?mockVoiceFolders=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await page.getByRole('button', { name: /^Voice:/ }).click();
  await expect(page.getByRole('dialog', { name: 'Voices' })).toBeVisible();
}

for (const size of SIZES) {
  test(`the voice picker at ${size.width}x${size.height} shows a whole row, nothing past its bottom edge, and the pick key stays described`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openVoicePicker(page);
    const popup = page.getByRole('dialog', { name: 'Voices' });
    await page.waitForTimeout(400);
    const measured = await popup.evaluate((element) => {
      const edge = element.getBoundingClientRect();
      const list = element.querySelector<HTMLElement>('[data-search-list-list]');
      const clip = list ? list.getBoundingClientRect() : edge;
      const whole = [...element.querySelectorAll('[role="option"]')].filter((option) => {
        const box = option.getBoundingClientRect();
        return box.top >= Math.max(clip.top, edge.top) - 1 && box.bottom <= Math.min(clip.bottom, edge.bottom) + 1;
      }).length;
      const past = [...element.querySelectorAll('*')].filter((child) => {
        const box = child.getBoundingClientRect();
        const clipped = child.closest('[data-search-list-list]') !== null || child.closest('.sr-only') !== null;
        return !clipped && box.height > 0 && box.bottom > edge.bottom + 1;
      }).length;
      return { whole, past };
    });
    expect(measured.whole).toBeGreaterThanOrEqual(1);
    expect(measured.past).toBe(0);
    const described = await popup.getByRole('combobox').getAttribute('aria-describedby');
    expect(described).toBeTruthy();
    await expect(page.locator(`#${described}`)).toContainText('Picks the highlighted one');
    // The line is on screen, in the header row and inside the popup, at every size: nothing but Shift Enter says that Enter will not pick.
    const hint = page.locator(`#${described}`);
    await expect(hint).toBeVisible();
    const [hintBox, popupBox] = [await hint.locator('..').boundingBox(), await popup.boundingBox()];
    expect(hintBox && popupBox).toBeTruthy();
    expect(hintBox!.x).toBeGreaterThanOrEqual(popupBox!.x - 1);
    expect(hintBox!.x + hintBox!.width).toBeLessThanOrEqual(popupBox!.x + popupBox!.width + 1);
    expect(hintBox!.y).toBeGreaterThanOrEqual(popupBox!.y - 1);
    expect(hintBox!.y + hintBox!.height).toBeLessThanOrEqual(popupBox!.y + popupBox!.height + 1);
    // The keys come first and are never the part that truncates.
    const cap = await hint.getByRole('img', { name: /Shift/ }).first().boundingBox();
    expect(cap!.x + cap!.width).toBeLessThanOrEqual(popupBox!.x + popupBox!.width);
  });
}

test('the chapter menu keeps its pick-key line at the top, on screen, with the menu scrolled to the top at 1440x900', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?mockVoiceFolders=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await page.getByRole('button', { name: /^Chapter: .*Change chapter/ }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await menu.evaluate((element) => (element.scrollTop = 0));
  const described = await menu.getAttribute('aria-describedby');
  expect(described).toBeTruthy();
  const hint = page.locator(`#${described}`);
  await expect(hint).toContainText('Chooses the highlighted chapter');
  await expect(hint).toBeVisible();
  const [hintBox, menuBox] = [await hint.boundingBox(), await menu.boundingBox()];
  expect(hintBox && menuBox).toBeTruthy();
  expect(hintBox!.y).toBeGreaterThanOrEqual(menuBox!.y - 1);
  expect(hintBox!.y + hintBox!.height).toBeLessThanOrEqual(menuBox!.y + menuBox!.height + 1);
  // Scrolled to the bottom it is still the first thing in the box.
  await menu.evaluate((element) => (element.scrollTop = element.scrollHeight));
  const scrolled = await hint.boundingBox();
  expect(scrolled!.y).toBeGreaterThanOrEqual(menuBox!.y - 1);
  expect(scrolled!.y + scrolled!.height).toBeLessThanOrEqual(menuBox!.y + menuBox!.height + 1);
});

for (const size of [
  { width: 1440, height: 900 },
  { width: 320, height: 300 },
] as const) {
  test(`the highlighted chapter row is never under the pick line, with Home, End and ArrowUp from End, at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?mockVoiceFolders=1');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    await page.getByRole('button', { name: /^Chapter: .*Change chapter/ }).focus();
    await page.keyboard.press('Shift+Enter');
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const described = await menu.getAttribute('aria-describedby');
    const clear = async (step: string) => {
      await page.waitForTimeout(150);
      const [line, row] = await page.evaluate((id) => {
        const hint = document.getElementById(id!)!.parentElement!.getBoundingClientRect();
        const focused = document.activeElement!.getBoundingClientRect();
        return [hint.bottom, focused.top];
      }, described);
      expect(row, `${step}: the focused row starts at ${row}, the pick line ends at ${line}`).toBeGreaterThanOrEqual(line - 1);
    };
    await page.keyboard.press('Home');
    await clear('Home');
    await page.keyboard.press('End');
    await clear('End');
    await page.keyboard.press('ArrowUp');
    await clear('ArrowUp from End');
  });
}

// The pick line says what Enter does and what Space does (UX review of 00db4daad: "(Space types here)" was cut off at every width, with no ellipsis and no tooltip): the whole line is
// inside every box that clips it, wrapped onto a second line where the row is too narrow.
for (const size of [
  { width: 800, height: 600 },
  { width: 960, height: 600 },
  { width: 1440, height: 900 },
] as const) {
  test(`the voice picker's pick line is shown whole at ${size.width}x${size.height}: no box that clips cuts any of it`, async ({ page }) => {
    await page.setViewportSize(size);
    await openVoicePicker(page);
    const popup = page.getByRole('dialog', { name: 'Voices' });
    await page.waitForTimeout(400);
    const result = await popup.evaluate((element) => {
      const spans = [...element.querySelectorAll<HTMLElement>('span')].filter(
        (span) => span.children.length === 0 && span.textContent?.includes('Space types here'),
      );
      if (spans.length !== 1) return { found: spans.length, cut: [] as string[] };
      const text = spans[0]!;
      const range = document.createRange();
      range.selectNodeContents(text);
      const box = [...range.getClientRects()].reduce(
        (all, rect) => ({
          left: Math.min(all.left, rect.left),
          right: Math.max(all.right, rect.right),
          top: Math.min(all.top, rect.top),
          bottom: Math.max(all.bottom, rect.bottom),
        }),
        { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity },
      );
      const cut: string[] = [];
      for (let node = text.parentElement; node && node !== element.parentElement; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        const outer = node.getBoundingClientRect();
        if (box.left < outer.left - 1 || box.right > outer.right + 1 || box.top < outer.top - 1 || box.bottom > outer.bottom + 1)
          cut.push(node.className || node.tagName);
      }
      return { found: 1, cut };
    });
    expect(result.found).toBe(1);
    expect(result.cut).toEqual([]);
  });
}
