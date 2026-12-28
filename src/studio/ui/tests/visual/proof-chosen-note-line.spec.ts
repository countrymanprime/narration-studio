import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4799: where the Note panel lies under the list, a pin press says which note was chosen on the line above the waveform, without moving the page or
// the waveform. With the panel beside the waveform, the line says nothing more.
async function chapter(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  // The pointer starts in the corner, over the navigation rail, which opens on hover and would cover the waveform's left end.
  await page.mouse.move(width - 10, height / 2);
}

const line = (page: Page) => page.locator('[data-chosen-note]');
const wave = (page: Page) => page.getByRole('group', { name: /^Chapter waveform/ });
const where = (page: Page) => wave(page).evaluate((element) => [element.getBoundingClientRect().top, element.getBoundingClientRect().height].map(Math.round));

for (const [width, height] of [
  [1100, 700],
  [960, 640],
] as const) {
  test(`a pin press names the note on one line, and nothing moves, at ${width} x ${height}`, async ({ page }) => {
    await chapter(page, width, height);
    const pins = wave(page).locator('[data-pin]');
    const count = await pins.count();
    expect(count).toBeGreaterThanOrEqual(3);
    const at = await where(page);
    for (let n = 0; n < count; n += 1) {
      const pin = pins.nth(n);
      const time = (await pin.getAttribute('aria-label'))!.split(' at ')[1]!;
      await pin.click({ timeout: 4000 });
      await expect(line(page)).toContainText(`Note ${time} · `);
      // One line, however long the note's words are.
      expect(await line(page).evaluate((element) => element.getClientRects().length === 1 && element.getBoundingClientRect().height < 24)).toBe(true);
      await expect(line(page)).toHaveAttribute('title', /\S/);
      expect(await where(page)).toEqual(at);
    }
    // The words take what is left of the line: they never widen the page.
    expect(
      await page
        .locator('main')
        .evaluate(
          (main) =>
            [...main.querySelectorAll<HTMLElement>('*')].filter(
              (e) => e.getBoundingClientRect().right > window.innerWidth + 1 && !e.closest('[aria-label="Notes scroll area"]'),
            ).length,
        ),
    ).toBe(0);
  });
}

test('the way back to a note outside the window takes the place of its time', async ({ page }) => {
  await chapter(page, 960, 640);
  const zoom = page.getByRole('button', { name: 'Zoom in' });
  for (let n = 0; n < 6 && (await zoom.isEnabled()); n += 1) await zoom.click();
  // Something typed in the Note panel keeps the note chosen while the window goes elsewhere (#4761).
  await page.getByRole('textbox', { name: 'Note with the decision (optional)' }).fill('again');
  const window = page.getByRole('slider', { name: 'Window', exact: true });
  // #3696: the range is the longer "A to B" now. The line keeps its one row and height with the button shown, and the zoom buttons stay.
  const row = () =>
    page.locator('[data-window-label]').evaluate((label) => {
      const line = label.closest('div')!;
      // Against the row, since the page itself may have scrolled to the Note panel.
      const top = line.getBoundingClientRect().top;
      const box = (e: Element) => [e.getBoundingClientRect().x, e.getBoundingClientRect().y - top, e.getBoundingClientRect().height].map(Math.round);
      return {
        height: Math.round(line.getBoundingClientRect().height),
        rangeLines: Math.round(label.getBoundingClientRect().height / parseFloat(getComputedStyle(label).lineHeight)),
        zoom: [...line.querySelectorAll('button[aria-label^="Zoom"]')].map(box),
      };
    });
  const before = await row();
  expect(before.rangeLines).toBe(1);
  expect(before.zoom).toHaveLength(2);
  for (let n = 0; n < 8; n += 1) await window.press('Shift+ArrowRight');
  const back = page.getByRole('button', { name: /^Show the selected note/ });
  await expect(back).toBeVisible();
  expect(await row()).toEqual(before);
  await expect(line(page)).not.toContainText(/\d\d:\d\d:\d\d/);
  await expect(line(page)).toContainText(' · ');
});

test('with the Note panel beside the waveform the line says nothing more', async ({ page }) => {
  await chapter(page, 1440, 900);
  await expect(line(page)).toBeHidden();
});
