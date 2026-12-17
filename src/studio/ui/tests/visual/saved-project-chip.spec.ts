// #4303: the "Saved project" mark arrives with the first read of the tracks (REAPER not answering, `?mockLiveTracks=saved`), and nothing already on the page moves for it:
// no slot is held for it while REAPER answers (ux-reviewer U1), and where it comes in it grows into the flexible space beside the buttons. The header buttons are measured
// before the read lands (held 3 s, `?mockHold=tracks:3s`) and after, at the two widths the persona walks used and a narrow one.
import { expect, test } from '@playwright/test';

test.setTimeout(60_000);

// The pages and the mark each is checked for: the Saved project mark (REAPER not answering) on three pages, and the Not linked to a track mark on the two Editing chapters that
// have no track, which the persona walk saw move the toolbar from the left to the right of its row at 960 px (#4303).
const CASES = [
  { path: 'editing', query: 'mockLiveTracks=saved', mark: 'Saved project' },
  { path: 'proof/chapter-1', query: 'mockLiveTracks=saved', mark: 'Saved project' },
  { path: 'pickups', query: 'mockLiveTracks=saved', mark: 'Saved project' },
  { path: 'editing/credits-opening', query: '', mark: 'Not linked to a track' },
  { path: 'editing/chapter-4', query: '', mark: 'Not linked to a track' },
  // Both marks at once (REAPER not answering on a chapter with no track): the reviewer's 1150 and 1366 px case.
  { path: 'editing/chapter-4', query: 'mockLiveTracks=saved', mark: 'Not linked to a track' },
  { path: 'editing/credits-opening', query: 'mockLiveTracks=saved', mark: 'Not linked to a track' },
] as const;

// 1440 and 960 are the persona walks' widths; 800 and 700 put the Editing header between 36 and 60 rem wide, where its rows wrap in the way that moved the buttons; 1366 to 1050 are the
// widths the ux-reviewer saw the toolbar move at (the mark was inline with the buttons where the row could not hold both).
// The Editing header is measured at every width in between; Proof and Pickups keep the five (their own headers wrap the chip's group below the title at 1366 to 1000 px, a layout
// the ux-reviewer did not flag and this round leaves as it was).
const EDITING_WIDTHS = [1440, 1366, 1280, 1200, 1150, 1100, 1050, 1000, 960, 800, 700, 640];
for (const width of EDITING_WIDTHS) {
  for (const { path, query, mark } of CASES) {
    if (!path.startsWith('editing') && ![1440, 960, 800, 700, 640].includes(width)) continue;
    test(`the ${mark} mark moves no button on /${path}${query ? ` (${query})` : ''} at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/${path}?${query}${query ? '&' : ''}mockHold=tracks:3s`);
      const markName = new RegExp(`^${mark}`);
      const buttons = () =>
        page.evaluate(
          (markText) =>
            [...document.querySelectorAll('main button, header button, [role=main] button')]
              .filter(
                (element) =>
                  (element as HTMLElement).offsetParent && !(element.getAttribute('aria-label') ?? (element as HTMLElement).innerText).startsWith(markText),
              )
              .map((element) => {
                const box = element.getBoundingClientRect();
                return {
                  name: (element.getAttribute('aria-label') || (element as HTMLElement).innerText || '').trim().slice(0, 30),
                  x: Math.round(box.x),
                  y: Math.round(box.y),
                };
              })
              .filter((button) => button.y < 200),
          mark,
        );
      const markNow = mark === 'Saved project' ? page.getByRole('group', { name: markName }) : page.locator(`[aria-label^="${mark}"]`);
      await expect(markNow).toHaveCount(0);
      await page.waitForTimeout(1_000);
      const before = await buttons();
      const scriptTop = () =>
        page.evaluate(() => {
          const script = document.querySelector('[data-script]');
          return script ? Math.round(script.getBoundingClientRect().y) : null;
        });
      const scriptBefore = await scriptTop();
      expect(before.length).toBeGreaterThan(2);
      await expect(markNow).toBeVisible({ timeout: 10_000 });
      const after = await buttons();
      // The same buttons are in the same band: one that wrapped below it (or went missing) is not in `after`, and a name-matched move check alone would not see it.
      expect(after.map((button) => button.name)).toEqual(before.map((button) => button.name));
      const moved = before
        .filter((button) => after.some((then) => then.name === button.name && (then.x !== button.x || then.y !== button.y)))
        .map((button) => button.name);
      expect(moved).toEqual([]);
      // The script stays where it was too: nothing is held for the mark, and it grows into room the header already has.
      // Below 700 px the legend has a row of its own that is empty until the mark arrives, so the script comes down by that row there (the buttons still stay).
      if (width >= 700) expect(await scriptTop()).toBe(scriptBefore);
    });
  }
}

test('no blank place is held for the mark while REAPER answers', async ({ page }) => {
  await page.goto('/editing');
  await page.waitForTimeout(2_000);
  await expect(page.locator('[data-saved-project-slot]')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Saved project' })).toHaveCount(0);
});
