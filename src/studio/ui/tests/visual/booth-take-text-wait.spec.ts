// A take pressed while the chapter's text is still being read (#4543) does what a press after it does: the same punch lookup and the same start. The text is
// held through the mock's overrides until the test lets it go; the order of the page's redraw and the waiting press only shows in a real browser.
import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1440, height: 900 } });

async function takeCalls(page: Page, address: string, during: boolean) {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __readText: () => void;
      __NARRATION_MOCK_OVERRIDES__: Record<string, unknown>;
      __NARRATION_MOCK_BASE__?: { manuscriptParagraphs: (id: string) => Promise<unknown> };
    };
    const held = new Promise<void>((resolve) => (w.__readText = resolve));
    w.__NARRATION_MOCK_OVERRIDES__ = { manuscriptParagraphs: (id: string) => held.then(() => w.__NARRATION_MOCK_BASE__!.manuscriptParagraphs(id)) };
  });
  await page.goto(`${address}&mockCallLog=1`);
  const record = page.getByRole('button', { name: /^Record(, starting\. Press to call it off)?$/ });
  const readText = () => page.evaluate(() => (window as unknown as { __readText: () => void }).__readText());
  await expect(record).toBeEnabled();
  await expect(page.getByText('Reading the chapter’s text…')).toBeAttached();
  if (during) {
    await page.keyboard.press('Space');
    await expect(page.getByText('Waiting for the chapter’s text.').first()).toBeVisible();
    await readText();
  } else {
    await readText();
    await expect(page.locator('[data-booth-text] [data-word]').first()).toBeVisible();
    // The chapter opens at its place once its text is drawn, a moment before the key is free.
    await page.waitForTimeout(1500);
    await page.keyboard.press('Space');
  }
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 10_000 });
  return page.evaluate(() =>
    (window.__hostCalls ?? [])
      .filter((call) => call.name === 'boothPunchTarget' || call.name.startsWith('readAloudRecordStart'))
      .map((call) => `${call.name} ${call.args}`),
  );
}

for (const [name, address] of [
  ['the chapter’s own place', '/booth?chapter=chapter-1'],
  ['a line named in the address', '/booth?chapter=chapter-1&para=p-3&at=0'],
] as const) {
  test(`${name}: a press while the text is read does what a press after it does (#4543)`, async ({ browser }) => {
    const calls = async (during: boolean) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      try {
        return await takeCalls(await context.newPage(), address, during);
      } finally {
        await context.close();
      }
    };
    const after = await calls(false);
    expect(after.some((call) => call.startsWith('readAloudRecordStart'))).toBe(true);
    expect(await calls(true)).toEqual(after);
  });
}
