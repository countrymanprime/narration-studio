// At 960 px, the smallest supported width, the Booth's top bar keeps one row when REAPER records on its own, so the text never moves (#4897). The mock's
// chapter and book names are short, so long ones are written into the bar: only its layout is under test.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

const LONG = 'A very long name that goes on and on, past any room the top bar of the Booth could give it';

const stretch = (page: Page) =>
  page.evaluate((long) => {
    const chapter = document.querySelector('[data-chapter-picker] span');
    const project = document.querySelector('[data-booth-tools]')!.parentElement!.querySelector('[title] > span');
    chapter!.textContent = long;
    project!.lastChild!.textContent = long;
  }, LONG);
const textTop = (page: Page) => page.locator('[data-booth-text]').evaluate((el) => Math.round(el.getBoundingClientRect().top));

for (const [name, query] of [
  ['', '?mockReaperState=other_armed'],
  [', with the setup notice chip showing', '?mockDawMismatch=1'],
] as const) {
  test(`the text does not move while REAPER records on its own at 960x640${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 640 });
    await page.goto(`/${query}`);
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    const dialog = page.getByRole('dialog');
    if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Close' }).click();
    const rec = page.getByText('REC · REAPER', { exact: true });
    await stretch(page);
    const before = await textTop(page);
    await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.startInDaw());
    await expect(rec).toBeVisible();
    await stretch(page);
    expect(await textTop(page)).toBe(before);
    // Another track armed: the chip is the DAW's name alone, its words left to the REC pill, so the chapter's name is cut no more than it has to be.
    if (query.includes('other_armed'))
      await expect(page.getByRole('button', { name: /^Recording setup: REAPER, recording elsewhere/ })).toHaveText('REAPER', { useInnerText: true });
    await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.stopInDaw());
    await expect(rec).toHaveCount(0);
    await stretch(page);
    expect(await textTop(page)).toBe(before);
    // One row: the tools stand beside the chapter picker.
    const [picker, tools] = await Promise.all([page.locator('[data-chapter-picker]').boundingBox(), page.locator('[data-booth-tools]').boundingBox()]);
    expect(Math.abs(picker!.y + picker!.height / 2 - (tools!.y + tools!.height / 2))).toBeLessThan(4);
  });
}

// Wide enough for the words: the chip's name and words are one item of the chip, spaced as written, not two with the chip's gap between them.
test('the setup chip keeps its words, evenly spaced, at 1440x900', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?mockReaperState=other_armed');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.startInDaw());
  const chip = page.getByRole('button', { name: /^Recording setup: REAPER, recording elsewhere/ });
  await expect(chip).toHaveText('REAPER · recording elsewhere', { useInnerText: true });
  expect(await chip.evaluate((el) => el.childNodes.length)).toBe(1);
});
