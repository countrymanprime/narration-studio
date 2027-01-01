// Record stays where it is (#4379): the voice control follows it, so no voice, pick, arm state or take moves it under the narrator's pointer.
import { expect, test, type Page } from '@playwright/test';
import { boothChapterReady } from './helpers/viewTop';
import { goToPage } from './drivers/shared';
import { pastStartGuard } from './helpers/startGuard';
import { settlePage } from './helpers/settle';

const SIZES = [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
] as const;

/** Host calls replaced by a page's own answers: `hold` never answers, `refuse` is the DAW saying no. */
type Answers = Record<string, 'hold' | 'refuse'>;

async function open(page: Page, size: { width: number; height: number }, answers: Answers = {}): Promise<void> {
  await page.setViewportSize(size);
  await page.addInitScript((answers) => {
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = Object.fromEntries(
      Object.entries(answers).map(([call, answer]) => [
        call,
        () => (answer === 'hold' ? new Promise(() => {}) : Promise.resolve({ outcome: 'refused', message: 'REAPER refused the voice.' })),
      ]),
    );
  }, answers);
  await page.goto('/?mockVoiceFolders=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(voice(page)).toContainText('Narrator');
}

const record = (page: Page) => page.locator('#brec');
const voice = (page: Page) => page.getByRole('button', { name: /^Voice:/ });
const voices = (page: Page) => page.getByRole('listbox', { name: 'Voices of this chapter' }).getByRole('option');

async function at(page: Page): Promise<{ x: number; y: number }> {
  const box = (await record(page).boundingBox())!;
  return { x: box.x, y: box.y };
}

async function pick(page: Page, name: RegExp): Promise<void> {
  await voice(page).click();
  await voices(page).filter({ hasText: name }).first().click();
  await expect(page.getByRole('dialog', { name: 'Voices' })).toBeHidden();
}

for (const size of SIZES) {
  const where = `at ${size.width}x${size.height}`;

  test(`every voice leaves Record where it is ${where}`, async ({ page }) => {
    await open(page, size);
    const start = await at(page);
    const names = [/Narrator/, /Alice/, /Hatter/, /White Rabbit/, /Extras/];
    for (const name of names) {
      await voice(page).click();
      const row = voices(page).filter({ hasText: name });
      if ((await row.count()) === 0) {
        await page.keyboard.press('Escape');
        continue;
      }
      await row.first().click();
      await expect(page.getByRole('dialog', { name: 'Voices' })).toBeHidden();
      // A character nobody records asks who does; leave the question.
      const asked = page.getByRole('dialog', { name: /^Who records / });
      if (await asked.isVisible()) await page.keyboard.press('Escape');
      expect(await at(page), `after picking ${name.source}`).toEqual(start);
    }
    // A long name, as a track renamed in the DAW would give: the drawn text is swapped, what is measured is the layout.
    await voice(page).evaluate((button) => {
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        if (node.textContent?.length && !/Voice|Num/.test(node.textContent)) node.textContent = 'ראשון Verylongname '.repeat(8);
    });
    expect(await at(page), 'with a very long name').toEqual(start);
    // The words beside Record still read in full: the name is cut first.
    await page.keyboard.press('Home');
    const words = page.locator('[data-record-place]');
    await expect(words).toBeVisible();
    await words.evaluate((element) => (element.textContent = 'New take, after the last audio'));
    expect(await words.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  });

  for (const answer of ['hold', 'refuse'] as const) {
    test(`a pick ${answer === 'hold' ? 'waiting' : 'refused'} leaves Record where it is ${where}`, async ({ page }) => {
      await open(page, size, { boothVoiceSet: answer });
      const start = await at(page);
      await pick(page, /Extras/);
      if (answer === 'refuse') await page.getByText('REAPER refused the voice.').first().waitFor();
      else await expect(voice(page)).toContainText('Extras');
      expect(await at(page)).toEqual(start);
    });
  }

  test(`a take and a cold read leave Record where it is ${where}`, async ({ page }) => {
    await open(page, size);
    const start = await at(page);
    // The ring follows REAPER's arm, seconds after a pick: its place is there either way, so the button keeps one width.
    await pick(page, /Extras/);
    const ring = voice(page).locator('[data-arm-off], [aria-label="Armed in REAPER"]');
    await expect(ring).toHaveCount(1);
    await record(page).click();
    await expect(record(page)).toHaveText('Stop');
    await expect(page.getByRole('img', { name: 'Armed in REAPER' })).toBeVisible();
    expect(await at(page), 'during the take').toEqual(start);
    // A Stop pressed at once is taken for the second half of a double click.
    await pastStartGuard(page);
    await record(page).click();
    await expect(record(page)).toHaveText('Record');
    expect(await at(page), 'after the take').toEqual(start);
    await page.getByRole('button', { name: 'Record options' }).click();
    await page.getByRole('dialog', { name: 'Record options' }).getByRole('radio', { name: 'Cold read' }).click();
    await page.keyboard.press('Escape');
    await expect(record(page)).toHaveText('Cold read');
    // The left edge only: the key hints under the bar take a row more for a cold read's words, so the bar stands higher.
    expect((await at(page)).x, 'in Cold read').toBe(start.x);
  });

  test(`a take starting and stopping leaves Record where it is ${where}`, async ({ page }) => {
    await open(page, size, { readAloudRecordStart: 'hold', readAloudRecordStartAtEnd: 'hold' });
    const start = await at(page);
    await record(page).click();
    await expect(record(page)).toHaveAttribute('aria-busy', 'true');
    expect(await at(page)).toEqual(start);
  });

  test(`a take stopping leaves Record where it is ${where}`, async ({ page }) => {
    await open(page, size, { readAloudRecordStop: 'hold' });
    const start = await at(page);
    await record(page).click();
    await expect(record(page)).toHaveText('Stop');
    await pastStartGuard(page);
    await record(page).click();
    // The stop is out and unanswered: whatever Record shows while it waits, it shows it in place.
    await expect(record(page)).toHaveAttribute('aria-busy', 'true');
    await expect(record(page)).toHaveText('Stop');
    expect(await at(page)).toEqual(start);
  });
}

test('Tab goes Record, its options, then the voice, as they are drawn', async ({ page }) => {
  await open(page, { width: 960, height: 600 });
  await record(page).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Record options' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(voice(page)).toBeFocused();
  await voice(page).click();
  const box = (await page.getByRole('dialog', { name: 'Voices' }).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(960);
  expect(box.y + box.height).toBeLessThanOrEqual(600);
});
