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

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
])
  test(`Proof at ${size.width}: the group at the foot stands still through the decisions, off the selected row and their buttons`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Proof');
    await page.getByRole('button', { name: 'Keys', exact: true }).click();
    const foot = page.locator('[data-keys-bottom] [data-keys-always]');
    const row = page.locator('tbody tr[data-row][aria-current="true"]');
    const edge = async () => {
      const box = (await foot.boundingBox())!;
      return [Math.round(box.x), Math.round(box.y + box.height)];
    };
    const stood = await edge();
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'p', 'e', 'w', 'd']) {
      const before = await row.innerText();
      // A decision pressed straight after another is held off (#5187): a narrator's pace.
      await page.waitForTimeout(800);
      await page.keyboard.press(key);
      await expect.poll(() => row.innerText(), { message: `no next note after ${key}` }).not.toBe(before);
      await expect(shown(page, 'proof.note.prev')).toHaveCount(1);
      await expect(shown(page, 'proof.note.hear')).toHaveCount(1);
      await expect.poll(async () => (await edge()).join(), { message: `the group moved after ${key}` }).toBe(stood.join());
      await expect
        .poll(
          async () => {
            const targets = [
              (await row.boundingBox())!,
              ...(await Promise.all((await page.locator('[aria-label="Resolution"] button').all()).map((b) => b.boundingBox()))),
            ];
            const group = (await foot.boundingBox())!;
            // Nor does the decision's message lie on the group.
            const messages = await Promise.all((await page.locator('[data-toast-stack] > *').all()).map((message) => message.boundingBox()));
            if (messages.some((box) => box && meets(group, box))) return -1;
            return targets.filter((box) => box && meets(group, box)).length;
          },
          { message: `the group covers the row or a decision after ${key}` },
        )
        .toBe(0);
    }
  });

const clear = async (page: Page) => {
  const row = (await page.locator('tbody tr[data-row][aria-current="true"]').boundingBox())!;
  const group = (await page.locator('[data-keys-bottom] [data-keys-always]').boundingBox())!;
  return row.y + row.height <= group.y;
};

for (const size of [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
])
  test(`Proof at ${size.width}: the last note of the chapter is brought clear of the group too`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Proof');
    await page.getByRole('button', { name: 'Keys', exact: true }).click();
    for (let presses = 0; presses < 3; presses += 1) {
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => clear(page), { message: `after ${presses + 1} presses` }).toBe(true);
    }
  });

test('Proof: a selected row under the group is brought clear when the keys are kept, and stays put under a held Alt', async ({ page }) => {
  // Chapter 2's only note stands where the group will: nothing the narrator presses would move it.
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/proof?chapter=chapter-2');
  await settlePage(page);
  const row = page.locator('tbody tr[data-row][aria-current="true"]');
  await row.waitFor();
  await page.waitForTimeout(600);
  const stood = (await row.boundingBox())!.y;
  await page.keyboard.down('Alt');
  await expect(shown(page, 'proof.note.prev')).toHaveCount(1);
  expect(await clear(page), 'the row is under the group to start with').toBe(false);
  await page.waitForTimeout(600);
  expect((await row.boundingBox())!.y).toBe(stood);
  await page.keyboard.up('Alt');
  await page.getByRole('button', { name: 'Keys', exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => clear(page)).toBe(true);
});

for (const size of [
  { width: 960, height: 640 },
  { width: 1280, height: 800 },
])
  test(`Proof at ${size.width}: the group holds its place in the window as the page's end comes into view`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Proof');
    await page.getByRole('button', { name: 'Keys', exact: true }).click();
    const group = page.locator('[data-keys-bottom] [data-keys-always]');
    const foot = async () => {
      const box = (await group.boundingBox())!;
      return Math.round(box.y + box.height);
    };
    const stood = await foot();
    for (const by of [40, 10_000]) {
      await page
        .locator('tbody tr[data-row]')
        .first()
        .evaluate((row, far) => {
          let at = row.closest('table')!.parentElement!;
          while (!/auto|scroll/.test(getComputedStyle(at).overflowY) || at.scrollHeight <= at.clientHeight) at = at.parentElement!;
          at.scrollTop = far;
        }, by);
      await page.waitForTimeout(300);
      expect(await foot(), `scrolled ${by}`).toBe(stood);
    }
  });

test('Proof: labels that change never take away the room at the page’s end while the keys are up', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await page.getByRole('button', { name: 'Keys', exact: true }).click();
  await expect(shown(page, 'proof.note.prev')).toHaveCount(1);
  // Every value the page's style is changed from: an empty one means the room was gone for a moment, and a page at its end would have moved.
  await page.evaluate(() => {
    const root = document.querySelector('[data-keys-layer]')!.parentElement!;
    const were: string[] = [];
    Object.assign(window, { were });
    new MutationObserver((records) => were.push(...records.map((record) => record.oldValue ?? ''))).observe(root, {
      attributeFilter: ['style'],
      attributeOldValue: true,
    });
  });
  for (const key of ['j', 'j', 'k']) {
    const before = await page.locator('tbody tr[data-row][aria-current="true"]').innerText();
    await page.keyboard.press(key);
    await expect.poll(() => page.locator('tbody tr[data-row][aria-current="true"]').innerText()).not.toBe(before);
  }
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { were: string[] }).were.filter((style) => !style.includes('padding-bottom')))).toEqual([]);
});

for (const { width, height, decide } of [
  { width: 1440, height: 900, decide: 'd' },
  { width: 1280, height: 800, decide: 'w' },
])
  test(`Proof at ${width}: a decision on the chapter's last note leaves it clear of the group`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Proof');
    await page.locator('tbody tr[data-row]', { hasText: '00:00:00.000' }).click();
    await page.getByRole('button', { name: 'Keys', exact: true }).click();
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', decide]) {
      await page.keyboard.press(key);
      // A second's wait: what scrolled it back came after the page had drawn again.
      await page.waitForTimeout(1000);
      expect(await clear(page), `after ${key}`).toBe(true);
    }
  });

test('Proof: with the keyboard on the window, Notes, Hear and Window are in the group', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await page.locator('tbody tr[data-row]', { hasText: '00:00:12.400' }).click();
  await page.getByRole('button', { name: 'Keys', exact: true }).click();
  for (const [name, word] of [
    ['Window', 'Window'],
    ['Window end', 'Edge'],
  ] as const) {
    await page.getByRole('slider', { name, exact: true }).focus();
    const group = page.locator('[data-keys-bottom] [data-keys-always]');
    for (const text of ['Notes', 'Hear', word]) await expect(group).toContainText(text);
  }
});

test('Script: Shift and an arrow select words with the keyboard on nothing', async ({ page }) => {
  await page.goto('/script');
  await settlePage(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => page.evaluate(() => window.getSelection()!.toString())).not.toBe('');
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

async function proof(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
}
const keysButton = (page: Page) => page.getByRole('button', { name: 'Keys', exact: true });
const selectedRow = (page: Page) => page.locator('tbody tr[data-row][aria-current="true"]');
const word = (page: Page) => page.evaluate(() => window.getSelection()!.toString());

test('Proof: Esc with the keyboard on "All shortcuts" leaves the keyboard on the page', async ({ page }) => {
  await proof(page, 1280, 800);
  await keysButton(page).click();
  await page.getByRole('button', { name: 'All shortcuts' }).focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-keys-layer]')).toHaveCount(0);
  await expect(selectedRow(page)).toBeFocused();
});

test('Proof: the decisions are named at the foot only while their buttons are out of view, and Esc says it hides the keys', async ({ page }) => {
  await proof(page, 1440, 900);
  await keysButton(page).click();
  await expect(page.locator('[data-keys-layer]')).toContainText('Hide keys');
  await expect(shown(page, 'proof.note.prev')).toHaveCount(1);
  await expect(shown(page, 'proof.decide.pickup')).toHaveCount(0);
  await page.setViewportSize({ width: 960, height: 640 });
  await expect(shown(page, 'proof.decide.pickup')).toHaveCount(1);
});

test('Proof: with Alt held, a shown key does what its label says', async ({ page }) => {
  await proof(page, 1440, 900);
  const first = await selectedRow(page).innerText();
  await page.keyboard.down('Alt');
  await expect(shown(page, 'proof.note.prev')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => selectedRow(page).innerText()).not.toBe(first);
  await page.keyboard.up('Alt');
});

test('Script: Prep state is named only with the keyboard on the text, and Alt + B does what its label says', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/script');
  await settlePage(page);
  await keysButton(page).click();
  await expect(page.locator('[data-keys-layer]')).toContainText('Hide keys');
  await expect(shown(page, 'script.prep.prev')).toHaveCount(0);
  await page.getByRole('region', { name: /^Script reader/ }).focus();
  await expect(shown(page, 'script.prep.prev')).toHaveCount(1);
  await keysButton(page).click();
  await page.keyboard.down('Alt');
  await expect(shown(page, 'bookmark.here')).toHaveCount(1);
  await page.keyboard.press('b');
  await page.keyboard.up('Alt');
  await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
});

test('Script: with words selected, their keys stand just under them', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/script');
  await settlePage(page);
  await page
    .locator('p[data-pid]')
    .first()
    .dblclick({ position: { x: 10, y: 10 } });
  expect(await word(page)).not.toBe('');
  await keysButton(page).click();
  const label = shown(page, 'script.select.shrink');
  await expect(label).toHaveCount(1);
  const selected = await page.evaluate(() => window.getSelection()!.getRangeAt(0).getBoundingClientRect().bottom);
  const top = (await label.boundingBox())!.y;
  expect(top - selected).toBeGreaterThanOrEqual(0);
  expect(top - selected).toBeLessThan(40);
});
