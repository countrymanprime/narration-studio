import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4799: the other takes at a note's spot are lanes on the bottom of the waveform, so choosing a note moves nothing under it.
type Takes = { candidates: unknown[] };
type Base = { workspaceTakes: (...args: unknown[]) => Promise<Takes> };

/** Chapter 1, whose notes are at two spots with takes, with the host answering `takes` for them. */
async function chapter(page: Page, takes: readonly [number, number]): Promise<void> {
  await page.addInitScript((takes) => {
    const host = window as unknown as { __NARRATION_MOCK_BASE__: Base };
    let asked = 0;
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      workspaceTakes: async (...args: unknown[]) => {
        const count = takes[asked++ % 2]!;
        const result = await host.__NARRATION_MOCK_BASE__.workspaceTakes(...args);
        // Each take of a spot is one played from the chapter's recording; a little later in it, so the lanes differ.
        const candidates = Array.from({ length: count }, (_, at) => ({
          id: `lane-${asked}-${at}`,
          source: 'item_take',
          action: 'make_active',
          label: `Take ${at + 1}`,
          detail: '',
          active: at === 0,
          itemGuid: '{item}',
          takeGuid: `{take-${at}}`,
          sourceFile: 'chapter-1.wav',
          sourceStart: at,
          sourceLength: 4,
          usable: true,
        }));
        return { ...result, candidates };
      },
    };
  }, takes);
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
}

const notes = (page: Page) => page.locator('section[aria-label="Notes"] tbody tr[data-row]');
/** How far the list's first row is below the waveform: what a note chosen under the pointer must not change, however the page is scrolled. */
const listBelow = async (page: Page) => {
  const top = (of: ReturnType<typeof notes>) => of.evaluate((element) => element.getBoundingClientRect().top);
  return Math.round((await top(notes(page).first())) - (await top(page.getByRole('group', { name: /^Chapter waveform/ }))));
};
const pins = (page: Page) => page.getByRole('group', { name: /^Chapter waveform/ }).locator('[data-pin]');

for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 640 },
]) {
  for (const takes of [
    [1, 2],
    [3, 5],
  ] as const) {
    test(`the list stays where it is as notes with ${takes.join(' and ')} takes are chosen, at ${size.width} x ${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await chapter(page, takes);
      const count = await notes(page).count();
      expect(count).toBeGreaterThanOrEqual(3);
      const below = await listBelow(page);
      const drawn = new Set<number>();
      const look = async () => {
        // The takes are read after the note is chosen: give them time to be drawn.
        await page.waitForTimeout(300);
        drawn.add(await page.locator('[data-take-lanes] [data-lane]').count());
        expect(await listBelow(page)).toBe(below);
      };
      for (let at = 0; at < count; at += 1) {
        await notes(page).nth(at).click();
        await look();
      }
      await notes(page).first().click();
      for (let at = 1; at < count; at += 1) {
        await page.keyboard.press('ArrowDown');
        await look();
      }
      // A note with no lanes and one with each of the spot's other takes were all chosen: one take draws no lane.
      expect([...drawn].sort()).toEqual([...new Set([0, ...takes.map((n) => n - 1)])].sort());
      const heights = await page.locator('[data-take-lanes]').evaluateAll((all) => all.map((lanes) => lanes.getBoundingClientRect().height));
      expect(Math.max(0, ...heights)).toBeLessThanOrEqual(24);
    });
  }
}

test('the playing take’s band ends where the lanes begin', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await chapter(page, [3, 5]);
  await notes(page).filter({ hasText: '00:00:31.900' }).click();
  await expect(page.locator('[data-take-lanes]')).toBeVisible();
  const lanes = await page.locator('[data-take-lanes]').evaluate((element) => element.getBoundingClientRect().top);
  const band = await page.locator('[data-band]').evaluate((element) => element.getBoundingClientRect().bottom);
  expect(band).toBeLessThanOrEqual(lanes + 0.5);
});

test('a pin over a spot with lanes can be pressed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await chapter(page, [3, 5]);
  await notes(page).filter({ hasText: '00:00:31.900' }).click();
  await expect(page.locator('[data-take-lanes]')).toBeVisible();
  const other = pins(page).first();
  await other.click();
  await expect(other).toHaveAttribute('aria-pressed', 'true');
});
