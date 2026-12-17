// #4303: the "Saved project" mark arrives with the first read of the tracks (REAPER not answering, `?mockLiveTracks=saved`), and nothing already on the page moves for it:
// no slot is held for it while REAPER answers (ux-reviewer U1), and where it comes in it grows into the flexible space beside the buttons. The header buttons are measured
// before the read lands (held 3 s, `?mockHold=tracks:3s`) and after, at the two widths the persona walks used and a narrow one.
import { expect, test } from '@playwright/test';

test.setTimeout(60_000);

const PAGES = ['editing', 'proof/chapter-1', 'pickups'] as const;

for (const width of [1440, 960, 640]) {
  for (const path of PAGES) {
    test(`the Saved project mark moves no button on /${path} at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/${path}?mockLiveTracks=saved&mockHold=tracks:3s`);
      const buttons = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('main button, header button, [role=main] button')]
            .filter((element) => (element as HTMLElement).offsetParent && !/Saved project/.test((element as HTMLElement).innerText))
            .map((element) => {
              const box = element.getBoundingClientRect();
              return {
                name: (element.getAttribute('aria-label') || (element as HTMLElement).innerText || '').trim().slice(0, 30),
                x: Math.round(box.x),
                y: Math.round(box.y),
              };
            })
            .filter((button) => button.y < 200),
        );
      await expect(page.getByRole('group', { name: 'Saved project' })).toHaveCount(0);
      await page.waitForTimeout(1_000);
      const before = await buttons();
      expect(before.length).toBeGreaterThan(2);
      await expect(page.getByRole('group', { name: 'Saved project' })).toBeVisible({ timeout: 10_000 });
      const after = await buttons();
      // The same buttons are in the same band: one that wrapped below it (or went missing) is not in `after`, and a name-matched move check alone would not see it.
      expect(after.map((button) => button.name)).toEqual(before.map((button) => button.name));
      const moved = before
        .filter((button) => after.some((then) => then.name === button.name && (then.x !== button.x || then.y !== button.y)))
        .map((button) => button.name);
      expect(moved).toEqual([]);
    });
  }
}

test('no blank place is held for the mark while REAPER answers', async ({ page }) => {
  await page.goto('/editing');
  await page.waitForTimeout(2_000);
  await expect(page.locator('[data-saved-project-slot]')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Saved project' })).toHaveCount(0);
});
