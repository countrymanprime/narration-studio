// A change of the text's size or width keeps the place being read (#4676): on the Script the paragraph the header names, on the Booth the word being
// read or, scrolled away, the top of the view. Each goes from the smallest to the largest choice and back, far into the text, and is looked at again
// a second later.
import { expect, test, type Locator, type Page } from '@playwright/test';

const STEPS = ['End', 'Home', 'ArrowRight', 'End', 'Home'] as const;
/** How far a held place may move: rounding of a fractional layout. */
const SLACK_PX = 3;

test.use({ reducedMotion: 'reduce' });

/** Steps every slider of Text settings through its ends, and holds `place` to `was` after each step, at once and a second later. */
async function throughEverySize(page: Page, place: () => Promise<number>, was: number): Promise<void> {
  await page.getByRole('button', { name: /text settings/i }).click();
  const sliders = page.getByRole('slider');
  await expect(sliders.first()).toBeVisible();
  for (let i = 0; i < (await sliders.count()); i += 1) {
    for (const key of STEPS) {
      await sliders.nth(i).press(key);
      await expect.poll(async () => Math.abs((await place()) - was)).toBeLessThanOrEqual(SLACK_PX);
    }
    await page.waitForTimeout(1_000);
    expect(Math.abs((await place()) - was)).toBeLessThanOrEqual(SLACK_PX);
  }
}

const topOf = (target: Locator) => async () => (await target.boundingBox())!.y;

for (const viewport of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('Script keeps the line being read', async ({ page }) => {
      await page.goto('/script');
      const reader = page.getByRole('region', { name: /^Script reader/ });
      await expect(reader.locator('[data-para]').first()).toBeVisible({ timeout: 15_000 });
      const box = (await reader.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 3_137);
      await page.waitForTimeout(500);
      // The line being read: where the paragraph the header names starts, or, when it starts above the reader, the letter at the reader's top edge.
      const place = await reader.evaluateHandle((root) => {
        const view = root.getBoundingClientRect();
        const row = [...root.querySelectorAll<HTMLElement>('[data-para]')].filter((item) => item.getBoundingClientRect().top - view.top <= 80).at(-1)!;
        const text = row.querySelector('p')!;
        if (row.getBoundingClientRect().top >= view.top) return { top: () => text.getBoundingClientRect().top };
        const letter = document.caretRangeFromPoint(text.getBoundingClientRect().left + 2, view.top + 8)!;
        letter.setEnd(letter.startContainer, letter.startOffset + 1);
        return { top: () => letter.getClientRects()[0]!.top };
      });
      const top = () => place.evaluate((held) => held.top());
      await throughEverySize(page, top, await top());
    });

    test('Script keeps selected words, and drops them for the line being read once they are scrolled away', async ({ page }) => {
      await page.goto('/script');
      const reader = page.getByRole('region', { name: /^Script reader/ });
      await expect(reader.locator('[data-para]').first()).toBeVisible({ timeout: 15_000 });
      const box = (await reader.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 1_500);
      await page.waitForTimeout(500);
      // A word selected low in the view, so it is not the line the header names.
      const words = await reader.evaluateHandle((root) => {
        const view = root.getBoundingClientRect();
        const text = [...root.querySelectorAll('p[data-pid]')].find((item) => item.getBoundingClientRect().top > view.top + 150)!;
        const node = document.createTreeWalker(text, NodeFilter.SHOW_TEXT).nextNode()!;
        const range = document.createRange();
        range.setStart(node, 0);
        range.setEnd(node, 3);
        getSelection()!.removeAllRanges();
        getSelection()!.addRange(range);
        return range;
      });
      const top = () => words.evaluate((range) => range.getClientRects()[0]!.top);
      await throughEverySize(page, top, await top());

      await page.keyboard.press('Escape');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 2_500);
      await page.waitForTimeout(500);
      const id = await reader.evaluate((root) => {
        const view = root.getBoundingClientRect();
        return [...root.querySelectorAll<HTMLElement>('[data-para]')].find((item) => item.getBoundingClientRect().top >= view.top)!.dataset.para!;
      });
      const line = reader.locator(`[data-para="${id}"]`);
      await page.getByRole('button', { name: /text settings/i }).click();
      await page.getByRole('slider').first().press('ArrowRight');
      await expect(line).toBeInViewport();
    });

    test('Booth keeps the word being read', async ({ page }) => {
      await page.goto('/booth');
      const words = page.locator('[data-paragraph] [data-word]');
      await expect(words.first()).toBeVisible({ timeout: 20_000 });
      const word = words.nth(Math.floor((await words.count()) * 0.7));
      await word.dispatchEvent('click');
      await expect(word).toBeInViewport();
      await page.waitForTimeout(500);
      await throughEverySize(page, topOf(word), await topOf(word)());
    });

    test('Booth, scrolled away, keeps the top of the view', async ({ page }) => {
      await page.goto('/booth');
      const words = page.locator('[data-paragraph] [data-word]');
      await expect(words.first()).toBeVisible({ timeout: 20_000 });
      await words.nth(Math.floor((await words.count()) * 0.7)).dispatchEvent('click');
      // The view has gone to the word before it is moved away from it.
      await page.waitForTimeout(500);
      await page.mouse.move(viewport.width / 2, viewport.height / 2);
      await page.mouse.wheel(0, -1_500);
      await page.waitForTimeout(500);
      // How far into the paragraph at the top of the text's box the top edge is, in hundredths (a share, so a taller paragraph is the same place).
      const at = await page.evaluate(() => {
        const paragraphs = [...document.querySelectorAll<HTMLElement>('[data-paragraph]')];
        const top = paragraphs[0]!.parentElement!.parentElement!.getBoundingClientRect().top;
        return paragraphs.findIndex((item) => item.getBoundingClientRect().bottom > top + 1);
      });
      const share = () =>
        page.evaluate((index) => {
          const paragraphs = [...document.querySelectorAll<HTMLElement>('[data-paragraph]')];
          const top = paragraphs[0]!.parentElement!.parentElement!.getBoundingClientRect().top;
          const box = paragraphs[index]!.getBoundingClientRect();
          return (100 * (top - box.top)) / box.height;
        }, at);
      await throughEverySize(page, share, await share());
    });
  });
}

test.describe('with motion on', () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });

  test('the Booth’s word is never drawn away from its place while the size changes', async ({ page }) => {
    await page.goto('/booth');
    const words = page.locator('[data-paragraph] [data-word]');
    await expect(words.first()).toBeVisible({ timeout: 20_000 });
    const word = words.nth(Math.floor((await words.count()) * 0.7));
    await word.dispatchEvent('click');
    await page.waitForTimeout(1_500);
    await page.getByRole('button', { name: /text settings/i }).click();
    const slider = page.getByRole('slider').first();
    for (const key of STEPS) {
      // Every frame for 600 ms after the press.
      const drifts = word.evaluate(
        (item) =>
          new Promise<number>((done) => {
            const was = item.getBoundingClientRect().top;
            const from = performance.now();
            let most = 0;
            const look = () => {
              most = Math.max(most, Math.abs(item.getBoundingClientRect().top - was));
              if (performance.now() - from < 600) requestAnimationFrame(look);
              else done(most);
            };
            requestAnimationFrame(look);
          }),
      );
      await slider.press(key);
      // A taller line rests a little higher in a short box; far off the page is what must never be drawn.
      expect(await drifts).toBeLessThanOrEqual(40);
    }
  });

  // Far paragraphs get their real height in the middle of a move: the move must still run to the end, not jump the rest (#4676). The browser says which:
  // a move that ran ends in `transitionend`, one cut short in `transitioncancel` alone. Counting the places drawn counted the machine's speed (#5172).
  test('the Booth’s phrase moves ease all the way while far paragraphs are drawn', async ({ page }) => {
    await page.goto('/booth');
    const words = page.locator('[data-paragraph] [data-word]');
    await expect(words.first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1_500);
    let moves = 0;
    for (let press = 0; press < 25; press += 1) {
      const seen = page.evaluate(
        () =>
          new Promise<{ distance: number; last: string | undefined }>((done) => {
            const text = document.querySelector<HTMLElement>('[data-paragraph]')!.parentElement!;
            const place = () => new DOMMatrix(getComputedStyle(text).transform).m42;
            const was = place();
            let last: string | undefined;
            const note = (event: Event) => {
              if (event.target === text) last = event.type;
            };
            const heard = ['transitionrun', 'transitionend', 'transitioncancel'];
            for (const type of heard) text.addEventListener(type, note);
            const from = performance.now();
            const look = () => {
              if (performance.now() - from < 600 || text.getAnimations().length) return void requestAnimationFrame(look);
              // A frame more, for the events of the move's last frame.
              requestAnimationFrame(() => {
                for (const type of heard) text.removeEventListener(type, note);
                done({ distance: Math.abs(place() - was), last });
              });
            };
            requestAnimationFrame(look);
          }),
      );
      await page.keyboard.press('ArrowDown');
      const { distance, last } = await seen;
      if (distance > 100) {
        moves += 1;
        expect(last, `move ${press + 1} of ${Math.round(distance)} px`).toBe('transitionend');
      }
    }
    expect(moves).toBeGreaterThan(0);
  });
});
