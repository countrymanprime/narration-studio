// A decision button keeps its name when its key is rebound to a long chord (#4845).
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

for (const width of [1100, 1440, 1920]) {
  test(`Proof: long chords stay inside their decision buttons at ${width} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Settings');
    await page.getByRole('button', { name: /Appearance & keys/ }).click();
    for (const [command, chord] of [
      ['Needs pickup', 'Control+Alt+Shift+PageDown'],
      ['Defer', 'Control+Alt+Shift+Backspace'],
    ] as const) {
      await page.getByRole('button', { name: new RegExp(`^Change.*${command}`, 'i') }).click();
      await page.keyboard.press(chord);
      await page.getByRole('button', { name: 'Replace all keys' }).click();
    }
    await goToPage(page, 'Proof');
    const group = page.getByRole('group', { name: 'Resolution' });
    for (const button of await group.getByRole('button').all()) {
      const spill = await button.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const inside = [...el.querySelectorAll('kbd')].map((part) => part.getBoundingClientRect());
        const text = document.createRange();
        text.selectNodeContents(el.firstChild!);
        return [text.getBoundingClientRect(), ...inside].filter(
          (part) => part.width === 0 || part.left < box.left - 1 || part.right > box.right + 1 || part.bottom > box.bottom + 1,
        ).length;
      });
      expect(spill, await button.innerText()).toBe(0);
    }
  });
}
