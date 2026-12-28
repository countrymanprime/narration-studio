import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #3737, #2950: a Production figure never splits across lines, and the pinned chapter names stay in their box in a right-to-left document.
test('no figure of the stage timer’s hint is split across lines', async ({ page }) => {
  await page.goto('/?mockProduction=on-pace');
  await settlePage(page);
  const hint = page.getByText(/^edit\s\d+h\s\d\dm|^record\s\d+h\s\d\dm/).first();
  await expect(hint).toBeVisible();
  for (const width of [320, 400, 540, 800, 880, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    // Each "word 1h 30m" group is on one line: its characters share one row of client rectangles.
    // Each "word 1h 30m" group is on one line: its characters share one row of client rectangles. Any space counts, so a breaking one is caught.
    const groups = await hint.evaluate((node) => {
      const text = node.firstChild as Text;
      return [...text.data.matchAll(/[a-z]+\s\d+h\s\d\dm/g)].map((match) => {
        const range = document.createRange();
        range.setStart(text, match.index);
        range.setEnd(text, match.index + match[0].length);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      });
    });
    expect(groups.length, 'the hint names at least one stage').toBeGreaterThan(0);
    expect(groups.filter((rows) => rows > 1).length, `split at ${width} px`).toBe(0);
  }
});

test('the chapter names stay inside the pipeline at the far end of a right-to-left scroll', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 700 });
  await page.goto('/');
  await settlePage(page);
  await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
  const table = page.getByRole('table').filter({ hasText: 'Prep' });
  const [name, box] = await table.evaluate(async (node) => {
    let scroller = node.parentElement!;
    while (scroller.scrollWidth <= scroller.clientWidth) scroller = scroller.parentElement!;
    scroller.scrollLeft = -100_000;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const rect = (element: Element) => element.getBoundingClientRect().toJSON() as DOMRect;
    return [rect(node.querySelector('tbody tr > *')!), rect(scroller)];
  });
  expect(name.right).toBeLessThanOrEqual(box.right + 0.5);
  expect(name.left).toBeGreaterThanOrEqual(box.left - 0.5);
});
