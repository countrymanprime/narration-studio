import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settleFrames, settlePage } from './helpers/settle';

// A long Pickups list draws only the rows near the view (#4351), at heights it learns as it draws them. Scrolling into rows it has not drawn yet must
// not move the lines the narrator is reading: each wheel step moves them by the step and no more. jsdom lays nothing out, so only a browser sees this.
const LINES = 1700;
const STEP = 100;

/** Makes the mock list `LINES` pickups of one, three and many lines of text, so no one estimate of a row's height fits them. */
async function longList(page: Page, lines = LINES, chapters: string[] = [], lastRepeats?: number): Promise<void> {
  await page.addInitScript(
    ({ count, chapters, lastRepeats }) => {
      const w = window as unknown as Record<string, unknown> & { __NARRATION_MOCK_BASE__?: { pickupsList: () => Promise<{ pickups: object[] }> } };
      const done = new Set<string>();
      w.__NARRATION_MOCK_OVERRIDES__ = {
        // These lines are the test's own, which the mock host does not know.
        pickupsSetDone: async (id: string, value: boolean) => {
          if (value) done.add(id);
          else done.delete(id);
          return (w.__NARRATION_MOCK_OVERRIDES__ as { pickupsList: () => Promise<unknown> }).pickupsList();
        },
        pickupsList: async () => {
          const list = await w.__NARRATION_MOCK_BASE__!.pickupsList();
          const word = 'and the birds with draggled feathers ';
          return {
            ...list,
            pickups: Array.from({ length: count }, (_, i) => ({
              ...list.pickups[i % list.pickups.length],
              id: `you:long-${i}`,
              time: i,
              script: `Line ${i} ${word.repeat(i === count - 1 && lastRepeats ? lastRepeats : [0, 0, 2, 6][(i * 7) % 4]!)}`,
              done: done.has(`you:long-${i}`),
              // Spread in runs over these chapters, when a test names them.
              ...(chapters.length ? { chapterId: chapters[Math.floor((i * chapters.length) / count)] } : {}),
            })),
          };
        },
      };
    },
    { count: lines, chapters, lastRepeats },
  );
}

/** The first pickup row wholly below the top bar: its id and where it stands in the window. */
const firstRowInView = (page: Page) =>
  page.evaluate(() => {
    const row = [...document.querySelectorAll<HTMLElement>('tr[data-pk]')].find((tr) => tr.getBoundingClientRect().top > 150)!;
    return { id: row.dataset.pk!, top: row.getBoundingClientRect().top };
  });
const topOf = (page: Page, id: string) => page.evaluate((id) => document.querySelector(`tr[data-pk="${id}"]`)?.getBoundingClientRect().top ?? null, id);

for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 600 },
  { width: 768, height: 1024 },
]) {
  test(`Pickups / a long list holds still while it scrolls up into rows not drawn yet / ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await longList(page);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    await page.locator('tr[data-pk]').first().waitFor();
    // To the middle in one go, as a scrollbar drag or a return from the Booth does: nothing around there has been drawn.
    await page.evaluate(() => {
      const scroller = [...document.querySelectorAll<HTMLElement>('*')].find(
        (el) => el.scrollHeight > el.clientHeight + 1000 && /auto|scroll/.test(getComputedStyle(el).overflowY),
      );
      if (scroller) scroller.scrollTop = scroller.scrollHeight / 2;
      else window.scrollTo(0, document.documentElement.scrollHeight / 2);
    });
    await settleFrames(page);
    await page.mouse.move(size.width / 2, size.height / 2);
    const moved: number[] = [];
    for (let step = 0; step < 25; step++) {
      const before = await firstRowInView(page);
      await page.mouse.wheel(0, -STEP);
      await page.waitForTimeout(120);
      await settleFrames(page);
      const after = await topOf(page, before.id);
      expect(after, `${before.id} is still drawn after step ${step}`).not.toBeNull();
      moved.push(Math.round(after! - before.top));
    }
    expect(
      moved.filter((distance) => Math.abs(distance - STEP) > 2),
      `every step moves the rows ${STEP} px: ${moved.join()}`,
    ).toEqual([]);
  });
}

/** Whether the row of `id` is wholly in the window, below the top bar. */
async function inView(page: Page, id: string): Promise<void> {
  const row = page.locator(`tr[data-pk="${id}"]`);
  await expect(row).toBeFocused();
  // Rows drawn after the focus must not push it out again.
  await page.waitForTimeout(500);
  const box = (await row.boundingBox())!;
  expect(box.y, `${id} is below the top bar`).toBeGreaterThan(50);
  expect(box.y + box.height, `${id} is above the bottom edge`).toBeLessThanOrEqual(page.viewportSize()!.height);
}

for (const size of [
  { width: 1440, height: 900 },
  { width: 1100, height: 800 },
  { width: 768, height: 1000 },
]) {
  test(`Pickups / a far line picked in the jump menu, and returned to from the Booth, is on screen / ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await longList(page);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    await page.locator('tr[data-pk]').first().waitFor();
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').last().fill('Line 1201');
    await page
      .getByRole('option', { name: /Line 1201\b/ })
      .first()
      .click();
    await inView(page, 'you:long-1201');
    await page.locator('tr[data-pk="you:long-1201"]').getByRole('button', { name: 'Open in Booth at this line' }).click();
    await page.waitForURL(/booth/);
    // Once the Booth is drawn, as a narrator would leave it: not between its address changing and its page arriving.
    await settlePage(page);
    await page.goBack();
    await inView(page, 'you:long-1201');
  });
}

// 149 lines and a chapter's band are 150 rows, drawn whole; opening Show where under one makes 151 and the list is windowed. Nothing may move.
test('Pickups / opening a line that makes the list long enough to window moves nothing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await longList(page, 149);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  await page.locator('tr[data-pk="you:long-148"]').waitFor();
  await page.locator('tr[data-pk="you:long-105"]').evaluate((row) => row.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(200);
  const before = (await topOf(page, 'you:long-105'))!;
  await page.locator('tr[data-pk="you:long-105"] td').nth(1).click();
  await page.locator('tr[data-show-where]').waitFor();
  await page.waitForTimeout(500);
  await settleFrames(page);
  expect(Math.abs((await topOf(page, 'you:long-105'))! - before)).toBeLessThanOrEqual(2);
  await expect(page.locator('table[aria-rowcount]')).toHaveCount(1);
});

// What the narrator walkthroughs did on #4371: the browser's own scroll keys, a held arrow, a fast wheel, and a click far from the open line. Two tests, one
// for the keys and one for the pointer: as one it ran 23 s of its 30 and timed out on CI (#4436).
async function openLongList(page: Page) {
  await page.setViewportSize({ width: 960, height: 640 });
  await longList(page);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  await page.locator('tr[data-pk]').first().waitFor();
  const settle = async () => {
    await page.waitForTimeout(600);
    await settleFrames(page);
  };
  const open = page.locator('tr[data-pk="you:long-0"]');
  await open.locator('td').nth(1).click();
  return { open, settle };
}

test('Pickups / a long list follows End, Home, Page Down and a held arrow', async ({ page }) => {
  const { open, settle } = await openLongList(page);
  await page.keyboard.press('End');
  await settle();
  await expect(page.locator(`tr[data-pk="you:long-${LINES - 1}"]`)).toBeInViewport();
  await page.keyboard.press('Home');
  await settle();
  await expect(open).toBeInViewport();
  const reached: number[] = [];
  for (let press = 0; press < 6; press++) {
    await page.keyboard.press('PageDown');
    await settle();
    reached.push(Number((await firstRowInView(page)).id.split('-')[1]));
  }
  expect(reached, 'every Page Down goes further').toEqual([...new Set(reached)].sort((a, b) => a - b));

  // The Page keys took the selection with them (#4386), so go back to the first line by key.
  await page.keyboard.press('Home');
  await expect(open).toBeFocused();
  await settle();
  for (let press = 0; press < 60; press++) await page.keyboard.press('ArrowDown', { delay: 5 });
  await settle();
  await expect(page.locator('tr[data-pk="you:long-60"]')).toBeFocused();
  await expect(page.locator('tr[data-pk="you:long-60"]')).toBeInViewport();
});

test('Pickups / a long list follows a fast wheel and a click far from the open line', async ({ page }) => {
  const { settle } = await openLongList(page);

  // A fast spin only ever moves forward.
  await page.mouse.move(480, 400);
  const seen: number[] = [];
  for (let burst = 0; burst < 10; burst++) {
    for (let notch = 0; notch < 12; notch++) await page.mouse.wheel(0, 400);
    await settle();
    seen.push(Number((await firstRowInView(page)).id.split('-')[1]));
  }
  expect(seen, 'a fast wheel never throws the list back').toEqual([...seen].sort((a, b) => a - b));
  expect(seen.at(-1)! - seen[0]!).toBeGreaterThan(200);

  // Far from the open line, a click opens the line where it is.
  const far = await firstRowInView(page);
  await page.locator(`tr[data-pk="${far.id}"] td`).nth(1).click();
  await page.locator(`tr[data-pk="${far.id}"] + tr[data-show-where]`).waitFor();
  await settle();
  expect(Math.abs((await topOf(page, far.id))! - far.top)).toBeLessThanOrEqual(2);
});

// The table's held height came back twice on #4371: all the lines, one chapter's few, none, then all again. Nothing of the long list may stay behind.
test('Pickups / narrowing a long list leaves no blank page behind', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await longList(page);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  await page.locator('tr[data-pk]').first().waitFor();
  // How far the page scrolls past the window.
  const spare = () =>
    page.evaluate(() => {
      let element = document.querySelector('[aria-label="Pickups"]')!.parentElement;
      while (element && !/auto|scroll/.test(getComputedStyle(element).overflowY)) element = element.parentElement;
      return element ? element.scrollHeight - element.clientHeight : 0;
    });
  expect(await spare()).toBeGreaterThan(10_000);
  const next = page.getByRole('button', { name: 'Next chapter' });
  // Every chapter of the sample book in turn: empty ones and the one that holds the lines.
  for (let step = 0; step < 4; step++) {
    await next.click();
    await settleFrames(page);
    if ((await page.locator('tr[data-pk]').count()) === 0) expect(await spare(), `step ${step}`).toBeLessThan(1000);
  }
});

// Ticking a box answers at once at 300 lines, and so does Mark recorded (#2938: it took about 5 s).
test('Pickups / Mark recorded answers within a second at 300 lines', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await longList(page, 300);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  const row = page.locator('tr[data-pk="you:long-2"]');
  await row.waitFor();
  const pressed = Date.now();
  await row.getByRole('button', { name: 'Mark recorded' }).click();
  await row.getByRole('button', { name: 'Mark open again' }).waitFor();
  expect(Date.now() - pressed).toBeLessThan(1000);
});

// The same at length, before and after scrolling: level with the list at rest, and stuck where it started.
test('Pickups / the docked session card stays where it started as a long list scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await longList(page, 300);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  await page.locator('tr[data-pk]').first().waitFor();
  const panel = page.getByRole('region', { name: 'Pickup session' });
  const list = page.getByRole('region', { name: 'Pickups' });
  const before = (await panel.boundingBox())!;
  expect(before.y).toBe((await list.boundingBox())!.y);
  expect(before.y + before.height).toBeLessThanOrEqual(900 - 16);
  await page.mouse.move(600, 500);
  await page.mouse.wheel(0, 3000);
  await page.waitForTimeout(400);
  expect((await panel.boundingBox())!.y).toBe(before.y);
});

// #4386: the keys that move a long way take the selection with them, and what opens under the selected line is on screen.
for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 600 },
]) {
  test(`Pickups / End, Home and the Page keys move the selection, with its Show where in view / ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await longList(page);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    const row = (i: number) => page.locator(`tr[data-pk="you:long-${i}"]`);
    await row(0).focus();
    await page.keyboard.press('End');
    await expect(row(LINES - 1)).toBeFocused();
    await expect(row(LINES - 1)).toHaveAttribute('aria-selected', 'true');
    await expect(row(LINES - 1).locator('xpath=following-sibling::tr[1]')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Home');
    await expect(row(0)).toBeFocused();
    await expect(row(0)).toHaveAttribute('aria-selected', 'true');
    // Down to the foot of the window: each line it stops on shows its Show where too.
    for (let i = 1; i <= 8; i++) {
      await page.keyboard.press('ArrowDown');
      await expect(row(i)).toBeFocused();
      await expect(row(i)).toBeInViewport({ ratio: 1 });
      await expect(row(i).locator('xpath=following-sibling::tr[1]')).toBeInViewport({ ratio: 1 });
    }
  });
}

// Review of #4839: where the last line and what opens under it are taller than the window, the line's top wins; the list's hold on its end must not push it off.
test('Pickups / End keeps the last line in view when its Show where is taller than the window', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 360 });
  await longList(page);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  await page.locator('tr[data-pk="you:long-0"]').focus();
  await page.keyboard.press('End');
  const last = page.locator(`tr[data-pk="you:long-${LINES - 1}"]`);
  await expect(last).toBeFocused();
  // Past the read of the text under it, which makes it grow.
  await page.waitForTimeout(800);
  await settleFrames(page);
  // Its top is the list's top, or below it: a scroll position is a whole number, so half a pixel may be rounded off.
  const cut = await last.evaluate((row) => {
    let area = row.parentElement!;
    while (!(area.scrollHeight > area.clientHeight + 1000 && /auto|scroll/.test(getComputedStyle(area).overflowY))) area = area.parentElement!;
    return area.getBoundingClientRect().top - row.getBoundingClientRect().top;
  });
  expect(cut).toBeLessThanOrEqual(1);
});

// #4386, the design review of #4839: paging shows every line. Each press goes on from what is in sight, so none is passed over.
for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 600 },
]) {
  test(`Pickups / Page Down and Page Up leave no line unseen / ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await longList(page);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    const inSight = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('tr[data-pk]')].flatMap((row) => {
          let area = row.parentElement;
          while (area && !(area.scrollHeight > area.clientHeight + 1000 && /auto|scroll/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
          const { top, bottom } = area!.getBoundingClientRect();
          const at = row.getBoundingClientRect();
          return at.top >= top - 1 && at.bottom <= bottom + 1 ? [Number(row.dataset.pk!.split('-')[1])] : [];
        }),
      );
    for (const [start, key] of [
      [0, 'PageDown'],
      [LINES - 1, 'PageUp'],
    ] as const) {
      // The line in the tab order: the selected one, which is kept drawn wherever the view is.
      await page.locator('tr[data-pk][tabindex="0"]').focus();
      await page.keyboard.press(start === 0 ? 'Home' : 'End');
      await expect(page.locator(`tr[data-pk="you:long-${start}"]`)).toBeFocused();
      await page.waitForTimeout(400);
      const seen = new Set(await inSight());
      for (let press = 0; press < 10; press++) {
        await page.keyboard.press(key);
        await expect(page.locator('tr[data-pk][aria-selected="true"]')).toBeFocused();
        await page.waitForTimeout(400);
        await settleFrames(page);
        for (const line of await inSight()) seen.add(line);
      }
      const reached = [...seen].sort((a, b) => a - b);
      const from = reached[0]!;
      expect(reached, `every line between is seen with ${key}`).toEqual(Array.from({ length: reached.length }, (_, i) => from + i));
      expect(reached.length, `${key} goes on`).toBeGreaterThan(10);
    }
  });
}

// #4386 item 5: from All chapters to the selected line's own chapter, the line is brought into view and the keyboard stays on the chapter's control.
for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 600 },
]) {
  test(`Pickups / the selected line is in view after a change to its chapter / ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await longList(page, 300, ['chapter-1', 'chapter-2', 'chapter-3']);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    await page.locator('tr[data-pk="you:long-0"]').focus();
    await page.keyboard.press('End');
    const line = page.locator(`tr[data-pk="you:long-299"]`);
    await expect(line).toBeFocused();
    // Away from it, to the top, then to its chapter from the chapter's control.
    await page.mouse.move(size.width / 2, size.height / 2);
    await page.mouse.wheel(0, -100_000);
    await expect(line).not.toBeInViewport();
    await page
      .getByRole('button', { name: /^Chapter:|All chapters/ })
      .first()
      .click();
    await page
      .getByRole('option', { name: /^Chapter 3/ })
      .or(page.getByRole('menuitemradio', { name: /^Chapter 3/ }))
      .first()
      .click();
    await expect(line).toBeInViewport();
    await expect(line).toHaveAttribute('aria-selected', 'true');
    await expect(line).not.toBeFocused();
  });
}

// #4386 item 3: the title row and the column headings stay at the top of the page area, say the place, and hide nothing the keys move to.
for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 600 },
]) {
  test(`Pickups / the title row and headings stay with a long list and say the place / ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await longList(page);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    const stepper = page.getByRole('button', { name: 'Next chapter' });
    const headings = page.locator('thead th').nth(3);
    const place = page.locator('[data-pickup-place]');
    await expect(place).toHaveText('Line 1 of 1,700');
    const top = (await page.locator('header').first().boundingBox())!;
    await page.mouse.move(size.width / 2, size.height / 2);
    await page.mouse.wheel(0, 20_000);
    await settleFrames(page);
    await expect(stepper).toBeInViewport({ ratio: 1 });
    await expect(headings).toBeInViewport({ ratio: 1 });
    await expect(place).not.toHaveText('Line 1 of 1,700');
    const title = (await page.locator('[data-pickup-title]').boundingBox())!;
    const head = (await headings.boundingBox())!;
    expect(Math.abs(title.y - (top.y + top.height))).toBeLessThanOrEqual(2);
    expect(Math.abs(head.y - (title.y + title.height))).toBeLessThanOrEqual(2);
    expect(head.y + head.height - title.y, 'the two rows together').toBeLessThanOrEqual(100);
    // A line moved to by key stops below them, up the list as down it.
    const row = (i: number) => page.locator(`tr[data-pk="you:long-${i}"]`);
    const clear = async (i: number) => {
      await expect(row(i)).toBeFocused();
      await page.waitForTimeout(400);
      const at = (await row(i).boundingBox())!;
      const under = (await headings.boundingBox())!;
      expect(at.y, `line ${i + 1} is below the headings`).toBeGreaterThanOrEqual(under.y + under.height - 1);
      await expect(place).toHaveText(`Line ${(i + 1).toLocaleString('en-US')} of 1,700`);
    };
    await page.locator('tr[data-pk][tabindex="0"]').focus();
    await page.keyboard.press('End');
    await expect(row(LINES - 1)).toBeFocused();
    for (let i = LINES - 2; i >= LINES - 12; i--) {
      await page.keyboard.press('ArrowUp');
      await clear(i);
    }
    await page.keyboard.press('Home');
    await clear(0);
  });
}

// #4386 items 8 and 9: Home and End on the chapter's control leave the page where it is, and Tab from a line scrolled far out of sight goes on to the next one.
test('Pickups / a long list keeps to the control that has the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await longList(page);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  const row = (i: number) => page.locator(`tr[data-pk="you:long-${i}"]`);
  await row(0).waitFor();
  await page.getByRole('button', { name: 'Next chapter' }).focus();
  for (const key of ['End', 'Home']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(300);
    await expect(row(0)).toBeInViewport();
    await expect(page.locator('[data-pickup-place]')).toHaveText('Line 1 of 1,700');
  }
  const away = async () => {
    await page.mouse.move(480, 400);
    await page.mouse.wheel(0, 30_000);
    await settleFrames(page);
    await expect(row(0)).not.toBeInViewport();
  };
  await row(0).locator('td').nth(1).click();
  const note = page.locator('tr[data-show-where]').getByRole('button', { name: 'Go to the note in Proof' });
  await note.focus();
  await away();
  await page.keyboard.press('Tab');
  // The rows share one tab stop, so the next control is the next line's box.
  const box = row(1).getByRole('checkbox');
  await expect(box).toBeFocused();
  await expect(box).toBeInViewport({ ratio: 1 });
  await away();
  await page.keyboard.press('Shift+Tab');
  await expect(note).toBeFocused();
  await expect(note).toBeInViewport({ ratio: 1 });
  // A next line that is only just under the headings is brought out from under them: in view is not enough, they are painted over it.
  await note.focus();
  await box.evaluate((element) => {
    let area = element.parentElement!;
    while (!(area.scrollHeight > area.clientHeight + 1000 && /auto|scroll/.test(getComputedStyle(area).overflowY))) area = area.parentElement!;
    area.scrollTop += element.getBoundingClientRect().top - document.querySelector('thead th')!.getBoundingClientRect().top;
  });
  await page.keyboard.press('Tab');
  await expect(box).toBeFocused();
  const head = (await page.locator('thead th').first().boundingBox())!;
  expect((await box.boundingBox())!.y).toBeGreaterThanOrEqual(head.y + head.height - 1);
});

// Review of #4895: End's hold on the list's end must not slide the last line under the stuck headings.
for (const height of [640, 700]) {
  test(`Pickups / End leaves a tall last line below the headings / 960x${height}`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height });
    await longList(page, 200, [], 10);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    await page.locator('tr[data-pk="you:long-0"]').focus();
    await page.keyboard.press('End');
    const last = page.locator('tr[data-pk="you:long-199"]');
    await expect(last).toBeFocused();
    await page.waitForTimeout(800);
    await settleFrames(page);
    const head = (await page.locator('thead th').first().boundingBox())!;
    expect((await last.boundingBox())!.y).toBeGreaterThanOrEqual(head.y + head.height - 1);
  });
}

// The design review of #4895: a chapter's first line comes with its chapter's name.
test('Pickups / a chapter’s first line, moved to by key, shows the chapter’s name', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await longList(page, 300, ['chapter-1', 'chapter-2', 'chapter-3']);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  const row = (i: number) => page.locator(`tr[data-pk="you:long-${i}"]`);
  await row(0).focus();
  // Down past the second chapter's first line, line 101 (index 100), then back up to it with that line out of sight above.
  for (let press = 0; press < 110; press++) await page.keyboard.press('ArrowDown', { delay: 5 });
  await expect(row(110)).toBeFocused();
  for (let press = 0; press < 10; press++) await page.keyboard.press('ArrowUp', { delay: 50 });
  await expect(row(100)).toBeFocused();
  await page.waitForTimeout(600);
  const head = (await page.locator('thead th').first().boundingBox())!;
  const band = (await page.locator('tr[data-window-key="band:chapter-2"]').boundingBox())!;
  expect(band.y).toBeGreaterThanOrEqual(head.y + head.height - 1);
});
