// The key strip says what the keys do while a waveform slider has the keyboard, and a press on Proof's overview gives it to the window (#4833).
import { expect, test, type Page } from '@playwright/test';
import { editingDrivers } from './drivers/editing';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const strip = (page: Page) => page.getByRole('note', { name: 'Keyboard shortcuts' });
const hint = (page: Page, id: string) => strip(page).locator(`[id="hint-${id}"]`);
const caps = (page: Page, id: string) => hint(page, id).locator('kbd').allTextContents();
const words = async (page: Page, id: string) => (await hint(page, id).innerText()).replace(/\s+/g, ' ');

async function proof(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await page.locator('tbody tr[aria-selected]', { hasText: '00:00:12.400' }).click();
  for (let presses = 0; presses < 2; presses += 1) await page.getByRole('button', { name: 'Zoom out' }).click({ force: true });
}

/** A point of the overview that is not the window's: past its right edge, else before its left. */
async function besideWindow(page: Page): Promise<{ x: number; y: number }> {
  const overview = (await page.locator('[data-overview]').boundingBox())!;
  const win = (await page.getByRole('slider', { name: 'Window', exact: true }).boundingBox())!;
  const room = overview.x + overview.width - (win.x + win.width);
  return { x: room > 60 ? win.x + win.width + 40 : win.x - 40, y: overview.y + overview.height / 2 };
}

for (const way of ['press', 'drag'] as const) {
  test(`Proof: after a ${way} beside the window, → moves the window and the chapter stays`, async ({ page }) => {
    await proof(page);
    const slider = page.getByRole('slider', { name: 'Window', exact: true });
    const chapter = await page.getByRole('heading', { level: 2 }).first().innerText();
    const at = await besideWindow(page);
    const scrolled = () => page.evaluate(() => [...document.querySelectorAll('main, main *')].reduce((sum, el) => sum + el.scrollTop, window.scrollY));
    const before = await scrolled();
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    if (way === 'drag') await page.mouse.move(at.x - 20, at.y, { steps: 5 });
    await page.mouse.up();
    await expect(slider).toBeFocused();
    expect(await slider.evaluate((el) => el.matches(':focus-visible'))).toBe(false);
    expect(await scrolled()).toBe(before);
    const start = Number(await slider.getAttribute('aria-valuenow'));
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => Number(await slider.getAttribute('aria-valuenow'))).toBeGreaterThan(start);
    expect(await page.getByRole('heading', { level: 2 }).first().innerText()).toBe(chapter);
  });
}

test('Proof: the strip says the slider’s keys on the window and its handles, and goes back after', async ({ page }) => {
  await proof(page);
  const height = async () => (await strip(page).boundingBox())!.height;
  const read = async () => ({
    chapter: [await caps(page, 'proof.chapter.prev'), await words(page, 'proof.chapter.prev')],
    notes: [await caps(page, 'proof.note.prev'), await words(page, 'proof.note.prev')],
    others: await strip(page).locator(':scope > span:not([id="hint-proof.chapter.prev"]):not([id="hint-proof.note.prev"])').allTextContents(),
  });
  const away = await read();
  const tall = await height();
  for (const [name, word] of [
    ['Window', 'Window'],
    ['Window start', 'Edge'],
    ['Window end', 'Edge'],
  ] as const) {
    await page.getByRole('slider', { name, exact: true }).focus();
    await expect(hint(page, 'proof.chapter.prev')).toContainText(word);
    const held = await read();
    expect(held.chapter[0]).toEqual(['Left arrow', 'Right arrow']);
    expect(held.notes[0]).toEqual(['K', 'J']);
    expect(held.others).toEqual(away.others);
    expect(await height()).toBe(tall);
  }
  await page.getByRole('slider', { name: 'Window end', exact: true }).blur();
  await expect(hint(page, 'proof.chapter.prev')).toContainText('Chapter');
  expect(await read()).toEqual(away);
});

test('Proof: J and K on the window change the note and leave the keyboard there', async ({ page }) => {
  await proof(page);
  const slider = page.getByRole('slider', { name: 'Window', exact: true });
  await slider.focus();
  const selected = page.locator('tbody tr[aria-selected="true"]');
  const first = await selected.innerText();
  await page.keyboard.press('j');
  await expect.poll(() => selected.innerText()).not.toBe(first);
  await expect(slider).toBeFocused();
  await page.keyboard.press('k');
  await expect.poll(() => selected.innerText()).toBe(first);
  await expect(slider).toBeFocused();
});

for (const width of [1440, 1100]) {
  test(`Editing: the strip says Edge on a range handle at ${width} wide, and goes back after`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await editingDrivers.range!(page);
    const height = async () => (await strip(page).boundingBox())!.height;
    const word = hint(page, 'workspace.word.prev');
    const extend = hint(page, 'editing.word.extend.prev');
    // The range is a press's: the keyboard is elsewhere until a handle takes it.
    await page.locator('body').evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const tall = await height();
    for (const name of ['Start of range', 'End of range']) {
      await page.getByRole('slider', { name }).focus();
      await expect(word).toContainText('Edge');
      await expect(extend).toContainText('Edge, large step');
      expect(await caps(page, 'workspace.word.prev')).toEqual(['Left arrow', 'Right arrow']);
      expect(await caps(page, 'editing.word.extend.prev')).toEqual(['Shift', 'Left arrow', 'Right arrow']);
      expect(await height()).toBe(tall);
    }
    await page.getByRole('slider', { name: 'End of range' }).blur();
    await expect(word).toContainText('Word');
    await expect(extend).toContainText('Select words');
  });
}
