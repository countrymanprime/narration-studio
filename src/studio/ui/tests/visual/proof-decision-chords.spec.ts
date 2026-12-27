// The decision buttons keep one line with any key: a chord is drawn whole beside the name, or not at all and said in the button's hint (#4845).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

async function rebind(page: Page, chords: ReadonlyArray<readonly [string, string]>): Promise<Locator> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Settings');
  await page.getByRole('button', { name: /Appearance & keys/ }).click();
  for (const [command, chord] of chords) {
    await page.getByRole('button', { name: new RegExp(`^Change.*${command}`, 'i') }).click();
    await page.keyboard.press(chord);
    await page.getByRole('button', { name: 'Replace all keys' }).click();
  }
  await goToPage(page, 'Proof');
  const buttons = page.getByRole('group', { name: 'Resolution' }).getByRole('button');
  await expect(buttons).toHaveCount(4);
  return buttons;
}

/** How much of each cap shows: all of it, none, or a part. */
const shown = (button: Locator) =>
  button.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll('kbd')].map((cap) => {
      const at = cap.getBoundingClientRect();
      let clip = cap.parentElement!;
      while (clip !== el && getComputedStyle(clip).overflow !== 'hidden') clip = clip.parentElement!;
      if (clip !== el && clip.getBoundingClientRect().height === 0) return 'none';
      return at.left >= box.left && at.right <= box.right && at.top >= box.top && at.bottom <= box.bottom ? 'all' : 'part';
    });
  });

for (const width of [960, 1100, 1440, 1920]) {
  test(`Proof: every decision button keeps its height with long chords at ${width} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const buttons = await rebind(page, [
      ['Needs pickup', 'Control+Alt+Shift+PageDown'],
      ['Defer', 'Control+l'],
    ]);
    // Two columns of one width: a hidden chord takes no room either.
    const widths = await Promise.all((await buttons.all()).map(async (button) => Math.round((await button.boundingBox())!.width)));
    expect(new Set(widths).size, widths.join()).toBe(1);
    for (const button of await buttons.all()) {
      expect((await button.boundingBox())!.height, await button.innerText()).toBe(40);
      expect(new Set(await shown(button)).size).toBe(1);
      expect(await shown(button)).not.toContain('part');
    }
    expect(await shown(buttons.nth(3))).toEqual(['all', 'all']);
    const long = buttons.nth(0);
    await long.hover();
    if ((await shown(long))[0] === 'none') await expect(page.getByRole('tooltip')).toHaveText('Needs pickup (Alt+Ctrl+Shift+Page Down)');
    else await expect(page.getByRole('tooltip')).toHaveCount(0);
  });
}
