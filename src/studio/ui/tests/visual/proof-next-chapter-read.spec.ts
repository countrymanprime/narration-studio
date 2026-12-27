import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4821, #4822: while the next chapter's notes are read, the notes of the chapter just left are neither listed, selected nor decided.
type Base = {
  findingsList: (query?: { chapterId?: string }) => Promise<unknown>;
  findingsReview: (request: unknown) => Promise<unknown>;
};
type Host = { __NARRATION_MOCK_BASE__: Base; __answer?: () => void; __reviews?: number; __NARRATION_MOCK_OVERRIDES__?: Record<string, unknown> };

/** Proof on chapter 1, with the read of chapter 2's notes held until `__answer`. */
async function proof(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => {
    const host = window as unknown as Host;
    host.__reviews = 0;
    host.__NARRATION_MOCK_OVERRIDES__ = {
      findingsList: async (query?: { chapterId?: string }) => {
        if (query?.chapterId === 'chapter-2') await new Promise<void>((resolve) => (host.__answer = resolve));
        return host.__NARRATION_MOCK_BASE__.findingsList(query);
      },
      findingsReview: async (request: unknown) => {
        host.__reviews! += 1;
        return host.__NARRATION_MOCK_BASE__.findingsReview(request);
      },
    };
  });
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  await page.mouse.move(width - 10, height / 2);
}

const list = (page: Page) => page.getByRole('region', { name: 'Notes' });
const rows = (page: Page) => list(page).locator('tbody tr[data-row]');
/** Where the list stands below the Proof card: what must not move as its notes are read. */
const place = (page: Page) =>
  page.evaluate(() => {
    const top = (name: string) => document.querySelector(`section[aria-label="${name}"]`)!.getBoundingClientRect().top;
    return Math.round(top('Notes') - top('Proof'));
  });

for (const [width, height] of [
  [960, 640],
  [1440, 900],
] as const) {
  test(`stepping to the next chapter lists no note of the last, and W decides nothing, at ${width} x ${height}`, async ({ page }) => {
    await proof(page, width, height);
    await expect(rows(page)).not.toHaveCount(0);
    await page.getByRole('button', { name: 'Next chapter' }).click();
    await expect(page).toHaveURL(/chapter=chapter-2/);
    await expect(rows(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /^\d\d:\d\d/ })).toHaveCount(0);
    await expect(list(page).getByText('Reading the notes…')).toBeVisible();
    const decision = page.getByRole('group', { name: 'Resolution' }).getByRole('button', { name: /^Fine as read/ });
    await expect(decision).toHaveAttribute('aria-disabled', 'true');
    for (const key of ['w', 'p', 'e', 'd', 'j']) await page.keyboard.press(key);
    expect(await page.evaluate(() => (window as unknown as Host).__reviews)).toBe(0);
    const reading = await place(page);
    await page.evaluate(() => (window as unknown as Host).__answer!());
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toHaveAttribute('aria-selected', 'true');
    expect(await place(page)).toBe(reading);
  });
}

/** Proof on chapter 1 with the keyboard on its first note's row, and a read of chapter 2's notes that takes `wait` ms, or fails while `__fail`. */
async function onARow(page: Page, wait: number): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((wait) => {
    const host = window as unknown as Host & { __fail?: boolean };
    host.__NARRATION_MOCK_OVERRIDES__ = {
      findingsList: async (query?: { chapterId?: string }) => {
        if (query?.chapterId === 'chapter-2') {
          await new Promise((resolve) => setTimeout(resolve, wait));
          if (host.__fail) throw new Error('The notes file is busy.');
        }
        return host.__NARRATION_MOCK_BASE__.findingsList(query);
      },
    };
  }, wait);
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  await page.mouse.move(1430, 450);
  await rows(page).first().click();
  await expect(rows(page).first()).toBeFocused();
}

for (const wait of [60, 1500]) {
  test(`from a row, the step and the next arrow stay with the notes when the read takes ${wait} ms`, async ({ page }) => {
    await onARow(page, wait);
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/chapter=chapter-2/);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(rows(page).first()).toBeFocused();
    // Back to the chapter with several notes: the arrow moves the selection there.
    await page.keyboard.press('ArrowLeft');
    await expect(page).toHaveURL(/chapter=chapter-1/);
    // The address changes before the notes are in, and chapter 2's one row would pass the next line: wait for a row only chapter 1 has.
    await expect(rows(page).nth(1)).toBeVisible();
    await expect(rows(page).first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(rows(page).nth(1)).toBeFocused();
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
}

test('after a failed read, Retry in the list reads the notes', async ({ page }) => {
  await onARow(page, 60);
  await page.evaluate(() => ((window as unknown as { __fail: boolean }).__fail = true));
  await page.keyboard.press('ArrowRight');
  await expect(list(page).getByRole('heading', { name: 'The notes could not be read' })).toBeVisible();
  // The frame says it and offers Retry itself, so no message is left to go away.
  await expect(page.getByRole('region', { name: 'Messages' }).getByText('The notes file is busy.')).toHaveCount(0);
  await page.evaluate(() => ((window as unknown as { __fail: boolean }).__fail = false));
  await list(page).getByRole('button', { name: 'Retry' }).press('Enter');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toBeFocused();
});

// #4831: the Recording check card says it is reading, and keeps the height its answer takes.
for (const [width, height] of [
  [960, 640],
  [1440, 900],
] as const) {
  test(`the check card never says "Not checked" on the way to a checked chapter, and the notes list stays put, at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => {
      const host = window as unknown as { __NARRATION_MOCK_BASE__: { coverageResult: (id: string) => Promise<unknown> } } & Record<string, unknown>;
      host.__NARRATION_MOCK_OVERRIDES__ = {
        coverageResult: async (id: string) => {
          if (id === 'chapter-2') await new Promise((resolve) => setTimeout(resolve, 1500));
          return host.__NARRATION_MOCK_BASE__.coverageResult(id);
        },
      };
    });
    await page.goto('/proof?chapter=chapter-1');
    await settlePage(page);
    await page.mouse.move(width - 10, height / 2);
    const card = page.getByRole('region', { name: 'Recording check' });
    await expect(card).toHaveAttribute('data-check-state', /current|stale|none/);
    // Every text the card shows from here on, so a "Not checked" that lasts one frame is caught.
    await card.evaluate((element) => {
      const seen = window as unknown as { __said: string[] };
      seen.__said = [];
      new MutationObserver(() => seen.__said.push(document.querySelector('section[aria-label="Recording check"]')?.textContent ?? '')).observe(
        element.closest('main')!,
        { subtree: true, childList: true, characterData: true },
      );
    });
    await page.getByRole('button', { name: 'Next chapter' }).click();
    await expect(card).toHaveAttribute('data-check-state', 'reading');
    await expect(card.getByText('Reading…')).toHaveCount(2);
    await expect(rows(page)).toHaveCount(1);
    const reading = await place(page);
    await expect(card).toHaveAttribute('data-check-state', 'current');
    expect(await place(page)).toBe(reading);
    expect(await page.evaluate(() => (window as unknown as { __said: string[] }).__said.filter((text) => text.includes('Not checked')))).toEqual([]);
  });
}
