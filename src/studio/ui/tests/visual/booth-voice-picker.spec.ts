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
  });
}
