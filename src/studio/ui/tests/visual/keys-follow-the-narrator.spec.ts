// The keys stay off what the narrator has moved to (#5144): low in the window, the selected note or words keep their place, and their keys
// are named in the bottom group instead.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

type Box = { x: number; y: number; width: number; height: number };
const meets = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const shown = (page: Page, id: string) => page.locator(`[data-keys-layer] [data-key-label="hint-${id}"]`).filter({ visible: true });

async function labels(page: Page): Promise<Box[]> {
  const all = await page.locator('[data-keys-layer] [data-key-label]').filter({ visible: true }).all();
  return (await Promise.all(all.map((label) => label.boundingBox()))).filter((box): box is Box => box !== null);
}

test('Proof: going down the notes, no label lies on the selected row and its keys stay named', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await page.getByRole('button', { name: 'Keys', exact: true }).click();
  const row = page.locator('tbody tr[data-row][aria-current="true"]');
  for (let presses = 0; presses < 6; presses += 1) {
    await page.keyboard.press('ArrowDown');
    await expect(shown(page, 'proof.note.prev')).toHaveCount(1);
    await expect(shown(page, 'proof.note.hear')).toHaveCount(1);
    await expect
      .poll(
        async () => {
          const at = (await row.boundingBox())!;
          return (await labels(page)).filter((box) => meets(box, at)).length;
        },
        { message: `after ${presses + 1} presses` },
      )
      .toBe(0);
  }
});

test('Script: words selected low on the page keep their place, and Word and Select words are named below or above them', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/script');
  await settlePage(page);
  // Two lines of the text, scrolled to the foot of the reader.
  await page.evaluate(() => {
    const reader = document.querySelector<HTMLElement>('[data-keys-text]')!;
    const para = [...reader.querySelectorAll<HTMLElement>('p[data-pid]')].find((p) => p.getClientRects().length && p.offsetHeight > 50)!;
    reader.scrollTop += para.getBoundingClientRect().bottom - reader.getBoundingClientRect().bottom + 4;
    const range = document.createRange();
    range.selectNodeContents(para);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
  await page.getByRole('button', { name: 'Keys', exact: true }).click();
  await expect(shown(page, 'script.prep.prev')).toHaveCount(1);
  await expect(shown(page, 'script.select.shrink')).toHaveCount(1);
  const selected = await page.evaluate(() =>
    [...window.getSelection()!.getRangeAt(0).getClientRects()].map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })),
  );
  for (const box of await labels(page)) for (const line of selected) expect(meets(box, line), JSON.stringify({ box, line })).toBe(false);
});
