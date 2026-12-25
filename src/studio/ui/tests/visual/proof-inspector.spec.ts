import { expect, test, type Page } from '@playwright/test';
import { proofDrivers } from './drivers/proof';
import { settlePage } from './helpers/settle';
import { statuses } from './helpers/toastQuery';

// The Proof Inspector's layout, which the state captures show but do not measure (alignment audit R4TB-5, XPF-5, XPF-6, XPF-14, R3PF-9,
// R3PF-14).

const inspector = (page: Page) => page.getByRole('complementary', { name: 'Note' });

/** Starts the app, as the state suite does before a driver runs, and drives `state`. */
async function drive(page: Page, size: { width: number; height: number }, state: string): Promise<void> {
  await page.setViewportSize(size);
  await page.goto('/');
  await settlePage(page);
  await proofDrivers[state](page);
}

for (const size of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
]) {
  test(`Proof / the Inspector's quotes are not drawn as text boxes / ${size.name}`, async ({ page }) => {
    await drive(page, size, 'default');
    const textarea = inspector(page).getByRole('textbox', { name: /Note with the decision/ });
    const fieldFill = await textarea.evaluate((element) => getComputedStyle(element).backgroundColor);
    for (const quote of await inspector(page).locator('[data-quote]').all()) {
      const look = await quote.evaluate((element) => ({ border: getComputedStyle(element).borderTopWidth, fill: getComputedStyle(element).backgroundColor }));
      expect(look.border, 'a quote has no field border').toBe('0px');
      expect(look.fill, 'a quote is not filled like a field').not.toBe(fieldFill);
    }
  });

  test(`Proof / a thread message runs the Inspector's width, with its stamp in the app's one format / ${size.name}`, async ({ page }) => {
    await drive(page, size, 'note-thread');
    const thread = inspector(page).getByRole('region', { name: 'Notes on this finding' });
    for (const message of await thread.locator('[data-message]').all()) {
      const box = (await message.boundingBox())!;
      const text = (await message.getByText(/proofer|pink eyes/).boundingBox())!;
      expect(text.width, 'the message text takes most of the message box').toBeGreaterThan(box.width * 0.6);
      expect(await message.innerText(), 'the stamp names the year, as the check card and a decision do').toMatch(/\b20\d\d\b/);
    }
    const reply = (await thread.getByRole('textbox', { name: 'Add a note' }).boundingBox())!;
    const add = (await thread.getByRole('button', { name: 'Add note' }).boundingBox())!;
    expect(Math.abs(add.y + add.height - (reply.y + reply.height)), 'Add note sits on the box bottom line').toBeLessThanOrEqual(1);
  });
}

test('Proof / Reopen is as tall as the icon buttons on its row', async ({ page }) => {
  await drive(page, { width: 1440, height: 900 }, 'default');
  await page.getByRole('region', { name: 'Notes', exact: true }).locator('tr[data-row]').filter({ hasText: 'and then' }).click();
  const actions = inspector(page).getByRole('group', { name: 'Actions' });
  const reopen = (await actions.getByRole('button', { name: 'Reopen' }).boundingBox())!;
  const icon = (await actions.getByRole('button', { name: 'Open this chapter in Script' }).boundingBox())!;
  expect(reopen.height).toBe(icon.height);
});

test('Proof / evidence that changed only in timing does not show two identical quotes', async ({ page }) => {
  await drive(page, { width: 1440, height: 900 }, 'evidence-changed');
  const banner = inspector(page).getByRole('alert').filter({ hasText: 'The evidence changed' });
  const was = banner.locator('[data-was]');
  if ((await was.count()) > 0) expect(await was.innerText()).not.toBe(await banner.locator('[data-now]').innerText());
  await expect(banner, 'the banner says why the decision buttons are off').toContainText('wait until you take the new evidence');
});

// #4108: Hear it is pressed on every note, so it stands in one place, in view, whatever the note holds (one quoted line or several, takes at its
// spot, a decision made), over all chapters and on one chapter.
test('Proof / Hear it stands in one place for every note, in both views, without scrolling', async ({ page }) => {
  const size = { width: 1440, height: 900 };
  const tops = new Set<number>();
  for (const state of ['default', 'takes-lanes']) {
    await drive(page, size, state);
    const panel = inspector(page);
    const next = panel.getByRole('button', { name: 'Next note' });
    const previous = panel.getByRole('button', { name: 'Previous note' });
    while (await previous.isEnabled()) await previous.click();
    for (;;) {
      const box = (await panel.getByRole('button', { name: /^Hear it/ }).boundingBox())!;
      expect(box.y + box.height, 'in view without scrolling').toBeLessThanOrEqual(size.height);
      tops.add(Math.round(box.y));
      if (!(await next.isEnabled())) break;
      await next.click();
    }
  }
  expect([...tops], 'one place').toHaveLength(1);
});

// Over one chapter, stepping scrolls the page to the note's row. The Inspector stands still beside it and scrolls inside itself: Hear it stays
// where it was, each new note opens on its Script and Heard, and the takes scroll under the head and over the decision.
for (const size of [
  { width: 1440, height: 900 },
  { width: 1180, height: 800 },
]) {
  test(`Proof / one chapter stepped through keeps Hear it, the quotes and the row in view / ${size.width}x${size.height}`, async ({ page }) => {
    await drive(page, size, 'takes-lanes');
    const panel = inspector(page);
    const hear = panel.getByRole('button', { name: /^Hear it/ });
    const previous = panel.getByRole('button', { name: 'Previous note' });
    const next = panel.getByRole('button', { name: 'Next note' });
    const band = page.locator('[data-decision-band]');
    while (await previous.isEnabled()) await previous.click();
    const at = async () => Math.round((await hear.boundingBox())!.y);
    const first = await at();
    let notes = 1;
    let withTakes = 0;
    for (; ; notes += 1) {
      expect(await at(), 'Hear it in the same place').toBe(first);
      const bandTop = (await band.boundingBox())!.y;
      for (const quote of await panel.locator('[data-quote]').all()) {
        const box = (await quote.boundingBox())!;
        expect(box.y, 'the quote is below the row').toBeGreaterThan(first);
        expect(box.y + box.height, 'the quote is above the decision').toBeLessThanOrEqual(bandTop);
      }
      await expect(page.getByRole('region', { name: 'Notes', exact: true }).locator('tr[aria-selected="true"]')).toBeInViewport();
      const takes = panel.getByRole('region', { name: 'Takes at this spot' });
      if ((await takes.count()) > 0) {
        withTakes += 1;
        await takes.getByRole('button').last().scrollIntoViewIfNeeded();
        expect(await at(), 'Hear it stays as the takes scroll').toBe(first);
        await expect(band).toBeInViewport({ ratio: 1 });
      }
      if (!(await next.isEnabled())) break;
      await next.click();
    }
    expect(notes, 'notes stepped through').toBeGreaterThanOrEqual(4);
    expect(withTakes, 'a note with takes among them').toBeGreaterThan(0);
  });
}

test('Proof / what a press in the icon row says does not move the quotes', async ({ page }) => {
  await drive(page, { width: 1440, height: 900 }, 'default');
  const script = inspector(page).locator('[data-quote="script"]');
  const before = (await script.boundingBox())!.y;
  await inspector(page).getByRole('button', { name: 'Show in REAPER' }).click();
  await statuses(page)
    .getByText(/^Moved to/)
    .waitFor();
  expect((await script.boundingBox())!.y).toBe(before);
});

// qa-breaker on #4444: an absolute screen-reader label inside the scrolling note stretched the page, so scrolling to its end took the card away.
for (const size of [
  { width: 1440, height: 900 },
  { width: 1180, height: 800 },
  { width: 1280, height: 480 },
]) {
  test(`Proof / the page scrolled to its end keeps the Inspector's card in place / ${size.width}x${size.height}`, async ({ page }) => {
    await drive(page, size, 'takes-lanes');
    const card = inspector(page).locator('xpath=..');
    const before = Math.round((await card.boundingBox())!.y);
    const { scrolled, needed } = await inspector(page).evaluate((aside) => {
      const grid = aside.parentElement!.parentElement!;
      const area = grid.closest<HTMLElement>('.overflow-y-auto')!;
      area.scrollTop = area.scrollHeight;
      return { scrolled: area.scrollHeight, needed: grid.offsetHeight + 2 * Number.parseFloat(getComputedStyle(area).paddingTop) };
    });
    expect(scrolled, 'the page is no taller than what it shows').toBeLessThanOrEqual(Math.max(needed, size.height) + 1);
    expect(Math.round((await card.boundingBox())!.y), 'the card has not moved').toBe(before);
  });
}

test("Proof / a note's time is not cut with large text", async ({ page }) => {
  await drive(page, { width: 1440, height: 900 }, 'default');
  await page.addStyleTag({ content: 'html { font-size: 150% }' });
  const cut = await inspector(page)
    .getByRole('heading', { level: 2 })
    .evaluate((heading) => heading.scrollWidth - heading.clientWidth);
  expect(cut).toBeLessThanOrEqual(0);
});
